import { useEffect, useState } from 'react'

interface InstallPromptEvent extends Event {
  readonly prompt: () => Promise<void>
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

type Prompt = InstallPromptEvent | null

/**
 * Exposes the PWA install prompt. Chrome/Edge fire `beforeinstallprompt`;
 * iOS Safari never does, so callers must keep a manual hint around.
 */
export function useInstallPrompt(): {
  readonly canInstall: boolean
  readonly installed: boolean
  readonly install: () => Promise<'accepted' | 'dismissed' | 'unavailable'>
} {
  const [prompt, setPrompt] = useState<Prompt>(null)
  const [installed, setInstalled] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(display-mode: standalone)').matches,
  )

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault()
      setPrompt(event as InstallPromptEvent)
    }
    const onInstalled = () => {
      setInstalled(true)
      setPrompt(null)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  return {
    canInstall: prompt !== null,
    installed,
    install: async () => {
      if (prompt === null) return 'unavailable'
      await prompt.prompt()
      const choice = await prompt.userChoice
      if (choice.outcome === 'accepted') setPrompt(null)
      return choice.outcome
    },
  }
}
