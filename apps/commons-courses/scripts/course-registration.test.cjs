// Runs against an isolated, disposable database on a Mongo replica set.
// The provider is mocked. These tests never initialize or charge a real payment.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const mongoose = require("mongoose");
const crypto = require("node:crypto");
const app = path.resolve(__dirname, "..");
const dbName = "cl_registration_test_" + crypto.randomBytes(6).toString("hex");

const providerCalls = [];
const receiptEmails = [];
let rejectReceiptEmail = false;
const stubs = {
  "@/lib/db": { connectDB: async () => mongoose },
  "@/lib/app-url": { getAppBaseUrl: () => "https://commonlab.example.invalid" },
  "@/lib/email/resend": {
    sendPaymentReceiptEmail: async (value) => {
      if (rejectReceiptEmail) throw new Error("Simulated provider outage");
      receiptEmails.push(value);
      return "receipt-message-" + value.idempotencyKey;
    },
    sendEnrollmentEmail: async () => {},
    sendVerificationEmail: async () => {},
  },
  "@/lib/paystack": {
    initializePaystackTransaction: async (input) => {
      providerCalls.push(input);
      return {
        authorization_url: "https://checkout.paystack.com/verification",
        access_code: "mock",
        reference: input.reference,
      };
    },
    verifyPaystackTransaction: async (reference) => ({
      reference,
      status: "ongoing",
    }),
  },
};
const originalLoad = Module._load,
  originalResolve = Module._resolveFilename;
Module._load = function (spec, parent, main) {
  if (stubs[spec]) return stubs[spec];
  return originalLoad.call(this, spec, parent, main);
};
Module._resolveFilename = function (spec, parent, ...rest) {
  if (spec.startsWith("@/")) spec = path.join(app, spec.slice(2));
  return originalResolve.call(this, spec, parent, ...rest);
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
process.env.PAYSTACK_SECRET_KEY = "sk_test_registration_verification_only";
const {
  publicRegistration,
  quoteRegistration,
  startRegistration,
  completeRegistration,
  registrationReceipt,
} = require("../lib/course-registration.ts");
const Course = require("../models/Course.ts").default;
const Payment = require("../models/Payment.ts").default;
const Ledger = require("../models/PayoutLedger.ts").default;
const Enrollment = require("../models/Enrollment.ts").default;
const User = require("../models/User.ts").default;
const { fulfillCompletedPayment } = require("../lib/payment-fulfillment.ts");
const { publicShowcase } = require("../lib/course-showcase.ts");
let counter = 0;
async function course(overrides = {}) {
  counter++;
  return Course.create({
    title: "Registration verification",
    slug: "registration-test-" + counter,
    tagline: "Verification",
    description: "Test programme",
    longDescription: "Test programme",
    instructor: "Test organisers",
    duration: "Three mornings",
    price: 8000,
    currency: "KES",
    isFree: false,
    published: true,
    courseType: "live",
    maxEnrollments: 30,
    paymentProviders: ["paystack"],
    modules: [],
    lessonsCount: 0,
    modulesCount: 0,
    educator: { userId: new mongoose.Types.ObjectId(), platformFeePercent: 0 },
    registration: {
      enabled: true,
      status: "open",
      agreementText: "I agree to this staging verification.",
      fields: [
        {
          key: "age",
          label: "Age band",
          type: "select",
          required: true,
          options: ["7–9", "10–13"],
        },
      ],
      theme: {},
    },
    accessProgram: {
      discounts: [
        {
          id: "team-test",
          code: "TEAM10",
          active: true,
          amountType: "fixed",
          amount: 7990,
          maxRedemptions: 5,
          redeemedCount: 0,
        },
      ],
    },
    ...overrides,
  });
}
function input(code = "TEAM10") {
  return {
    idempotencyKey: crypto.randomUUID(),
    name: "Verification adult",
    email: "parent@example.invalid",
    phone: "+254700000000",
    participants: [{ age: "7–9" }],
    agreed: true,
    discountCode: code,
    ...(code ? { expectedAmountMinor: 1000 } : {}),
  };
}
const verified = (ref, extras = {}) => ({
  reference: ref,
  status: "success",
  amount: 1000,
  currency: "KES",
  domain: "test",
  id: crypto.randomUUID(),
  channel: "card",
  ...extras,
});
test("cohorts isolate fees, capacity, codes and receipt dates for a returning parent", async () => {
  const legacy = {
    id: "first-cohort",
    title: "First camp",
    status: "open",
    startDate: "2099-12-09T06:30:00.000Z",
    endDate: "2099-12-11T09:30:00.000Z",
    timezone: "Africa/Nairobi",
    when: "9–11 December",
    location: "First venue",
    price: 8000,
    currency: "KES",
    capacity: 1,
    summary: "First camp",
    terms: "First terms",
    accessProgram: {
      discounts: [
        {
          id: "old",
          code: "TEAM10",
          active: true,
          amountType: "fixed",
          amount: 7990,
          maxRedemptions: 5,
          redeemedCount: 0,
        },
      ],
    },
  };
  const next = {
    ...legacy,
    id: "second-cohort",
    title: "Second camp",
    when: "17–18 December",
    price: 6500,
    accessProgram: {},
  };
  const c = await course({
    cohorts: [legacy, next],
    activeCohortId: next.id,
    legacyCohortId: legacy.id,
  });
  const oldBody = input(),
    old = await startRegistration(c.slug, oldBody, legacy.id);
  assert.equal((await publicRegistration(c.slug)).amountMinor, 650000);
  assert.equal((await publicRegistration(c.slug)).available, 1);
  assert.equal((await publicRegistration(c.slug, legacy.id)).available, 0);
  await assert.rejects(
    quoteRegistration(c.slug, { quantity: 1, code: "TEAM10" }),
    /unavailable/,
  );
  await assert.rejects(startRegistration(c.slug, oldBody, next.id), /changed/);
  await assert.rejects(
    publicRegistration(c.slug, "missing-cohort"),
    /not found/,
  );
  const latest = await startRegistration(c.slug, input(""), next.id);
  assert.equal(latest.amountMinor, 650000);
  await assert.rejects(
    startRegistration(c.slug, input(""), next.id),
    /enough places/,
  );
  await completeRegistration(old.reference, verified(old.reference));
  await completeRegistration(
    latest.reference,
    verified(latest.reference, { amount: 650000 }),
  );
  const oldPayment = await Payment.findOne({
    providerReference: old.reference,
  });
  const newPayment = await Payment.findOne({
    providerReference: latest.reference,
  });
  assert.equal(oldPayment.metadata.receipt.snapshot.when, "9–11 December");
  assert.equal(newPayment.metadata.receipt.snapshot.when, "17–18 December");
  assert.equal(
    (await publicRegistration(c.slug, undefined, old.reference)).cohortId,
    legacy.id,
  );
  const enrollment = await Enrollment.findOne({ courseId: c._id });
  assert.equal(await Enrollment.countDocuments({ courseId: c._id }), 1);
  assert.deepEqual(
    [...enrollment.cohortIds].sort(),
    [legacy.id, next.id].sort(),
  );
});
test("cohort discount counters are independent and atomic", async () => {
  const c = await course({
    cohorts: [
      {
        id: "camp-cohort",
        title: "Camp",
        status: "open",
        startDate: "2099-12-17T06:30:00.000Z",
        endDate: "2099-12-18T09:30:00.000Z",
        timezone: "Africa/Nairobi",
        when: "17–18 December",
        location: "Nairobi",
        price: 6500,
        currency: "KES",
        capacity: 30,
        summary: "Camp",
        terms: "",
        accessProgram: {
          discounts: [
            {
              id: "family",
              code: "FAMILY15",
              active: true,
              amountType: "percent",
              amount: 15,
              maxRedemptions: 1,
              redeemedCount: 0,
            },
          ],
        },
      },
    ],
    activeCohortId: "camp-cohort",
  });
  const booking = await startRegistration(c.slug, {
    ...input(""),
    discountCode: "FAMILY15",
  });
  assert.equal(booking.amountMinor, 552500);
  await assert.rejects(
    startRegistration(c.slug, { ...input(""), discountCode: "FAMILY15" }),
    /in use/,
  );
  await completeRegistration(
    booking.reference,
    verified(booking.reference, { amount: 552500 }),
  );
  const saved = await Course.findById(c._id);
  assert.equal(saved.cohorts[0].accessProgram.discounts[0].redeemedCount, 1);
  assert.equal(saved.accessProgram.discounts[0].redeemedCount, 0);
  await assert.rejects(
    quoteRegistration(c.slug, { quantity: 1, code: "FAMILY15" }),
    /unavailable/,
  );
});
test("public showcases expose only approved team projects from their cohort", async () => {
  const showcase = {
    published: true,
    title: "Our games",
    summary: "Made at camp",
    items: [
      {
        id: "team-one",
        title: "Team game",
        team: "Team One",
        description: "A flying game",
        kind: "game",
        url: "https://arcade.example/games/one",
        privateContact: "must-not-appear@example.invalid",
      },
    ],
  };
  const shared = {
    startDate: "2099-12-09T06:30:00.000Z",
    endDate: "2099-12-11T09:30:00.000Z",
    timezone: "Africa/Nairobi",
    when: "First dates",
    location: "Nairobi",
    price: 8000,
    currency: "KES",
    capacity: 30,
    summary: "",
    terms: "",
  };
  const c = await course({
    cohorts: [
      {
        ...shared,
        id: "cohort-first",
        title: "First",
        status: "completed",
        showcase,
        accessProgram: { secret: "not-public" },
      },
      {
        ...shared,
        id: "cohort-next",
        title: "Next",
        status: "open",
        showcase: { ...showcase, published: false },
      },
    ],
    activeCohortId: "cohort-next",
  });
  const result = await publicShowcase(c.slug);
  assert.equal(result.cohortId, "cohort-first");
  assert.equal(result.cohorts.length, 1);
  assert(!JSON.stringify(result).includes("privateContact"));
  assert(!JSON.stringify(result).includes("accessProgram"));
  await assert.rejects(publicShowcase(c.slug, "cohort-next"), /not found/);
});
test("a fresh course can open cohort registration without an empty legacy cohort", async () => {
  const c = await course({ registration: undefined });
  stubs["@/lib/educator-auth"] = {
    requireEducatorCourse: async () => ({
      course: await Course.findById(c._id),
      session: { role: "admin" },
    }),
  };
  const {
    POST,
  } = require("../app/api/educator/courses/[slug]/cohorts/route.ts");
  const cohort = {
    id: "fresh-cohort",
    title: "Fresh dates",
    status: "open",
    startDate: "2099-12-17T06:30:00.000Z",
    endDate: "2099-12-18T09:30:00.000Z",
    timezone: "Africa/Nairobi",
    when: "Two mornings",
    location: "Nairobi",
    price: 6500,
    currency: "KES",
    capacity: 30,
    summary: "Make something",
    terms: "Our programme terms",
  };
  const request = (value) =>
    new Request("https://commonlab.example.invalid/api/cohorts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value),
    });
  const response = await POST(request({ action: "create", cohort }), {
    params: Promise.resolve({ slug: c.slug }),
  });
  assert.equal(response.status, 200, await response.text());
  const saved = await Course.findById(c._id);
  assert.equal(saved.cohorts.length, 1);
  assert.equal(saved.legacyCohortId, undefined);
  assert.equal((await publicRegistration(c.slug)).amountMinor, 650000);
  const otherCurrency = await POST(
    request({
      action: "create",
      cohort: { ...cohort, id: "usd-cohort", currency: "USD" },
    }),
    { params: Promise.resolve({ slug: c.slug }) },
  );
  assert.equal(otherCurrency.status, 400);
  assert.match((await otherCurrency.json()).error, /course currency/);
  delete stubs["@/lib/educator-auth"];
});
test.before(async () => {
  assert(
    process.env.MONGODB_TEST_URI,
    "Set MONGODB_TEST_URI to a Mongo replica set",
  );
  await mongoose.connect(process.env.MONGODB_TEST_URI, {
    dbName,
    serverSelectionTimeoutMS: 20000,
  });
  await Promise.all([
    Course.init(),
    Payment.init(),
    Enrollment.init(),
    User.init(),
    Ledger.init(),
  ]);
});
test.after(async () => {
  assert(
    mongoose.connection.name === dbName &&
      dbName.startsWith("cl_registration_test_"),
  );
  try {
    await mongoose.connection.dropDatabase();
  } finally {
    await mongoose.disconnect();
  }
});
test("the same Common Courses discount gives KSh10 for one child and KSh8010 for two", async () => {
  const c = await course();
  assert.equal(
    (await quoteRegistration(c.slug, { quantity: 1, code: "team10" }))
      .amountMinor,
    1000,
  );
  assert.equal(
    (await quoteRegistration(c.slug, { quantity: 2, code: "TEAM10" }))
      .amountMinor,
    801000,
  );
});
test("a retry returns the same existing Payment row and initializes Paystack only once", async () => {
  const c = await course(),
    body = input(),
    before = providerCalls.length;
  const a = await startRegistration(c.slug, body),
    b = await startRegistration(c.slug, body);
  assert.equal(a.reference, b.reference);
  assert.equal(providerCalls.length, before + 1);
  assert.equal(await Payment.countDocuments({ courseId: c._id }), 1);
  await assert.rejects(
    startRegistration(c.slug, { ...body, phone: "+254700000001" }),
    /changed/,
  );
});
test("concurrent checkouts cannot exceed the course capacity", async () => {
  const c = await course({ maxEnrollments: 2 });
  const result = await Promise.allSettled(
    [1, 2, 3].map(() => startRegistration(c.slug, input())),
  );
  assert.equal(result.filter((r) => r.status === "fulfilled").length, 2);
  assert.equal((await publicRegistration(c.slug)).available, 0);
});
test("concurrent checkouts share the existing code limit, including pending holds", async () => {
  const c = await course({
    accessProgram: {
      discounts: [
        {
          id: "one",
          code: "TEAM10",
          active: true,
          amountType: "fixed",
          amount: 7990,
          maxRedemptions: 1,
          redeemedCount: 0,
        },
      ],
    },
  });
  const result = await Promise.allSettled([
    startRegistration(c.slug, input()),
    startRegistration(c.slug, input()),
  ]);
  assert.equal(result.filter((r) => r.status === "fulfilled").length, 1);
});
test("callback and webhook retries produce one enrolment, one conversion and one ledger sale", async () => {
  const c = await course(),
    p = await startRegistration(c.slug, input());
  await Promise.all([
    completeRegistration(p.reference, verified(p.reference)),
    fulfillCompletedPayment({
      provider: "paystack",
      providerReference: p.reference,
      verified: verified(p.reference),
    }),
  ]);
  const stored = await Payment.findOne({ providerReference: p.reference });
  assert.equal(stored.status, "completed");
  assert.equal(stored.metadata.registration.status, "confirmed");
  assert.equal((await Enrollment.findOne({ courseId: c._id })).paidAmount, 10);
  assert.equal(
    (await Course.findById(c._id)).accessProgram.discounts[0].redeemedCount,
    1,
  );
  assert.equal(await Ledger.countDocuments({ courseId: c._id }), 1);
});
test("wrong paid amount goes to review and never grants a place", async () => {
  const c = await course(),
    p = await startRegistration(c.slug, input());
  await completeRegistration(
    p.reference,
    verified(p.reference, { amount: 500 }),
  );
  const stored = await Payment.findOne({ providerReference: p.reference });
  assert.equal(stored.metadata.registration.status, "review");
  assert.equal(stored.amount, 5);
  assert.equal(await Enrollment.countDocuments({ courseId: c._id }), 0);
  assert.equal((await publicRegistration(c.slug)).available, 30);
});
test("a test/live mismatch never records a completed live payment", async () => {
  const c = await course(),
    p = await startRegistration(c.slug, input());
  await completeRegistration(
    p.reference,
    verified(p.reference, { domain: "live" }),
  );
  const stored = await Payment.findOne({ providerReference: p.reference });
  assert.equal(stored.status, "failed");
  assert.equal(stored.metadata.registration.status, "review");
  assert.equal(await Enrollment.countDocuments({ courseId: c._id }), 0);
});
test("late payment after the last place was taken requires review", async () => {
  const c = await course({ maxEnrollments: 1 });
  const first = await startRegistration(c.slug, input());
  await Payment.updateOne(
    { providerReference: first.reference },
    {
      $set: {
        "metadata.registration.expiresAt": new Date(
          Date.now() - 1000,
        ).toISOString(),
      },
    },
  );
  const next = await startRegistration(c.slug, input());
  await completeRegistration(next.reference, verified(next.reference));
  await completeRegistration(first.reference, verified(first.reference));
  assert.equal(
    (await Payment.findOne({ providerReference: first.reference })).metadata
      .registration.status,
    "review",
  );
  assert.equal((await publicRegistration(c.slug)).available, 0);
});
test("an expired coupon hold cannot claim a second redemption after the code was used", async () => {
  const c = await course({
    accessProgram: {
      discounts: [
        {
          id: "one",
          code: "TEAM10",
          active: true,
          amountType: "fixed",
          amount: 7990,
          maxRedemptions: 1,
          redeemedCount: 0,
        },
      ],
    },
  });
  const first = await startRegistration(c.slug, input());
  await Payment.updateOne(
    { providerReference: first.reference },
    {
      $set: {
        "metadata.registration.expiresAt": new Date(
          Date.now() - 1000,
        ).toISOString(),
      },
    },
  );
  const next = await startRegistration(c.slug, input());
  await completeRegistration(next.reference, verified(next.reference));
  await completeRegistration(first.reference, verified(first.reference));
  assert.equal(
    (await Payment.findOne({ providerReference: first.reference })).metadata
      .registration.status,
    "review",
  );
  assert.equal(
    (await Course.findById(c._id)).accessProgram.discounts[0].redeemedCount,
    1,
  );
});
test("a complete discount uses the same payment and enrolment records without Paystack", async () => {
  const c = await course({
    accessProgram: {
      discounts: [
        {
          id: "free",
          code: "FREE",
          active: true,
          amountType: "percent",
          amount: 100,
          redeemedCount: 0,
        },
      ],
    },
  });
  const body = input("FREE");
  body.expectedAmountMinor = 0;
  const before = providerCalls.length,
    p = await startRegistration(c.slug, body);
  assert.equal(p.status, "confirmed");
  assert.equal(p.paymentStatus, "free");
  assert.equal(providerCalls.length, before);
  assert.equal(
    (await Enrollment.findOne({ courseId: c._id })).paymentStatus,
    "free",
  );
});
test("the opaque receipt contains no contact or participant details", async () => {
  const c = await course(),
    p = await startRegistration(c.slug, input());
  const receipt = registrationReceipt(
    await Payment.findOne({ providerReference: p.reference }),
  );
  const text = JSON.stringify(receipt);
  for (const value of [
    "parent@example.invalid",
    "+254700000000",
    "Verification adult",
    "7–9",
  ])
    assert(!text.includes(value));
  assert.equal(receipt.amountMinor, 1000);
});

test("a currency mismatch stays in review and the shared ledger records the actual currency", async () => {
  const c = await course(),
    p = await startRegistration(c.slug, input());
  await completeRegistration(
    p.reference,
    verified(p.reference, { amount: 500, currency: "USD" }),
  );
  const stored = await Payment.findOne({ providerReference: p.reference });
  assert.equal(stored.metadata.registration.status, "review");
  assert.equal(stored.amount, 5);
  assert.equal(stored.currency, "usd");
  assert.equal((await Ledger.findOne({ courseId: c._id })).currency, "usd");
  assert.equal(await Enrollment.countDocuments({ courseId: c._id }), 0);
});

test("verified payments produce one QR receipt email across duplicate callbacks", async () => {
  const c = await course({
      emailSettings: { receiptEnabled: true, receiptQrEnabled: true },
    }),
    before = receiptEmails.length;
  const p = await startRegistration(c.slug, input());
  await Promise.all([
    completeRegistration(p.reference, verified(p.reference)),
    completeRegistration(p.reference, verified(p.reference)),
  ]);
  const saved = await Payment.findOne({ providerReference: p.reference });
  assert.equal(receiptEmails.length, before + 1);
  assert.equal(saved.metadata.receipt.email.status, "sent");
  assert.match(saved.metadata.receipt.token, /^[a-f0-9]{48}$/);
  const sent = receiptEmails.at(-1);
  assert.equal(sent.to, "parent@example.invalid");
  assert.equal(sent.qr.subarray(1, 4).toString(), "PNG");
  assert(
    sent.verificationUrl.endsWith("/receipts/" + saved.metadata.receipt.token),
  );
});
test("receipt emails respect course settings and pending payments do not get a receipt", async () => {
  const c = await course({
      emailSettings: { receiptEnabled: false, receiptQrEnabled: false },
    }),
    before = receiptEmails.length;
  const p = await startRegistration(c.slug, input());
  assert.equal(
    (await Payment.findOne({ providerReference: p.reference })).metadata
      .receipt,
    undefined,
  );
  await completeRegistration(p.reference, verified(p.reference));
  const saved = await Payment.findOne({ providerReference: p.reference });
  assert.equal(receiptEmails.length, before);
  assert.equal(saved.metadata.receipt.qrEnabled, false);
});

test("email failure keeps payment confirmed and a retry reuses its delivery key", async () => {
  const c = await course({
      emailSettings: { receiptEnabled: true, receiptQrEnabled: true },
    }),
    p = await startRegistration(c.slug, input());
  rejectReceiptEmail = true;
  try {
    await completeRegistration(p.reference, verified(p.reference));
  } finally {
    rejectReceiptEmail = false;
  }
  const failed = await Payment.findOne({ providerReference: p.reference });
  assert.equal(failed.status, "completed");
  assert.equal(failed.metadata.registration.status, "confirmed");
  assert.equal(failed.metadata.receipt.email.status, "failed");
  const operation = failed.metadata.receipt.email.operation;
  await completeRegistration(p.reference, verified(p.reference));
  const sent = await Payment.findOne({ providerReference: p.reference });
  assert.equal(sent.metadata.receipt.email.status, "sent");
  assert.equal(sent.metadata.receipt.email.operation, operation);
  assert.equal(receiptEmails.at(-1).idempotencyKey, operation);
});

test("collaborator saves repair an invalid legacy disabled installment count", async () => {
  const created = await course();
  await Course.collection.updateOne(
    { _id: created._id },
    {
      $set: {
        installmentPlan: {
          enabled: false,
          installmentCount: 1,
          releaseAccess: "full_after_completion",
        },
      },
    },
  );
  const legacy = await Course.findById(created._id);
  legacy.collaborators.push({
    id: crypto.randomUUID(),
    email: "collaborator@example.invalid",
    role: "editor",
  });
  await legacy.save();
  const saved = await Course.findById(created._id);
  assert.equal(saved.collaborators.length, 1);
  assert.equal(saved.installmentPlan.enabled, false);
  assert.equal(saved.installmentPlan.installmentCount, 4);
  assert.equal(saved.installmentPlan.releaseAccess, "full_after_completion");
  assert.equal(saved.price, created.price);
  assert.equal(await Payment.countDocuments({ courseId: created._id }), 0);
});

test("enabled installment plans still reject a count below two", async () => {
  const created = await course();
  created.installmentPlan = { enabled: true, installmentCount: 1 };
  await assert.rejects(
    created.validate(),
    (error) =>
      error.errors?.["installmentPlan.installmentCount"]?.kind === "min",
  );
  created.installmentPlan = { enabled: false, installmentCount: 8 };
  await created.validate();
  assert.equal(created.installmentPlan.installmentCount, 8);
});
