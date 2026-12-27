import { jsonInit, request } from './client.ts'

export interface ImportSummary {
  id: string
  name: string
  format: string
  importedAt: string
  itemCount: number
}

export interface EditorCard {
  id: string
  topicId: string
  front: string
  back: string
  hint: string | null
  source: 'imported' | 'custom'
}

export interface EditorQuestion {
  id: string
  topicId: string
  type: 'single' | 'multi' | 'ordered'
  stem: string
  options: { id: string; text: string }[]
  correct: string[]
  explanation: string
  difficulty: number
  tags: string[]
  source: 'imported' | 'custom'
}

export interface EditorContent {
  cards: EditorCard[]
  questions: EditorQuestion[]
  counts: {
    cards: number
    importedCards: number
    customCards: number
    questions: number
    shippedCards: number
    shippedQuestions: number
  }
}

export interface CardInput {
  topicId: string
  front: string
  back: string
  hint?: string | null
}

export type QuestionInput = {
  topicId: string
  type: 'single' | 'multi' | 'ordered'
  stem: string
  options: { id: string; text: string }[]
  correct: string[]
  explanation?: string
  difficulty?: 1 | 2 | 3 | 4 | 5
  tags?: string[]
}

export function fetchImports(): Promise<{ imports: ImportSummary[] }> {
  return request<{ imports: ImportSummary[] }>('/api/imports')
}

export function createImport(body: {
  name: string
  format: 'csv' | 'tsv' | 'apkg'
  targetTopicId: string | null
  contentBase64: string
}): Promise<{ id: string; itemCount: number }> {
  return request<{ id: string; itemCount: number }>(
    '/api/imports',
    jsonInit('POST', body),
  )
}

export function deleteImport(id: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/api/imports/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function fetchEditorContent(): Promise<EditorContent> {
  return request<EditorContent>('/api/editor/content')
}

export function createCard(input: CardInput): Promise<{ card: EditorCard }> {
  return request<{ card: EditorCard }>('/api/editor/cards', jsonInit('POST', input))
}

export function updateCard(id: string, input: CardInput): Promise<{ card: EditorCard }> {
  return request<{ card: EditorCard }>(
    `/api/editor/cards/${encodeURIComponent(id)}`,
    jsonInit('PUT', input),
  )
}

export function deleteCard(id: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/api/editor/cards/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function createQuestion(
  input: QuestionInput,
): Promise<{ question: EditorQuestion }> {
  return request<{ question: EditorQuestion }>(
    '/api/editor/questions',
    jsonInit('POST', input),
  )
}

export function updateQuestion(
  id: string,
  input: QuestionInput,
): Promise<{ question: EditorQuestion }> {
  return request<{ question: EditorQuestion }>(
    `/api/editor/questions/${encodeURIComponent(id)}`,
    jsonInit('PUT', input),
  )
}

export function deleteQuestion(id: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/api/editor/questions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}
