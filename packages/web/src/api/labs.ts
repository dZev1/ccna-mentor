import type {
  LabCatalogEntryWithSession,
  LabSessionStatus,
  LabSessionSummary,
  NetSimLabSpec,
} from '@ccna/shared'
import { jsonInit, request } from './client.ts'

export function fetchLabs(): Promise<{ labs: LabCatalogEntryWithSession[] }> {
  return request<{ labs: LabCatalogEntryWithSession[] }>('/api/labs')
}

export function fetchLab(
  labId: string,
): Promise<{ lab: NetSimLabSpec; session: LabSessionSummary | null }> {
  return request<{ lab: NetSimLabSpec; session: LabSessionSummary | null }>(
    `/api/labs/${encodeURIComponent(labId)}`,
  )
}

export function startLabSession(labId: string): Promise<{ session: LabSessionSummary }> {
  return request<{ session: LabSessionSummary }>(
    `/api/labs/${encodeURIComponent(labId)}/sessions`,
    jsonInit('POST', {}),
  )
}

export function setLabSessionStatus(
  sessionId: string,
  status: LabSessionStatus,
): Promise<{ session: LabSessionSummary }> {
  return request<{ session: LabSessionSummary }>(
    `/api/labs/sessions/${encodeURIComponent(sessionId)}/status`,
    jsonInit('POST', { status }),
  )
}
