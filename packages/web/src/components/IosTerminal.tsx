import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { autocompleteCommand, executeCommand, getPrompt } from '@ccna/shared/labs'
import type { NetworkState } from '@ccna/shared/labs'
import { useI18n } from '../i18n/index.ts'

interface TerminalLine {
  readonly id: number
  readonly text: string
  readonly kind: 'cmd' | 'out' | 'err' | 'sys'
}

interface DeviceTermState {
  lines: TerminalLine[]
  history: string[]
}

interface Props {
  network: NetworkState
  selectedDeviceId: string
  onSelectDevice: (deviceId: string) => void
  onNetworkMutated: () => void
  resetSignal: number
}

const ROLE_TAG: Record<string, string> = {
  router: 'IOS',
  switch: 'SW',
  pc: 'PC',
}

export function IosTerminal({
  network,
  selectedDeviceId,
  onSelectDevice,
  onNetworkMutated,
  resetSignal,
}: Props) {
  const { t } = useI18n()
  const tRef = useRef(t)
  tRef.current = t
  const [buffers, setBuffers] = useState<Record<string, DeviceTermState>>({})
  const [input, setInput] = useState('')
  const [historyCursor, setHistoryCursor] = useState<number>(-1)
  const lineIdRef = useRef(1)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const device = network.devices[selectedDeviceId]
  const deviceIds = Object.keys(network.devices)

  const nextId = () => {
    lineIdRef.current += 1
    return lineIdRef.current
  }

  useEffect(() => {
    const initial: Record<string, DeviceTermState> = {}
    for (const dev of Object.values(network.devices)) {
      initial[dev.id] = {
        lines: [
          {
            id: nextId(),
            kind: 'sys',
            text:
              dev.role === 'pc'
                ? tRef.current('terminal.pcWelcome', { hostname: dev.hostname })
                : tRef.current('terminal.iosWelcome', { hostname: dev.hostname }),
          },
        ],
        history: [],
      }
    }
    setBuffers(initial)
    setInput('')
    setHistoryCursor(-1)
  }, [network, resetSignal])

  // Auto-scroll and focus on device switch or new output
  const currentBuffer = buffers[selectedDeviceId] ?? { lines: [], history: [] }

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [currentBuffer.lines.length, selectedDeviceId])

  useEffect(() => {
    inputRef.current?.focus()
  }, [selectedDeviceId])

  if (!device) return null
  const prompt = getPrompt(device)

  const appendLines = (
    devId: string,
    newLines: TerminalLine[],
    historyEntry?: string,
    clear = false,
  ) => {
    setBuffers((prev) => {
      const existing = prev[devId] ?? { lines: [], history: [] }
      const nextHistory =
        historyEntry && historyEntry.trim().length > 0
          ? [...existing.history, historyEntry]
          : existing.history
      return {
        ...prev,
        [devId]: {
          lines: clear ? newLines : [...existing.lines, ...newLines],
          history: nextHistory,
        },
      }
    })
  }

  const runCommand = (raw: string, keepInput = false) => {
    const currentPrompt = getPrompt(device)
    const result = executeCommand(network, selectedDeviceId, raw)
    const echoed: TerminalLine = {
      id: nextId(),
      kind: 'cmd',
      text: `${currentPrompt}${device.role === 'pc' ? '' : ' '}${raw}`,
    }

    if (result.clear) {
      appendLines(selectedDeviceId, [], undefined, true)
    } else {
      const outLines: TerminalLine[] = result.output.map((text) => ({
        id: nextId(),
        kind: text.startsWith('% ') || text.includes("^'") ? 'err' : 'out',
        text,
      }))
      const recordHistory = !raw.endsWith('?') && raw !== '\x1a' ? raw : undefined
      appendLines(selectedDeviceId, [echoed, ...outLines], recordHistory)
    }

    if (!keepInput) {
      setInput('')
      setHistoryCursor(-1)
    }
    onNetworkMutated()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.currentTarget.blur()
      return
    }

    if (event.key === 'Enter') {
      event.preventDefault()
      runCommand(input)
      return
    }

    if (event.key === '?') {
      event.preventDefault()
      runCommand(`${input}?`, true)
      return
    }

    if (
      event.key === 'Tab' &&
      !event.shiftKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault()
      const { completed, suggestions } = autocompleteCommand(
        network,
        selectedDeviceId,
        input,
      )
      if (completed !== input) {
        setInput(completed)
      } else if (suggestions.length > 0) {
        appendLines(selectedDeviceId, [
          {
            id: nextId(),
            kind: 'cmd',
            text: `${prompt}${device.role === 'pc' ? '' : ' '}${input}`,
          },
          { id: nextId(), kind: 'sys', text: suggestions.join('   ') },
        ])
      }
      return
    }

    if (event.ctrlKey && event.key.toLowerCase() === 'z') {
      event.preventDefault()
      runCommand('\x1a')
      return
    }

    if (event.ctrlKey && event.key.toLowerCase() === 'c') {
      event.preventDefault()
      appendLines(selectedDeviceId, [
        {
          id: nextId(),
          kind: 'cmd',
          text: `${prompt}${device.role === 'pc' ? '' : ' '}${input}^C`,
        },
      ])
      setInput('')
      setHistoryCursor(-1)
      return
    }

    if (event.ctrlKey && event.key.toLowerCase() === 'l') {
      event.preventDefault()
      appendLines(selectedDeviceId, [], undefined, true)
      return
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault()
      const hist = currentBuffer.history
      if (hist.length === 0) return
      const nextIdx =
        historyCursor === -1 ? hist.length - 1 : Math.max(0, historyCursor - 1)
      setHistoryCursor(nextIdx)
      setInput(hist[nextIdx] ?? '')
      return
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      const hist = currentBuffer.history
      if (historyCursor === -1) return
      const nextIdx = historyCursor + 1
      if (nextIdx >= hist.length) {
        setHistoryCursor(-1)
        setInput('')
      } else {
        setHistoryCursor(nextIdx)
        setInput(hist[nextIdx] ?? '')
      }
    }
  }

  return (
    <div className="ubuntu-terminal flex flex-col overflow-hidden rounded-md border border-[#8c877d] bg-[#300a24] shadow-sm">
      {/* Device tabs */}
      <div className="ubuntu-toolbar flex flex-wrap items-center justify-between gap-2 px-2 py-1.5">
        <div className="flex flex-wrap gap-1">
          {deviceIds.map((id) => {
            const dev = network.devices[id]!
            const active = id === selectedDeviceId
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectDevice(id)}
                className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-mono text-xs transition-colors ${
                  active ? 'ubuntu-nav-tab-active' : 'ubuntu-nav-tab'
                }`}
              >
                <span className="rounded bg-white/85 px-1 text-[10px] font-semibold text-ink-muted">
                  {ROLE_TAG[dev.role] ?? dev.role}
                </span>
                {dev.hostname}
              </button>
            )
          })}
        </div>
        <button
          type="button"
          onClick={() => appendLines(selectedDeviceId, [], undefined, true)}
          className="ubuntu-nav-tab rounded px-2 py-0.5 text-xs"
        >
          {t('terminal.clear')}
        </button>
      </div>

      {/* Scrollback + active prompt */}
      <div
        ref={scrollRef}
        onClick={() => inputRef.current?.focus()}
        className="h-96 cursor-text overflow-y-auto bg-[#300a24] p-3 font-mono text-xs leading-relaxed text-[#f7f4f6] sm:text-[13px]"
      >
        {currentBuffer.lines.map((line) => (
          <div
            key={line.id}
            className={`whitespace-pre-wrap break-all ${
              line.kind === 'cmd'
                ? 'text-white'
                : line.kind === 'err'
                  ? 'text-amber-300'
                  : line.kind === 'sys'
                    ? 'text-sky-300'
                    : 'text-slate-200/90'
            }`}
          >
            {line.text || '\u00a0'}
          </div>
        ))}

        <div className="mt-1 flex items-center gap-1.5">
          <span className="shrink-0 font-semibold text-emerald-400">{prompt}</span>
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            aria-label={t('terminal.commandAria', { hostname: device.hostname })}
            className="w-full bg-transparent font-mono text-xs text-white outline-none sm:text-[13px]"
          />
        </div>
      </div>

      <div className="ubuntu-statusbar flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[11px] text-ink-muted">
        <span>
          {t('terminal.shortcutsLabel')}{' '}
          <kbd className="rounded border border-[#c4bfb6] bg-white px-1 text-ink">
            Tab
          </kbd>{' '}
          {t('terminal.shortcutAutocomplete')} ·{' '}
          <kbd className="rounded border border-[#c4bfb6] bg-white px-1 text-ink">?</kbd>{' '}
          {t('terminal.shortcutHelp')} ·{' '}
          <kbd className="rounded border border-[#c4bfb6] bg-white px-1 text-ink">
            ↑/↓
          </kbd>{' '}
          {t('terminal.shortcutHistory')} ·{' '}
          <kbd className="rounded border border-[#c4bfb6] bg-white px-1 text-ink">
            Ctrl+Z
          </kbd>{' '}
          {t('terminal.shortcutExit')}
        </span>
        {device.role !== 'pc' ? (
          <span className="font-mono text-ink-muted">
            {t('terminal.mode', { mode: device.cliMode })}
          </span>
        ) : null}
      </div>
    </div>
  )
}
