import { useCallback, useEffect, useState } from 'react'

export type ApiState<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly data: T }
  | { readonly status: 'error'; readonly error: string }

export type UseApiResult<T> = ApiState<T> & {
  readonly reload: () => void
}

export function useApi<T>(loader: () => Promise<T>): UseApiResult<T> {
  const [state, setState] = useState<ApiState<T>>({ status: 'loading' })
  const [tick, setTick] = useState(0)

  const reload = useCallback(() => {
    setTick((value) => value + 1)
  }, [])

  useEffect(() => {
    let alive = true
    setState({ status: 'loading' })

    Promise.resolve()
      .then(loader)
      .then((data) => {
        if (alive) setState({ status: 'ready', data })
      })
      .catch((reason: unknown) => {
        if (alive) setState({ status: 'error', error: String(reason) })
      })

    return () => {
      alive = false
    }
  }, [loader, tick])

  return { ...state, reload }
}

export function errorMessage(error: string): string {
  return error.replace(/^Error:\s*/, '')
}
