import mongoose, { Schema, Document } from "mongoose";

export interface IPayment extends Document {
  userId: mongoose.Types.ObjectId;
  courseId: mongoose.Types.ObjectId;
  provider: "stripe" | "paystack";
  paystackMerchant?: "legacy" | "vokali";
  paystackSubaccount?: string;
  channel?: "card" | "mobile_money" | "bank_transfer" | "unknown";
  paymentPlan: "one_time" | "installment";
  installmentNumber?: number;
  stripeSessionId?: string;
  stripePaymentIntentId?: string;
  providerReference: string;
  providerAccessCode?: string;
  checkoutUrl?: string;
  originalAmount?: number;
  discountAmount?: number;
  accessCode?: string;
  accessCodeType?: "discount" | "early_payment" | "scholarship" | "pass";
  affiliateCode?: string;
  affiliateCommissionAmount?: number;
  amount: number;
  currency: string;
  status: "pending" | "completed" | "failed" | "refunded";
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const PaymentSchema = new Schema<IPayment>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    courseId: { type: Schema.Types.ObjectId, ref: "Course", required: true },
    provider: {
      type: String,
      enum: ["stripe", "paystack"],
      default: "stripe",
      required: true,
    },
    paystackMerchant: {
      type: String,
      enum: ["legacy", "vokali"],
      immutable: true,
    },
    paystackSubaccount: { type: String, immutable: true },
    channel: {
      type: String,
      enum: ["card", "mobile_money", "bank_transfer", "unknown"],
      default: "unknown",
    },
    paymentPlan: {
      type: String,
      enum: ["one_time", "installment"],
      default: "one_time",
    },
    installmentNumber: Number,
    stripeSessionId: String,
    stripePaymentIntentId: String,
    providerReference: { type: String, required: true, unique: true },
    providerAccessCode: String,
    checkoutUrl: String,
    originalAmount: Number,
    discountAmount: { type: Number, default: 0 },
    accessCode: String,
    accessCodeType: {
      type: String,
      enum: ["discount", "early_payment", "scholarship", "pass"],
    },
    affiliateCode: String,
    affiliateCommissionAmount: Number,
    amount: { type: Number, required: true },
    currency: { type: String, default: "usd" },
    status: {
      type: String,
      enum: ["pending", "completed", "failed", "refunded"],
      default: "pending",
    },
    metadata: Schema.Types.Mixed,
  },
  { timestamps: true },
);

PaymentSchema.index(
  { stripeSessionId: 1 },
  {
    unique: true,
    partialFilterExpression: { stripeSessionId: { $type: "string" } },
  },
);

// Only programme checkouts awaiting provider verification have this field.
PaymentSchema.index(
  { "metadata.registration.nextVerificationAt": 1 },
  { sparse: true },
);

// The existing payment row is also the programme reservation and receipt.
PaymentSchema.index(
  { courseId: 1, "metadata.registration.idempotencyKey": 1 },
  {
    unique: true,
    partialFilterExpression: {
      "metadata.registration.idempotencyKey": { $type: "string" },
    },
  },
);

PaymentSchema.index(
  { "metadata.receipt.token": 1 },
  {
    unique: true,
    partialFilterExpression: { "metadata.receipt.token": { $type: "string" } },
  },
);

export default mongoose.models.Payment ||
  mongoose.model<IPayment>("Payment", PaymentSchema);
