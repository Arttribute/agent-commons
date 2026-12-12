import Link from "next/link";
import { CohortFilter } from "@/components/educator/cohort-filter";
import { cohortPaymentFilter, resolveCohort } from "@/lib/course-cohorts";
import { redirect } from "next/navigation";
import { CreditCard } from "lucide-react";
import { requireEducatorCourse } from "@/lib/educator-auth";
import Payment from "@/models/Payment";
import PayoutLedger from "@/models/PayoutLedger";
import { CourseSectionHeader } from "@/components/educator/course-section-header";
import { PaymentsTabs } from "@/components/educator/payments-tabs";
import { EmptyState, StatStrip } from "@/components/ui/surface";

export default async function CoursePaymentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ cohort?: string }>;
}) {
  const { slug } = await params;
  const result = await requireEducatorCourse(slug);
  if (result.error) redirect("/educator");

  const query = (await searchParams).cohort;
  const selected =
    query === "all" ? undefined : query || result.course.activeCohortId;
  const filter = cohortPaymentFilter(result.course, selected);
  const cohort = selected ? resolveCohort(result.course, selected) : null;
  const [payments, ledger] = await Promise.all([
    Payment.find({ courseId: result.course._id, ...filter })
      .populate("userId", "name email")
      .sort({ createdAt: -1 })
      .lean(),
    PayoutLedger.find({ courseId: result.course._id })
      .sort({ createdAt: -1 })
      .lean(),
  ]);
  const filteredLedger = selected
    ? ledger.filter((entry) =>
        payments.some(
          (payment) => String(payment._id) === String(entry.paymentId),
        ),
      )
    : ledger;
  const currency = cohort?.currency || result.course.currency;
  const completed = payments.filter(
    (payment) => payment.status === "completed",
  );
  const gross = completed.reduce((sum, payment) => sum + payment.amount, 0);
  const platformFeePercent = result.course.educator?.platformFeePercent ?? 20;
  const platformFees = gross * (platformFeePercent / 100);

  const transactions = payments.map((payment) => {
    const user = payment.userId as unknown as { name?: string; email?: string };
    return {
      id: String(payment._id),
      email: user?.email,
      receiptEmailStatus: payment.metadata?.receipt?.email?.status,
      name:
        payment.metadata?.registration?.contact?.name ||
        user?.name ||
        user?.email ||
        "Learner",
      reference: payment.providerReference || "",
      codes: [payment.accessCode, payment.affiliateCode]
        .filter(Boolean)
        .join(" · "),
      amount: formatMoney(payment.amount, payment.currency),
      discount: payment.discountAmount
        ? `-${formatMoney(payment.discountAmount, payment.currency)}`
        : "",
      provider: payment.provider,
      status: payment.status,
      date: payment.createdAt ? new Date(payment.createdAt).toISOString() : "",
      cohort: payment.metadata?.registration?.cohortTitle,
      registration: payment.metadata?.registration
        ? JSON.parse(JSON.stringify(payment.metadata.registration))
        : undefined,
    };
  });
  const entries = filteredLedger.map((entry) => ({
    id: String(entry._id),
    type: String(entry.type).replace(/_/g, " "),
    gross: formatMoney(entry.grossAmount, entry.currency),
    net: formatMoney(entry.netAmount, entry.currency),
    status: entry.status,
  }));

  return (
    <div>
      <CourseSectionHeader section="sales" />
      <CohortFilter cohorts={result.course.cohorts || []} selected={selected} />
      {result.course.registration?.enabled && (
        <div className="mb-5 flex flex-wrap items-center gap-4 text-sm">
          <Link
            className="underline"
            href={"/register/" + slug + (selected ? "?cohort=" + selected : "")}
          >
            Open registration page
          </Link>
          <span>
            {payments
              .filter(
                (p) =>
                  p.status === "completed" &&
                  p.metadata?.registration?.status === "confirmed",
              )
              .reduce(
                (n, p) => n + Number(p.metadata.registration.quantity),
                0,
              )}{" "}
            /{" "}
            {cohort?.capacity ||
              (selected
                ? "Unlimited"
                : result.course.cohorts?.length
                  ? "All cohorts"
                  : result.course.maxEnrollments || "Unlimited")}{" "}
            places confirmed
          </span>
        </div>
      )}
      <StatStrip
        className="mb-6"
        items={[
          { label: "Gross", value: formatMoney(gross, currency) },
          {
            label: `Platform fee (${platformFeePercent}%)`,
            value: formatMoney(platformFees, currency),
          },
          {
            label: "Estimated net",
            value: formatMoney(gross - platformFees, currency),
          },
        ]}
      />
      {transactions.length || entries.length ? (
        <PaymentsTabs
          transactions={transactions}
          ledger={entries}
          courseSlug={slug}
        />
      ) : (
        <EmptyState icon={CreditCard} title="No payments yet" />
      )}
    </div>
  );
}

function formatMoney(amount: number, currency?: string) {
  const code = (currency || "USD").toUpperCase();
  return new Intl.NumberFormat(code === "KES" ? "en-KE" : "en-US", {
    style: "currency",
    currency: code,
  }).format(amount);
}
