import { Link } from 'react-router-dom'

interface Props {
  label: string
  value: string
  tone: string
  to?: string
}

export function StatCard({ label, value, tone, to }: Props) {
  const inner = (
    <>
      <p className="text-xs tracking-wide text-ink-muted uppercase">{label}</p>
      <p
        title={value}
        className={`mt-1 truncate text-lg font-medium tabular-nums ${tone}`}
      >
        {value}
      </p>
    </>
  )

  if (to !== undefined) {
    return (
      <Link
        to={to}
        className="block rounded-lg bg-surface-raised px-4 py-3 transition-colors hover:bg-surface-raised/80 hover:ring-1 hover:ring-ink/20"
      >
        {inner}
      </Link>
    )
  }

  return <div className="rounded-lg bg-surface-raised px-4 py-3">{inner}</div>
}
