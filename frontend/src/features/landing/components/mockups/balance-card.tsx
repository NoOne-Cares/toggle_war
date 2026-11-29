import { MockupCard } from "@/features/landing/components/mockups/mockup-card";

const LINES = [
  { label: "Charged", value: "₹18,450.00" },
  { label: "Paid", value: "₹12,300.00" },
  { label: "Refunded", value: "₹650.00" },
];

export function BalanceCard({ className }: { className?: string }) {
  return (
    <MockupCard
      className={className}
      label="Sample patient balance: 6,800 rupees still to pay"
      title="Balance"
      meta="2 plans"
    >
      <dl className="flex flex-col gap-2 text-sm">
        {LINES.map((line) => (
          <div key={line.label} className="flex justify-between gap-4">
            <dt className="text-(--lp-muted)">{line.label}</dt>
            <dd className="font-mono tabular-nums">{line.value}</dd>
          </div>
        ))}
        <div className="mt-2 flex items-baseline justify-between gap-4 rounded-md bg-(--lp-card) px-3 py-2">
          <dt className="font-semibold">Left to pay</dt>
          <dd className="font-mono text-xl font-semibold tabular-nums">₹6,800.00</dd>
        </div>
      </dl>
      <p className="mt-3 text-xs text-(--lp-muted)">Last payment · UPI · 14 Oct</p>
    </MockupCard>
  );
}
