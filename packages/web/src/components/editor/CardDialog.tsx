import { useState } from 'react'
import type { MetaTopic } from '@ccna/shared'
import { createCard, updateCard, type CardInput, type EditorCard } from '../../api.ts'
import { errorMessage } from '../../hooks/useApi.ts'
import { useI18n } from '../../i18n/index.ts'
import { DialogActions, Field, Modal, TopicSelect } from './Modal.tsx'

export function CardDialog({
  card,
  topics,
  onClose,
  onSaved,
}: {
  card: EditorCard | null
  topics: readonly MetaTopic[]
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const { t } = useI18n()
  const [topicId, setTopicId] = useState(card?.topicId ?? topics[0]?.id ?? '')
  const [front, setFront] = useState(card?.front ?? '')
  const [back, setBack] = useState(card?.back ?? '')
  const [hint, setHint] = useState(card?.hint ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const input: CardInput = { topicId, front, back, hint: hint === '' ? null : hint }
    try {
      if (card === null) await createCard(input)
      else await updateCard(card.id, input)
      await onSaved()
    } catch (reason) {
      setError(errorMessage(String(reason)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={card === null ? t('editor.newCard') : t('editor.editCard')}
      onClose={onClose}
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <TopicSelect value={topicId} topics={topics} onChange={setTopicId} />
        <Field label={t('editor.cardFront')}>
          <textarea
            value={front}
            onChange={(event) => setFront(event.target.value)}
            rows={3}
            required
            className="rounded-md bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          />
        </Field>
        <Field label={t('editor.cardBack')}>
          <textarea
            value={back}
            onChange={(event) => setBack(event.target.value)}
            rows={3}
            required
            className="rounded-md bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          />
        </Field>
        <Field label={t('editor.cardHint')}>
          <input
            value={hint}
            onChange={(event) => setHint(event.target.value)}
            className="rounded-md bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          />
        </Field>
        <DialogActions
          busy={busy}
          error={error}
          submitLabel={card === null ? t('common.create') : t('common.save')}
          onClose={onClose}
        />
      </form>
    </Modal>
  )
}
