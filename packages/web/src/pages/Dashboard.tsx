import type { ShowStats } from '@ccna/shared'
import {
  fetchDomainStats,
  fetchOverview,
  fetchPlanToday,
  fetchSettings,
  fetchShowStats,
  fetchSubnetStats,
  type OverviewStats,
  type SubnetStats,
} from '../api.ts'
import { errorMessage, useApi } from '../hooks/useApi.ts'
import { useI18n, type MessageKey, type TranslationParams } from '../i18n/index.ts'
import { formatDomainName, formatPercent } from '../lib/format.ts'
import { StatCard } from '../components/StatCard.tsx'

function daysUntil(examDate: string | null): number | null {
  if (examDate === null) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(examDate)
  if (match === null) return null
  const now = new Date()
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  const targetUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return Math.round((targetUtc - todayUtc) / 86_400_000)
}

export function Dashboard() {
  const { t } = useI18n()
  const settings = useApi(fetchSettings)
  const overview = useApi(fetchOverview)
  const domains = useApi(fetchDomainStats)
  const planToday = useApi(fetchPlanToday)
  const showOutputs = useApi(fetchShowStats)
  const subnet = useApi(fetchSubnetStats)

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-medium">{t('dashboard.title')}</h2>
          <p className="text-sm text-ink-muted">{t('dashboard.subtitle')}</p>
        </div>
        <div className="text-right">
          <p className="text-xs tracking-wide text-ink-muted uppercase">
            {t('dashboard.countdown')}
          </p>
          <CountdownBlock
            examDate={
              planToday.status === 'ready'
                ? planToday.data.examDate
                : settings.status === 'ready'
                  ? settings.data.plan.examDate
                  : null
            }
            minutesPerDay={
              settings.status === 'ready' ? settings.data.plan.minutesPerDay : 0
            }
          />
        </div>
      </header>

      {overview.status === 'error' ? (
        <section className="rounded-lg border border-warn/40 bg-warn/10 p-4 text-sm text-warn">
          {errorMessage(overview.error)}
        </section>
      ) : settings.status === 'error' ? (
        <section className="rounded-lg border border-warn/40 bg-warn/10 p-4 text-sm text-warn">
          {errorMessage(settings.error)}
        </section>
      ) : null}

      <OverviewGrid
        overview={overview}
        showOutputs={showOutputs}
        subnet={subnet}
        planToday={planToday}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-lg bg-surface-raised p-5">
          <h3 className="mb-3 text-sm font-medium tracking-wide uppercase text-ink-muted">
            {t('dashboard.readinessReasons')}
          </h3>
          <ReadinessDetails overview={overview} />
        </section>

        <section className="rounded-lg bg-surface-raised p-5">
          <h3 className="mb-3 text-sm font-medium tracking-wide uppercase text-ink-muted">
            {t('dashboard.weakestDomains')}
          </h3>
          <WeakDomains domains={domains} />
        </section>
      </div>
    </div>
  )
}

function CountdownBlock({
  examDate,
  minutesPerDay,
}: {
  examDate: string | null
  minutesPerDay: number
}) {
  const { t } = useI18n()
  const days = daysUntil(examDate)

  if (days === null) {
    return (
      <p className="text-sm text-ink-muted">
        {t('dashboard.noExamDate', { minutes: minutesPerDay })}
      </p>
    )
  }

  if (days < 0) {
    return (
      <p className="text-sm font-medium text-ink-muted">
        {t('dashboard.examPassed')}
        <span className="ml-2 text-xs font-normal">{examDate}</span>
      </p>
    )
  }

  const tone = days <= 21 ? 'text-warn' : days <= 60 ? 'text-accent' : 'text-ok'

  return (
    <p className={`text-2xl font-semibold tabular-nums ${tone}`}>
      {days === 0
        ? t('dashboard.today')
        : days === 1
          ? t('dashboard.dayOne', { days })
          : t('dashboard.dayMany', { days })}
      <span className="ml-2 text-xs font-normal text-ink-muted">{examDate}</span>
    </p>
  )
}

type TranslateFn = (key: MessageKey, params?: TranslationParams) => string

function OverviewGrid(props: {
  overview:
    | { status: 'loading' }
    | { status: 'ready'; data: OverviewStats }
    | { status: 'error'; error: string }
  showOutputs:
    | { status: 'loading' }
    | { status: 'ready'; data: ShowStats }
    | { status: 'error'; error: string }
  subnet:
    | { status: 'loading' }
    | { status: 'ready'; data: SubnetStats }
    | { status: 'error'; error: string }
  planToday:
    | { status: 'loading' }
    | { status: 'ready'; data: { day: { label: string; kind: string } | null } }
    | { status: 'error'; error: string }
}) {
  const { t } = useI18n()
  const { overview, showOutputs, subnet, planToday } = props

  const readinessLabel = t('dashboard.readiness')
  const nextActionLabel = t('dashboard.nextAction')
  const showOutputsLabel = t('nav.showOutputs')
  const subnetLabel = t('nav.subnetting')

  const readiness =
    overview.status === 'ready'
      ? {
          label: readinessLabel,
          value: formatPercent(overview.data.readiness),
          tone: toneFor(overview.data.readiness),
        }
      : overview.status === 'error'
        ? errorStat(readinessLabel, t('dashboard.error'))
        : loadingStat(readinessLabel)

  const nextAction =
    planToday.status === 'ready'
      ? planToday.data.day === null
        ? {
            ...stat(nextActionLabel, t('dashboard.examPassed'), 'text-ink-muted'),
            to: '/plan',
          }
        : planToday.data.day.kind === 'exam'
          ? {
              ...stat(nextActionLabel, t('dashboard.fullMock'), 'text-accent'),
              to: '/exam',
            }
          : {
              ...stat(nextActionLabel, planToday.data.day.label, 'text-ink'),
              to: '/plan',
            }
      : planToday.status === 'error'
        ? errorStat(nextActionLabel, t('dashboard.error'))
        : loadingStat(nextActionLabel)

  const showStat =
    showOutputs.status === 'ready'
      ? { ...showAccurate(showOutputs.data, showOutputsLabel, t), to: '/show-outputs' }
      : showOutputs.status === 'error'
        ? errorStat(showOutputsLabel, t('dashboard.error'))
        : loadingStat(showOutputsLabel)

  const subnetStat =
    subnet.status === 'ready'
      ? { ...subnetAccurate(subnet.data, subnetLabel, t), to: '/subnetting' }
      : subnet.status === 'error'
        ? errorStat(subnetLabel, t('dashboard.error'))
        : loadingStat(subnetLabel)

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <StatCard {...readiness} />
      <StatCard {...nextAction} />
      <StatCard {...showStat} />
      <StatCard {...subnetStat} />
    </div>
  )
}

function showAccurate(
  stats: ShowStats,
  label: string,
  t: TranslateFn,
): {
  label: string
  value: string
  tone: string
} {
  const { attempted, correct } = stats.totals
  if (attempted === 0)
    return { label, value: t('dashboard.noData'), tone: 'text-ink-muted' }
  const accuracy = correct / attempted
  return {
    label,
    value: t('dashboard.exercisesStat', {
      accuracy: formatPercent(accuracy),
      count: attempted,
    }),
    tone: toneFor(accuracy),
  }
}

function subnetAccurate(
  stats: SubnetStats,
  label: string,
  t: TranslateFn,
): {
  label: string
  value: string
  tone: string
} {
  const { attempted, correct } = stats.totals
  if (attempted === 0)
    return { label, value: t('dashboard.noData'), tone: 'text-ink-muted' }
  const accuracy = correct / attempted
  return {
    label,
    value: t('dashboard.exercisesStat', {
      accuracy: formatPercent(accuracy),
      count: attempted,
    }),
    tone: toneFor(accuracy),
  }
}

function stat(label: string, value: string, tone: string) {
  return { label, value, tone }
}

function loadingStat(label: string) {
  return { label, value: '…', tone: 'text-ink-muted' }
}

function errorStat(label: string, errorLabel: string) {
  return { label, value: errorLabel, tone: 'text-warn' }
}

function toneFor(score: number): string {
  if (score >= 0.7) return 'text-ok'
  if (score >= 0.4) return 'text-accent'
  return 'text-warn'
}

function ReadinessDetails({
  overview,
}: {
  overview:
    | { status: 'ready'; data: OverviewStats }
    | { status: 'loading' }
    | { status: 'error'; error: string }
}) {
  const { t } = useI18n()

  if (overview.status === 'loading') {
    return <p className="text-sm text-ink-muted">{t('common.loading')}</p>
  }

  if (overview.status === 'error') {
    return <p className="text-sm text-warn">{errorMessage(overview.error)}</p>
  }

  const details = overview.data.readinessDetails
  const rows: readonly {
    readonly key: string
    readonly label: string
    readonly value: number
    readonly hint: string
  }[] = [
    {
      key: 'accuracy',
      label: t('dashboard.accuracyWeighted'),
      value: details.weightedAccuracy,
      hint: t('dashboard.accuracyWeightedHint'),
    },
    {
      key: 'coverage',
      label: t('dashboard.coverage'),
      value: details.coverage,
      hint: t('dashboard.coverageHint'),
    },
    {
      key: 'recency',
      label: t('dashboard.recency'),
      value: details.recencyFactor,
      hint: t('dashboard.recencyHint'),
    },
    {
      key: 'mocks',
      label: t('dashboard.mocks'),
      value: details.mockFactor,
      hint: t('dashboard.mocksHint'),
    },
  ]

  return (
    <ul className="flex flex-col gap-3">
      {rows.map((row) => (
        <li key={row.key}>
          <div className="flex items-baseline justify-between text-sm">
            <span>{row.label}</span>
            <span className="text-xs tabular-nums text-ink-muted">
              {formatPercent(row.value)}
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded bg-surface">
            <div
              className="h-full rounded bg-accent"
              style={{ width: `${Math.round(row.value * 100)}%` }}
            />
          </div>
          <p className="mt-0.5 text-xs text-ink-muted">{row.hint}</p>
        </li>
      ))}
    </ul>
  )
}

function WeakDomains({
  domains,
}: {
  domains:
    | {
        status: 'ready'
        data: { domains: { domainId: string; accuracy: number; weight: number }[] }
      }
    | { status: 'loading' }
    | { status: 'error'; error: string }
}) {
  const { t } = useI18n()

  if (domains.status === 'loading') {
    return <p className="text-sm text-ink-muted">{t('common.loading')}</p>
  }

  if (domains.status === 'error') {
    return <p className="text-sm text-warn">{errorMessage(domains.error)}</p>
  }

  const weakest = [...domains.data.domains]
    .sort((a, b) => a.accuracy - b.accuracy)
    .slice(0, 3)

  if (weakest.length === 0) {
    return <p className="text-sm text-ink-muted">{t('dashboard.noAttempts')}</p>
  }

  return (
    <ul className="flex flex-col gap-2">
      {weakest.map((domain, index) => (
        <li key={domain.domainId} className="flex items-baseline justify-between text-sm">
          <span className="flex items-baseline gap-2">
            <span className="text-xs tabular-nums text-ink-muted">#{index + 1}</span>
            <span>{formatDomainName(domain.domainId)}</span>
          </span>
          <span className="tabular-nums">{formatPercent(domain.accuracy)}</span>
        </li>
      ))}
    </ul>
  )
}
