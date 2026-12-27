export function StatChip({
  label,
  value,
  tone,
}: {
  label: string
  value: string
  tone: string
}) {
  return (
    <span className="rounded-md bg-surface-raised px-3 py-1.5">
      <span className="text-xs tracking-wide text-ink-muted uppercase">{label}</span>
      <span className={`ml-2 font-medium tabular-nums ${tone}`}>{value}</span>
    </span>
  )
}
