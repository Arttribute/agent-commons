import Course from "@/models/Course";
import Enrollment from "@/models/Enrollment";
import Payment from "@/models/Payment";
import User from "@/models/User";
import { recordAccessProgramConversion } from "@/lib/course-access";
import { sendEnrollmentEmail } from "@/lib/email/resend";
import { getNextInstallmentSchedule } from "@/lib/installment-enforcement";
import { paystackMode, storedMerchant } from "@/lib/paystack-routing";
import { recordSaleLedger } from "@/lib/payout-ledger";

export type FulfillmentParams = {
  verified?: import("@/lib/paystack").PaystackVerifiedTransaction;
  provider: "stripe" | "paystack";
  providerReference: string;
  stripePaymentIntentId?: string;
  channel?: string;
  fallback?: {
    userId?: string;
    courseSlug?: string;
    amount?: number;
    metadata?: Record<string, unknown>;
  };
};

type ExistingEnrollment = {
  paymentId?: string;
  paidAmount?: number;
  currentInstallment?: number;
};

type EmailUser = {
  name?: string;
  email?: string;
};

function getMetadataString(metadata: unknown, key: string) {
  if (!metadata || typeof metadata !== "object") return undefined;
  const value = (metadata as Record<string, unknown>)[key];
  return typeof value === "string" ? value : undefined;
}

function getMetadataNumber(metadata: unknown, key: string) {
  if (!metadata || typeof metadata !== "object") return undefined;
  const value = (metadata as Record<string, unknown>)[key];
  return typeof value === "number" ? value : Number(value) || undefined;
}

export async function fulfillCompletedPayment(params: FulfillmentParams) {
  if (
    params.provider === "paystack" &&
    /^ac_evt_[a-f0-9]{48}$/.test(params.providerReference)
  ) {
    const { completeRegistration } = await import("@/lib/course-registration");
    return completeRegistration(params.providerReference, params.verified);
  }
  const paymentQuery =
    params.provider === "stripe"
      ? { stripeSessionId: params.providerReference }
      : { provider: "paystack", providerReference: params.providerReference };

  if (params.provider === "paystack") {
    const expected = await Payment.findOne(paymentQuery);
    const tx = params.verified;
    if (
      !expected ||
      (expected.status !== "completed" && !tx) ||
      (tx &&
        (tx.status !== "success" ||
          tx.reference !== expected.providerReference ||
          tx.amount !== Math.round(expected.amount * 100) ||
          tx.currency?.toUpperCase() !== expected.currency.toUpperCase() ||
          tx.domain !==
            paystackMode(storedMerchant(expected.paystackMerchant)) ||
          (expected.paystackMerchant &&
            (tx.subaccount?.subaccount_code || undefined) !==
              expected.paystackSubaccount))) ||
      !["completed", "pending"].includes(expected.status)
    ) {
      return {
        fulfilled: false,
        payment: null,
        course: null,
        reason: "payment_mismatch",
      };
    }
  }

  const updatedPayment = await Payment.findOneAndUpdate(
    {
      ...paymentQuery,
      status: params.provider === "paystack" ? "pending" : { $ne: "completed" },
    },
    {
      status: "completed",
      channel: params.channel || undefined,
      stripePaymentIntentId: params.stripePaymentIntentId,
    },
    { new: true },
  );
  if (updatedPayment?._id) {
    await recordSaleLedger(updatedPayment._id.toString());
  }

  const payment = updatedPayment || (await Payment.findOne(paymentQuery));
  if (params.provider === "paystack" && payment?.status !== "completed")
    return {
      fulfilled: false,
      payment: null,
      course: null,
      reason: "payment_inactive",
    };
  const metadata = payment?.metadata || params.fallback?.metadata;
  const courseSlug =
    getMetadataString(metadata, "courseSlug") || params.fallback?.courseSlug;
  const userId = payment?.userId?.toString() || params.fallback?.userId;
  const course = payment?.courseId
    ? await Course.findById(payment.courseId)
    : await Course.findOne({ slug: courseSlug });

  if (!payment || !course || !userId) {
    return {
      fulfilled: false,
      payment,
      course,
      reason: "missing_payment_context",
    };
  }

  const paymentPlan = payment.paymentPlan || "one_time";
  const requestedAccessLevel =
    getMetadataString(metadata, "accessLevel") ||
    (paymentPlan === "installment" ? "partial" : "full");
  const paidAmount = payment.amount || params.fallback?.amount || course.price;
  const existingEnrollment = await Enrollment.findOne({
    userId,
    courseId: course._id,
  }).lean<ExistingEnrollment | null>();
  if (
    params.provider === "paystack" &&
    !updatedPayment &&
    existingEnrollment &&
    (existingEnrollment.paymentId === params.providerReference ||
      (paymentPlan === "installment" &&
        (existingEnrollment.currentInstallment || 0) >=
          (payment.installmentNumber || 1)))
  ) {
    return { fulfilled: true, payment, course };
  }
  const nextPaidAmount =
    paymentPlan === "installment"
      ? ((existingEnrollment as ExistingEnrollment | null)?.paidAmount || 0) +
        paidAmount
      : paidAmount;
  const installmentNumber =
    payment.installmentNumber ||
    getMetadataNumber(metadata, "installmentNumber") ||
    (paymentPlan === "installment"
      ? ((existingEnrollment as ExistingEnrollment | null)
          ?.currentInstallment || 0) + 1
      : 0);
  const paymentStatus =
    paymentPlan === "installment" && nextPaidAmount < course.price
      ? "partial"
      : "paid";
  const nextInstallmentSchedule =
    paymentStatus === "partial"
      ? getNextInstallmentSchedule({
          course,
          currentInstallment: installmentNumber,
          completedAt: payment.updatedAt || new Date(),
        })
      : null;

  await Enrollment.findOneAndUpdate(
    { userId, courseId: course._id },
    {
      $set: {
        userId,
        courseId: course._id,
        status: "active",
        accessLevel: paymentStatus === "paid" ? "full" : requestedAccessLevel,
        paymentStatus,
        paymentId: params.providerReference,
        accessSource: payment.accessCodeType || "payment",
        accessCode: payment.accessCode,
        affiliateCode: payment.affiliateCode,
        paidAmount: nextPaidAmount,
        totalAmountDue: course.price,
        currentInstallment: installmentNumber,
        ...(nextInstallmentSchedule || {}),
      },
      ...(paymentStatus === "paid"
        ? { $unset: { nextPaymentDueAt: "", paymentGraceEndsAt: "" } }
        : {}),
    },
    { upsert: true },
  );

  if (!existingEnrollment) {
    const user = (await User.findById(userId)
      .select("name email")
      .lean()) as EmailUser | null;
    await sendEnrollmentEmail(
      { name: user?.name, email: user?.email },
      {
        id: String(course._id),
        title: course.title,
        slug: course.slug,
        instructor: course.instructor,
        duration: course.duration,
        settings: course.emailSettings,
      },
    );
  }

  if (updatedPayment) {
    await recordAccessProgramConversion({
      courseId: course._id.toString(),
      accessCode: payment.accessCode,
      accessCodeType: payment.accessCodeType,
      affiliateCode: payment.affiliateCode,
    });
  }

  const { afterPaymentReceipt } = await import("@/lib/payment-receipts");
  await afterPaymentReceipt(payment, course);
  return { fulfilled: true, payment, course };
}
