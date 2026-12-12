import { randomUUID } from "node:crypto";
import { z } from "zod";
import type {
  CopilotToolContext,
  CopilotToolDefinition,
} from "@/lib/educator-copilot-tools";
import {
  readProgramme,
  readProgrammeBookings,
  readProgrammePages,
  managedProgramme,
} from "@/lib/educator-programme-operations";
import {
  configureProgrammeSchema,
  createProgrammeSchema,
  receiptRequestSchema,
  collaboratorRequestSchema,
  programmePageSchema,
  programmeFilesSchema,
  type ProgrammeOperation,
} from "@/lib/educator-programme-schema";

const string = { type: "string" };
const boolean = { type: "boolean" };
const object = (
  properties: Record<string, unknown>,
  required: string[] = [],
) => ({ type: "object", properties, required, additionalProperties: false });
const cohort = object(
  {
    id: string,
    title: string,
    status: { type: "string", enum: ["draft", "open", "closed", "completed"] },
    startDate: {
      ...string,
      description: "ISO date/time with UTC offset converted to Z",
    },
    endDate: string,
    timezone: { ...string, description: "IANA timezone, e.g. Africa/Nairobi" },
    when: string,
    location: string,
    price: {
      type: "number",
      description: "Major currency units per participant for the whole cohort",
    },
    currency: { type: "string", enum: ["KES", "NGN", "GHS", "ZAR", "USD"] },
    capacity: { type: ["integer", "null"] },
    summary: string,
    terms: string,
  },
  [
    "id",
    "title",
    "status",
    "startDate",
    "endDate",
    "timezone",
    "when",
    "location",
    "price",
    "currency",
    "capacity",
  ],
);
const change = {
  type: "object",
  description:
    "One change. Supported operations and fields are in the tool description.",
  properties: {
    operation: {
      type: "string",
      enum: [
        "cohort",
        "feature_cohort",
        "details",
        "registration",
        "discount",
        "showcase",
        "receipts",
        "payments",
        "publish",
        "workspace",
      ],
    },
    action: { type: "string", enum: ["create", "update"] },
    cohort,
    cohortId: string,
    patch: {
      type: "object",
      description: "Details or registration fields only, as described below",
    },
    code: string,
    label: string,
    amountType: { type: "string", enum: ["percent", "fixed"] },
    amount: { type: "number" },
    active: boolean,
    maxRedemptions: { type: ["integer", "null"] },
    expiresAt: { type: ["string", "null"] },
    showcase: {
      type: "object",
      description:
        "{published,title,summary,items:[{id,title,team,description,kind:game|app|comic|film|other,url,coverImageUrl,controls}]}; HTTPS URLs, team names, permission-approved work only",
    },
    enabled: boolean,
    qrEnabled: boolean,
    note: string,
    providers: {
      type: "array",
      items: { type: "string", enum: ["stripe", "paystack"] },
    },
    published: boolean,
    driveFolderUrl: string,
  },
  required: ["operation"],
  additionalProperties: false,
};

export const programmeToolCatalog: CopilotToolDefinition[] = [
  {
    name: "get_programme_capabilities",
    description:
      "Check actual connected accounts and tools before preparing graphics, editable slides/docs, PDFs and Drive folders. Reports connection failures without secrets. Platform file/image tools already exist; cloud filing requires the educator's own connected account.",
    parameters: object({}),
  },
  {
    name: "get_programme",
    description:
      "Read a managed programme's cohorts, prices, registration form, discounts, receipt settings, collaborators, brand, workspace and verified links. Returns expectedUpdatedAt, required before configuration. Never assume the featured cohort represents historical bookings.",
    parameters: object({ courseSlug: string }, ["courseSlug"]),
  },
  {
    name: "get_programme_bookings",
    description:
      "Read the educator's registration and payment desk by cohort, with totals and pagination. Default is the active cohort; cohortId=all is explicit. Contacts and participant details are private and separately opt-in. Completed payments alone count as paid. Does not expose payment secrets or public receipt tokens.",
    parameters: object(
      {
        courseSlug: string,
        cohortId: string,
        offset: { type: "integer" },
        limit: { type: "integer", maximum: 100 },
        includeContacts: boolean,
        includeParticipants: boolean,
      },
      ["courseSlug"],
    ),
  },
  {
    name: "create_programme",
    description:
      "Create a new educator-owned course draft, ready for shared curriculum and dated cohorts. Queues a reviewable action. Approve before adding cohorts or course content. Does not publish or copy another course's bookings.",
    parameters: object(
      {
        title: string,
        slug: string,
        tagline: string,
        description: string,
        longDescription: string,
        duration: string,
        currency: { type: "string", enum: ["KES", "NGN", "GHS", "ZAR", "USD"] },
        courseType: { type: "string", enum: ["live", "self-paced"] },
        paymentProviders: {
          type: "array",
          items: { type: "string", enum: ["stripe", "paystack"] },
        },
      },
      ["title", "slug", "tagline", "description", "duration", "currency"],
    ),
  },
  {
    name: "configure_programme",
    description:
      "Queue one atomic, reviewable batch against the version from get_programme. Changes: cohort {action:create|update,cohort:full cohort}; feature_cohort {cohortId}; details {patch:{title,tagline,description,longDescription,duration,tags,imageUrl,bannerImageUrl,previewImageUrl}}; registration {patch:{registrationHeading,maxPerOrder,participantLabel,participantPlural,contactLabel,eyebrow,fields:[{key,label,type:text|select|checkbox,required,options}],agreementText,supportEmail,supportPhone,pageSlug,theme:{accent,background,ink,logoUrl,imageUrl}}}; discount {cohortId,code,label,amountType:percent|fixed,amount,active,maxRedemptions:null|integer,expiresAt:null|ISO}; showcase {cohortId,showcase}; receipts {enabled,qrEnabled,note}; payments {providers:[paystack|stripe]}; publish {published}; workspace {driveFolderUrl}. Include only fields for that operation. Prices are major units. Discounts require explicit cohort on dated programmes and retain redemption counters. Receipt settings affect future receipts. Course payment credentials and existing payments cannot be changed. Cohort form/price publishing uses existing native Paystack checkout. Public landing page content is a separate programme_page action.",
    parameters: object(
      {
        courseSlug: string,
        expectedUpdatedAt: string,
        changes: { type: "array", items: change, minItems: 1, maxItems: 15 },
      },
      ["courseSlug", "expectedUpdatedAt", "changes"],
    ),
  },
  {
    name: "send_programme_receipt",
    description:
      "Propose sending a verified completed payment's receipt to its existing payer email. Includes configured QR verification. Requires explicit approval even in auto mode. resend=true only when the educator asked to resend. Does not accept alternate recipients or change payment status.",
    parameters: object(
      { courseSlug: string, paymentId: string, resend: boolean },
      ["courseSlug", "paymentId"],
    ),
  },
  {
    name: "invite_programme_collaborator",
    description:
      "Propose collaborator access and an email invitation. Only an owner/co-owner may approve it. Requires approval even in auto mode. Use only when the educator asks to invite that person.",
    parameters: object(
      {
        courseSlug: string,
        email: string,
        name: string,
        role: { type: "string", enum: ["editor", "co_owner"] },
      },
      ["courseSlug", "email"],
    ),
  },
  {
    name: "programme_files",
    description:
      "Propose saving actual generated/uploaded Library files to an owned Commons project and the programme workspace, with cohort and organiser/parent/participant/public labels. Read the project first. Uses verified file IDs returned by production tools. Retains existing project files and original source notes. This organises files, it does not change their sharing permissions. File download and Drive links must come from real tools.",
    parameters: object(
      {
        courseSlug: string,
        projectId: string,
        cohortId: string,
        files: {
          type: "array",
          maxItems: 30,
          items: object(
            {
              fileId: string,
              name: string,
              audience: {
                type: "string",
                enum: ["organisers", "participants", "parents", "public"],
              },
              role: {
                type: "string",
                enum: [
                  "original",
                  "poster",
                  "guide",
                  "workbook",
                  "showcase",
                  "asset",
                  "other",
                ],
              },
            },
            ["fileId", "name", "audience", "role"],
          ),
        },
      },
      ["courseSlug", "projectId", "files"],
    ),
  },
  {
    name: "get_programme_pages",
    description:
      "Discover the educator's real Commons projects; list pages for projectId, or read source/settings with projectId and pageId. Uses the current educator's identity. Existing linked workspace is used by default. Read before editing, retain all source files and branding.",
    parameters: object(
      { courseSlug: string, projectId: string, pageId: string },
      ["courseSlug"],
    ),
  },
  {
    name: "programme_page",
    description:
      "Propose creating, editing, previewing or publishing a fully custom CommonLab programme page on Commons infrastructure. create uses a blank template and creates/links a CommonLab project if needed. update/preview/publish require projectId/pageId from a real read. settings:{title,description,publicContext,chatEnabled,imageUrl,chatName,chatGreeting,chatAvatarUrl}. files:[{path,content}] merges complete text source files and preserves other assets. Native registrationSlug is always bound to this course. Preview before publishing and inspect the returned preview URL. Publish only when asked. Use @agent-commons/page openRegistration/openChat for host actions; custom page sandbox disallows direct fetch. Never put private registrations, family data or payment secrets in page source/chat context.",
    parameters: object(
      {
        courseSlug: string,
        operation: {
          type: "string",
          enum: ["create", "update", "preview", "publish"],
        },
        projectId: string,
        pageId: string,
        settings: {
          type: "object",
          properties: {
            title: string,
            description: string,
            publicContext: string,
            chatEnabled: boolean,
            imageUrl: string,
            chatName: string,
            chatGreeting: string,
            chatAvatarUrl: string,
          },
          additionalProperties: false,
        },
        files: {
          type: "array",
          maxItems: 30,
          items: object({ path: string, content: string }, ["path", "content"]),
        },
      },
      ["courseSlug", "operation"],
    ),
  },
];

export async function runProgrammeTool(
  ctx: CopilotToolContext,
  name: string,
  args: Record<string, unknown>,
) {
  if (name === "get_programme_capabilities") {
    if (!ctx.client || !ctx.agentId)
      return {
        platformReady: false,
        message: "Link Commons to use production tools",
      };
    const checks = await Promise.allSettled([
      ctx.client.oauth.listConnections({
        ownerId: ctx.user.identityUserId,
        ownerType: "user",
      }),
      ctx.client.mcp.listServers(ctx.agentId, "agent"),
    ]);
    return {
      platformReady: true,
      fileTools: [
        "generateImage",
        "generateMedia",
        "createDocumentFile",
        "createPresentationFile",
        "createPdfFile",
        "createSpreadsheetFile",
        "createTextFile",
        "runPythonAnalysis",
      ],
      connections:
        checks[0].status === "fulfilled"
          ? checks[0].value.connections.map((c: any) => ({
              provider: c.providerKey,
              name: c.displayName,
              active: c.isActive,
            }))
          : [],
      connectors:
        checks[1].status === "fulfilled"
          ? checks[1].value.servers.map((c: any) => ({
              name: c.name,
              id: c.serverId,
            }))
          : [],
      connectionLookup: checks[0].status,
      connectorLookup: checks[1].status,
      note: "Use only tools actually present in this run. Connections must be active and authorize the requested operation. No Drive connection means deliver Library files and request connection, not a fabricated Drive link.",
    };
  }
  if (name === "get_programme") {
    const input = z.object({ courseSlug: z.string().min(3) }).parse(args);
    return readProgramme(ctx.user, input.courseSlug);
  }
  if (name === "get_programme_bookings") {
    const input = z
      .object({
        courseSlug: z.string().min(3),
        cohortId: z.string().optional(),
        offset: z.number().int().min(0).optional(),
        limit: z.number().int().min(1).max(100).optional(),
        includeContacts: z.boolean().default(false),
        includeParticipants: z.boolean().default(false),
      })
      .strict()
      .parse(args);
    return readProgrammeBookings(ctx.user, input);
  }
  if (name === "get_programme_pages") {
    const input = z
      .object({
        courseSlug: z.string().min(3),
        projectId: z.string().uuid().optional(),
        pageId: z.string().uuid().optional(),
      })
      .strict()
      .parse(args);
    return readProgrammePages(
      ctx.user,
      input.courseSlug,
      input.projectId,
      input.pageId,
    );
  }
  let operation: ProgrammeOperation;
  if (name === "configure_programme")
    operation = {
      kind: "configure",
      input: configureProgrammeSchema.parse(args),
    };
  else if (name === "create_programme")
    operation = { kind: "create", input: createProgrammeSchema.parse(args) };
  else if (name === "send_programme_receipt")
    operation = { kind: "receipt", input: receiptRequestSchema.parse(args) };
  else if (name === "invite_programme_collaborator")
    operation = {
      kind: "collaborator",
      input: collaboratorRequestSchema.parse(args),
    };
  else if (name === "programme_files")
    operation = { kind: "files", input: programmeFilesSchema.parse(args) };
  else if (name === "programme_page")
    operation = { kind: "page", input: programmePageSchema.parse(args) };
  else throw new Error("Unknown programme tool");
  if (operation.kind !== "create")
    await managedProgramme(ctx.user, operation.input.courseSlug);
  const preview =
    operation.kind === "configure"
      ? JSON.stringify(operation.input.changes, null, 2)
      : operation.kind === "page"
        ? JSON.stringify(
            {
              ...operation.input,
              files: operation.input.files?.map((f) => ({
                path: f.path,
                characters: f.content.length,
              })),
            },
            null,
            2,
          )
        : JSON.stringify(operation.input, null, 2);
  const action = {
    id: randomUUID(),
    type: "programme_operation" as const,
    label: {
      configure: "Update programme",
      create: "Create programme draft",
      receipt: "Email payment receipt",
      collaborator: "Invite collaborator",
      page: "Update programme page",
      files: "Organise programme files",
    }[operation.kind],
    status: "proposed" as const,
    safety: "programme_write" as const,
    operation,
    preview,
    reason:
      "Review the dates, prices, public content and recipients before applying.",
  };
  ctx.recordAction(action);
  return {
    status: "proposed",
    actionId: action.id,
    preview,
    note: "Queued for educator approval. Nothing has changed yet. After approval, reread the programme before further configuration.",
  };
}
