import { useCallback, useEffect, useState } from 'react'
import type { Meta, MetaTopic } from '@ccna/shared'
import {
  deleteCard,
  deleteQuestion,
  fetchEditorContent,
  fetchMeta,
  type EditorCard,
  type EditorContent,
  type EditorQuestion,
} from '../../api.ts'
import { errorMessage } from '../../hooks/useApi.ts'
import { useI18n } from '../../i18n/index.ts'
import { CardDialog } from './CardDialog.tsx'
import { QuestionDialog } from './QuestionDialog.tsx'

type Tab = 'cards' | 'questions'

export function ContentEditor({
  onContentChanged,
}: {
  onContentChanged?: () => void | Promise<void>
} = {}) {
  const { t } = useI18n()
  const [meta, setMeta] = useState<readonly MetaTopic[]>([])
  const [content, setContent] = useState<EditorContent | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<Tab>('cards')
  const [editingCard, setEditingCard] = useState<EditorCard | 'new' | null>(null)
  const [editingQuestion, setEditingQuestion] = useState<EditorQuestion | 'new' | null>(
    null,
  )

  const reload = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [topics, data] = await Promise.all([
        fetchMeta().then((m: Meta) =>
          m.domains.flatMap((domain) => domain.topics).map((topic) => topic),
        ),
        fetchEditorContent(),
      ])
      setMeta(topics)
      setContent(data)
    } catch (reason) {
      setError(errorMessage(String(reason)))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const handleMutated = useCallback(async () => {
    await reload()
    await onContentChanged?.()
  }, [reload, onContentChanged])

  if (loading) return <p className="text-sm text-ink-muted">{t('editor.loading')}</p>
  if (error !== null) {
    return (
      <section className="rounded-lg border border-warn/40 bg-warn/10 p-4 text-sm text-warn">
        {error}
      </section>
    )
  }
  if (content === null) return null

  const { counts } = content

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 text-sm text-ink-muted">
        <span>
          {t('editor.editableCounts', {
            custom: counts.customCards,
            imported: counts.importedCards,
          })}
        </span>
        <span>
          {t('editor.shippedCounts', {
            cards: counts.shippedCards,
            questions: counts.shippedQuestions,
          })}
        </span>
      </div>

      <div className="flex gap-1 border-b border-ink/10">
        {(
          [
            ['cards', t('editor.tabCards', { count: content.cards.length })],
            ['questions', t('editor.tabQuestions', { count: content.questions.length })],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={
              tab === id
                ? 'rounded-t-md border-b-2 border-accent px-3 py-1.5 text-sm text-accent'
                : 'rounded-t-md px-3 py-1.5 text-sm text-ink-muted hover:text-ink'
            }
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'cards' ? (
        <CardsTab
          cards={content.cards}
          topics={meta}
          onEdit={setEditingCard}
          onChanged={handleMutated}
        />
      ) : (
        <QuestionsTab
          questions={content.questions}
          topics={meta}
          onEdit={setEditingQuestion}
          onChanged={handleMutated}
        />
      )}

      {editingCard !== null ? (
        <CardDialog
          card={editingCard === 'new' ? null : editingCard}
          topics={meta}
          onClose={() => setEditingCard(null)}
          onSaved={async () => {
            setEditingCard(null)
            await handleMutated()
          }}
        />
      ) : null}

      {editingQuestion !== null ? (
        <QuestionDialog
          question={editingQuestion === 'new' ? null : editingQuestion}
          topics={meta}
          onClose={() => setEditingQuestion(null)}
          onSaved={async () => {
            setEditingQuestion(null)
            await handleMutated()
          }}
        />
      ) : null}
    </div>
  )
}

function CardsTab({
  cards,
  topics,
  onEdit,
  onChanged,
}: {
  cards: readonly EditorCard[]
  topics: readonly MetaTopic[]
  onEdit: (card: EditorCard | 'new') => void
  onChanged: () => Promise<void>
}) {
  const { t } = useI18n()
  const [error, setError] = useState<string | null>(null)
  const topicName = (id: string) => topics.find((topic) => topic.id === id)?.name ?? id

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => onEdit('new')}
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-surface"
        >
          {t('editor.newCard')}
        </button>
        {error ? <span className="text-sm text-warn">{error}</span> : null}
      </div>

      {cards.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('editor.noCards')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {cards.map((card) => (
            <li
              key={card.id}
              className="flex flex-wrap items-start justify-between gap-3 rounded-md bg-surface-raised p-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{card.front}</p>
                <p className="text-sm text-ink-muted">{card.back}</p>
                <p className="mt-1 text-xs text-ink-muted">
                  {card.source === 'custom'
                    ? t('editor.sourceCustom')
                    : t('editor.sourceImported')}{' '}
                  · {topicName(card.topicId)}
                </p>
              </div>
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => onEdit(card)}
                  className="text-accent hover:underline"
                >
                  {t('common.edit')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (
                      !window.confirm(
                        t('editor.confirmDeleteCard', { front: card.front }),
                      )
                    ) {
                      return
                    }
                    void deleteCard(card.id)
                      .then(() => onChanged())
                      .catch((reason: unknown) => setError(errorMessage(String(reason))))
                  }}
                  className="text-warn hover:underline"
                >
                  {t('common.delete')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function QuestionsTab({
  questions,
  topics,
  onEdit,
  onChanged,
}: {
  questions: readonly EditorQuestion[]
  topics: readonly MetaTopic[]
  onEdit: (question: EditorQuestion | 'new') => void
  onChanged: () => Promise<void>
}) {
  const { t } = useI18n()
  const [error, setError] = useState<string | null>(null)
  const topicName = (id: string) => topics.find((topic) => topic.id === id)?.name ?? id

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => onEdit('new')}
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-surface"
        >
          {t('editor.newQuestion')}
        </button>
        {error ? <span className="text-sm text-warn">{error}</span> : null}
      </div>

      {questions.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('editor.noQuestions')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {questions.map((question) => (
            <li
              key={question.id}
              className="flex flex-wrap items-start justify-between gap-3 rounded-md bg-surface-raised p-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{question.stem}</p>
                <p className="mt-1 text-xs text-ink-muted">
                  {t('editor.questionMeta', {
                    type: question.type,
                    count: question.options.length,
                    source:
                      question.source === 'custom'
                        ? t('editor.sourceCustom')
                        : t('editor.sourceImported'),
                    topic: topicName(question.topicId),
                  })}
                </p>
              </div>
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => onEdit(question)}
                  className="text-accent hover:underline"
                >
                  {t('common.edit')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (
                      !window.confirm(
                        t('editor.confirmDeleteQuestion', { stem: question.stem }),
                      )
                    )
                      return
                    void deleteQuestion(question.id)
                      .then(() => onChanged())
                      .catch((reason: unknown) => setError(errorMessage(String(reason))))
                  }}
                  className="text-warn hover:underline"
                >
                  {t('common.delete')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
