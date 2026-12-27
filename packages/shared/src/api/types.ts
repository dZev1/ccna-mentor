export interface HealthBody {
  status: 'ok' | 'degraded'
  version: string
  uptimeSeconds: number
  content: {
    hash: string | null
    loaded: boolean
    domains: number
    topics: number
    questions: number
  }
  database: { path: string }
}

export interface HealthError extends HealthBody {
  error: string
}

export interface MetaTopic {
  id: string
  name: string
  objectives: string[]
  generatorIds: string[]
  questionCount: number
  cardCount: number
}

export interface MetaDomain {
  id: string
  name: string
  weight: number
  order: number
  objectives: string[]
  topics: MetaTopic[]
}

export interface Meta {
  domains: MetaDomain[]
  totals: {
    domains: number
    topics: number
    questions: number
    cards: number
    generators: number
  }
}

export interface ApiError {
  error: string
}
