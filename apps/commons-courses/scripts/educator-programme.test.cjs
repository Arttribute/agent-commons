// Real transactions in an isolated database. No real email, agent run or payment.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  Module = require("node:module");
const ts = require("typescript"),
  mongoose = require("mongoose"),
  crypto = require("node:crypto");
const app = path.resolve(__dirname, "..");
const dbName = "cl_educator_ops_test_" + crypto.randomBytes(6).toString("hex");
const emails = [],
  receipts = [],
  pageRequests = [];
let authUser,
  denyPages = false;
const projectId = crypto.randomUUID(),
  pageId = crypto.randomUUID();
const stubs = {
  "@/lib/auth": {
    auth: async () => ({ user: { ...authUser, id: String(authUser._id) } }),
  },
  "@/lib/db": { connectDB: async () => mongoose },
  "@/lib/search-indexers": { indexCourseForSearch: async () => {} },
  "@/lib/app-url": { getAppBaseUrl: () => "https://commonlab.example.invalid" },
  "@/lib/email/resend": {
    sendCourseCollaboratorInvite: async (input) => emails.push(input),
  },
  "@/lib/payment-receipts": {
    sendPaymentReceipt: async (id, options) => {
      await new Promise((r) => setTimeout(r, 20));
      receipts.push({ id, options });
      return { status: "sent" };
    },
  },
  "@/lib/platform-service-token": {
    platformServiceToken: async () => "scoped-service-token",
  },
  "@/lib/agent-commons": {
    getAgentCommonsClient: (token) => ({
      request: async (method, url, body) => {
        assert.equal(token, "owner-personal-token");
        const principal = "test-owner";
        pageRequests.push({ method, url, body, principal });
        if (denyPages) throw new Error("Project not found");
        if (url === "/v1/projects") return { data: { projectId } };
        if (url === `/v1/projects/${projectId}`)
          return {
            data: { projectId, libraryItemIds: body?.libraryItemIds || [] },
          };
        if (url.endsWith("/preview"))
          return {
            data: { publicUrl: "https://preview.example.invalid/demo" },
          };
        return {
          data: {
            pageId,
            surface: "commonlab",
            source: {
              files: [
                {
                  path: "app.jsx",
                  content:
                    "Private source should not be stored in approval results",
                },
              ],
            },
          },
        };
      },
    }),
  },
};
const originalLoad = Module._load,
  originalResolve = Module._resolveFilename;
Module._load = function (spec, parent, main) {
  return stubs[spec] || originalLoad.call(this, spec, parent, main);
};
Module._resolveFilename = function (spec, parent, ...rest) {
  return originalResolve.call(
    this,
    spec.startsWith("@/") ? path.join(app, spec.slice(2)) : spec,
    parent,
    ...rest,
  );
};
require.extensions[".ts"] = (mod, file) =>
  mod._compile(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    file,
  );
const operations = require("../lib/educator-programme-operations.ts");
const { runProgrammeTool } = require("../lib/educator-programme-tools.ts");
const {
  configureProgrammeSchema,
} = require("../lib/educator-programme-schema.ts");
const Course = require("../models/Course.ts").default,
  User = require("../models/User.ts").default;
const Payment = require("../models/Payment.ts").default;
const Preference = require("../models/EducatorCopilotPreference.ts").default;
const Session = require("../models/EducatorCopilotSession.ts").default;
// Exercise the approval route with its real claim and native authorization.
stubs["@/lib/educator-copilot-tools"] = {
  applyEducatorCopilotAction: async ({ user, action }) => {
    try {
      const result = await operations.applyProgrammeOperation(
        user,
        action.operation,
        action.id,
      );
      return { ...action, status: "applied", result: result.message };
    } catch (e) {
      return { ...action, status: "failed", result: e.message };
    }
  },
};
const {
  POST: decide,
} = require("../app/api/educator/copilot/actions/route.ts");
const {
  POST: saveCohort,
} = require("../app/api/educator/courses/[slug]/cohorts/route.ts");
const { NextRequest } = require("next/server");
let owner,
  outsider,
  editor,
  sequence = 0;
const user = (doc) => ({
  id: String(doc._id),
  email: doc.email,
  role: doc.role,
  identityUserId: doc.identityUserId,
  accessToken: "owner-personal-token",
});
const cohort = (id = "dec-first", price = 8000) => ({
  id,
  title: id,
  status: "open",
  startDate: "2027-12-09T06:30:00.000Z",
  endDate: "2027-12-11T09:30:00.000Z",
  timezone: "Africa/Nairobi",
  when: "9 to 11 December, 9:30 am to 12:30 pm",
  location: "Test venue",
  price,
  currency: "KES",
  capacity: 30,
  summary: "Make games and stories",
  terms: "Booking terms",
});
async function course(extra = {}) {
  return Course.create({
    title: "Test programme",
    slug: "programme-test-" + ++sequence,
    tagline: "Make and play",
    description: "Make games and stories",
    longDescription: "Make games and stories",
    instructor: "Test educator",
    duration: "Two days",
    price: 8000,
    currency: "KES",
    published: true,
    educator: { userId: owner._id },
    modules: [],
    registration: {
      enabled: true,
      status: "open",
      agreementText: "I agree to the booking terms.",
    },
    cohorts: [cohort()],
    activeCohortId: "dec-first",
    ...extra,
  });
}
async function configure(c, changes, actor = user(owner)) {
  const current = await operations.readProgramme(actor, c.slug);
  return operations.applyProgrammeOperation(
    actor,
    {
      kind: "configure",
      input: {
        courseSlug: c.slug,
        expectedUpdatedAt: current.expectedUpdatedAt,
        changes,
      },
    },
    crypto.randomUUID(),
  );
}
test.before(async () => {
  assert.ok(
    process.env.MONGODB_TEST_URI,
    "Set MONGODB_TEST_URI to a replica set",
  );
  await mongoose.connect(process.env.MONGODB_TEST_URI, { dbName });
  owner = await User.create({
    name: "Owner",
    email: "owner@example.invalid",
    role: "educator",
    identityUserId: "test-owner",
  });
  outsider = await User.create({
    name: "Other",
    email: "other@example.invalid",
    role: "educator",
  });
  editor = await User.create({
    name: "Editor",
    email: "editor@example.invalid",
    role: "educator",
  });
  authUser = owner;
  await Preference.create({
    userId: owner._id,
    agentId: crypto.randomUUID(),
    agentOwnerId: owner.identityUserId,
  });
  await Promise.all([Course.init(), Payment.init()]);
});
test.after(async () => {
  assert.match(mongoose.connection.name, /^cl_educator_ops_test_[a-f0-9]+$/);
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});
test("manual and auto modes both prepare programme proposals without writing", async () => {
  const c = await course();
  const current = await operations.readProgramme(user(owner), c.slug);
  for (const actionMode of ["manual", "auto"]) {
    const actions = [];
    const result = await runProgrammeTool(
      { user: user(owner), actionMode, recordAction: (a) => actions.push(a) },
      "configure_programme",
      {
        courseSlug: c.slug,
        expectedUpdatedAt: current.expectedUpdatedAt,
        changes: [
          {
            operation: "cohort",
            action: "create",
            cohort: cohort("dec-next", 6500),
          },
        ],
      },
    );
    assert.equal(result.status, "proposed");
    assert.equal(actions.length, 1);
    assert.equal((await Course.findById(c._id)).cohorts.length, 1);
  }
});
test("batch creates and features a new cohort, preserves historic payments and offers", async () => {
  const first = cohort();
  first.accessProgram = {
    discounts: [
      {
        id: "old-code",
        code: "OLD25",
        amountType: "percent",
        amount: 25,
        redeemedCount: 3,
      },
    ],
  };
  const c = await course({ cohorts: [first] });
  const payment = await Payment.create({
    userId: owner._id,
    courseId: c._id,
    providerReference: crypto.randomUUID(),
    amount: 18000,
    currency: "KES",
    status: "completed",
    metadata: {
      registration: {
        cohortId: first.id,
        quantity: 3,
        programme: { when: "Original dates" },
      },
      receipt: {
        token: "original-token",
        snapshot: { when: "Original dates", quantity: 3 },
      },
    },
  });
  await configure(c, [
    { operation: "cohort", action: "create", cohort: cohort("dec-next", 6500) },
    { operation: "feature_cohort", cohortId: "dec-next" },
    {
      operation: "discount",
      cohortId: "dec-next",
      code: "TEST10",
      label: "Team test",
      amountType: "fixed",
      amount: 6490,
      maxRedemptions: 3,
    },
    {
      operation: "receipts",
      enabled: true,
      qrEnabled: true,
      note: "Thank you",
    },
    { operation: "payments", providers: ["paystack"] },
  ]);
  const updated = await Course.findById(c._id);
  assert.equal(updated.price, 6500);
  assert.equal(updated.activeCohortId, "dec-next");
  assert.equal(updated.cohorts[0].accessProgram.discounts[0].redeemedCount, 3);
  assert.equal(updated.cohorts[1].accessProgram.discounts[0].amount, 6490);
  assert.equal(updated.emailSettings.receiptEnabled, true);
  assert.deepEqual(
    (await Payment.findById(payment._id)).toObject(),
    payment.toObject(),
  );
});
test("offer edits preserve usage, require an explicit cohort and reject impossible discounts", async () => {
  const c = await course();
  await configure(c, [
    {
      operation: "discount",
      cohortId: "dec-first",
      code: "FAMILY",
      label: "Family",
      amountType: "percent",
      amount: 15,
      maxRedemptions: 2,
    },
  ]);
  await Course.updateOne(
    { _id: c._id },
    { $set: { "cohorts.0.accessProgram.discounts.0.redeemedCount": 2 } },
  );
  await configure(c, [
    {
      operation: "discount",
      cohortId: "dec-first",
      code: "FAMILY",
      label: "Family",
      amountType: "percent",
      amount: 25,
      maxRedemptions: 3,
    },
  ]);
  assert.equal(
    (await Course.findById(c._id)).cohorts[0].accessProgram.discounts[0]
      .redeemedCount,
    2,
  );
  await assert.rejects(
    configure(c, [
      {
        operation: "discount",
        code: "NOPE",
        label: "No",
        amountType: "percent",
        amount: 15,
      },
    ]),
    /explicit cohort/,
  );
  await assert.rejects(
    configure(c, [
      {
        operation: "discount",
        cohortId: "dec-first",
        code: "NOPE",
        label: "No",
        amountType: "percent",
        amount: 101,
      },
    ]),
    /100/,
  );
});
test("the cohort editor can save a discount when the showcase is null", async () => {
  const next = { ...cohort("dec-next", 6500), showcase: null };
  const c = await course({ cohorts: [cohort(), next] });
  const response = await saveCohort(
    new NextRequest(
      `https://commonlab.example.invalid/api/educator/courses/${c.slug}/cohorts`,
      {
        method: "POST",
        body: JSON.stringify({
          action: "update",
          cohort: next,
          showcase: next.showcase,
          accessProgram: {
            discounts: [{ code: "CAMP23", amountType: "percent", amount: 23 }],
          },
        }),
      },
    ),
    { params: Promise.resolve({ slug: c.slug }) },
  );
  assert.deepEqual(await response.json(), { success: true });
  assert.equal(response.status, 200);

  const { quoteRegistration } = require("../lib/course-registration.ts");
  const discount = { quantity: 1, code: "CAMP23" };
  const quote = await quoteRegistration(c.slug, discount, next.id);
  assert.equal(quote.amountMinor, 500500);
  assert.equal(quote.discountCode, "CAMP23");
  await assert.rejects(
    quoteRegistration(c.slug, discount, "dec-first"),
    /unavailable/,
  );
});
test("changed programme and invalid batches cannot overwrite newer work", async () => {
  const c = await course();
  const old = await operations.readProgramme(user(owner), c.slug);
  await configure(c, [
    { operation: "details", patch: { tagline: "Newer work" } },
  ]);
  await assert.rejects(
    operations.applyProgrammeOperation(
      user(owner),
      {
        kind: "configure",
        input: {
          courseSlug: c.slug,
          expectedUpdatedAt: old.expectedUpdatedAt,
          changes: [{ operation: "publish", published: false }],
        },
      },
      crypto.randomUUID(),
    ),
    /changed since/,
  );
  await assert.rejects(
    configure(c, [
      { operation: "details", patch: { tagline: "Must roll back" } },
      { operation: "feature_cohort", cohortId: "does-not-exist" },
    ]),
    /not found/,
  );
  assert.equal((await Course.findById(c._id)).tagline, "Newer work");
});
test("foreign courses, learner roles and unknown payload fields are rejected", async () => {
  const c = await course();
  await assert.rejects(
    operations.readProgramme(user(outsider), c.slug),
    /not managed/,
  );
  await assert.rejects(
    operations.readProgramme({ ...user(owner), role: "learner" }, c.slug),
    /Educator access/,
  );
  assert.equal(
    configureProgrammeSchema.safeParse({
      courseSlug: c.slug,
      expectedUpdatedAt: new Date().toISOString(),
      changes: [
        { operation: "details", patch: { educator: { userId: outsider._id } } },
      ],
    }).success,
    false,
  );
  await assert.rejects(
    configure(c, [
      {
        operation: "cohort",
        action: "update",
        cohort: { ...cohort(), currency: "USD" },
      },
    ]),
    /course currency/,
  );
});
test("booking desk isolates cohorts, totals all rows, paginates and strips secrets", async () => {
  const c = await course({
    cohorts: [cohort(), cohort("dec-next", 6500)],
    activeCohortId: "dec-next",
  });
  for (const id of ["dec-first", "dec-next", "dec-next"])
    await Payment.create({
      userId: owner._id,
      courseId: c._id,
      providerReference: crypto.randomUUID(),
      amount: 6500,
      currency: "KES",
      status: "completed",
      providerAccessCode: "secret-access",
      metadata: {
        registration: {
          cohortId: id,
          quantity: 1,
          contact: { email: "private@example.invalid" },
          participants: [{ name: "Private child" }],
        },
        receipt: { token: "private-token-" + crypto.randomUUID() },
      },
    });
  const result = await operations.readProgrammeBookings(user(owner), {
    courseSlug: c.slug,
    limit: 1,
  });
  assert.equal(result.total, 2);
  assert.equal(result.nextOffset, 1);
  assert.equal(result.summary[0].amount, 13000);
  for (const secret of [
    "private@example",
    "Private child",
    "private-token",
    "secret-access",
  ])
    assert.ok(!JSON.stringify(result).includes(secret));
  const privateResult = await operations.readProgrammeBookings(user(owner), {
    courseSlug: c.slug,
    includeContacts: true,
    includeParticipants: true,
  });
  assert.equal(privateResult.bookings[0].participants[0].name, "Private child");
  assert.equal(
    privateResult.bookings[0].contact.email,
    "private@example.invalid",
  );
  await assert.rejects(
    operations.readProgrammeBookings(user(owner), {
      courseSlug: c.slug,
      cohortId: "unknown",
    }),
    /not found/,
  );
});
test("showcases belong to a cohort and source links must be HTTPS", async () => {
  const c = await course();
  const showcase = {
    published: true,
    title: "What we made",
    summary: "Team games",
    items: [
      {
        id: "team-one",
        title: "Game one",
        team: "Team one",
        description: "Tap to fly",
        kind: "game",
        url: "https://arcade.example.invalid/game",
      },
    ],
  };
  await configure(c, [
    { operation: "showcase", cohortId: "dec-first", showcase },
  ]);
  assert.equal(
    (await Course.findById(c._id)).cohorts[0].showcase.items[0].team,
    "Team one",
  );
  await assert.rejects(
    configure(c, [
      {
        operation: "showcase",
        cohortId: "dec-first",
        showcase: {
          ...showcase,
          items: [{ ...showcase.items[0], url: "javascript:alert(1)" }],
        },
      },
    ]),
    /HTTPS/,
  );
});
test("receipt requests cannot send pending or another programme's payments", async () => {
  const c = await course(),
    foreign = await course();
  const before = receipts.length;
  const payment = await Payment.create({
    userId: owner._id,
    courseId: foreign._id,
    providerReference: crypto.randomUUID(),
    amount: 8000,
    status: "completed",
  });
  await assert.rejects(
    operations.applyProgrammeOperation(
      user(owner),
      {
        kind: "receipt",
        input: { courseSlug: c.slug, paymentId: String(payment._id) },
      },
      crypto.randomUUID(),
    ),
    /completed payment/,
  );
  await Payment.updateOne(
    { _id: payment._id },
    { $set: { courseId: c._id, status: "pending" } },
  );
  await assert.rejects(
    operations.applyProgrammeOperation(
      user(owner),
      {
        kind: "receipt",
        input: { courseSlug: c.slug, paymentId: String(payment._id) },
      },
      crypto.randomUUID(),
    ),
    /completed payment/,
  );
  assert.equal(receipts.length, before);
});
test("editor cannot grant collaborator access; owner invitation is concrete", async () => {
  const c = await course({
    collaborators: [
      {
        id: crypto.randomUUID(),
        email: editor.email,
        userId: editor._id,
        role: "editor",
      },
    ],
  });
  const operation = {
    kind: "collaborator",
    input: {
      courseSlug: c.slug,
      email: "invite@example.invalid",
      role: "editor",
    },
  };
  await assert.rejects(
    operations.applyProgrammeOperation(
      user(editor),
      operation,
      crypto.randomUUID(),
    ),
    /owner or co-owner/,
  );
  await operations.applyProgrammeOperation(
    user(owner),
    operation,
    crypto.randomUUID(),
  );
  assert.equal(emails.at(-1).recipient.email, "invite@example.invalid");
});
test("page creation binds real project/page IDs and native registration, compact preview results", async () => {
  const c = await course();
  const result = await operations.applyProgrammeOperation(
    user(owner),
    {
      kind: "page",
      input: {
        courseSlug: c.slug,
        operation: "create",
        settings: { title: "Camp page" },
      },
    },
    crypto.randomUUID(),
  );
  assert.equal(result.projectId, projectId);
  assert.equal(result.pageId, pageId);
  const created = pageRequests.findLast(
    (r) => r.method === "POST" && r.url.endsWith("/pages"),
  );
  assert.equal(created.body.registrationSlug, c.slug);
  assert.ok(created.body.agentId);
  assert.ok(pageRequests.every((r) => r.principal === owner.identityUserId));
  const preview = await operations.applyProgrammeOperation(
    user(owner),
    {
      kind: "page",
      input: { courseSlug: c.slug, operation: "preview", projectId, pageId },
    },
    crypto.randomUUID(),
  );
  assert.equal(preview.links.preview, "https://preview.example.invalid/demo");
  assert.ok(!JSON.stringify(preview).includes("Private source"));
  denyPages = true;
  await assert.rejects(
    operations.applyProgrammeOperation(
      user(owner),
      {
        kind: "page",
        input: { courseSlug: c.slug, operation: "publish", projectId, pageId },
      },
      crypto.randomUUID(),
    ),
    /not found/,
  );
  denyPages = false;
});
test("approval route requires a decision and only one concurrent approval can send", async () => {
  authUser = owner;
  const c = await course();
  const payment = await Payment.create({
    userId: owner._id,
    courseId: c._id,
    providerReference: crypto.randomUUID(),
    amount: 8000,
    status: "completed",
  });
  const action = {
    id: crypto.randomUUID(),
    type: "programme_operation",
    label: "Send receipt",
    status: "proposed",
    safety: "programme_write",
    operation: {
      kind: "receipt",
      input: { courseSlug: c.slug, paymentId: String(payment._id) },
    },
  };
  const session = await Session.create({
    userId: owner._id,
    messages: [
      {
        id: "test-message",
        role: "assistant",
        content: "Review receipt",
        actions: [action],
      },
    ],
  });
  const request = (decision) =>
    new NextRequest(
      "https://commonlab.example.invalid/api/educator/copilot/actions",
      {
        method: "POST",
        body: JSON.stringify({
          sessionId: String(session._id),
          actionId: action.id,
          decision,
        }),
      },
    );
  assert.equal((await decide(request())).status, 400);
  const before = receipts.length;
  const responses = await Promise.all([
    decide(request("approve")),
    decide(request("approve")),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  assert.equal(receipts.length, before + 1);
  assert.equal(
    (await Session.findById(session._id)).messages[0].actions[0].status,
    "applied",
  );
});

test("new programme is an owned unpublished draft with a usable native payment provider", async () => {
  const slug = "new-programme-" + ++sequence;
  await operations.applyProgrammeOperation(
    user(owner),
    {
      kind: "create",
      input: {
        title: "New camp",
        slug,
        tagline: "Build together",
        description: "Make a playable game",
        duration: "Two mornings",
        currency: "KES",
      },
    },
    crypto.randomUUID(),
  );
  const created = await Course.findOne({ slug });
  assert.equal(String(created.educator.userId), String(owner._id));
  assert.equal(created.published, false);
  assert.equal(created.longDescription, "Make a playable game");
  assert.ok(created.paymentProviders.includes("paystack"));
});

test("a chat append cannot restore a stale proposed action after approval", async () => {
  const {
    appendEducatorCopilotMessage,
  } = require("../lib/educator-copilot-session-store.ts");
  const session = await Session.create({
    userId: owner._id,
    messages: [
      {
        id: "earlier",
        role: "assistant",
        content: "Review",
        actions: [{ id: "action-1", status: "applied" }],
      },
    ],
  });
  const updated = await appendEducatorCopilotMessage(
    String(session._id),
    String(owner._id),
    {
      id: "later",
      role: "assistant",
      content: "Another reply",
      createdAt: new Date(),
    },
  );
  assert.equal(updated.messages[0].actions[0].status, "applied");
  assert.equal(updated.messages.length, 2);
  await assert.rejects(
    appendEducatorCopilotMessage(String(session._id), String(outsider._id), {
      id: "wrong",
      role: "assistant",
      content: "No",
      createdAt: new Date(),
    }),
    /no longer available/,
  );
});

test("copilot cohort discounts feed the existing checkout quote in minor currency units", async () => {
  const {
    quoteRegistration,
    publicRegistration,
  } = require("../lib/course-registration.ts");
  const c = await course();
  await configure(c, [
    {
      operation: "discount",
      cohortId: "dec-first",
      code: "RIYAZ25",
      label: "Three places",
      amountType: "percent",
      amount: 25,
      maxRedemptions: 3,
    },
  ]);
  const quote = await quoteRegistration(
    c.slug,
    { quantity: 3, code: "RIYAZ25" },
    "dec-first",
  );
  assert.equal(quote.amountMinor, 1800000);
  const registration = await publicRegistration(c.slug, "dec-first");
  assert.equal(registration.cohortId, "dec-first");
  assert.equal(registration.amountMinor, 800000);
});

test("programme files retain existing ownership checks and survive future programme reads", async () => {
  const c = await course();
  const fileId = crypto.randomUUID();
  await operations.applyProgrammeOperation(
    user(owner),
    {
      kind: "files",
      input: {
        courseSlug: c.slug,
        projectId,
        cohortId: "dec-first",
        files: [
          {
            fileId,
            name: "Original concept.docx",
            audience: "organisers",
            role: "original",
          },
        ],
      },
    },
    crypto.randomUUID(),
  );
  const current = await operations.readProgramme(user(owner), c.slug);
  assert.equal(current.workspace.resources[0].fileId, fileId);
  assert.equal(current.workspace.resources[0].cohortId, "dec-first");
  await assert.rejects(
    operations.applyProgrammeOperation(
      { ...user(owner), accessToken: undefined },
      {
        kind: "files",
        input: {
          courseSlug: c.slug,
          projectId,
          files: [
            { fileId, name: "No token", audience: "parents", role: "guide" },
          ],
        },
      },
      crypto.randomUUID(),
    ),
    /Sign in with Commons/,
  );
});

test("public course list and detail cannot expose educator workspace or cohort offers", async () => {
  const c = await course({
    programmeWorkspace: {
      driveFolderUrl: "https://drive.google.com/internal",
      resources: [{ name: "Private organiser file" }],
    },
    cohorts: [
      {
        ...cohort(),
        accessProgram: { discounts: [{ code: "PRIVATE_FAMILY25" }] },
        showcase: { published: false, title: "Private draft" },
      },
    ],
  });
  const detail = require("../app/api/courses/[slug]/route.ts").GET;
  const list = require("../app/api/courses/route.ts").GET;
  const response = await detail(
    new NextRequest("https://commonlab.example.invalid/api/courses/" + c.slug),
    { params: Promise.resolve({ slug: c.slug }) },
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.price, 8000);
  assert.equal("programmeWorkspace" in body, false);
  assert.equal("cohorts" in body, false);
  const catalogue = await list(),
    items = await catalogue.json();
  assert.equal(catalogue.status, 200);
  assert.ok(items.some((item) => item.slug === c.slug));
  for (const data of [body, items])
    for (const secret of [
      "PRIVATE_FAMILY25",
      "Private organiser file",
      "https://drive.google.com/internal",
      "Private draft",
    ])
      assert.ok(!JSON.stringify(data).includes(secret));
  assert.equal(
    (await operations.readProgramme(user(owner), c.slug)).workspace.resources[0]
      .name,
    "Private organiser file",
  );
});
