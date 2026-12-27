import { useState } from 'react'
import type { MetaTopic } from '@ccna/shared'
import {
  createQuestion,
  updateQuestion,
  type EditorQuestion,
  type QuestionInput,
} from '../../api.ts'
import { errorMessage } from '../../hooks/useApi.ts'
import { useI18n, type MessageKey } from '../../i18n/index.ts'
import { DialogActions, Field, Modal, TopicSelect } from './Modal.tsx'

const QUESTION_TYPES: readonly {
  readonly id: QuestionInput['type']
  readonly labelKey: MessageKey
}[] = [
  { id: 'single', labelKey: 'editor.qTypeSingle' },
  { id: 'multi', labelKey: 'editor.qTypeMulti' },
  { id: 'ordered', labelKey: 'editor.qTypeOrdered' },
]

function isQuestionType(value: string): value is QuestionInput['type'] {
  return value === 'single' || value === 'multi' || value === 'ordered'
}

export function QuestionDialog({
  question,
  topics,
  onClose,
  onSaved,
}: {
  question: EditorQuestion | null
  topics: readonly MetaTopic[]
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const { t } = useI18n()
  const [topicId, setTopicId] = useState(question?.topicId ?? topics[0]?.id ?? '')
  const [type, setType] = useState<QuestionInput['type']>(question?.type ?? 'single')
  const [stem, setStem] = useState(question?.stem ?? '')
  const [options, setOptions] = useState<readonly string[]>(() => {
    if (question === null) return ['', '']
    if (question.type === 'ordered') {
      const optionById = new Map(question.options.map((opt) => [opt.id, opt.text]))
      return question.correct.map((id) => optionById.get(id) ?? '')
    }
    return question.options.map((option) => option.text)
  })
  const [correct, setCorrect] = useState<readonly number[]>(
    question?.correct.map((id) =>
      question.options.findIndex((option) => option.id === id),
    ) ?? [0],
  )
  const [explanation, setExplanation] = useState(question?.explanation ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const toggleCorrect = (index: number) => {
    setCorrect((previous) => {
      if (type === 'single') return [index]
      return previous.includes(index)
        ? previous.filter((value) => value !== index)
        : [...previous, index].sort((a, b) => a - b)
    })
  }

  const moveOption = (index: number, direction: -1 | 1) => {
    const target = index + direction
    if (target < 0 || target >= options.length) return
    setOptions((previous) => {
      const next = [...previous]
      const temp = next[index]!
      next[index] = next[target]!
      next[target] = temp
      return next
    })
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const ids = options.map((_, index) => String.fromCharCode(97 + index))
    const resolvedCorrect = type === 'ordered' ? ids : correct.map((index) => ids[index]!)
    const input: QuestionInput = {
      topicId,
      type,
      stem,
      options: options.map((text, index) => ({ id: ids[index]!, text })),
      correct: resolvedCorrect,
      explanation: explanation === '' ? undefined : explanation,
    }
    try {
      if (question === null) await createQuestion(input)
      else await updateQuestion(question.id, input)
      await onSaved()
    } catch (reason) {
      setError(errorMessage(String(reason)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={question === null ? t('editor.newQuestion') : t('editor.editQuestion')}
      onClose={onClose}
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <TopicSelect value={topicId} topics={topics} onChange={setTopicId} />

        <label className="flex flex-col gap-1 text-sm">
          <span className="text-ink-muted">{t('editor.questionType')}</span>
          <select
            value={type}
            onChange={(event) => {
              const next = event.target.value
              if (!isQuestionType(next)) return
              setType(next)
              if (next === 'single') setCorrect([0])
              if (next === 'ordered') setCorrect(options.map((_, index) => index))
            }}
            className="rounded-md bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          >
            {QUESTION_TYPES.map((item) => (
              <option key={item.id} value={item.id}>
                {t(item.labelKey)}
              </option>
            ))}
          </select>
        </label>

        <Field label={t('editor.questionStem')}>
          <textarea
            value={stem}
            onChange={(event) => setStem(event.target.value)}
            rows={2}
            required
            className="rounded-md bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          />
        </Field>

        <div className="flex flex-col gap-2">
          <span className="text-sm text-ink-muted">
            {type === 'ordered'
              ? t('editor.optionsOrdered')
              : type === 'multi'
                ? t('editor.optionsMulti')
                : t('editor.optionsSingle')}
          </span>
          {options.map((text, index) => (
            <div key={index} className="flex items-center gap-2">
              {type === 'ordered' ? (
                <div className="flex items-center gap-1">
                  <span className="w-5 text-center text-xs tabular-nums text-ink-muted">
                    #{index + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => moveOption(index, -1)}
                    disabled={index === 0}
                    className="rounded px-1 text-xs text-ink-muted hover:text-ink disabled:opacity-30"
                    aria-label={t('editor.moveOptionUpAria', { n: index + 1 })}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => moveOption(index, 1)}
                    disabled={index === options.length - 1}
                    className="rounded px-1 text-xs text-ink-muted hover:text-ink disabled:opacity-30"
                    aria-label={t('editor.moveOptionDownAria', { n: index + 1 })}
                  >
                    ↓
                  </button>
                </div>
              ) : (
                <input
                  type={type === 'multi' ? 'checkbox' : 'radio'}
                  checked={correct.includes(index)}
                  onChange={() => toggleCorrect(index)}
                  className="accent-accent"
                  aria-label={t('editor.markOptionAria', { n: index + 1 })}
                />
              )}
              <input
                value={text}
                onChange={(event) =>
                  setOptions((previous) =>
                    previous.map((value, position) =>
                      position === index ? event.target.value : value,
                    ),
                  )
                }
                required
                className="flex-1 rounded-md bg-surface px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-accent"
              />
              {options.length > 2 ? (
                <button
                  type="button"
                  onClick={() => {
                    const nextOptionsLength = options.length - 1
                    setOptions((previous) =>
                      previous.filter((_, position) => position !== index),
                    )
                    setCorrect((previous) => {
                      const remapped = previous
                        .filter((value) => value !== index)
                        .map((value) => (value > index ? value - 1 : value))
                      if (
                        type === 'single' &&
                        remapped.length === 0 &&
                        nextOptionsLength > 0
                      ) {
                        return [0]
                      }
                      return remapped
                    })
                  }}
                  className="text-xs text-warn hover:underline"
                >
                  {t('common.remove')}
                </button>
              ) : null}
            </div>
          ))}
          {options.length < 6 ? (
            <button
              type="button"
              onClick={() => setOptions((previous) => [...previous, ''])}
              className="self-start text-xs text-accent hover:underline"
            >
              {t('editor.addOption')}
            </button>
          ) : null}
        </div>

        <Field label={t('editor.explanationOptional')}>
          <textarea
            value={explanation}
            onChange={(event) => setExplanation(event.target.value)}
            rows={2}
            className="rounded-md bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          />
        </Field>

        <DialogActions
          busy={busy}
          error={error}
          submitLabel={question === null ? t('common.create') : t('common.save')}
          onClose={onClose}
        />
      </form>
    </Modal>
  )
}
