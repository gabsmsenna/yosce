import { useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react'
import { ArrowLeftRight, Building2, ChevronsUpDown, LogOut, Menu, PanelLeftClose, PanelLeftOpen, RefreshCw, Settings, type LucideIcon } from 'lucide-react'
import darkLogo from '@/assets/yosce-dark.webp'
import { ConfirmDialog } from '@/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarRail,
  SidebarSeparator, useSidebar,
} from '@/components/ui/sidebar'
import { cn } from '@/lib/utils'
import { connectionLabel, resolveConnectionState, type ConnectionState } from './ConnectionStatus'

export type AppMenu = {
  label: string
  items: readonly { id: string; label: string; icon: LucideIcon }[]
  active?: string
  disabled?: boolean
  onSelect: (id: string) => void
}

export type HeaderConnection = {
  state?: ConnectionState
  connected?: boolean
  serverUnavailable?: boolean
  offlineDraft?: boolean
  pendingOfflineCount?: number
  onRetry?: () => void
}

export type HeaderSettings = { active: boolean; onOpen: () => void }
export type AppRole = 'coordinator' | 'examiner'

type AppHeaderProps = {
  institution?: string
  accountEmail?: string | null
  home?: boolean
  busy?: boolean
  menu?: AppMenu
  role?: AppRole
  onRole?: (role: AppRole) => void
  connection?: HeaderConnection
  settings?: HeaderSettings
  onSwitch?: () => void
  onLogout?: () => void
}

function subscribeToConnection(onChange: () => void) {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

export function AppHeader(props: AppHeaderProps) {
  const { institution, accountEmail, home, busy, menu, connection, onLogout } = props
  const [confirmExit, setConfirmExit] = useState(false)
  const online = useSyncExternalStore(subscribeToConnection, () => navigator.onLine)
  const connected = connection?.connected ?? online
  const state = connection?.state ?? resolveConnectionState({
    online: connected,
    serverUnavailable: connection?.serverUnavailable,
    offlineDraft: connection?.offlineDraft,
  })
  const initials = accountEmail?.split('@')[0].slice(0, 2).toLocaleUpperCase('pt-BR') || (home ? 'DE' : 'EU')
  const place = institution ?? (home ? 'Demonstração' : '')
  const statusText = [place, connectionLabel(state)].filter(Boolean).join(' · ')
  const logo = <img src={darkLogo} width={340} height={112} className="h-auto w-[100px] max-w-none shrink-0" alt="yosce" />
  const brand = home ? <a href="/" className="block w-fit rounded-sm">{logo}</a> : logo
  const account = (trigger: ReactElement, side?: 'top' | 'right' | 'bottom', onNavigate?: () => void) => (
    <AccountMenu
      {...props}
      trigger={trigger}
      side={side}
      statusText={statusText}
      onNavigate={onNavigate}
      onExit={onLogout ? () => setConfirmExit(true) : undefined}
    />
  )

  return (
    <header className="contents">
      {menu && (
        <AppSidebar
          {...props}
          menu={menu}
          brand={brand}
          retry={state === 'server-unavailable' ? connection?.onRetry : undefined}
          account={(collapsed, onNavigate) => account(
            <SidebarMenuButton size="lg">
              <Initials>{initials}</Initials>
              <span className="grid min-w-0 flex-1 leading-tight">
                <span className="font-semibold text-white">Minha conta</span>
                <span className="truncate text-sm font-normal" title={statusText}>{statusText}</span>
              </span>
              <ChevronsUpDown aria-hidden className="size-4!" />
            </SidebarMenuButton>,
            collapsed ? 'right' : 'top',
            onNavigate,
          )}
        />
      )}

      <div className={cn('col-start-2 flex h-16 items-center gap-4 bg-sidebar px-5 text-white [--ring:#fff] md:px-6', menu && 'lg:hidden')}>
        {menu && <MenuTrigger />}
        {brand}
        {(!menu || home || onLogout) && (
          <div className={cn('ml-auto', menu && 'max-md:hidden')}>
            {account(
              <button type="button" className="inline-flex cursor-pointer rounded-full">
                <Initials>{initials}</Initials><span className="sr-only">Minha conta</span>
              </button>,
            )}
          </div>
        )}
      </div>

      <p role="status" className="sr-only">{connectionLabel(state)}</p>
      {menu && !connected && (
        <p className="col-start-2 bg-foreground px-5 py-2.5 text-sm text-white md:px-8 xl:px-12">
          {connection?.offlineDraft
            ? 'Você está sem conexão. Confira o estado do rascunho antes de sair da tela.'
            : 'Você está sem conexão. Reconecte para abrir ou atualizar informações.'}
        </p>
      )}
      {menu && connected && state === 'server-unavailable' && (
        <div className="col-start-2 flex flex-wrap items-center justify-between gap-2 bg-foreground px-5 py-2 text-sm text-white md:px-8 lg:hidden">
          <span>Servidor indisponível.</span>
          {connection?.onRetry && (
            <button type="button" disabled={busy} onClick={connection.onRetry} className="min-h-11 cursor-pointer font-semibold underline underline-offset-4">
              Tentar reconectar
            </button>
          )}
        </div>
      )}

      {confirmExit && onLogout && (
        <ConfirmDialog
          title="Deseja sair da plataforma?"
          onClose={() => setConfirmExit(false)}
          actions={<>
            <Button autoFocus variant="outline" onClick={() => setConfirmExit(false)}>Continuar conectado</Button>
            <Button onClick={() => { setConfirmExit(false); onLogout() }}>Sair agora</Button>
          </>}
        >
          <p className="text-[15px] text-muted-foreground">
            {connection?.pendingOfflineCount
              ? `Há ${connection.pendingOfflineCount} ${connection.pendingOfflineCount === 1 ? 'avaliação pendente ou em conflito' : 'avaliações pendentes ou em conflito'} neste dispositivo. Se você sair agora, elas continuarão salvas e cifradas neste aparelho (invisíveis para outras contas) e serão enviadas automaticamente quando você entrar novamente.`
              : connection?.offlineDraft
                ? 'Confira se suas respostas foram sincronizadas antes de sair. Você precisará entrar novamente.'
                : 'Você precisará entrar novamente para continuar.'}
          </p>
        </ConfirmDialog>
      )}
    </header>
  )
}

const roles = [['coordinator', 'Coordenador'], ['examiner', 'Avaliador']] as const

function MenuTrigger() {
  const { setOpenMobile } = useSidebar()
  return (
    <button
      type="button"
      aria-label="Abrir menu"
      onClick={() => setOpenMobile(true)}
      className="-mr-3 ml-auto inline-flex size-11 cursor-pointer items-center justify-center rounded-[10px] hover:bg-white/10 max-md:order-last md:-ml-2 md:mr-0"
    >
      <Menu aria-hidden className="size-6" />
    </button>
  )
}

function AppSidebar({ menu, brand, busy, role, onRole, retry, account }: AppHeaderProps & {
  menu: AppMenu
  brand: ReactNode
  retry?: () => void
  account: (collapsed: boolean, onNavigate: () => void) => ReactNode
}) {
  const { state, isMobile, setOpenMobile, toggleSidebar } = useSidebar()
  const collapsed = state === 'collapsed' && !isMobile
  const closeDrawer = () => setOpenMobile(false)
  const otherRole = roles.find(([id]) => id !== role)!
  const switchRole = (next: AppRole) => {
    if (next === role) return
    closeDrawer()
    onRole?.(next)
  }

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="px-4 pt-6 pb-0">
        {/* No modo recolhido, o recorte deixa visível só o símbolo do logotipo. */}
        <div className="ml-3 w-[100px] overflow-hidden transition-[width,margin] duration-200 ease-linear motion-reduce:transition-none group-data-[collapsible=icon]:ml-[3px] group-data-[collapsible=icon]:w-[38px]">
          {brand}
        </div>
      </SidebarHeader>
      <SidebarContent className="px-4 pt-8 pb-2">
        <nav aria-label={menu.label}>
          <SidebarMenu>
            {menu.items.map(({ id, label, icon: Icon }) => (
              <SidebarMenuItem key={id}>
                <SidebarMenuButton
                  type="button"
                  tooltip={label}
                  isActive={menu.active === id}
                  aria-current={menu.active === id ? 'page' : undefined}
                  disabled={busy || menu.disabled}
                  onClick={() => { closeDrawer(); menu.onSelect(id) }}
                >
                  <Icon aria-hidden />
                  <span>{label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </nav>
      </SidebarContent>
      <SidebarFooter className="gap-3 px-4 pb-4">
        {onRole && (
          <>
            <div className="overflow-hidden group-data-[collapsible=icon]:hidden">
              <p className="mb-1.5 px-3 text-sm whitespace-nowrap">Usar o yosce como</p>
              <div role="group" aria-label="Usar o yosce como" className="flex rounded-xl bg-sidebar-track p-[3px]">
                {roles.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    disabled={busy}
                    aria-pressed={role === id}
                    onClick={() => switchRole(id)}
                    className="min-h-10 flex-auto cursor-pointer rounded-[9px] px-2 text-sm font-medium outline-hidden ring-sidebar-ring transition-colors hover:text-white focus-visible:ring-2 aria-pressed:bg-sidebar-primary aria-pressed:font-semibold aria-pressed:text-sidebar-primary-foreground"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <SidebarMenuButton
              type="button"
              tooltip={`Usar como ${otherRole[1].toLowerCase()}`}
              disabled={busy}
              onClick={() => switchRole(otherRole[0])}
              className="hidden group-data-[collapsible=icon]:flex"
            >
              <ArrowLeftRight aria-hidden />
              <span>Usar como {otherRole[1].toLowerCase()}</span>
            </SidebarMenuButton>
          </>
        )}
        {retry && (
          <SidebarMenuButton type="button" tooltip="Tentar reconectar" disabled={busy} onClick={retry} className="text-brand-light">
            <RefreshCw aria-hidden className={cn(busy && 'animate-spin')} />
            <span>Tentar reconectar</span>
          </SidebarMenuButton>
        )}
        {!isMobile && (
          <SidebarMenuButton type="button" tooltip="Expandir menu" onClick={toggleSidebar}>
            {collapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
            <span>{collapsed ? 'Expandir menu' : 'Recolher menu'}</span>
          </SidebarMenuButton>
        )}
        <SidebarSeparator className="mx-0" />
        {account(collapsed, closeDrawer)}
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

function Initials({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-[13px] font-semibold text-white">
      {children}
    </span>
  )
}

function AccountMenu({
  accountEmail,
  busy,
  settings,
  onSwitch,
  onExit,
  trigger,
  side = 'bottom',
  statusText,
  onNavigate,
}: AppHeaderProps & {
  trigger: ReactElement
  side?: 'top' | 'right' | 'bottom'
  statusText: string
  onNavigate?: () => void
  onExit?: () => void
}) {
  const [open, setOpen] = useState(false)
  const actions = [
    settings && { label: 'Configurações', icon: Settings, run: settings.onOpen, current: settings.active },
    onSwitch && { label: 'Trocar instituição', icon: Building2, run: onSwitch },
    onExit && { label: 'Sair', icon: LogOut, run: onExit },
  ].filter(item => item != null)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={busy}>
        {trigger}
      </PopoverTrigger>
      <PopoverContent side={side} align={side === 'top' ? 'start' : 'end'} sideOffset={8} className="w-[min(18rem,calc(100vw-2rem))] p-2 [--ring:var(--primary)]">
        <div className="px-3 py-2 text-sm">
          <p className="font-semibold wrap-anywhere text-foreground">{accountEmail ?? 'Acesso de demonstração'}</p>
          <p className="wrap-anywhere text-muted-foreground">{statusText}</p>
        </div>
        {actions.map(({ label, icon: Icon, run, current }) => (
          <button
            key={label}
            type="button"
            aria-current={current ? 'page' : undefined}
            onClick={() => { setOpen(false); onNavigate?.(); run() }}
            className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-left text-[15px] font-medium text-foreground hover:bg-accent aria-[current=page]:bg-accent"
          >
            <Icon aria-hidden className="size-4 text-muted-foreground" />
            {label}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}
