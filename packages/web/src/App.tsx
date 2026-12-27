import { lazy, Suspense } from 'react'
import { Link, Navigate, Route, Routes } from 'react-router-dom'
import { useI18n } from './i18n/index.ts'
import { AppShell } from './layout/AppShell.tsx'
import { Dashboard } from './pages/Dashboard.tsx'

const ShowOutputs = lazy(() =>
  import('./pages/ShowOutputs.tsx').then((module) => ({
    default: module.ShowOutputs,
  })),
)
const Subnetting = lazy(() =>
  import('./pages/Subnetting.tsx').then((module) => ({
    default: module.Subnetting,
  })),
)
const Quiz = lazy(() =>
  import('./pages/Quiz.tsx').then((module) => ({ default: module.Quiz })),
)
const Exam = lazy(() =>
  import('./pages/Exam.tsx').then((module) => ({ default: module.Exam })),
)
const Review = lazy(() =>
  import('./pages/Review.tsx').then((module) => ({ default: module.Review })),
)
const Plan = lazy(() =>
  import('./pages/Plan.tsx').then((module) => ({ default: module.Plan })),
)
const Content = lazy(() =>
  import('./pages/Content.tsx').then((module) => ({ default: module.Content })),
)
const Labs = lazy(() =>
  import('./pages/Labs.tsx').then((module) => ({ default: module.Labs })),
)
const Settings = lazy(() =>
  import('./pages/Settings.tsx').then((module) => ({ default: module.Settings })),
)

export function App() {
  const { t } = useI18n()

  return (
    <Suspense
      fallback={<p className="p-6 text-sm text-ink-muted">{t('common.loading')}</p>}
    >
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Dashboard />} />
          <Route path="show-outputs" element={<ShowOutputs />} />
          <Route path="study" element={<Navigate to="/show-outputs" replace />} />
          <Route path="subnetting" element={<Subnetting />} />
          <Route path="quiz" element={<Quiz />} />
          <Route path="exam" element={<Exam />} />
          <Route path="review" element={<Review />} />
          <Route path="plan" element={<Plan />} />
          <Route path="content" element={<Content />} />
          <Route path="labs" element={<Labs />} />
          <Route path="settings" element={<Settings />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  )
}

function NotFound() {
  const { t } = useI18n()

  return (
    <section className="flex flex-col items-start gap-3 rounded-lg bg-surface-raised p-6">
      <h2 className="text-lg font-medium">{t('notFound.title')}</h2>
      <p className="text-sm text-ink-muted">{t('notFound.description')}</p>
      <Link
        to="/"
        className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-surface"
      >
        {t('notFound.backHome')}
      </Link>
    </section>
  )
}
