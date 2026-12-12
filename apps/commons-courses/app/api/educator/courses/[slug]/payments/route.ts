import { NextRequest, NextResponse } from "next/server";
import { requireEducatorCourse } from "@/lib/educator-auth";
import Payment from "@/models/Payment";
import { cohortPaymentFilter } from "@/lib/course-cohorts";
import PayoutLedger from "@/models/PayoutLedger";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const result = await requireEducatorCourse(slug);
  if (result.error) return result.error;

  const query = req.nextUrl.searchParams.get("cohort");
  const selected =
    query === "all" ? undefined : query || result.course.activeCohortId;
  if (selected && !result.course.cohorts?.some((c) => c.id === selected))
    return NextResponse.json({ error: "Cohort not found" }, { status: 404 });
  const payments = await Payment.find({
    courseId: result.course._id,
    ...cohortPaymentFilter(result.course, selected),
  })
    .populate("userId", "name email")
    .sort({ createdAt: -1 })
    .lean();
  const ledger = await PayoutLedger.find({ courseId: result.course._id })
    .sort({ createdAt: -1 })
    .lean();

  const completed = payments.filter(
    (payment) => payment.status === "completed",
  );
  const gross = completed.reduce((sum, payment) => sum + payment.amount, 0);
  const platformFeePercent = result.course.educator?.platformFeePercent ?? 20;
  const platformFees = gross * (platformFeePercent / 100);
  const net = gross - platformFees;

  return NextResponse.json({
    payments,
    ledger: selected
      ? ledger.filter((entry) =>
          payments.some(
            (payment) => String(payment._id) === String(entry.paymentId),
          ),
        )
      : ledger,
    cohortId: selected,
    summary: {
      gross,
      platformFees,
      net,
      currency: result.course.currency || "USD",
      completedPayments: completed.length,
      platformFeePercent,
    },
  });
}
