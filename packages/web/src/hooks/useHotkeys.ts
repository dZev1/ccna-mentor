import { useEffect, useRef } from 'react'

export type HotkeyHandler = (event: KeyboardEvent) => void

export function useHotkeys(
  handlers: Record<string, HotkeyHandler>,
  enabled = true,
): void {
  const handlersRef = useRef(handlers)
  handlersRef.current = handlers

  useEffect(() => {
    if (!enabled) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return

      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }

      if (
        (event.key === 'Enter' || event.key === ' ') &&
        target instanceof Element &&
        target.closest('a, button, summary, [role="button"], [role="link"]') !== null
      ) {
        return
      }

      const currentHandlers = handlersRef.current
      const handler =
        currentHandlers[event.key] ?? currentHandlers[event.key.toLowerCase()]
      if (handler !== undefined) {
        event.preventDefault()
        handler(event)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled])
}
