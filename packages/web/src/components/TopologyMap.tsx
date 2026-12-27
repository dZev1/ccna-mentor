import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { shortInterfaceName } from '@ccna/shared/labs'
import type { DerivedNetwork, DeviceState, NetworkState } from '@ccna/shared/labs'
import { useI18n } from '../i18n/index.ts'

interface Props {
  network: NetworkState
  derived: DerivedNetwork
  selectedDeviceId: string
  onSelectDevice: (deviceId: string) => void
}

const MIN_ZOOM = 0.6
const MAX_ZOOM = 2.5
const ZOOM_STEP = 0.2

function clampZoom(value: number): number {
  return Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value)) * 100) / 100
}

export function TopologyMap({
  network,
  derived,
  selectedDeviceId,
  onSelectDevice,
}: Props) {
  const { t } = useI18n()
  const devices = Object.values(network.devices)
  const svgRef = useRef<SVGSVGElement>(null)
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    startPanX: number
    startPanY: number
    moved: boolean
  } | null>(null)
  const suppressClickRef = useRef(false)

  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)

  const layoutKey = devices.map((d) => `${d.id}:${d.x},${d.y}`).join('|')
  useEffect(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [layoutKey])

  const labelAboveSet = useMemo(() => {
    const above = new Set<string>()
    for (const dev of devices) {
      let hasDown = false
      let hasUp = false
      for (const link of network.links) {
        const otherId =
          link.a.device === dev.id
            ? link.b.device
            : link.b.device === dev.id
              ? link.a.device
              : null
        if (!otherId) continue
        const other = network.devices[otherId]
        if (!other) continue
        const dy = other.y - dev.y
        const dx = Math.abs(other.x - dev.x)
        if (dy > 40 && dx < Math.abs(dy)) hasDown = true
        if (dy < -40 && dx < Math.abs(dy)) hasUp = true
      }
      if (hasDown && !hasUp) above.add(dev.id)
    }
    return above
  }, [devices, network.devices, network.links])

  const baseBox = useMemo(() => {
    if (devices.length === 0) return { x: 0, y: 0, w: 980, h: 340 }
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const d of devices) {
      const above = labelAboveSet.has(d.id)
      minX = Math.min(minX, d.x - 105)
      maxX = Math.max(maxX, d.x + 105)
      minY = Math.min(minY, d.y - (above ? 82 : 54))
      maxY = Math.max(maxY, d.y + (above ? 54 : 84))
    }
    const rawW = maxX - minX
    const rawH = maxY - minY
    const w = Math.max(rawW, 760)
    const h = Math.max(rawH, 320)
    const cx = (minX + maxX) / 2
    const cy = (minY + maxY) / 2
    return { x: cx - w / 2, y: cy - h / 2, w, h }
  }, [devices, labelAboveSet])

  const vw = baseBox.w / zoom
  const vh = baseBox.h / zoom
  const vx = baseBox.x + (baseBox.w - vw) / 2 + pan.x
  const vy = baseBox.y + (baseBox.h - vh) / 2 + pan.y

  const linkGeometry = useMemo(() => {
    return network.links.flatMap((link, idx) => {
      const devA = network.devices[link.a.device]
      const devB = network.devices[link.b.device]
      if (!devA || !devB) return []

      const siblings = network.links.filter(
        (other) =>
          (other.a.device === link.a.device && other.b.device === link.b.device) ||
          (other.a.device === link.b.device && other.b.device === link.a.device),
      )
      const sibIndex = siblings.findIndex((s) => s === link)
      const offset = siblings.length > 1 ? (sibIndex - (siblings.length - 1) / 2) * 26 : 0

      const [canonA, canonB] =
        link.a.device <= link.b.device ? [devA, devB] : [devB, devA]
      const cdx = canonB.x - canonA.x
      const cdy = canonB.y - canonA.y
      const clen = Math.hypot(cdx, cdy) || 1
      const nx = (-cdy / clen) * offset
      const ny = (cdx / clen) * offset

      const dx = devB.x - devA.x
      const dy = devB.y - devA.y
      const len = Math.hypot(dx, dy) || 1
      const ux = dx / len
      const uy = dy / len

      const x1 = devA.x + nx
      const y1 = devA.y + ny
      const x2 = devB.x + nx
      const y2 = devB.y + ny

      const dist = Math.min(Math.max(46, len * 0.24), len * 0.36)
      const isMostlyVertical = Math.abs(dy) > Math.abs(dx)

      let perpX: number
      let perpY: number
      let anchor: 'start' | 'middle'
      if (isMostlyVertical) {
        perpX = 10
        perpY = 4
        anchor = 'start'
      } else {
        const pX = -uy
        const pY = ux
        const sign = pY > 0 ? -1 : 1
        perpX = pX * 11 * sign
        perpY = pY * 11 * sign
        anchor = 'middle'
      }

      const labelAx = x1 + ux * dist + perpX
      const labelAy = y1 + uy * dist + perpY
      const labelBx = x2 - ux * dist + perpX
      const labelBy = y2 - uy * dist + perpY

      return [
        {
          key: link.id || String(idx),
          link,
          devA,
          devB,
          x1,
          y1,
          x2,
          y2,
          labelAx,
          labelAy,
          labelBx,
          labelBy,
          anchor,
        },
      ]
    })
  }, [network.devices, network.links])

  const handlePointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      moved: false,
    }
  }

  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const deltaPxX = event.clientX - drag.startX
    const deltaPxY = event.clientY - drag.startY
    if (!drag.moved && Math.hypot(deltaPxX, deltaPxY) < 5) return
    if (!drag.moved) {
      drag.moved = true
      setDragging(true)
      svgRef.current?.setPointerCapture(event.pointerId)
    }
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || rect.height === 0) return
    const scaleX = vw / rect.width
    const scaleY = vh / rect.height
    setPan({
      x: drag.startPanX - deltaPxX * scaleX,
      y: drag.startPanY - deltaPxY * scaleY,
    })
  }

  const finishDrag = (event: PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    if (drag.moved) {
      suppressClickRef.current = true
      if (svgRef.current?.hasPointerCapture(event.pointerId)) {
        svgRef.current.releasePointerCapture(event.pointerId)
      }
      setTimeout(() => {
        suppressClickRef.current = false
      }, 0)
    }
    dragRef.current = null
    setDragging(false)
  }

  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12
      setZoom((z) => clampZoom(z * factor))
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [])

  const resetView = () => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  return (
    <div className="overflow-hidden rounded-lg border border-[#8bb3d8] bg-gradient-to-b from-white to-[#e7f3fe] p-2 shadow-xs">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2 px-2 text-xs text-ink-muted">
        <span>{t('topology.instructions')}</span>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-ok" />{' '}
            {t('topology.legendUp')}
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-warn" />{' '}
            {t('topology.legendDown')}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))}
              aria-label={t('topology.zoomOutAria')}
              className="rounded border border-[#9ab8d4] bg-white px-1.5 py-0.5 font-mono text-[11px] leading-none text-ink hover:bg-[#e7f3fe]"
            >
              −
            </button>
            <button
              type="button"
              onClick={resetView}
              aria-label={t('topology.resetViewAria')}
              title={t('topology.resetViewTitle')}
              className="rounded border border-[#9ab8d4] bg-white px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums text-ink hover:bg-[#e7f3fe]"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
              aria-label={t('topology.zoomInAria')}
              className="rounded border border-[#9ab8d4] bg-white px-1.5 py-0.5 font-mono text-[11px] leading-none text-ink hover:bg-[#e7f3fe]"
            >
              +
            </button>
          </div>
        </div>
      </div>

      <svg
        ref={svgRef}
        viewBox={`${vx} ${vy} ${vw} ${vh}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        className={`h-auto max-h-[380px] w-full touch-none select-none ${
          dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        role="img"
        aria-label={t('topology.mapAria')}
      >
        {/* Links */}
        {linkGeometry.map(({ key, link, devA, devB, x1, y1, x2, y2 }) => {
          const status = derived.links[link.id]
          const up = status?.up ?? false
          const hasIssues = (status?.issues.length ?? 0) > 0
          const stroke = !up
            ? '#c62828'
            : hasIssues
              ? 'var(--color-warn)'
              : 'var(--color-ok)'

          return (
            <g key={key}>
              <title>
                {`${devA.hostname} ${link.a.iface} ↔ ${devB.hostname} ${link.b.iface}` +
                  (hasIssues
                    ? ` (${status!.issues.join('; ')})`
                    : up
                      ? ' (UP)'
                      : ' (DOWN)')}
              </title>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={stroke}
                strokeWidth={2.5}
                strokeDasharray={!up || hasIssues ? '6 4' : undefined}
              />
            </g>
          )
        })}

        {/* Devices */}
        {devices.map((device) => {
          const selected = device.id === selectedDeviceId
          const subtitle = deviceSubtitle(device, derived)
          const above = labelAboveSet.has(device.id)
          const hostY = above ? (subtitle ? -56 : -44) : 46
          const subY = above ? -43 : 61
          return (
            <g
              key={device.id}
              transform={`translate(${device.x}, ${device.y})`}
              onClick={() => {
                if (suppressClickRef.current) return
                onSelectDevice(device.id)
              }}
              className="cursor-pointer"
              role="button"
              tabIndex={0}
              aria-label={t('topology.openTerminalAria', { hostname: device.hostname })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelectDevice(device.id)
                }
              }}
            >
              {selected ? (
                <circle
                  r={38}
                  fill="none"
                  stroke="var(--color-accent)"
                  strokeWidth={2.5}
                  strokeDasharray="5 3"
                  opacity={0.9}
                />
              ) : null}

              <DeviceIcon role={device.role} selected={selected} />

              <text
                y={hostY}
                textAnchor="middle"
                paintOrder="stroke"
                stroke="#f5fafe"
                strokeWidth={4}
                strokeLinejoin="round"
                className={`text-[13px] font-semibold ${
                  selected ? 'fill-accent' : 'fill-ink'
                }`}
              >
                {device.hostname}
              </text>
              {subtitle ? (
                <text
                  y={subY}
                  textAnchor="middle"
                  paintOrder="stroke"
                  stroke="#f5fafe"
                  strokeWidth={3.5}
                  strokeLinejoin="round"
                  className="fill-ink-muted font-mono text-[10px]"
                >
                  {subtitle}
                </text>
              ) : null}
            </g>
          )
        })}

        {/* Interface labels rendered above devices for guaranteed visibility */}
        {linkGeometry.map(({ key, link, labelAx, labelAy, labelBx, labelBy, anchor }) => (
          <g key={`lbl-${key}`} className="pointer-events-none">
            <text
              x={labelAx}
              y={labelAy}
              textAnchor={anchor}
              paintOrder="stroke"
              stroke="#f5fafe"
              strokeWidth={4}
              strokeLinejoin="round"
              className="fill-ink-muted font-mono text-[11px]"
            >
              {shortInterfaceName(link.a.iface)}
            </text>
            <text
              x={labelBx}
              y={labelBy}
              textAnchor={anchor}
              paintOrder="stroke"
              stroke="#f5fafe"
              strokeWidth={4}
              strokeLinejoin="round"
              className="fill-ink-muted font-mono text-[11px]"
            >
              {shortInterfaceName(link.b.iface)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  )
}

function DeviceIcon({
  role,
  selected,
}: {
  role: DeviceState['role']
  selected: boolean
}) {
  const fill = selected ? '#d4ecff' : '#ffffff'
  const stroke = selected ? 'var(--color-accent)' : '#386f9e'

  if (role === 'router') {
    return (
      <g>
        <circle r={28} fill={fill} stroke={stroke} strokeWidth={2} />
        <path
          d="M-13 0 L13 0 M0 -13 L0 13 M-9 -4 L-13 0 L-9 4 M9 -4 L13 0 L9 4 M-4 -9 L0 -13 L4 -9 M-4 9 L0 13 L4 9"
          fill="none"
          stroke={stroke}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    )
  }

  if (role === 'switch') {
    return (
      <g>
        <rect
          x={-30}
          y={-22}
          width={60}
          height={44}
          rx={7}
          fill={fill}
          stroke={stroke}
          strokeWidth={2}
        />
        <path
          d="M-16 -8 L16 -8 M11 -12 L16 -8 L11 -4 M16 8 L-16 8 M-11 4 L-16 8 L-11 12"
          fill="none"
          stroke={stroke}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    )
  }

  // PC icon
  return (
    <g>
      <rect
        x={-26}
        y={-22}
        width={52}
        height={34}
        rx={5}
        fill={fill}
        stroke={stroke}
        strokeWidth={2}
      />
      <rect
        x={-20}
        y={-16}
        width={40}
        height={22}
        rx={2}
        fill="var(--color-surface)"
        stroke={stroke}
        strokeWidth={1}
      />
      <path
        d="M-8 12 L-12 22 L12 22 L8 12 M-18 22 L18 22"
        fill="none"
        stroke={stroke}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  )
}

function deviceSubtitle(device: DeviceState, derived: DerivedNetwork): string {
  if (device.role === 'pc') {
    const lease = derived.dhcpLeases[device.id]
    if (lease?.ok) return lease.ip
    if (device.pc?.ipv6) return device.pc.ipv6
    if (!lease) return ''
    return `${lease.ip} (!)`
  }
  if (device.role === 'router') {
    const firstIp = Object.values(device.interfaces).find((i) => i.ip)?.ip
    if (firstIp) return firstIp
    const firstIpv6 = Object.values(device.interfaces)
      .flatMap((i) => i.ipv6Addresses ?? [])
      .find((a) => a.kind === 'global')?.address
    return firstIpv6 ?? 'Router IOS'
  }
  const vlanCount = Object.keys(device.vlans).length
  return `Switch · ${vlanCount} VLAN${vlanCount === 1 ? '' : 's'}`
}
