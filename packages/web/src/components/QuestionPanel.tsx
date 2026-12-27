import type { CreatedItem } from '../api.ts'
import { useHotkeys } from '../hooks/useHotkeys.ts'
import { useI18n } from '../i18n/index.ts'

interface Props {
  item: CreatedItem
  chosen: string[]
  onChosen: (next: string[]) => void
  disabled?: boolean
  correctAnswer?: readonly string[] | null
}

export function QuestionPanel({
  item,
  chosen,
  onChosen,
  disabled = false,
  correctAnswer = null,
}: Props) {
  const { t } = useI18n()
  const { type, options } = item.question
  const revealing = correctAnswer !== null
  const correctSet = new Set(correctAnswer ?? [])

  const toggle = (optionId: string) => {
    if (disabled) return
    if (type === 'single') {
      onChosen([optionId])
      return
    }
    if (type === 'multi') {
      onChosen(
        chosen.includes(optionId)
          ? chosen.filter((id) => id !== optionId)
          : [...chosen, optionId],
      )
      return
    }
    onChosen(
      chosen.includes(optionId)
        ? chosen.filter((id) => id !== optionId)
        : [...chosen, optionId],
    )
  }

  const hotkeys: Record<string, () => void> = {}
  options.forEach((option, idx) => {
    hotkeys[String(idx + 1)] = () => toggle(option.id)
    hotkeys[option.id.toLowerCase()] = () => toggle(option.id)
  })
  useHotkeys(hotkeys, !disabled)

  return (
    <div className="flex flex-col gap-3">
      <p className="text-base leading-relaxed whitespace-pre-line">
        {item.question.stem}
      </p>

      <div className="flex items-center justify-between text-xs text-ink-muted">
        <span>
          {type === 'single'
            ? t('question.hintSingle')
            : type === 'multi'
              ? t('question.hintMulti')
              : t('question.hintOrdered')}
        </span>
        {type === 'ordered' && !disabled && chosen.length > 0 ? (
          <button
            type="button"
            onClick={() => onChosen([])}
            className="text-accent hover:underline"
          >
            {t('question.resetOrder')}
          </button>
        ) : null}
      </div>

      <ul className="flex flex-col gap-2">
        {options.map((option) => {
          const position = chosen.indexOf(option.id)
          const selected = position !== -1
          const isCorrect =
            revealing &&
            (type === 'ordered'
              ? (correctAnswer?.[position] ?? null) === option.id
              : correctSet.has(option.id))
          const isWrongSelected =
            revealing && (type === 'ordered' ? !isCorrect : selected && !isCorrect)
          const correctPosition =
            revealing && type === 'ordered'
              ? (correctAnswer?.indexOf(option.id) ?? -1) + 1
              : 0

          let tone = 'border-ink/10 bg-surface hover:border-ink/30'
          if (isCorrect) tone = 'border-ok/60 bg-ok/10'
          else if (isWrongSelected) tone = 'border-warn/60 bg-warn/10'
          else if (selected) tone = 'border-accent/60 bg-accent/10'

          return (
            <li key={option.id}>
              <button
                type="button"
                onClick={() => toggle(option.id)}
                disabled={disabled}
                aria-pressed={selected}
                className={`flex w-full items-start gap-3 rounded-md border px-3 py-2 text-left text-sm transition-colors disabled:cursor-default ${tone}`}
              >
                <span className="mt-0.5 shrink-0 rounded bg-surface-raised px-1.5 text-xs tabular-nums text-ink-muted">
                  {type === 'ordered' && selected ? position + 1 : option.id}
                </span>
                <span className="flex-1">{option.text}</span>
                {revealing && type === 'ordered' && !isCorrect && correctPosition > 0 ? (
                  <span className="shrink-0 text-xs tabular-nums text-ok">
                    {t('question.orderPosition', { position: correctPosition })}
                  </span>
                ) : null}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
