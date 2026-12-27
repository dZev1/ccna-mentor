import type { Backup } from '@ccna/shared'
import { jsonInit, request } from './client.ts'

interface BackupCounts {
  settings: number
  imports: number
  cards: number
  questions: number
  srsCards: number
  reviewLog: number
  attempts: number
  attemptItems: number
  subnetSessions?: number
  labSessions?: number
}

interface BackupSkipped {
  cards: number
  questions: number
  srsCards: number
  reviewLog: number
  attemptItems: number
}

interface BackupImportResult {
  ok: boolean
  mode: 'replace' | 'merge'
  counts: BackupCounts
  skipped: BackupSkipped
  contentHashMatches: boolean
}

export function exportBackup(): Promise<Backup> {
  return request<Backup>('/api/backup/export', jsonInit('POST', {}))
}

export function importBackup(
  backup: unknown,
  mode: 'replace' | 'merge' = 'replace',
): Promise<BackupImportResult> {
  return request<BackupImportResult>(
    '/api/backup/import',
    jsonInit('POST', { backup, mode }),
  )
}
