import type { DesktopIconName } from './desktopNav.ts'

interface Props {
  readonly name: DesktopIconName
  readonly className?: string
  readonly size?: number
}

export function DesktopIcon({ name, className = 'shrink-0', size = 15 }: Props) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    'aria-hidden': true as const,
    className,
  }

  switch (name) {
    case 'ubuntu':
      return (
        <svg {...common}>
          <circle
            cx="8"
            cy="8"
            r="6.8"
            fill="#dd4814"
            stroke="#8a2b09"
            strokeWidth="0.9"
          />
          <circle cx="8" cy="8" r="3.4" stroke="#ffffff" strokeWidth="1.6" />
          <circle
            cx="11.6"
            cy="4.8"
            r="1.3"
            fill="#ffffff"
            stroke="#dd4814"
            strokeWidth="0.7"
          />
          <circle
            cx="11.6"
            cy="11.2"
            r="1.3"
            fill="#ffffff"
            stroke="#dd4814"
            strokeWidth="0.7"
          />
          <circle
            cx="3.8"
            cy="8"
            r="1.3"
            fill="#ffffff"
            stroke="#dd4814"
            strokeWidth="0.7"
          />
        </svg>
      )

    case 'dashboard':
      return (
        <svg {...common}>
          <rect
            x="1.5"
            y="2.5"
            width="13"
            height="11"
            rx="1.5"
            fill="#f7f5f0"
            stroke="#3c3b37"
            strokeWidth="1.1"
          />
          <path d="M1.5 5.2h13" stroke="#3c3b37" strokeWidth="1" />
          <rect x="3" y="6.8" width="4.2" height="4.8" rx="0.6" fill="#f07746" />
          <rect x="8.5" y="6.8" width="4.5" height="2" rx="0.5" fill="#77216f" />
          <rect x="8.5" y="9.6" width="4.5" height="2" rx="0.5" fill="#c4bfb6" />
        </svg>
      )

    case 'terminal':
      return (
        <svg {...common}>
          <rect
            x="1.5"
            y="2.2"
            width="13"
            height="11.6"
            rx="1.6"
            fill="#300a24"
            stroke="#3c3b37"
            strokeWidth="1.1"
          />
          <path
            d="M4 5.8L6.8 8 4 10.2"
            stroke="#f07746"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M8.2 10.3h3.6"
            stroke="#ffffff"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      )

    case 'subnet':
      return (
        <svg {...common}>
          <rect
            x="5.8"
            y="1.5"
            width="4.4"
            height="3.2"
            rx="0.7"
            fill="#f07746"
            stroke="#3c3b37"
            strokeWidth="1"
          />
          <rect
            x="1.5"
            y="10.8"
            width="4.4"
            height="3.2"
            rx="0.7"
            fill="#f7f5f0"
            stroke="#3c3b37"
            strokeWidth="1"
          />
          <rect
            x="10.1"
            y="10.8"
            width="4.4"
            height="3.2"
            rx="0.7"
            fill="#f7f5f0"
            stroke="#3c3b37"
            strokeWidth="1"
          />
          <path
            d="M8 4.7v3.1M3.7 7.8h8.6M3.7 7.8v3M12.3 7.8v3"
            stroke="#3c3b37"
            strokeWidth="1.1"
            strokeLinecap="round"
          />
        </svg>
      )

    case 'quiz':
      return (
        <svg {...common}>
          <rect
            x="2.2"
            y="1.6"
            width="11.6"
            height="12.8"
            rx="1.5"
            fill="#fdfcfa"
            stroke="#3c3b37"
            strokeWidth="1.1"
          />
          <path
            d="M4.6 5.4l1.1 1.1 2-2.2"
            stroke="#dd4814"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M9 5.6h2.8M4.6 8.8h7.2M4.6 11.4h5.4"
            stroke="#5e5c58"
            strokeWidth="1.1"
            strokeLinecap="round"
          />
        </svg>
      )

    case 'exam':
      return (
        <svg {...common}>
          <circle
            cx="8"
            cy="8.6"
            r="5.6"
            fill="#fdfcfa"
            stroke="#3c3b37"
            strokeWidth="1.1"
          />
          <path
            d="M6.4 1.6h3.2M8 1.6v1.4"
            stroke="#3c3b37"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          <path
            d="M8 5.2v3.6l2.4 1.4"
            stroke="#dd4814"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )

    case 'review':
      return (
        <svg {...common}>
          <path
            d="M8 1.9L14.3 13.4H1.7L8 1.9z"
            fill="#f59e0b"
            stroke="#3c3b37"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
          <path d="M8 6.1v3.6" stroke="#3c3b37" strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="8" cy="11.5" r="0.8" fill="#3c3b37" />
        </svg>
      )

    case 'plan':
      return (
        <svg {...common}>
          <rect
            x="2"
            y="2.6"
            width="12"
            height="11.4"
            rx="1.4"
            fill="#fdfcfa"
            stroke="#3c3b37"
            strokeWidth="1.1"
          />
          <path d="M2 5.6h12" fill="#f07746" stroke="#3c3b37" strokeWidth="1" />
          <rect x="2.5" y="3" width="11" height="2.2" fill="#f07746" />
          <path
            d="M5.2 1.4v2M10.8 1.4v2"
            stroke="#3c3b37"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          <rect x="4.3" y="7.5" width="2.2" height="2" rx="0.3" fill="#dd4814" />
          <rect x="7.6" y="7.5" width="2.2" height="2" rx="0.3" fill="#c4bfb6" />
          <rect x="4.3" y="10.5" width="2.2" height="2" rx="0.3" fill="#c4bfb6" />
          <rect x="7.6" y="10.5" width="4.1" height="2" rx="0.3" fill="#c4bfb6" />
        </svg>
      )

    case 'content':
      return (
        <svg {...common}>
          <path
            d="M2.4 2.4h4.7c.5 0 .9.4.9.9v10.2c-.7-.4-1.5-.6-2.3-.6H2.4V2.4z"
            fill="#fdfcfa"
            stroke="#3c3b37"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
          <path
            d="M13.6 2.4H8.9c-.5 0-.9.4-.9.9v10.2c.7-.4 1.5-.6 2.3-.6h3.3V2.4z"
            fill="#f4efe8"
            stroke="#3c3b37"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
          <path
            d="M4 5.4h2.4M4 7.7h2.4M9.6 5.4H12M9.6 7.7H12"
            stroke="#dd4814"
            strokeWidth="1"
            strokeLinecap="round"
          />
        </svg>
      )

    case 'labs':
      return (
        <svg {...common}>
          <circle
            cx="8"
            cy="8"
            r="6.2"
            fill="#f07746"
            stroke="#3c3b37"
            strokeWidth="1.1"
          />
          <path
            d="M4.5 6.4h7M4.5 9.6h7M6.8 4.4l-1.5 2 1.5 2M9.2 4.4l1.5 2-1.5 2"
            stroke="#ffffff"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )

    case 'settings':
      return (
        <svg {...common}>
          <circle
            cx="8"
            cy="8"
            r="5.1"
            fill="#dedad2"
            stroke="#3c3b37"
            strokeWidth="1.1"
          />
          <circle
            cx="8"
            cy="8"
            r="2.1"
            fill="#ffffff"
            stroke="#3c3b37"
            strokeWidth="1.1"
          />
          <path
            d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1"
            stroke="#3c3b37"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </svg>
      )

    case 'folder':
      return (
        <svg {...common}>
          <path
            d="M1.6 3.4c0-.6.4-1 1-1h3.5l1.3 1.4h6c.6 0 1 .4 1 1v7.6c0 .6-.4 1-1 1H2.6c-.6 0-1-.4-1-1V3.4z"
            fill="#f07746"
            stroke="#8a2b09"
            strokeWidth="1"
          />
          <path d="M2.2 5.4h11.6" stroke="#fbc4ab" strokeWidth="0.9" />
        </svg>
      )

    case 'home':
      return (
        <svg {...common}>
          <path
            d="M2 7.8L8 2.4l6 5.4v5.8c0 .4-.3.8-.8.8H2.8c-.4 0-.8-.3-.8-.8V7.8z"
            fill="#f4efe8"
            stroke="#3c3b37"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
          <path
            d="M1.4 8.1L8 2.1l6.6 6"
            stroke="#dd4814"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            x="6.4"
            y="9.2"
            width="3.2"
            height="5.2"
            fill="#f07746"
            stroke="#3c3b37"
            strokeWidth="0.9"
          />
        </svg>
      )

    case 'network':
      return (
        <svg {...common}>
          <rect
            x="2.2"
            y="2.2"
            width="11.6"
            height="7.4"
            rx="1"
            fill="#f7f5f0"
            stroke="#3c3b37"
            strokeWidth="1.1"
          />
          <rect x="3.7" y="3.7" width="8.6" height="4.4" fill="#300a24" />
          <path
            d="M8 9.6v2.7M3.2 12.6h9.6"
            stroke="#3c3b37"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          <circle cx="8" cy="12.6" r="1.1" fill="#dd4814" />
        </svg>
      )

    default: {
      const _exhaustive: never = name
      return _exhaustive
    }
  }
}
