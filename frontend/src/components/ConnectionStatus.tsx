import { CloudOff, Loader2, RefreshCw, Wifi, WifiOff } from 'lucide-react'
import { cn } from '@/lib/utils'

export type ConnectionState =
  | 'online'
  | 'syncing'
  | 'server-unavailable'
  | 'offline-local'
  | 'offline'

export function resolveConnectionState({
  online,
  serverUnavailable = false,
  syncing = false,
  offlineDraft = false,
}: {
  online: boolean
  serverUnavailable?: boolean
  syncing?: boolean
  offlineDraft?: boolean
}): ConnectionState {
  if (!online) return offlineDraft ? 'offline-local' : 'offline'
  if (syncing) return 'syncing'
  if (serverUnavailable) return 'server-unavailable'
  return 'online'
}

const stateMeta: Record<
  ConnectionState,
  { label: string; className: string; iconClassName?: string }
> = {
  online: {
    label: 'Online',
    className: 'border-white/20 bg-white/8 text-white',
    iconClassName: 'text-white',
  },
  syncing: {
    label: 'Sincronizando…',
    className: 'border-white/20 bg-white/8 text-white',
    iconClassName: 'text-white animate-spin',
  },
  'server-unavailable': {
    label: 'Servidor indisponível',
    className: 'border-brand-light/40 bg-brand-accent/35 text-brand-light',
  },
  'offline-local': {
    label: 'Offline · salvando neste aparelho',
    className: 'border-brand-light/35 bg-white/10 text-brand-light',
  },
  offline: {
    label: 'Sem conexão',
    className: 'border-brand-light/35 bg-white/10 text-brand-light',
  },
}

export function connectionLabel(state: ConnectionState) {
  return stateMeta[state].label
}

export function ConnectionStatus({
  state,
  onRetry,
  retrying = false,
  announce = true,
  showBadge = true,
  className,
}: {
  state: ConnectionState
  onRetry?: () => void
  retrying?: boolean
  announce?: boolean
  showBadge?: boolean
  className?: string
}) {
  const meta = stateMeta[state]
  const Icon =
    state === 'online'
      ? Wifi
      : state === 'syncing'
        ? Loader2
        : state === 'server-unavailable'
          ? CloudOff
          : WifiOff

  const showRetry = state === 'server-unavailable' && Boolean(onRetry)
  if (!showBadge && !showRetry) return null

  return (
    <div className={cn('inline-flex shrink-0 items-center gap-1.5', className)}>
      {showBadge && (
        <span
          role={announce ? 'status' : undefined}
          className={cn(
            'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium',
            meta.className,
          )}
        >
          <Icon aria-hidden className={cn('size-3.5 shrink-0', meta.iconClassName)} />
          <span>{meta.label}</span>
        </span>
      )}
      {showRetry && (
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-white/25 bg-white/10 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:pointer-events-none disabled:opacity-50"
        >
          <RefreshCw aria-hidden className={cn('size-3 shrink-0', retrying && 'animate-spin')} />
          <span>Tentar novamente</span>
        </button>
      )}
    </div>
  )
}
