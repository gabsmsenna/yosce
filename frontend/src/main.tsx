import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  UserCheck,
  Users,
} from 'lucide-react'
import { assessmentPath, demoRequest, institutionRequest } from './api'
import type { ApiRequest, Assessment, DashboardStation, DashboardStudent, Station, Student } from './api'
import { HttpError, activeAccount, currentAccountEmail, endedEvent, lastAccount, login, logout, refresh, signedRequest, unavailable } from './session'
import {
  clearLease, displayDraft, enqueue, finalizeDraft, forgetDraft, LocalDraftChanged, offlineEnabled,
  pendingDraft, prepareDraft, prepareShell, restoreDraft, syncDraft,
} from './offlineDraft'
import type { DraftScope, PreparedDraft } from './offlineDraft'
import Management from './Management'
import { ExaminerDashboard, examinerSections, searchable } from './ExaminerDashboard'
import type { ExaminerNavigation, ExaminerSection } from './ExaminerDashboard'
import { ConfirmDialog } from './ConfirmDialog'
import { AssessmentWorkspace, EvaluationReview, EvaluationStudentPicker, evaluationSummary } from './AssessmentWorkspace'
import { ConnectionStatus, resolveConnectionState, type ConnectionState } from './components/ConnectionStatus'
import darkLogo from './assets/yosce-dark.webp'
import { Login } from './Login'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Toaster } from '@/components/ui/sonner'
import { cn } from '@/lib/utils'
import './style.css'

type FinalizedAssessment = {
  stationId: number
  studentId: number
  stationTitle: string
  examTitle: string
  finalizedAt: string
}
const finalizedDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
const savingAnswer = 'Salvando resposta…'

function subscribeToConnection(onChange: () => void) {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

type HeaderConnection = {
  state?: ConnectionState
  serverUnavailable?: boolean
  onRetry?: () => void
}

type HeaderSettings = {
  active: boolean
  onOpen: () => void
}

function Header({
  institution,
  onSwitch,
  onLogout,
  busy,
  home,
  roleAction,
  onRole,
  navigation,
  sectionNavigation,
  accountEmail,
  connection,
  settings,
}: {
  institution?: string
  onSwitch?: () => void
  onLogout?: () => void
  busy?: boolean
  home?: boolean
  roleAction?: string
  onRole?: () => void
  navigation?: ExaminerNavigation
  sectionNavigation?: ReactNode
  accountEmail?: string | null
  connection?: HeaderConnection
  settings?: HeaderSettings
}) {
  const [confirmExit, setConfirmExit] = useState(false)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const online = useSyncExternalStore(subscribeToConnection, () => navigator.onLine)
  const hasManagementMenu = sectionNavigation != null
  const hasDashboardMenu = hasManagementMenu || Boolean(navigation?.onNavigate)
  const connected = navigation?.connected ?? online
  const showAccount = Boolean(onLogout && (hasManagementMenu || navigation))
  const hasMobileMenu = Boolean(showAccount || settings || onRole || onSwitch || onLogout)
  const brand = <img src={darkLogo} width={340} height={112} className="h-auto w-24 max-w-full shrink-0 max-sm:w-20" alt="yosce" />
  const institutionLabel = institution ?? (home ? 'Demonstração · Dados fictícios' : '')
  const actionClass = cn(
    'border-white/20 bg-white/8 text-white hover:border-white/30 hover:bg-white/15 active:bg-white/20',
    hasDashboardMenu && 'max-sm:gap-1.5 max-sm:px-2.5 max-sm:text-xs',
  )
  const connectionState =
    connection?.state ??
    navigation?.connectionState ??
    resolveConnectionState({
      online: connected,
      serverUnavailable: connection?.serverUnavailable,
      offlineDraft: navigation?.offlineDraft,
    })
  const retryConnection = connection?.onRetry ?? navigation?.onRetryConnection
  const showConnectionStatus = Boolean(hasManagementMenu || navigation)
  const initials = accountEmail?.split('@')[0].split(/[._-]+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toLocaleUpperCase('pt-BR')
  const accountIdentity = showAccount && (
    <div className="flex min-w-0 items-center gap-2.5 text-white">
      <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/10 text-xs font-semibold">
        {initials || (hasManagementMenu ? 'C' : 'A')}
      </span>
      <span className="grid min-w-0 leading-tight">
        <span className="text-xs font-semibold">{hasManagementMenu ? 'Acesso do coordenador' : 'Acesso do avaliador'}</span>
        {accountEmail && <span className="max-w-48 truncate text-xs text-white/75" title={accountEmail}>{accountEmail}</span>}
      </span>
    </div>
  )

  return (
    <header className="bg-primary text-primary-foreground [--ring:#fff]">
      <div className={cn(
        'mx-auto flex min-h-14 max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:min-h-16 sm:px-6 sm:py-2.5',
        hasDashboardMenu && 'max-sm:flex-nowrap max-sm:gap-x-2',
      )}>
        {home ? <a href="/" className="block w-fit shrink-0 rounded-sm">{brand}</a> : brand}
        {sectionNavigation ?? (navigation?.onNavigate && (
          <nav aria-label="Painel do avaliador" className="header-navigation">
            {examinerSections.map(({ id, label, icon: Icon }) => (
              <button
                type="button"
                key={id}
                aria-current={navigation.section === id ? 'page' : undefined}
                onClick={() => navigation.onNavigate?.(id)}
                disabled={busy}
                className="header-navigation-item"
              >
                <Icon aria-hidden className="size-4 shrink-0 max-sm:size-[18px]" />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        ))}
        <div className={cn(
          'hidden flex-wrap items-center gap-2 sm:flex',
          hasDashboardMenu && 'xl:ml-auto',
        )}>
          <span className="max-w-48 text-xs font-medium text-white/85 wrap-anywhere">
            {institutionLabel}
          </span>
          {showConnectionStatus && (
            <ConnectionStatus state={connectionState} onRetry={retryConnection} retrying={busy} />
          )}
          {accountIdentity && (
            <div className="flex min-w-0 max-w-56 items-center border-l border-white/15 pl-3">{accountIdentity}</div>
          )}
          {settings && (
            <Button
              variant="outline"
              onClick={settings.onOpen}
              disabled={busy}
              aria-label="Configurações"
              title="Configurações"
              aria-current={settings.active ? 'page' : undefined}
              className={cn(
                actionClass,
                settings.active && 'border-white/40 bg-white/20',
              )}
            >
              <Settings />
              <span className="hidden lg:inline">Configurações</span>
            </Button>
          )}
          {onRole && (
            <Button variant="outline" onClick={onRole} disabled={busy} className={actionClass}>
              <SlidersHorizontal /> {roleAction}
            </Button>
          )}
          {onSwitch && (
            <Button variant="outline" onClick={onSwitch} disabled={busy} aria-label="Trocar instituição" title="Trocar instituição" className={actionClass}>
              <Building2 /> <span className="hidden md:inline">Trocar instituição</span>
            </Button>
          )}
          {onLogout && (
            <Button variant="outline" onClick={() => setConfirmExit(true)} disabled={busy} className={actionClass}>
              <LogOut /> Sair
            </Button>
          )}
        </div>
        <div className="flex min-w-0 items-center gap-2 sm:hidden">
          {showConnectionStatus && (
            <ConnectionStatus state={connectionState} onRetry={retryConnection} retrying={busy} announce={false} />
          )}
          {hasMobileMenu && (
            <Popover open={accountMenuOpen} onOpenChange={setAccountMenuOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  disabled={busy}
                  aria-label="Menu da conta"
                  title="Menu da conta"
                  className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-white/10 text-xs font-semibold text-white transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:pointer-events-none disabled:opacity-50"
                >
                  {initials || (hasManagementMenu ? 'C' : 'A')}
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-64 space-y-2 p-3">
                <div className="space-y-0.5 px-1">
                  <p className="text-xs font-semibold text-foreground">
                    {hasManagementMenu ? 'Acesso do coordenador' : 'Acesso do avaliador'}
                  </p>
                  {accountEmail && (
                    <p className="truncate text-xs text-muted-foreground" title={accountEmail}>
                      {accountEmail}
                    </p>
                  )}
                  {institutionLabel && (
                    <p className="text-xs text-muted-foreground wrap-anywhere">{institutionLabel}</p>
                  )}
                </div>
                <Separator />
                <div className="flex flex-col gap-1">
                  {settings && (
                    <Button
                      type="button"
                      variant={settings.active ? 'secondary' : 'ghost'}
                      className="min-h-11 w-full justify-start text-foreground"
                      onClick={() => {
                        setAccountMenuOpen(false)
                        settings.onOpen()
                      }}
                    >
                      <Settings className="size-4" />
                      Configurações
                    </Button>
                  )}
                  {onRole && (
                    <Button
                      type="button"
                      variant="ghost"
                      className="min-h-11 w-full justify-start text-foreground"
                      onClick={() => {
                        setAccountMenuOpen(false)
                        onRole()
                      }}
                    >
                      <SlidersHorizontal className="size-4" />
                      {roleAction}
                    </Button>
                  )}
                  {onSwitch && (
                    <Button
                      type="button"
                      variant="ghost"
                      className="min-h-11 w-full justify-start text-foreground"
                      onClick={() => {
                        setAccountMenuOpen(false)
                        onSwitch()
                      }}
                    >
                      <Building2 className="size-4" />
                      Trocar instituição
                    </Button>
                  )}
                  {onLogout && (
                    <Button
                      type="button"
                      variant="ghost"
                      className="min-h-11 w-full justify-start text-destructive hover:bg-red-50 hover:text-destructive"
                      onClick={() => {
                        setAccountMenuOpen(false)
                        setConfirmExit(true)
                      }}
                    >
                      <LogOut className="size-4" />
                      Sair
                    </Button>
                  )}
                </div>
              </PopoverContent>
            </Popover>
          )}
        </div>
      </div>
      {navigation && !navigation.connected && (
        <p role="status" className="border-t border-white/15 bg-foreground px-4 py-2.5 text-sm text-white/90">
          <span className="mx-auto block max-w-6xl sm:px-6">
            {navigation.offlineDraft
              ? 'Você está sem conexão. Confira o estado do rascunho antes de sair da tela.'
              : 'Você está sem conexão. Reconecte para abrir outra avaliação ou atualizar o painel.'}
          </span>
        </p>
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
          <p className="text-sm text-muted-foreground">
            {navigation?.offlineDraft
              ? 'Confira se suas respostas foram sincronizadas antes de sair. Você precisará entrar novamente.'
              : 'Você precisará entrar novamente para acessar suas estações.'}
          </p>
        </ConfirmDialog>
      )}
    </header>
  )
}

function AssessmentApp({
  request,
  tenant,
  header,
  onSessionEnded,
  scope,
  offlineStart,
}: {
  request: ApiRequest
  tenant?: number
  header: (busy: boolean, navigation: ExaminerNavigation) => React.ReactNode
  onSessionEnded?: (message: string) => void
  scope?: DraftScope
  offlineStart?: PreparedDraft
}) {
  const [dashboard, setDashboard] = useState<DashboardStation[]>()
  const [section, setSection] = useState<ExaminerSection>('stations')
  const [station, setStation] = useState<Station>()
  const [selection, setSelection] = useState<{ student: Student; code?: string }>()
  const [eligible, setEligible] = useState<Student[]>()
  const [studentFilter, setStudentFilter] = useState('')
  const [registration, setRegistration] = useState('')
  const [assessment, setAssessment] = useState<Assessment | undefined>(() => offlineStart && displayDraft(offlineStart.data))
  const [prepared, setPrepared] = useState<PreparedDraft | undefined>(offlineStart)
  const [syncing, setSyncing] = useState(false)
  const [syncError, setSyncError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [storageError, setStorageError] = useState('')
  const [connected, setConnected] = useState(navigator.onLine)
  const [apiUnavailable, setApiUnavailable] = useState(false)
  const [expired, setExpired] = useState(false)
  const syncInFlight = useRef(false)
  const [pending, setPending] = useState('Carregando…')
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [consultationCode, setConsultationCode] = useState('')
  const [consultationResults, setConsultationResults] = useState<FinalizedAssessment[]>()
  const [notesDraft, setNotesDraft] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [roster, setRoster] = useState<DashboardStudent[]>()
  const [completionNotice, setCompletionNotice] = useState<string>()

  useEffect(() => {
    setNotesDraft(assessment?.notes ?? '')
  }, [assessment?.station.id, assessment?.student.id, assessment?.notes])

  async function run(label: string, work: () => Promise<void>, onFailure?: () => void) {
    setPending(label)
    setError('')
    try {
      await work()
      setApiUnavailable(false)
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Ocorreu um erro. Tente novamente.'
      setError(message)
      if (unavailable(failure) || (failure instanceof HttpError && failure.status >= 500)) {
        setApiUnavailable(true)
      }
      if (failure instanceof HttpError && failure.status === 401) onSessionEnded?.(message)
      onFailure?.()
    } finally {
      setPending('')
    }
  }

  function updatePrepared(next: PreparedDraft) {
    setPrepared(next)
    setAssessment(displayDraft(next.data))
  }

  async function adoptServer(view: Assessment) {
    setAssessment(view)
    if (!scope || !offlineEnabled) return
    try {
      if (view.finalizedAt || view.station.status !== 'OPEN') {
        const blocked = await pendingDraft(scope, view)
        if (blocked) {
          updatePrepared(blocked)
          setConflict(true)
          setSyncError('A avaliação no servidor já não aceita alterações. Confira as respostas locais.')
        }
      } else {
        await prepareShell()
        updatePrepared(await prepareDraft(scope, view))
      }
    } catch {
      setStorageError('O modo offline não está disponível neste navegador. Continue com conexão para salvar.')
    }
  }

  useEffect(() => {
    void run('Carregando…', async () => {
      if (offlineStart) return
      const params = new URLSearchParams(location.search)
      const stationId = Number(params.get('estacao'))
      const studentId = Number(params.get('estudante'))
      if (Number.isSafeInteger(stationId) && stationId > 0 && Number.isSafeInteger(studentId) && studentId > 0) {
        try {
          await adoptServer(await request<Assessment>(assessmentPath(stationId, studentId)))
          return
        } catch (failure) {
          if (failure instanceof HttpError && [401, 403, 404].includes(failure.status)) {
            await clearLease().catch(() => {})
          } else if (scope && unavailable(failure)) {
            const cached = await restoreDraft(params).catch(() => undefined)
            if (cached?.lease.account === scope.account) {
              updatePrepared(cached)
              return
            }
          }
          throw failure
        }
      }
      setDashboard(await request<DashboardStation[]>('/dashboard'))
    })
  }, [])

  async function synchronize(retry = false) {
    if (!prepared || syncInFlight.current || (conflict && !retry) || !navigator.onLine) return
    const { lease } = prepared
    syncInFlight.current = true
    setSyncing(true)
    setSyncError('')
    if (retry) setConflict(false)
    const path = assessmentPath(lease.station, lease.student)
    try {
      await syncDraft(lease, ({ id, ...change }) => request(path + '/draft-operations/' + id, 'PUT', change),
        data => updatePrepared({ lease, data }))
      if (Date.now() >= lease.until || (retry && remaining === 0)) {
        await adoptServer(await request<Assessment>(path))
        setExpired(false)
      }
      setApiUnavailable(false)
    } catch (failure) {
      const rejected = failure instanceof HttpError && [404, 409, 422].includes(failure.status)
      if (rejected) setConflict(true)
      else if (unavailable(failure) || (failure instanceof HttpError && failure.status >= 500)) {
        setApiUnavailable(true)
      }
      setSyncError(failure instanceof Error ? failure.message : 'As respostas locais aguardam sincronização.')
      if (failure instanceof HttpError && failure.status === 401) onSessionEnded?.(failure.message)
    } finally {
      syncInFlight.current = false
      setSyncing(false)
    }
  }

  const remaining = prepared?.data.queue.length ?? 0
  useEffect(() => {
    const online = () => { setConnected(true); if (prepared) void synchronize() }
    const offline = () => setConnected(false)
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    const tick = window.setInterval(() => {
      if (prepared && Date.now() >= prepared.lease.until) setExpired(true)
      if (prepared && (remaining || Date.now() >= prepared.lease.until) && navigator.onLine && !conflict) {
        void synchronize()
      }
    }, 5000)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
      window.clearInterval(tick)
    }
  }, [prepared?.lease, remaining, conflict])

  useEffect(() => {
    if (prepared && remaining && connected && !syncError && !conflict) void synchronize()
  }, [remaining, connected])

  async function discardLocal() {
    if (!scope || !prepared || !connected || syncing) return
    const lease = prepared.lease
    await run('Carregando versão do servidor…', async () => {
      const view = await request<Assessment>(assessmentPath(lease.station, lease.student))
      if (view.finalizedAt || view.station.status !== 'OPEN') {
        await forgetDraft(lease)
        setPrepared(undefined)
        setAssessment(view)
      } else {
        updatePrepared(await prepareDraft(scope, view, true))
      }
      setConflict(false)
      setSyncError('')
      setExpired(false)
      setDiscarding(false)
    })
  }

  function search(event: FormEvent) {
    event.preventDefault()
    if (!station || !registration.trim() || pending) return
    setSelection(undefined)
    void run('Buscando…', async () => {
      const path = '/' + station.id + '/eligible-student'
      const code = tenant ? registration.trim() : undefined
      const student = code
        ? await request<Student>(path, 'POST', { code })
        : await request<Student>(path + '?registration=' + encodeURIComponent(registration.trim()))
      setSelection({ student, code })
    })
  }

  function loadEligible(item: Station) {
    setStation(item)
    setEligible(undefined)
    setStudentFilter('')
    setSelection(undefined)
    void run('Carregando estudantes…', async () => {
      setEligible(await request<Student[]>('/' + item.id + '/eligible-students'))
    })
  }

  function start() {
    if (!station || !selection || pending) return
    void run('Abrindo avaliação…', async () => {
      await showAssessment(
        await request<Assessment>(
          assessmentPath(station.id, selection.student.id),
          'PUT',
          selection.code ? { code: selection.code } : undefined,
        ),
      )
    })
  }

  async function showAssessment(view: Assessment) {
    if (assessment && (assessment.student.id !== view.student.id || assessment.station.id !== view.station.id)) {
      await clearLease().catch(() => {})
      setPrepared(undefined)
      setSyncError('')
      setStorageError('')
      setSaveFailed(false)
      setConflict(false)
      setExpired(false)
      setDiscarding(false)
    }
    await adoptServer(view)
    const query = new URLSearchParams({ estacao: String(view.station.id), estudante: String(view.student.id) })
    if (tenant) query.set('instituicao', String(tenant))
    history.replaceState(null, '', '?' + query)
  }

  function searchFinalized(event: FormEvent) {
    event.preventDefault()
    if (!tenant || !consultationCode.trim() || pending) return
    setConsultationResults(undefined)
    void run('Buscando avaliações…', async () => {
      setConsultationResults(
        await signedRequest<FinalizedAssessment[]>(
          '/institutions/' + tenant + '/finalized-assessments/search',
          'POST',
          { code: consultationCode.trim() },
        ),
      )
    })
  }

  function loadDashboard() {
    void run('Carregando painel…', async () => setDashboard(await request<DashboardStation[]>('/dashboard')))
  }

  function review(stationId: number, studentId: number) {
    void run('Abrindo avaliação…', async () => {
      await showAssessment(await request<Assessment>(assessmentPath(stationId, studentId)))
    })
  }

  function backToStations() {
    history.replaceState(null, '', tenant ? '?instituicao=' + tenant : '/')
    if (offlineStart) {
      location.reload()
      return
    }
    setAssessment(undefined)
    setPrepared(undefined)
    setConflict(false)
    setSyncError('')
    setStorageError('')
    setExpired(false)
    void clearLease().catch(() => {})
    setStation(undefined)
    setSelection(undefined)
    setEligible(undefined)
    setStudentFilter('')
    setRegistration('')
    setConfirming(false)
    setSaveFailed(false)
    setError('')
    if (connected) loadDashboard()
  }

  function save(position: number, optionId: number) {
    if (!assessment || pending || expired || conflict) return
    const path = assessmentPath(assessment.station.id, assessment.student.id)
    void run(connected ? savingAnswer : 'Salvando no dispositivo…', async () => {
      if (prepared) {
        setSaveFailed(false)
        const data = await enqueue(prepared.lease, position, optionId)
        setSyncError('')
        updatePrepared({ lease: prepared.lease, data })
      } else {
        setAssessment(await request<Assessment>(path + '/answers/' + position, 'PUT',
          { optionId, revision: scope ? assessment.revision : undefined }))
        setSaveFailed(false)
      }
    }, () => setSaveFailed(true))
  }

  const blockedFinalization = saveFailed || !connected || Boolean(remaining || syncing || conflict || expired)
  const notesDirty = Boolean(scope && assessment && notesDraft !== (assessment.notes ?? ''))
  const leaveBlocked = Boolean(pending || syncing || remaining || conflict || saveFailed || notesDirty)

  async function fetchRoster(stationId: number) {
    const entries = await request<DashboardStation[]>('/dashboard')
    setDashboard(entries)
    setRoster(entries.find(entry => entry.station.id === stationId)?.students ?? [])
  }

  function openStudentPicker() {
    if (!assessment || leaveBlocked || !connected) return
    setRoster(undefined)
    setCompletionNotice(undefined)
    setPickerOpen(true)
    void run('Carregando estudantes…', () => fetchRoster(assessment.station.id))
  }

  function switchStudent(item: DashboardStudent) {
    if (!assessment || leaveBlocked || !connected || item.student.id === assessment.student.id) return
    void run('Abrindo avaliação…', async () => {
      const path = assessmentPath(assessment.station.id, item.student.id)
      const view = await request<Assessment>(path, item.finalizedAt ? 'GET' : 'PUT')
      await showAssessment(view)
      setPickerOpen(false)
      setCompletionNotice(undefined)
    })
  }

  function saveNotes() {
    if (!assessment || !scope || pending || finalized || closed || !connected || syncing || remaining || conflict || expired) return
    const path = assessmentPath(assessment.station.id, assessment.student.id)
    void run('Salvando observação…', async () => {
      const saved = await request<Assessment>(path + '/notes', 'PUT', {
        notes: notesDraft,
        revision: assessment.revision,
      })
      await adoptServer(saved)
      setSaveFailed(false)
    })
  }

  function finalize() {
    if (!assessment || pending || blockedFinalization || count !== total || finalized || closed || summary?.score == null) return
    const path = assessmentPath(assessment.station.id, assessment.student.id)
    void run('Finalizando…', async () => {
      try {
        const submit = () => request<Assessment>(path + '/finalization', 'PUT',
          scope ? { revision: assessment.revision, notes: notesDirty ? notesDraft : undefined } : undefined)
        const view = prepared ? await finalizeDraft(prepared.lease, assessment.revision, submit) : await submit()
        setAssessment(view)
        setPrepared(undefined)
        setConfirming(false)
        setCompletionNotice(`Avaliação de ${view.student.name} finalizada.`)
        setRoster(undefined)
        setPickerOpen(true)
      } catch (failure) {
        if (prepared && (failure instanceof LocalDraftChanged || (failure instanceof HttpError && failure.status === 409))) {
          setConflict(true)
          setSyncError(failure.message)
          setConfirming(false)
          return
        }
        throw failure
      }
      await fetchRoster(assessment.station.id)
    })
  }

  const summary = assessment && evaluationSummary(assessment)
  const count = summary?.answered ?? 0
  const total = assessment?.criteria.length ?? 0
  const finalized = Boolean(assessment?.finalizedAt)
  const closed = assessment?.station.status !== 'OPEN'
  const busy = Boolean(pending)
  const showLocalDraftWarning = !connected || conflict || expired || Boolean(syncError) || (apiUnavailable && remaining > 0)
  const awaitingAnswerConfirmation = pending === savingAnswer ||
    (!showLocalDraftWarning && (syncing || remaining > 0))
  const filter = searchable(studentFilter.trim())
  const filteredStudents = eligible?.filter(
    student => searchable(student.name).includes(filter) || searchable(student.registration).includes(filter),
  )

  const serverUnavailable = apiUnavailable || saveFailed || Boolean(syncError && !conflict)
  const connectionState = resolveConnectionState({
    online: connected,
    serverUnavailable,
    syncing,
    offlineDraft: Boolean(prepared) && !expired,
  })
  const retryConnection = assessment
    ? () => {
        if (prepared && (remaining > 0 || syncError)) {
          void synchronize(true)
        } else {
          void run('Recarregando avaliação…', async () => {
            await adoptServer(await request<Assessment>(assessmentPath(assessment.station.id, assessment.student.id)))
            setSaveFailed(false)
          })
        }
      }
    : loadDashboard

  const navigation: ExaminerNavigation = {
    section,
    connected,
    offlineDraft: Boolean(prepared) && !expired,
    connectionState,
    onRetryConnection: retryConnection,
    onNavigate: station || assessment ? undefined : next => {
      setSection(next)
      setError('')
      if (next !== section) window.scrollTo(0, 0)
    },
  }

  const consultation = tenant && (
    <Card aria-labelledby="finalized-search">
      <CardHeader>
        <CardTitle id="finalized-search">Consultar avaliações finalizadas</CardTitle>
        <CardDescription>
          Informe o código do estudante para visualizar registros já finalizados nesta instituição.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={searchFinalized}>
          <div className="flex-1 space-y-2">
            <Label htmlFor="consultation-code">Código do estudante</Label>
            <Input
              id="consultation-code"
              required
              value={consultationCode}
              maxLength={64}
              autoComplete="off"
              placeholder="Digite o código"
              disabled={busy}
              onChange={event => {
                setConsultationCode(event.target.value)
                setConsultationResults(undefined)
              }}
            />
          </div>
          <Button type="submit" disabled={busy || !consultationCode.trim()} className="sm:w-auto">
            <Search />
            Consultar
          </Button>
        </form>

        {consultationResults?.length === 0 && (
          <p className="text-sm text-muted-foreground" role="status">
            Nenhuma avaliação finalizada para esse código nesta instituição.
          </p>
        )}

        {consultationResults && consultationResults.length > 0 && (
          <div className="overflow-hidden rounded-lg border border-border divide-y divide-border">
            {consultationResults.map(item => (
              <button
                key={item.stationId}
                type="button"
                disabled={busy}
                onClick={() => review(item.stationId, item.studentId)}
                className="flex w-full cursor-pointer items-center justify-between gap-4 bg-card px-4 py-3.5 text-left transition-colors duration-150 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="truncate text-sm font-medium text-foreground">
                    {item.stationTitle}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {item.examTitle} · {finalizedDate.format(new Date(item.finalizedAt))}
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-primary">
                  Visualizar
                  <ChevronRight className="size-4" />
                </span>
              </button>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )

  if (expired && !connected && prepared) {
    return (
      <div className="min-h-screen bg-background">
        {header(busy, navigation)}
        <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
          <Alert variant="warning" role="status">
            <Lock />
            <AlertDescription>O acesso offline expirou. Reconecte para recuperar a avaliação.</AlertDescription>
          </Alert>
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      {!assessment && header(busy, navigation)}

      <main
        hidden={Boolean(assessment)}
        className={cn('mx-auto w-full px-4 pt-8 sm:px-6 sm:py-10', station ? 'max-w-4xl pb-16' : 'max-w-6xl dashboard-content')}
      >
        {error && (
          <Alert variant="destructive" role="alert" className="mb-6">
            <AlertCircle />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div hidden={Boolean(station || assessment)}>
          <ExaminerDashboard
            section={section}
            entries={dashboard}
            connected={connected}
            busy={busy}
            onOpen={loadEligible}
            onReview={(item, student) => review(item.id, student.id)}
            onReload={loadDashboard}
            consultation={consultation}
          />
        </div>

        {!assessment && station && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{station.title}</h1>
                <p className="text-sm text-muted-foreground">{station.examTitle}</p>
              </div>
              <Button variant="outline" disabled={busy} onClick={backToStations}>
                <ArrowLeft /> Voltar às estações
              </Button>
            </div>
            <Card aria-labelledby="identify">
              <CardHeader>
                <CardTitle id="identify">Identificar estudante</CardTitle>
                <CardDescription>
                  Selecione o estudante elegível na lista abaixo ou busque diretamente pela matrícula.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {!eligible && busy && (
                  <div className="space-y-2.5" aria-hidden="true">
                    <Skeleton className="h-11 w-full" />
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-16 w-full" />
                  </div>
                )}

                {eligible && eligible.length > 0 && (
                  <div className="space-y-3">
                    <div className="space-y-2">
                      <Label htmlFor="student-filter">Filtrar por nome ou matrícula</Label>
                      <div className="relative">
                        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-zinc-400" />
                        <Input
                          id="student-filter"
                          type="search"
                          value={studentFilter}
                          autoComplete="off"
                          placeholder="Buscar estudante na lista…"
                          disabled={busy}
                          className="pl-10"
                          onChange={event => {
                            setStudentFilter(event.target.value)
                            setSelection(undefined)
                            setError('')
                          }}
                        />
                      </div>
                    </div>

                    <ul
                      className="max-h-80 overflow-y-auto rounded-lg border border-border divide-y divide-border"
                      aria-label="Estudantes elegíveis"
                    >
                      {filteredStudents?.map(item => {
                        const selected = selection?.student.id === item.id
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              disabled={busy}
                              aria-pressed={selected}
                              onClick={() => {
                                setSelection({ student: item })
                                setError('')
                              }}
                              className={cn(
                                'flex w-full cursor-pointer items-center justify-between gap-4 px-4 py-3.5 text-left transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50',
                                selected ? 'bg-accent text-accent-foreground' : 'bg-card hover:bg-zinc-50',
                              )}
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="truncate text-sm font-medium text-foreground">{item.name}</div>
                                <div className="text-xs text-muted-foreground">
                                  Matrícula {item.registration}
                                </div>
                              </div>
                              <Badge variant={selected ? 'default' : 'outline'}>
                                {selected && <Check className="size-3" />}
                                {selected ? 'Selecionado' : 'Selecionar'}
                              </Badge>
                            </button>
                          </li>
                        )
                      })}
                    </ul>

                    {filteredStudents?.length === 0 && (
                      <p className="text-sm text-muted-foreground" role="status">
                        Nenhum estudante corresponde ao filtro.
                      </p>
                    )}
                  </div>
                )}

                {eligible?.length === 0 && (
                  <p className="text-sm text-muted-foreground" role="status">
                    Nenhum estudante elegível nesta estação.
                  </p>
                )}

                {!eligible && !busy && (
                  <Button variant="outline" onClick={() => loadEligible(station)}>
                    <RefreshCw />
                    Tentar carregar a lista
                  </Button>
                )}

                {selection && (
                  <div className="flex flex-col justify-between gap-4 rounded-xl border border-accent-border bg-accent/70 p-4 sm:flex-row sm:items-center">
                    <div className="flex items-start gap-3">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                        <UserCheck className="size-5" />
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-foreground">{selection.student.name}</div>
                        <div className="text-xs text-muted-foreground">
                          Matrícula {selection.student.registration}
                        </div>
                      </div>
                    </div>
                    <Button onClick={start} disabled={busy} className="sm:w-auto">
                      {busy && <Loader2 className="animate-spin" />}
                      Confirmar estudante
                    </Button>
                  </div>
                )}

                <Separator />

                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
                    <ChevronDown className="size-4 transition-transform duration-150 group-open:rotate-180" />
                    {tenant ? 'Buscar pelo código do estudante' : 'Buscar pela matrícula'}
                  </summary>
                  <form className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={search}>
                    <div className="flex-1 space-y-2">
                      <Label htmlFor="manual-registration">
                        {tenant ? 'Código do estudante' : 'Matrícula'}
                      </Label>
                      <Input
                        id="manual-registration"
                        required
                        value={registration}
                        autoComplete="off"
                        maxLength={64}
                        placeholder={tenant ? 'Código institucional' : 'DEMO-001'}
                        disabled={busy}
                        onChange={event => {
                          setRegistration(event.target.value)
                          setSelection(undefined)
                          setError('')
                        }}
                      />
                    </div>
                    <Button type="submit" variant="secondary" disabled={busy || !registration.trim()}>
                      <Search />
                      Buscar
                    </Button>
                  </form>
                </details>

                {pending && (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
                    <Loader2 className="size-3.5 animate-spin" />
                    {pending}
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </main>

      {assessment && summary && (
        <>
          <AssessmentWorkspace
            key={`${assessment.station.id}:${assessment.student.id}`}
            assessment={assessment}
            summary={summary}
            busy={busy}
            locked={busy || finalized || confirming || closed || conflict || expired || (!connected && !prepared)}
            connected={connected}
            connectionState={connectionState}
            onRetryConnection={retryConnection}
            finalized={finalized}
            closed={closed}
            saving={busy || syncing}
            awaitingAnswerConfirmation={awaitingAnswerConfirmation}
            saveStatus={(pending === savingAnswer ? '' : pending) || (finalized ? 'Finalização confirmada pelo servidor' :
              conflict ? 'Conflito de sincronização' : expired ? 'Acesso offline expirado' :
                saveFailed ? 'Salvamento sem confirmação' :
                  showLocalDraftWarning && remaining ? 'Rascunho salvo neste dispositivo' :
                    !connected ? 'Sem conexão' : closed ? 'Rascunho disponível para consulta' : undefined)}
            backLabel={section === 'reports' ? 'Voltar a notas e relatórios' : 'Voltar às estações'}
            leaveBlocked={leaveBlocked}
            switchBlocked={leaveBlocked || !connected}
            onBack={backToStations}
            onSelectStudent={openStudentPicker}
            onAnswer={save}
            onConfirm={() => { setError(''); setConfirming(true) }}
            canFinalize={!blockedFinalization && count === total && summary.score !== null}
            finalizationHint={saveFailed ? 'Recarregue para conferir as respostas.' :
              !connected ? 'Reconecte para finalizar.' :
                blockedFinalization && showLocalDraftWarning ? 'Aguarde a confirmação das respostas.' :
                  count < total ? 'Responda aos critérios pendentes.' :
                    summary.score === null ? 'O checklist precisa ter uma pontuação máxima positiva.' : undefined}
            notesEditor={scope && (!finalized && !closed ? (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Observação adicional (opcional)</CardTitle>
                    <CardDescription>
                      Comentário clínico para conferência e devolutiva, sujeito à política institucional de visibilidade.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <textarea
                      aria-label="Observação adicional"
                      rows={3}
                      maxLength={2000}
                      disabled={busy || confirming || conflict || expired || !connected}
                      value={notesDraft}
                      onChange={e => setNotesDraft(e.target.value)}
                      placeholder="Registre observações relevantes sobre o desempenho do estudante..."
                      className="flex w-full rounded-lg border border-input bg-card px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-primary disabled:cursor-not-allowed disabled:bg-zinc-50"
                    />
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs text-muted-foreground">{notesDirty ? 'Salve a observação para voltar ou trocar de estudante.' : `${notesDraft.length} / 2000`}</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy || confirming || conflict || expired || !connected || syncing || Boolean(remaining) || !notesDirty}
                        onClick={saveNotes}
          >
            Salvar observação
          </Button>
        </div>
      </CardContent>
    </Card>
  ) : assessment.notes ? (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Observações do examinador</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="whitespace-pre-wrap text-sm text-foreground">{assessment.notes}</p>
      </CardContent>
    </Card>
  ) : null)}
            syncWarning={prepared && !finalized && showLocalDraftWarning && (
              <Alert variant={conflict ? 'destructive' : 'warning'} role={conflict || syncError ? 'alert' : 'status'}>
                <AlertCircle />
                <AlertDescription className="space-y-3">
                  <p>{syncError || (remaining > 0
                    ? `${remaining} ${remaining === 1 ? 'alteração' : 'alterações'} aguardando confirmação do servidor.`
                    : 'Reconecte para enviar a avaliação ao servidor.')}</p>
                  {discarding ? (
                    <div className="flex flex-wrap gap-2">
                      <p className="w-full">As alterações ainda não confirmadas serão descartadas.</p>
                      <Button size="sm" variant="outline" onClick={() => setDiscarding(false)}>Cancelar</Button>
                      <Button size="sm" variant="destructive" disabled={!connected || busy} onClick={() => void discardLocal()}>
                        Descartar e carregar versão do servidor
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" disabled={!connected || syncing || busy}
                        onClick={() => void synchronize(true)}>Tentar sincronizar</Button>
                      {conflict && <Button size="sm" variant="outline" disabled={!connected || busy}
                        onClick={() => setDiscarding(true)}>Descartar alterações locais</Button>}
                    </div>
                  )}
                </AlertDescription>
              </Alert>
            )}
          >
            {error && !confirming && !pickerOpen && (
              <Alert variant="destructive" role="alert">
                <AlertCircle /><AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            {saveFailed && !notesDirty && (
              <Button variant="outline" onClick={() => location.reload()}>
                <RefreshCw /> Recarregar avaliação
              </Button>
            )}
            {storageError && <Alert variant="warning" role="status">
              <AlertCircle /><AlertDescription>{storageError}</AlertDescription>
            </Alert>}
            {closed && !finalized && (
              <Alert variant="warning" role="status">
                <Lock />
                <AlertDescription>
                  A prova está fechada. O rascunho está disponível apenas para consulta.
                </AlertDescription>
              </Alert>
            )}
          </AssessmentWorkspace>
          {confirming && (
            <EvaluationReview
              assessment={assessment} summary={summary} notes={notesDraft} busy={busy}
              blocked={blockedFinalization} error={error}
              onCancel={() => { setConfirming(false); setError('') }} onSubmit={finalize}
            />
          )}
          {pickerOpen && (
            <EvaluationStudentPicker
              current={assessment.student.id} roster={roster} notice={completionNotice} loading={busy}
              closed={closed} canOpen={connected && !leaveBlocked} error={error}
              onClose={() => { setPickerOpen(false); setError('') }}
              onRetry={openStudentPicker} onOpen={switchStudent}
            />
          )}
        </>
      )}
    </div>
  )
}

type Institution = { id: number; name: string; canEvaluate: boolean; canCoordinate: boolean }

function AuthenticatedApp() {
  const [account, setAccount] = useState<string>()
  const [offlineStart, setOfflineStart] = useState<PreparedDraft>()
  const [institutions, setInstitutions] = useState<Institution[] | null>(null)
  const [institution, setInstitution] = useState<Institution>()
  const [pending, setPending] = useState(true)
  const [coordinate, setCoordinate] = useState(false)
  const [error, setError] = useState('')

  async function loadInstitutions() {
    const available = await signedRequest<Institution[]>('/institutions')
    const current = activeAccount()
    setAccount(current)
    setOfflineStart(undefined)
    const previous = Number(new URLSearchParams(location.search).get('instituicao'))
    const restored = available.find(item => item.id === previous)
    setInstitutions(available)
    if (restored) {
      setInstitution(restored)
      const assessmentInUrl = new URLSearchParams(location.search).has('estacao')
      setCoordinate(restored.canCoordinate && (!restored.canEvaluate || !assessmentInUrl))
    } else if (available.length === 1) {
      choose(available[0])
    }
  }

  function choose(item: Institution) {
    history.replaceState(null, '', '?instituicao=' + item.id)
    setInstitution(item)
    setCoordinate(item.canCoordinate)
  }

  useEffect(() => {
    async function restore() {
      try {
        await refresh()
        await loadInstitutions()
      } catch (failure) {
        if (unavailable(failure)) {
          const cached = await restoreDraft(new URLSearchParams(location.search)).catch(() => undefined)
          if (cached && cached.lease.account === lastAccount()) {
            setAccount(cached.lease.account)
            setOfflineStart(cached)
            setInstitution({ id: cached.lease.tenant, name: cached.lease.institution, canEvaluate: true, canCoordinate: false })
            return
          }
        }
        if (failure instanceof HttpError && failure.status === 401) {
          await clearLease().catch(() => {})
        } else {
          setError(failure instanceof Error ? failure.message : 'Não foi possível restaurar a sessão.')
        }
      } finally {
        setPending(false)
      }
    }
    void restore()
    const onStorage = (event: StorageEvent) => {
      if (endedEvent(event)) closeSession('A sessão foi alterada em outra aba.')
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  async function enter(email: string, password: string, keepSignedIn: boolean) {
    if (pending) return
    setPending(true)
    setError('')
    try {
      await login(email, password, keepSignedIn)
      await clearLease().catch(() => {})
      await loadInstitutions()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível entrar.')
    } finally {
      setPending(false)
    }
  }

  function closeSession(message = '', clearLocation = false) {
    if (clearLocation) history.replaceState(null, '', '/')
    void clearLease().catch(() => {})
    setAccount(undefined)
    setOfflineStart(undefined)
    setInstitutions(null)
    setInstitution(undefined)
    setError(message)
  }

  async function exit() {
    if (pending) return
    setPending(true)
    const remoteLogout = logout()
    closeSession('', true)
    try {
      await remoteLogout
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível sair. Tente novamente.')
    } finally {
      setPending(false)
    }
  }

  const switchInstitution =
    institutions && institutions.length > 1
      ? () => {
          history.replaceState(null, '', '/')
          void clearLease().catch(() => {})
          setInstitution(undefined)
          setError('')
        }
      : undefined
  const changeRole =
    institution?.canCoordinate && institution.canEvaluate
      ? () => {
          history.replaceState(null, '', '?instituicao=' + institution.id)
          void clearLease().catch(() => {})
          setCoordinate(!coordinate)
        }
      : undefined
  const header = (
    sectionBusy = false,
    navigation?: ExaminerNavigation,
    sectionNavigation?: ReactNode,
    connection?: HeaderConnection,
    settings?: HeaderSettings,
  ) => (
    <Header
      institution={institution?.name}
      accountEmail={currentAccountEmail()}
      onSwitch={switchInstitution}
      roleAction={coordinate ? 'Avaliar' : 'Preparar prova'}
      onRole={changeRole}
      onLogout={institutions || institution ? () => void exit() : undefined}
      busy={pending || sectionBusy}
      navigation={navigation}
      sectionNavigation={sectionNavigation}
      connection={connection}
      settings={settings}
    />
  )

  if (institution) {
    return (
      <>
        {error && (
          <div className="mx-auto w-full max-w-4xl px-4 pt-4 sm:px-6">
            <Alert variant="destructive" role="alert">
              <AlertCircle />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          </div>
        )}
        {coordinate ? (
          <Management
            key={institution.id}
            tenant={institution.id}
            header={(busy, sections, connection, settings) => header(busy, undefined, sections, connection, settings)}
            onSessionEnded={closeSession}
          />
        ) : (
          <AssessmentApp
            key={institution.id}
            tenant={institution.id}
            request={institutionRequest(institution.id, account)}
            scope={account ? { account, tenant: institution.id, institution: institution.name } : undefined}
            offlineStart={offlineStart}
            header={header}
            onSessionEnded={closeSession}
          />
        )}
      </>
    )
  }

  if (!institutions) return <Login pending={pending} error={error} onLogin={enter} />

  return (
    <div className="min-h-screen bg-background">
      {header()}
      <main className="mx-auto w-full max-w-md px-4 py-12 sm:px-6 sm:py-16">
        {error && (
          <Alert variant="destructive" role="alert" className="mb-6">
            <AlertCircle />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">Selecionar instituição</h1>
            <p className="text-sm text-muted-foreground">
              Escolha o ambiente institucional em que você deseja atuar.
            </p>
          </div>
          {institutions.length === 0 ? (
            <Card>
              <CardContent className="flex items-center gap-3 py-6 text-sm text-muted-foreground">
                <Users className="size-4" />
                Você não tem vínculos ativos.
              </CardContent>
            </Card>
          ) : (
            <div className="overflow-hidden rounded-xl border border-border bg-card divide-y divide-border">
              {institutions.map(item => (
                <button
                  key={item.id}
                  type="button"
                  disabled={pending}
                  onClick={() => choose(item)}
                  className="flex w-full cursor-pointer items-center justify-between gap-4 px-5 py-4 text-left transition-colors duration-150 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="font-medium text-foreground">{item.name}</span>
                  <span className="inline-flex items-center gap-1 text-sm font-medium text-primary">
                    Selecionar
                    <ChevronRight className="size-4" />
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}

if (offlineEnabled && navigator.onLine) {
  void prepareShell().catch(() => {})
}

const authenticated = import.meta.env.MODE === 'authenticated'
createRoot(document.getElementById('root')!).render(
  <>
    {authenticated ? (
      <AuthenticatedApp />
    ) : (
      <AssessmentApp
        request={demoRequest}
        header={(busy, navigation) => <Header home busy={busy} navigation={navigation} />}
      />
    )}
    <Toaster />
  </>,
)
