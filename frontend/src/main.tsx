import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  FileCheck2,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  SlidersHorizontal,
  UserCheck,
  Users,
} from 'lucide-react'
import { assessmentPath, demoRequest, institutionRequest } from './api'
import type { ApiRequest, Assessment, Station, Student } from './api'
import { HttpError, activeAccount, endedEvent, lastAccount, login, logout, refresh, signedRequest, unavailable } from './session'
import {
  clearLease, displayDraft, enqueue, finalizeDraft, forgetDraft, LocalDraftChanged, offlineEnabled,
  pendingDraft, prepareDraft, prepareShell, restoreDraft, syncDraft,
} from './offlineDraft'
import type { DraftScope, PreparedDraft } from './offlineDraft'
import Management from './Management'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import './style.css'

const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })
const scoreFormat = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

type FinalizedAssessment = {
  stationId: number
  studentId: number
  stationTitle: string
  examTitle: string
  finalizedAt: string
}
const finalizedDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

function searchable(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR')
}

function Header({
  institution,
  onSwitch,
  onLogout,
  busy,
  home,
  roleAction,
  onRole,
}: {
  institution?: string
  onSwitch?: () => void
  onLogout?: () => void
  busy?: boolean
  home?: boolean
  roleAction?: string
  onRole?: () => void
}) {
  const brand = (
    <span className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight text-foreground">
      <span className="flex size-7 items-center justify-center rounded-md bg-zinc-900 text-xs font-bold text-white">
        eo
      </span>
      <span>
        easy<span className="text-primary">osce</span>
      </span>
    </span>
  )

  return (
    <header className="border-b border-border bg-card">
      <div className="mx-auto flex min-h-14 w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
        <div className="flex items-center gap-3">
          {home ? (
            <a href="/" className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              {brand}
            </a>
          ) : (
            brand
          )}
          <Badge variant="secondary" className="hidden sm:inline-flex">
            {institution || 'Demonstração · Dados fictícios'}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary" className="sm:hidden">
            {institution || 'Demonstração'}
          </Badge>
          {onRole && (
            <Button variant="outline" size="sm" onClick={onRole} disabled={busy}>
              <SlidersHorizontal />
              {roleAction}
            </Button>
          )}
          {onSwitch && (
            <Button variant="outline" size="sm" onClick={onSwitch} disabled={busy}>
              <Building2 />
              Trocar instituição
            </Button>
          )}
          {onLogout && (
            <Button variant="ghost" size="sm" onClick={onLogout} disabled={busy}>
              <LogOut />
              Sair
            </Button>
          )}
        </div>
      </div>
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
  header: (busy: boolean) => React.ReactNode
  onSessionEnded?: (message: string) => void
  scope?: DraftScope
  offlineStart?: PreparedDraft
}) {
  const [stations, setStations] = useState<Station[]>([])
  const [stationsLoaded, setStationsLoaded] = useState(false)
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
  const [expired, setExpired] = useState(false)
  const syncInFlight = useRef(false)
  const [pending, setPending] = useState('Carregando…')
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [consultationCode, setConsultationCode] = useState('')
  const [consultationResults, setConsultationResults] = useState<FinalizedAssessment[]>()
  const [notesDraft, setNotesDraft] = useState('')

  useEffect(() => {
    setNotesDraft(assessment?.notes ?? '')
  }, [assessment?.station.id, assessment?.student.id, assessment?.notes])

  async function run(label: string, work: () => Promise<void>, onFailure?: () => void) {
    setPending(label)
    setError('')
    try {
      await work()
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Ocorreu um erro. Tente novamente.'
      setError(message)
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
      try {
        if (offlineStart) return
        setStations(await request<Station[]>(''))
        const params = new URLSearchParams(location.search)
        const stationId = Number(params.get('estacao'))
        const studentId = Number(params.get('estudante'))
        if (Number.isSafeInteger(stationId) && stationId > 0 && Number.isSafeInteger(studentId) && studentId > 0) {
          try {
            await adoptServer(await request<Assessment>(assessmentPath(stationId, studentId)))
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
      } finally {
        setStationsLoaded(true)
      }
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
    } catch (failure) {
      const rejected = failure instanceof HttpError && [404, 409, 422].includes(failure.status)
      if (rejected) setConflict(true)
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
  }

  function save(position: number, optionId: number) {
    if (!assessment || pending || expired || conflict) return
    const path = assessmentPath(assessment.station.id, assessment.student.id)
    void run(prepared ? 'Salvando no dispositivo…' : 'Salvando resposta…', async () => {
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

  const blockedFinalization = saveFailed || Boolean(prepared && (!connected || remaining || syncing || conflict || expired))

  function saveNotes() {
    if (!assessment || !scope || pending || finalized || closed) return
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
    if (!assessment || pending || blockedFinalization) return
    const path = assessmentPath(assessment.station.id, assessment.student.id)
    void run('Finalizando…', async () => {
      try {
        const submit = () => request<Assessment>(path + '/finalization', 'PUT',
          scope ? { revision: assessment.revision } : undefined)
        const view = prepared ? await finalizeDraft(prepared.lease, assessment.revision, submit) : await submit()
        setAssessment(view)
        setPrepared(undefined)
        setConfirming(false)
      } catch (failure) {
        if (prepared && (failure instanceof LocalDraftChanged || (failure instanceof HttpError && failure.status === 409))) {
          setConflict(true)
          setSyncError(failure.message)
          setConfirming(false)
          return
        }
        throw failure
      }
    })
  }

  const count = assessment ? Object.keys(assessment.answers).length : 0
  const total = assessment?.criteria.length ?? 0
  const progressValue = total > 0 ? Math.round((count / total) * 100) : 0
  const finalized = Boolean(assessment?.finalizedAt)
  const closed = assessment?.station.status !== 'OPEN'
  const busy = Boolean(pending)
  const filter = searchable(studentFilter.trim())
  const filteredStudents = eligible?.filter(
    student => searchable(student.name).includes(filter) || searchable(student.registration).includes(filter),
  )

  if (expired && !connected && prepared) {
    return (
      <div className="min-h-screen bg-background">
        {header(busy)}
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
      {header(busy)}

      {assessment && (
        <div className="sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur-xs">
          <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-1.5 px-4 py-3 sm:px-6">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-sm font-semibold text-foreground">{assessment.student.name}</span>
              <Badge variant="outline" className="font-mono text-xs font-medium text-muted-foreground">
                {assessment.student.registration}
              </Badge>
            </div>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{assessment.station.title}</span>
              <span className="text-zinc-300">·</span>
              <span>v{assessment.station.version}</span>
            </div>
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-4xl px-4 py-8 pb-16 sm:px-6 sm:py-10">
        {error && (
          <Alert variant="destructive" role="alert" className="mb-6">
            <AlertCircle />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!assessment && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                  Avaliação prática
                </h1>
                <p className="text-sm text-muted-foreground" role="status">
                  {station
                    ? station.title
                    : pending ||
                      (stations.length
                        ? 'Selecione a estação que você vai avaliar.'
                        : 'Nenhuma estação disponível.')}
                </p>
              </div>
              {station && (
                <Button variant="outline" disabled={busy} onClick={backToStations}>
                  <ArrowLeft />
                  Voltar às estações
                </Button>
              )}
            </div>

            {!station && (
              <div className="space-y-6">
                {!stationsLoaded && busy ? (
                  <div className="space-y-3" aria-hidden="true">
                    <Skeleton className="h-20 w-full rounded-xl" />
                    <Skeleton className="h-20 w-full rounded-xl" />
                  </div>
                ) : stations.length > 0 ? (
                  <div className="overflow-hidden rounded-xl border border-border bg-card divide-y divide-border">
                    {stations.map(item => {
                      const open = item.status === 'OPEN'
                      return (
                        <button
                          key={item.id}
                          type="button"
                          disabled={!open || busy}
                          onClick={() => loadEligible(item)}
                          className={cn(
                            'flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors duration-150',
                            open
                              ? 'cursor-pointer hover:bg-zinc-50 active:bg-zinc-100/80'
                              : 'cursor-not-allowed bg-zinc-50/60 opacity-65',
                          )}
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="truncate text-base font-medium text-foreground">{item.title}</div>
                            <div className="truncate text-sm text-muted-foreground">{item.examTitle}</div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2.5">
                            <Badge variant={open ? 'success' : 'secondary'}>
                              {open ? 'Aberta' : 'Indisponível'}
                            </Badge>
                            {open && <ChevronRight className="size-4 text-muted-foreground" />}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <Card>
                    <CardContent className="flex flex-col items-start gap-3 py-8">
                      <p className="text-sm text-muted-foreground">
                        Nenhuma estação aberta está disponível para avaliação no momento.
                      </p>
                      {error && !pending && (
                        <Button variant="outline" onClick={() => location.reload()}>
                          <RefreshCw />
                          Recarregar estações
                        </Button>
                      )}
                    </CardContent>
                  </Card>
                )}

                {tenant && (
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
                              onClick={() =>
                                void run('Abrindo avaliação…', async () => {
                                  showAssessment(
                                    await request<Assessment>(assessmentPath(item.stationId, item.studentId)),
                                  )
                                })
                              }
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
                )}
              </div>
            )}

            {station && (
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
                    <div className="flex flex-col justify-between gap-4 rounded-xl border border-blue-200 bg-accent/70 p-4 sm:flex-row sm:items-center">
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
            )}
          </div>
        )}

        {assessment && (
          <div className="space-y-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                  {finalized ? 'Avaliação finalizada' : 'Checklist da estação'}
                </h1>

                <Badge role="status" variant={
                  conflict || saveFailed ? 'destructive' : pending || syncing ? 'secondary' :
                    !finalized && prepared && (remaining || !connected || expired) ? 'warning' : 'success'
                }>
                  {pending || syncing ? <Loader2 className="size-3.5 animate-spin" /> :
                    conflict || saveFailed ? <AlertCircle className="size-3.5" /> : <CheckCircle2 className="size-3.5" />}
                  {pending || (finalized ? 'Finalização confirmada pelo servidor' :
                    conflict ? 'Conflito de sincronização' : expired ? 'Acesso offline expirado' :
                      syncing ? 'Sincronizando respostas…' : saveFailed ? 'Salvamento sem confirmação' :
                        remaining ? 'Rascunho salvo neste dispositivo' :
                          prepared && !connected ? 'Sem conexão' : 'Rascunho salvo no servidor')}
                </Badge>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-foreground">
                    {count} de {total} critérios respondidos
                  </span>
                  <span className="text-muted-foreground">{progressValue}%</span>
                </div>
                <Progress value={progressValue} aria-label="Critérios respondidos" />
              </div>
            </div>

            {storageError && <Alert variant="warning" role="status">
              <AlertCircle /><AlertDescription>{storageError}</AlertDescription>
            </Alert>}

            {prepared && !finalized && (remaining > 0 || !connected || conflict || expired || syncError) && (
              <Alert variant={conflict ? 'destructive' : 'warning'} role="status">
                <AlertCircle />
                <AlertDescription className="space-y-3">
                  <p>{syncError || (remaining > 0
                    ? `${remaining} alteração(ões) aguardando confirmação do servidor.`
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

            {assessment.score !== null && (
              <Card aria-label="Resultado interno" className="border-emerald-200 bg-emerald-50/40">
                <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                      <FileCheck2 className="size-4 text-emerald-600" />
                      Pontuação da estação
                    </div>
                    <p className="text-sm text-emerald-800/80">
                      Conferência interna · Checklist versão {assessment.station.version}
                    </p>
                  </div>
                  <div className="text-3xl font-semibold tracking-tight text-emerald-950">
                    {scoreFormat.format(assessment.score)}{' '}
                    <span className="text-base font-normal text-emerald-800/75">/ 10</span>
                  </div>
                </CardContent>
              </Card>
            )}

            {closed && !finalized && (
              <Alert variant="warning" role="status">
                <Lock />
                <AlertDescription>
                  A prova está fechada. O rascunho está disponível apenas para consulta.
                </AlertDescription>
              </Alert>
            )}

            <div className="space-y-3">
              {assessment.criteria.map(criterion => {
                const selectedOptionId = assessment.answers[criterion.position]
                const selectedOption = criterion.options.find(opt => opt.id === selectedOptionId)
                const isAnswered = selectedOption !== undefined
                const isZeroSelected = isAnswered && selectedOption.points === 0
                const locallyPending = prepared?.data.queue.some(change => change.position === criterion.position)
                const locked = busy || finalized || confirming || closed || conflict || expired

                return (
                  <fieldset
                    key={criterion.position}
                    disabled={locked}
                    className="rounded-xl border border-border bg-card p-5 transition-colors duration-150"
                  >
                    <div className="mb-3.5 flex flex-wrap items-start justify-between gap-2">
                      <legend className="text-sm font-semibold leading-snug text-foreground sm:text-base">
                        <span className="mr-2 font-mono text-xs font-medium text-muted-foreground">
                          {String(criterion.position).padStart(2, '0')}
                        </span>
                        {criterion.label}
                      </legend>

                      {isAnswered ? (
                        <Badge variant={locallyPending ? 'warning' : isZeroSelected ? 'neutral' : 'success'}>
                          <Check className="size-3" />
                          {locallyPending ? 'Neste dispositivo' : 'Salvo'} · {decimal.format(selectedOption.points)}{' '}
                          {selectedOption.points === 1 ? 'pt' : 'pts'}
                        </Badge>
                      ) : (
                        <Badge variant="warning">
                          <Clock className="size-3" />
                          Pendente
                        </Badge>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      {criterion.options.map(option => {
                        const checked = selectedOptionId === option.id
                        const zeroOption = option.points === 0

                        return (
                          <label
                            key={option.id}
                            className={cn(
                              'relative flex min-h-14 items-center justify-between gap-3 rounded-lg border px-3.5 py-3 text-sm transition-colors duration-150',
                              locked ? 'cursor-default' : 'cursor-pointer',
                              checked && zeroOption
                                ? 'border-zinc-900 bg-zinc-100 text-zinc-950 font-medium'
                                : checked
                                  ? 'border-primary bg-accent text-accent-foreground font-medium'
                                  : locked
                                    ? 'border-border bg-zinc-50/50 text-muted-foreground'
                                    : 'border-border bg-card text-foreground hover:border-zinc-300 hover:bg-zinc-50',
                            )}
                          >
                            <input
                              type="radio"
                              name={'criterion-' + criterion.position}
                              checked={checked}
                              onChange={() => save(criterion.position, option.id)}
                              className="sr-only"
                            />
                            <span className="flex items-center gap-2.5">
                              <span
                                className={cn(
                                  'flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors duration-150',
                                  checked && zeroOption
                                    ? 'border-zinc-900 bg-zinc-900 text-white'
                                    : checked
                                      ? 'border-primary bg-primary text-white'
                                      : 'border-zinc-300 bg-card',
                                )}
                                aria-hidden="true"
                              >
                                {checked && <Check className="size-2.5 stroke-[3]" />}
                              </span>
                              <span className="leading-snug">{option.label}</span>
                            </span>

                            <span
                              className={cn(
                                'shrink-0 rounded-md px-2 py-0.5 text-xs font-medium',
                                checked && zeroOption
                                  ? 'bg-zinc-900 text-white'
                                  : checked
                                    ? 'bg-primary text-white'
                                    : 'bg-zinc-100 text-muted-foreground',
                              )}
                            >
                              {decimal.format(option.points)}{' '}
                              {option.points === 1 ? 'ponto' : 'pontos'}
                            </span>
                          </label>
                        )
                      })}
                    </div>
                  </fieldset>
                )
              })}
            </div>

            {scope && (!finalized && !closed ? (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Observações da avaliação (opcional)</CardTitle>
                  <CardDescription>
                    Comentário clínico para conferência e devolutiva, sujeito à política institucional de visibilidade.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <textarea
                    aria-label="Observações da avaliação"
                    rows={3}
                    maxLength={2000}
                    disabled={busy || confirming || conflict || expired || !connected}
                    value={notesDraft}
                    onChange={e => setNotesDraft(e.target.value)}
                    placeholder="Registre observações relevantes sobre o desempenho do estudante..."
                    className="flex w-full rounded-lg border border-input bg-card px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-primary/20 disabled:cursor-not-allowed disabled:bg-zinc-50"
                  />
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-muted-foreground">{notesDraft.length} / 2000</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy || confirming || conflict || expired || !connected || notesDraft === (assessment.notes ?? '')}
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

            {finalized && (
              <div className="flex justify-end pt-2">
                <Button variant="outline" onClick={backToStations}>
                  <ArrowLeft />
                  Voltar às estações
                </Button>
              </div>
            )}

            {!finalized && !closed && (
              <Card>
                <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
                  {confirming ? (
                    <>
                      <p className="text-sm font-medium text-foreground">
                        Confirma o envio? As respostas ficarão disponíveis apenas para consulta.
                      </p>
                      <div className="flex flex-col gap-2 sm:flex-row sm:shrink-0">
                        <Button variant="outline" disabled={busy} onClick={() => setConfirming(false)}>
                          Voltar ao checklist
                        </Button>
                        <Button disabled={busy || blockedFinalization} onClick={finalize}>
                          {busy ? <Loader2 className="animate-spin" /> : <ClipboardCheck />}
                          Confirmar finalização
                        </Button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="text-sm text-muted-foreground">
                        {saveFailed
                          ? 'Recarregue a avaliação para conferir as respostas salvas.'
                          : blockedFinalization
                            ? 'Aguarde a confirmação das respostas para finalizar.'
                            : count < total
                              ? 'Responda aos critérios pendentes para finalizar.'
                              : 'Todos os critérios foram respondidos e salvos no servidor.'}
                      </p>
                      <div className="flex flex-col gap-2 sm:flex-row sm:shrink-0">
                        {saveFailed && (
                          <Button variant="outline" onClick={() => location.reload()}>
                            <RefreshCw />
                            Recarregar avaliação
                          </Button>
                        )}
                        <Button
                          disabled={busy || count !== total || blockedFinalization}
                          onClick={() => setConfirming(true)}
                        >
                          <ClipboardCheck />
                          Finalizar avaliação
                        </Button>
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </main>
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
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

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

  async function enter(event: FormEvent) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setError('')
    try {
      await login(email, password)
      await clearLease().catch(() => {})
      setPassword('')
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
  const header = (assessmentBusy = false) => (
    <Header
      institution={institution?.name}
      onSwitch={switchInstitution}
      roleAction={coordinate ? 'Avaliar' : 'Preparar prova'}
      onRole={changeRole}
      onLogout={institutions || institution ? () => void exit() : undefined}
      busy={pending || assessmentBusy}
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
          <Management key={institution.id} tenant={institution.id} header={header} onSessionEnded={closeSession} />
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

        {institutions ? (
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
        ) : (
          <Card>
            <CardHeader>
              <CardTitle className="text-xl">Acesso do avaliador</CardTitle>
              <CardDescription>
                Entre com suas credenciais institucionais para avaliar ou preparar provas OSCE.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form className="space-y-4" onSubmit={enter}>
                <div className="space-y-2">
                  <Label htmlFor="login-email">E-mail</Label>
                  <Input
                    id="login-email"
                    type="email"
                    autoComplete="username"
                    value={email}
                    required
                    maxLength={320}
                    placeholder="avaliador@faculdade.edu.br"
                    disabled={pending}
                    onChange={event => setEmail(event.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="login-password">Senha</Label>
                  <Input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    required
                    maxLength={256}
                    disabled={pending}
                    onChange={event => setPassword(event.target.value)}
                  />
                </div>
                <Button type="submit" className="w-full" disabled={pending}>
                  {pending && <Loader2 className="animate-spin" />}
                  {pending ? 'Aguarde…' : 'Entrar'}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  )
}

if (offlineEnabled && navigator.onLine) {
  void prepareShell().catch(() => {})
}

const authenticated = import.meta.env.MODE === 'authenticated'
createRoot(document.getElementById('root')!).render(
  authenticated ? <AuthenticatedApp /> : <AssessmentApp request={demoRequest} header={() => <Header home />} />,
)
