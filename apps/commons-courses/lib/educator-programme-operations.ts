import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import type { CopilotUser } from "@/lib/educator-copilot-agent";
import {
  buildManagedCoursesFilter,
  canManageCourseCollaborators,
} from "@/lib/educator-auth";
import { applyCourseCohortMutation } from "@/lib/course-cohort-mutations";
import {
  cohortPaymentFilter,
  courseForCohort,
  resolveCohort,
  type CourseCohort,
} from "@/lib/course-cohorts";
import {
  normalizeAccessProgramInput,
  normalizeCourseInput,
} from "@/lib/course-input";
import { eventConfigSchema } from "@/lib/registration-policy";
import {
  parseProgrammeOperation,
  type ConfigureProgramme,
  type ProgrammeOperation,
} from "@/lib/educator-programme-schema";
import { indexCourseForSearch } from "@/lib/search-indexers";
import { sendPaymentReceipt } from "@/lib/payment-receipts";
import { sendCourseCollaboratorInvite } from "@/lib/email/resend";
import { getAgentCommonsClient } from "@/lib/agent-commons";
import { getAppBaseUrl } from "@/lib/app-url";
import Course from "@/models/Course";
import EducatorProfile from "@/models/EducatorProfile";
import EducatorCopilotPreference from "@/models/EducatorCopilotPreference";
import Payment from "@/models/Payment";
import User from "@/models/User";

function scope(user: CopilotUser) {
  if (user.role !== "educator" && user.role !== "admin")
    throw new Error("Educator access required");
  return buildManagedCoursesFilter({
    userId: user.id,
    email: user.email,
    role: user.role,
  });
}
export async function managedProgramme(
  user: CopilotUser,
  slug: string,
  session?: mongoose.ClientSession,
) {
  const course = await Course.findOne({ slug, ...scope(user) }).session(
    session || null,
  );
  if (!course)
    throw new Error("Programme not found or not managed by this educator");
  return course;
}
function links(course: any) {
  const url = (path: string) => new URL(path, getAppBaseUrl()).href;
  return {
    educator: url(`/educator/courses/${course.slug}`),
    cohorts: url(`/educator/courses/${course.slug}/cohorts`),
    payments: url(`/educator/courses/${course.slug}/payments`),
    registration: url(`/register/${course.slug}`),
    page: course.registration?.pageSlug
      ? url(`/p/${course.registration.pageSlug}`)
      : undefined,
    cohortLinks: (course.cohorts || []).map((c: CourseCohort) => ({
      id: c.id,
      registration: url(
        `/register/${course.slug}?cohort=${encodeURIComponent(c.id)}`,
      ),
      showcase: url(
        `/showcase/${course.slug}?cohort=${encodeURIComponent(c.id)}`,
      ),
    })),
  };
}
export async function readProgramme(user: CopilotUser, slug: string) {
  const course = await managedProgramme(user, slug);
  return {
    courseSlug: course.slug,
    title: course.title,
    expectedUpdatedAt: course.updatedAt.toISOString(),
    tagline: course.tagline,
    description: course.description,
    duration: course.duration,
    published: course.published,
    currency: course.currency,
    price: course.price,
    imageUrl: course.imageUrl,
    bannerImageUrl: course.bannerImageUrl,
    theme: course.theme,
    activeCohortId: course.activeCohortId,
    legacyCohortId: course.legacyCohortId,
    cohorts: course.cohorts || [],
    registration: course.registration || {},
    accessProgram: course.cohorts?.length ? undefined : course.accessProgram,
    paymentProviders: course.paymentProviders,
    receipts: {
      enabled: Boolean(course.emailSettings?.receiptEnabled),
      qrEnabled: course.emailSettings?.receiptQrEnabled !== false,
      note: course.emailSettings?.receiptNote || "",
    },
    workspace: course.programmeWorkspace || {},
    collaborators: (course.collaborators || []).map((c: any) => ({
      email: c.email,
      name: c.name,
      role: c.role,
    })),
    links: links(course),
  };
}

/** Contact details are opt-in. Never return receipt tokens, provider payloads or payment credentials. */
export async function readProgrammeBookings(
  user: CopilotUser,
  input: {
    courseSlug: string;
    cohortId?: string;
    offset?: number;
    limit?: number;
    includeContacts?: boolean;
    includeParticipants?: boolean;
  },
) {
  const course = await managedProgramme(user, input.courseSlug);
  const selected =
    input.cohortId === "all"
      ? undefined
      : input.cohortId || course.activeCohortId;
  const filter = {
    courseId: course._id,
    ...cohortPaymentFilter(course, selected),
  };
  const offset = Math.max(0, Math.floor(input.offset || 0));
  const limit = Math.max(1, Math.min(100, Math.floor(input.limit || 30)));
  const [payments, total, summary] = await Promise.all([
    Payment.find(filter)
      .select(
        "amount currency status provider createdAt metadata.registration.quantity metadata.registration.cohortId metadata.registration.contact metadata.registration.participants metadata.receipt.email.status userId",
      )
      .populate("userId", input.includeContacts ? "name email" : "_id")
      .sort({ createdAt: -1, _id: -1 })
      .skip(offset)
      .limit(limit)
      .lean(),
    Payment.countDocuments(filter),
    Payment.aggregate([
      { $match: filter },
      {
        $group: {
          _id: { status: "$status", currency: "$currency" },
          orders: { $sum: 1 },
          participants: {
            $sum: { $ifNull: ["$metadata.registration.quantity", 1] },
          },
          amount: { $sum: "$amount" },
        },
      },
    ]),
  ]);
  return {
    cohortId: selected,
    total,
    offset,
    nextOffset: offset + limit < total ? offset + limit : null,
    summary,
    amountUnit: "major currency units; only completed payments count as paid",
    bookings: payments.map((p: any) => ({
      paymentId: String(p._id),
      status: p.status,
      amount: p.amount,
      currency: p.currency,
      quantity: p.metadata?.registration?.quantity || 1,
      cohortId: p.metadata?.registration?.cohortId || course.legacyCohortId,
      createdAt: p.createdAt,
      receiptEmailStatus: p.metadata?.receipt?.email?.status,
      ...(input.includeParticipants
        ? { participants: p.metadata?.registration?.participants || [] }
        : {}),
      ...(input.includeContacts
        ? {
            contact: p.metadata?.registration?.contact || {
              name: p.userId?.name,
              email: p.userId?.email,
            },
          }
        : {}),
    })),
    links: links(course),
  };
}

async function configure(user: CopilotUser, input: ConfigureProgramme) {
  await mongoose.connection.transaction(async (session) => {
    const course = await managedProgramme(user, input.courseSlug, session);
    if (course.updatedAt.toISOString() !== input.expectedUpdatedAt)
      throw new Error(
        "Programme changed since this proposal. Reread it and prepare a fresh proposal.",
      );
    // Serialize against native checkout capacity and offer redemption writes.
    await Course.updateOne(
      { _id: course._id },
      { $inc: { registrationRevision: 1 } },
      { session },
    );
    for (const change of input.changes) {
      switch (change.operation) {
        case "cohort":
          await applyCourseCohortMutation(
            course,
            { action: change.action, cohort: change.cohort },
            session,
          );
          break;
        case "feature_cohort":
          await applyCourseCohortMutation(
            course,
            { action: "activate", id: change.cohortId },
            session,
          );
          break;
        case "details":
          course.set(change.patch);
          break;
        case "registration": {
          const registration = eventConfigSchema.parse({
            ...course.registration,
            ...change.patch,
            title: course.title,
            amountMinor: Math.round(course.price * 100),
            currency: course.currency,
            capacity: course.maxEnrollments ?? null,
          });
          course.registration = {
            ...registration,
            enabled: true,
            status: course.registration?.status || "closed",
          };
          break;
        }
        case "discount": {
          const cohort = resolveCohort(course, change.cohortId);
          if (course.cohorts?.length && !change.cohortId)
            throw new Error("Choose an explicit cohort for this discount");
          if (change.amountType === "percent" && change.amount > 100)
            throw new Error("Percent discounts cannot exceed 100");
          const program = JSON.parse(
            JSON.stringify(cohort?.accessProgram || course.accessProgram || {}),
          );
          const existing = (program.discounts || []).find(
            (r: any) => r.code === change.code,
          );
          if (
            change.maxRedemptions !== null &&
            change.maxRedemptions < (existing?.redeemedCount || 0)
          )
            throw new Error(
              "The redemption limit cannot be lower than the number already used",
            );
          const rule = {
            ...change,
            id: existing?.id || randomUUID(),
            redeemedCount: existing?.redeemedCount || 0,
            maxRedemptions: change.maxRedemptions ?? undefined,
            expiresAt: change.expiresAt ?? undefined,
          };
          program.discounts = [
            ...(program.discounts || []).filter(
              (r: any) => r.code !== change.code,
            ),
            rule,
          ];
          const normalized = normalizeAccessProgramInput(program);
          if (cohort) {
            cohort.accessProgram = normalized;
            course.markModified("cohorts");
          } else {
            course.accessProgram = normalized;
            course.markModified("accessProgram");
          }
          break;
        }
        case "showcase": {
          const cohort = resolveCohort(course, change.cohortId);
          if (!cohort)
            throw new Error("Choose a cohort before adding its showcase");
          cohort.showcase = change.showcase;
          course.markModified("cohorts");
          break;
        }
        case "receipts":
          course.set("emailSettings.receiptEnabled", change.enabled);
          course.set("emailSettings.receiptQrEnabled", change.qrEnabled);
          course.set("emailSettings.receiptNote", change.note);
          break;
        case "payments":
          course.paymentProviders = change.providers;
          break;
        case "publish":
          course.published = change.published;
          break;
        case "workspace":
          course.programmeWorkspace = {
            ...course.programmeWorkspace,
            driveFolderUrl: change.driveFolderUrl,
          };
          course.markModified("programmeWorkspace");
          break;
      }
    }
    await course.save({ session });
  });
  const course = await managedProgramme(user, input.courseSlug);
  await indexCourseForSearch(course);
  return {
    message:
      "Programme updated. Existing bookings and receipts retain their original snapshots.",
    links: links(course),
  };
}

async function pageClient(user: CopilotUser) {
  if (!user.identityUserId)
    throw new Error("Link your Commons account to manage programme pages");
  // Match the existing educator pages API: a personal token is mandatory.
  // A service key must never turn a local collaborator into a project owner.
  if (!user.accessToken || user.accessTokenError)
    throw new Error("Sign in with Commons again to manage programme pages");
  const client = getAgentCommonsClient(user.accessToken);
  if (!client) throw new Error("Reconnect Commons to manage programme pages");
  return client;
}
export async function readProgrammePages(
  user: CopilotUser,
  courseSlug: string,
  projectId?: string,
  pageId?: string,
) {
  const course = await managedProgramme(user, courseSlug);
  const client = await pageClient(user);
  const project = projectId || course.programmeWorkspace?.projectId;
  if (!project) return client.request("GET", "/v1/projects");
  if (
    !/^[a-f0-9-]{36}$/i.test(project) ||
    (pageId && !/^[a-f0-9-]{36}$/i.test(pageId))
  )
    throw new Error("Invalid project or page ID");
  return client.request(
    "GET",
    `/v1/projects/${encodeURIComponent(project)}/pages${pageId ? "/" + encodeURIComponent(pageId) : ""}`,
  );
}

export async function applyProgrammeOperation(
  user: CopilotUser,
  raw: ProgrammeOperation,
  actionId: string,
) {
  const operation = parseProgrammeOperation(raw);
  scope(user);
  if (operation.kind === "create") {
    const input = operation.input;
    const profile = await EducatorProfile.findOne({ userId: user.id });
    const course = await Course.create({
      ...normalizeCourseInput({
        ...input,
        longDescription: input.longDescription || input.description,
        price: 0,
        published: false,
      }),
      slug: input.slug,
      instructor: profile?.displayName || user.name || "CommonLab educator",
      educator: {
        userId: user.id,
        name: profile?.displayName,
        plan: profile?.plan || "free",
        settlementMode: profile?.settlementMode || "platform_rails",
        platformFeePercent: profile?.platformFeePercent ?? 20,
        paystackSubaccountCode: profile?.paystackSubaccountCode,
        stripeAccountId: profile?.stripeAccountId,
      },
    });
    await indexCourseForSearch(course);
    return { message: "Created draft programme", links: links(course) };
  }
  if (operation.kind === "configure") return configure(user, operation.input);
  const course = await managedProgramme(user, operation.input.courseSlug);
  if (operation.kind === "receipt") {
    const payment = await Payment.findOne({
      _id: operation.input.paymentId,
      courseId: course._id,
      status: "completed",
    });
    if (!payment)
      throw new Error(
        "A verified completed payment in this programme is required",
      );
    const result = await sendPaymentReceipt(String(payment._id), {
      manual: true,
      resend: operation.input.resend,
      requestId: actionId,
    });
    if (result.status !== "sent")
      throw new Error(
        "Receipt was not sent. Check the payment desk before retrying.",
      );
    return {
      message:
        "Receipt emailed to the payer using the saved payment and QR settings",
    };
  }
  if (operation.kind === "collaborator") {
    if (
      !canManageCourseCollaborators(course, {
        userId: user.id,
        email: user.email,
        role: user.role || "learner",
      })
    )
      throw new Error("Only an owner or co-owner can invite collaborators");
    const input = operation.input;
    const [invited, owner] = await Promise.all([
      User.findOne({ email: input.email }).select("_id name"),
      User.findById(course.educator.userId).select("email"),
    ]);
    if (input.email === owner?.email?.toLowerCase())
      throw new Error("The owner already manages this programme");
    const existing = course.collaborators.find(
      (c: any) => c.email.toLowerCase() === input.email,
    );
    const value = {
      email: input.email,
      role: input.role,
      name: input.name || invited?.name,
      userId: invited?._id,
      lastInvitedAt: new Date(),
    };
    if (existing) Object.assign(existing, value);
    else
      course.collaborators.push({
        ...value,
        id: randomUUID(),
        invitedBy: new mongoose.Types.ObjectId(user.id),
        invitedAt: new Date(),
      });
    await course.save();
    await sendCourseCollaboratorInvite({
      recipient: { email: input.email, name: value.name },
      inviterName: user.email,
      role: input.role,
      course: {
        id: String(course._id),
        title: course.title,
        slug: course.slug,
        instructor: course.instructor,
        settings: course.emailSettings,
      },
    });
    return {
      message: `Collaborator access saved and invitation sent to ${input.email}`,
    };
  }
  if (operation.kind === "files") {
    const input = operation.input;
    if (input.cohortId) resolveCohort(course, input.cohortId);
    const client = await pageClient(user);
    const path = `/v1/projects/${input.projectId}`;
    const previous = await client.request<{
      data: { libraryItemIds?: string[] };
    }>("GET", path);
    const ids = [
      ...new Set([
        ...(previous.data.libraryItemIds || []),
        ...input.files.map((f) => f.fileId),
      ]),
    ];
    if (ids.length > 100)
      throw new Error(
        "This project already has too many files. Choose a cohort project.",
      );
    const updated = await client.request<{
      data: { libraryItemIds: string[] };
    }>("PATCH", path, { libraryItemIds: ids });
    if (
      !input.files.every((f) => updated.data.libraryItemIds.includes(f.fileId))
    )
      throw new Error(
        "Some files were not found in your Library. Only verified owned files can be attached.",
      );
    await mongoose.connection.transaction(async (session) => {
      const fresh = await managedProgramme(user, input.courseSlug, session);
      const resources = [...(fresh.programmeWorkspace?.resources || [])];
      for (const file of input.files) {
        const index = resources.findIndex(
          (r: any) => r.fileId === file.fileId && r.cohortId === input.cohortId,
        );
        const record = { ...file, cohortId: input.cohortId };
        if (index >= 0) resources[index] = record;
        else resources.push(record);
      }
      if (resources.length > 200)
        throw new Error(
          "Keep the programme's final material list under 200 files",
        );
      fresh.programmeWorkspace = {
        ...fresh.programmeWorkspace,
        projectId: fresh.programmeWorkspace?.projectId || input.projectId,
        resources,
      };
      fresh.markModified("programmeWorkspace");
      await fresh.save({ session });
    });
    return {
      message: "Programme files organised. Sharing permissions are unchanged.",
      links: {
        workspace: new URL(
          `/projects/${input.projectId}`,
          process.env.NEXT_PUBLIC_AGENT_COMMONS_APP_URL ||
            "https://www.agentcommons.io",
        ).href,
      },
    };
  }
  const input = operation.input;
  const client = await pageClient(user);
  let projectId = input.projectId || course.programmeWorkspace?.projectId;
  let pageId = input.pageId;
  if (input.operation === "create") {
    const preference = await EducatorCopilotPreference.findOne({
      userId: user.id,
    }).select("agentId agentOwnerId");
    if (!preference?.agentId || preference.agentOwnerId !== user.identityUserId)
      throw new Error(
        "Reconnect the educator copilot before creating a programme page",
      );
    if (!projectId) {
      const result = await client.request<{ data: { projectId: string } }>(
        "POST",
        "/v1/projects",
        { name: course.title, agentId: preference.agentId },
      );
      projectId = result.data.projectId;
      await Course.updateOne(
        { _id: course._id },
        { $set: { "programmeWorkspace.projectId": projectId } },
      );
    }
    const result = await client.request<{ data: { pageId: string } }>(
      "POST",
      `/v1/projects/${projectId}/pages`,
      {
        title: course.title,
        slug: course.slug,
        surface: "commonlab",
        template: "blank",
        agentId: preference.agentId,
        ...input.settings,
        registrationSlug: course.slug,
      },
    );
    pageId = result.data.pageId;
    await Course.updateOne(
      { _id: course._id },
      {
        $set: {
          "programmeWorkspace.pageId": pageId,
          "programmeWorkspace.projectId": projectId,
          "registration.pageSlug": course.slug,
        },
      },
    );
  }
  const path = `/v1/projects/${projectId}/pages/${pageId}`;
  // Core API rechecks project ownership. Never use a platform-wide admin identity.
  const page = await client.request<{ data: { surface: string } }>("GET", path);
  if (page.data.surface !== "commonlab")
    throw new Error("Choose a CommonLab programme page");
  await Course.updateOne(
    { _id: course._id },
    {
      $set: {
        "programmeWorkspace.projectId": projectId,
        "programmeWorkspace.pageId": pageId,
      },
    },
  );
  if (input.settings)
    await client.request("PATCH", path, {
      ...input.settings,
      registrationSlug: course.slug,
    });
  if (input.files?.length)
    await client.request("PUT", path + "/files", { files: input.files });
  const result =
    input.operation === "publish" || input.operation === "preview"
      ? await client.request<{ data: Record<string, any> }>(
          "POST",
          path + "/" + input.operation,
          {},
        )
      : await client.request<{ data: Record<string, any> }>("GET", path);
  return {
    message: `Programme page ${input.operation === "publish" ? "published" : input.operation === "preview" ? "preview built" : "saved as draft"}`,
    projectId,
    pageId,
    links: {
      ...(input.operation === "publish"
        ? {
            page: new URL(
              `/p/${course.registration?.pageSlug || course.slug}`,
              getAppBaseUrl(),
            ).href,
          }
        : {}),
      ...(input.operation === "preview" && result.data.publicUrl
        ? { preview: result.data.publicUrl }
        : {}),
      registration: new URL(`/register/${course.slug}`, getAppBaseUrl()).href,
    },
  };
}
