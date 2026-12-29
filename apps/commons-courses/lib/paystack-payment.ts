import { connectDB } from "@/lib/db";
import Payment from "@/models/Payment";
import { storedMerchant } from "@/lib/paystack-routing";

// Only our own recorded references can choose which merchant to query.
export async function merchantForReference(reference: string) {
  await connectDB();
  const payment = await Payment.findOne({
    provider: "paystack",
    providerReference: reference,
    amount: { $gt: 0 },
  }).select("paystackMerchant");
  return payment ? storedMerchant(payment.paystackMerchant) : null;
}
