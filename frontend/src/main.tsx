import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  CloudCheck,
  CloudUpload,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react'
import { assessmentPath, demoRequest, institutionRequest } from './api'
import type {
  ApiRequest,
  Assessment,
  DashboardStation,
  DashboardStudent,
  OfflinePack,
  OfflineSubmissionPayload,
  Station,
  Student,
} from './api'
import {
  HttpError,
  activeAccount,
  currentAccountEmail,
  endedEvent,
  lastAccount,
  login,
  logout,
  refresh,
  signedRequest,
  unavailable,
} from './session'
import {
  LocalDraftChanged,
  clearAllLeases,
  clearLease,
  commitOfflineFinalization,
  countAccountPending,
  discardConflictRecord,
  discardEditingDraft,
  displayDraft,
  displayRecord,
  drainPendingSubmissions,
  enqueue,
  finalizeDraft,
  forgetDraft,
  getStationLease,
  isPendingOrDirty,
  listAccountAssessments,
  loadLocalAssessment,
  loadStationPack,
  offlineEnabled,
  openLocalAssessment,
  pendingDraft,
  prepareDraft,
  prepareShell,
  restoreOfflineSession,
  saveLocalAnswer,
  saveLocalNotes,
  saveStationPack,
  setActiveStationStudent,
  syncDraft,
} from './offlineDraft'
import type {
  DraftScope,
  LocalAssessmentRecord,
  PreparedDraft,
  RestoredOfflineSession,
  StationLease,
  StationPackRecord,
} from './offlineDraft'
import Management from './Management'
import { ExaminerDashboard, examinerSections, searchable } from './ExaminerDashboard'
import type { ExaminerSection } from './ExaminerDashboard'
import { ConfirmDialog } from './ConfirmDialog'
import {
  AssessmentWorkspace,
  EvaluationReview,
  EvaluationStudentPicker,
  evaluationSummary,
  type PickerStudent,
  type PickerStudentStatus,
} from './AssessmentWorkspace'
import { AppShell } from './components/AppShell'
import { AppHeader, type AppMenu, type HeaderConnection, type HeaderSettings } from './components/AppHeader'
import { resolveConnectionState } from './components/ConnectionStatus'
import { Login } from './Login'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
const preparedTime = new Intl.DateTimeFormat('pt-BR', { timeStyle: 'short' })
const savingAnswer = 'Salvando resposta…'

function conflictTitle(code?: string) {
  switch (code) {
    case 'EXAM_NOT_OPEN':
      return 'Prova encerrada antes do envio'
    case 'OWNED_BY_OTHER':
      return 'Avaliação registrada por outro avaliador'
    case 'OCCURRENCE_RECORDED':
      return 'Ocorrência registrada pela coordenação'
    case 'REVISION_CONFLICT':
      return 'Conflito de revisão ou entrega divergente'
    case 'NOT_ELIGIBLE':
      return 'Estudante não elegível para esta estação'
    case 'CHECKLIST_CHANGED':
      return 'Checklist da estação foi alterado'
    default:
      return 'Conflito de sincronização'
  }
}

function mergeRosterWithLocal(
  stationId: number,
  localRecords: LocalAssessmentRecord[],
  serverStudents?: DashboardStudent[],
  pack?: OfflinePack,
): PickerStudent[] {
  const localByStudent = new Map<number, LocalAssessmentRecord>()
  for (const record of localRecords) {
    if (record.stationId === stationId) localByStudent.set(record.studentId, record)
  }
  const packByStudent = new Map(pack?.students.map(item => [item.student.id, item]) ?? [])

  const baseList: DashboardStudent[] = serverStudents
    ?? pack?.students.map(item => ({
      student: item.student,
      finalizedAt: item.finalizedAt,
      ownDraft: item.availability === 'OWN_DRAFT',
      ownScore: item.ownScore,
      cohorts: item.cohorts,
    }))
    ?? []

  return baseList.map(item => {
    const local = localByStudent.get(item.student.id)
    const packEntry = packByStudent.get(item.student.id)
    let pickerStatus: PickerStudentStatus = 'available'
    if (local?.syncState === 'pending') {
      pickerStatus = 'pending'
    } else if (local?.syncState === 'conflict') {
      pickerStatus = 'conflict'
    } else if (item.finalizedAt || local?.syncState === 'confirmed' || packEntry?.availability === 'FINALIZED') {
      pickerStatus = 'confirmed'
    } else if (packEntry?.availability === 'OCCURRENCE') {
      pickerStatus = 'occurrence'
    } else if (packEntry?.availability === 'OTHER_EXAMINER') {
      pickerStatus = 'other_examiner'
    } else if (item.ownDraft || (local?.syncState === 'editing' && (local.queue.length > 0 || local.notesDirty || Object.keys(local.server.answers).length > 0))) {
      pickerStatus = 'editing'
    }
    return {
      ...item,
      finalizedAt: item.finalizedAt ?? (local?.syncState === 'confirmed' ? local.server.finalizedAt : null),
      pickerStatus,
      occurrenceKind: packEntry?.occurrenceKind ?? null,
    }
  })
}

function AssessmentApp({
  request,
  tenant,
  header,
  onSessionEnded,
  scope,
  offlineSession,
}: {
  request: ApiRequest
  tenant?: number
  header: (busy: boolean, menu: AppMenu, connection: HeaderConnection) => React.ReactNode
  onSessionEnded?: (message: string) => void
  scope?: DraftScope
  offlineSession?: RestoredOfflineSession
}) {
  const initialRecord = offlineSession?.activeRecord
  const initialPrepared: PreparedDraft | undefined = initialRecord && offlineSession
    ? {
        lease: { ...offlineSession.lease, student: initialRecord.studentId },
        data: { server: initialRecord.server, queue: initialRecord.queue },
      }
    : undefined

  const [dashboard, setDashboard] = useState<DashboardStation[]>()
  const [section, setSection] = useState<ExaminerSection>('stations')
  const [station, setStation] = useState<Station | undefined>(() =>
    !initialRecord && offlineSession?.pack ? offlineSession.pack.pack.station : undefined,
  )
  const [selection, setSelection] = useState<{ student: Student; code?: string }>()
  const [eligible, setEligible] = useState<Student[] | undefined>(() =>
    !initialRecord && offlineSession?.pack ? offlineSession.pack.pack.students.map(s => s.student) : undefined,
  )
  const [studentFilter, setStudentFilter] = useState('')
  const [registration, setRegistration] = useState('')
  const [assessment, setAssessment] = useState<Assessment | undefined>(() =>
    initialRecord ? displayRecord(initialRecord) : undefined,
  )
  const [activeRecord, setActiveRecord] = useState<LocalAssessmentRecord | undefined>(initialRecord)
  const [prepared, setPrepared] = useState<PreparedDraft | undefined>(initialPrepared)
  const [stationPack, setStationPack] = useState<StationPackRecord | undefined>(offlineSession?.pack)
  const [stationLease, setStationLease] = useState<StationLease | undefined>(offlineSession?.lease)
  const [localRecords, setLocalRecords] = useState<LocalAssessmentRecord[]>(offlineSession?.records ?? [])
  const [syncing, setSyncing] = useState(false)
  const [draining, setDraining] = useState(false)
  const [syncError, setSyncError] = useState(() => initialRecord?.conflict?.message ?? '')
  const [drainError, setDrainError] = useState('')
  const [conflict, setConflict] = useState(() => initialRecord?.syncState === 'conflict')
  const [discarding, setDiscarding] = useState(false)
  const [discardingDraft, setDiscardingDraft] = useState(false)
  const [discardingConflict, setDiscardingConflict] = useState(false)
  const [storageError, setStorageError] = useState('')
  const [connected, setConnected] = useState(navigator.onLine)
  const [apiUnavailable, setApiUnavailable] = useState(false)
  const [expired, setExpired] = useState(() => Boolean(offlineSession?.expired))
  const syncInFlight = useRef(false)
  const drainInFlight = useRef(false)
  const activeAssessmentRef = useRef<{ stationId: number; studentId: number } | undefined>(
    initialRecord ? { stationId: initialRecord.stationId, studentId: initialRecord.studentId } : undefined,
  )
  const [pending, setPending] = useState(offlineSession ? '' : 'Carregando…')
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [consultationCode, setConsultationCode] = useState('')
  const [consultationResults, setConsultationResults] = useState<FinalizedAssessment[]>()
  const [notesDraft, setNotesDraft] = useState(() => initialRecord?.notesDraft ?? '')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [roster, setRoster] = useState<PickerStudent[]>()
  const [completionNotice, setCompletionNotice] = useState<string>()

  useEffect(() => {
    activeAssessmentRef.current = assessment
      ? { stationId: assessment.station.id, studentId: assessment.student.id }
      : undefined
  }, [assessment?.station.id, assessment?.student.id])

  useEffect(() => {
    if (activeRecord) {
      setNotesDraft(activeRecord.notesDraft)
    } else {
      setNotesDraft(assessment?.notes ?? '')
    }
  }, [assessment?.station.id, assessment?.student.id, assessment?.notes, activeRecord?.syncState])

  async function refreshLocalRecords() {
    if (!scope || !offlineEnabled) return []
    try {
      const records = await listAccountAssessments(scope.account, scope.tenant)
      setLocalRecords(records)
      return records
    } catch {
      return []
    }
  }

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
    setStationLease({
      account: next.lease.account,
      tenant: next.lease.tenant,
      institution: next.lease.institution,
      station: next.lease.station,
      until: next.lease.until,
      activeStudent: next.lease.student,
    })
  }

  async function prepareStationOffline(stationId: number) {
    if (!scope || !offlineEnabled || !navigator.onLine) return
    try {
      await prepareShell()
      const pack = await request<OfflinePack>('/' + stationId + '/offline-pack')
      const saved = await saveStationPack(scope, pack)
      setStationPack(saved.packRecord)
      setStationLease(saved.lease)
      setExpired(false)
      setStorageError('')
    } catch (failure) {
      if (failure instanceof HttpError && failure.status === 401) {
        onSessionEnded?.(failure.message)
      } else if (!(failure instanceof HttpError)) {
        setStorageError('O modo offline não está disponível neste navegador. Continue com conexão para salvar.')
      }
    }
  }

  async function adoptServer(view: Assessment, discardCached = false) {
    setAssessment(view)
    if (!scope || !offlineEnabled) return
    try {
      if (view.finalizedAt || view.station.status !== 'OPEN') {
        const blocked = await pendingDraft(scope, view)
        if (blocked) {
          const rec = await loadLocalAssessment(scope, view.station.id, view.student.id)
          setActiveRecord(rec)
          updatePrepared(blocked)
          setConflict(true)
          setSyncError(rec?.conflict?.message || 'A avaliação no servidor já não aceita alterações. Confira as respostas locais.')
        } else {
          setActiveRecord(undefined)
          setPrepared(undefined)
        }
      } else {
        await prepareShell()
        const nextPrepared = await prepareDraft(scope, view, discardCached)
        const rec = await loadLocalAssessment(scope, view.station.id, view.student.id)
        setActiveRecord(rec)
        if (rec?.syncState === 'pending' || rec?.syncState === 'conflict') {
          setAssessment(displayRecord(rec))
          setPrepared(undefined)
          setConflict(rec.syncState === 'conflict')
          setSyncError(rec.conflict?.message ?? '')
        } else {
          updatePrepared(nextPrepared)
          setConflict(false)
          setSyncError('')
        }
        if (!stationPack || stationPack.pack.station.id !== view.station.id) {
          void prepareStationOffline(view.station.id)
        }
      }
      await refreshLocalRecords()
    } catch {
      setStorageError('O modo offline não está disponível neste navegador. Continue com conexão para salvar.')
    }
  }

  async function drainAllPending(manual = false) {
    if (!scope || !offlineEnabled || drainInFlight.current || !navigator.onLine) return
    drainInFlight.current = true
    setDraining(true)
    if (manual) setDrainError('')
    try {
      const summary = await drainPendingSubmissions(
        scope.account,
        scope.tenant,
        async (record) => {
          const intent = record.finalIntent!
          const payload: OfflineSubmissionPayload = {
            checklistId: intent.checklistId,
            checklistVersion: intent.checklistVersion,
            baseRevision: intent.baseRevision,
            pendingOperationIds: intent.pendingOperationIds,
            answers: intent.answers,
            notes: intent.notes,
            clientFinalizedAt: intent.clientFinalizedAt,
          }
          return request<Assessment>(
            assessmentPath(record.stationId, record.studentId) + '/offline-submissions/' + intent.submissionId,
            'PUT',
            payload,
          )
        },
        (updated) => {
          setLocalRecords(prev => {
            const idx = prev.findIndex(r => r.stationId === updated.stationId && r.studentId === updated.studentId)
            if (idx === -1) return [...prev, updated]
            const copy = [...prev]
            copy[idx] = updated
            return copy
          })
          const open = activeAssessmentRef.current
          if (open && open.stationId === updated.stationId && open.studentId === updated.studentId) {
            setActiveRecord(updated)
            setAssessment(displayRecord(updated))
            setPrepared(undefined)
            if (updated.syncState === 'conflict') {
              setConflict(true)
              setSyncError(updated.conflict?.message ?? 'Conflito ao enviar avaliação offline.')
            } else if (updated.syncState === 'confirmed') {
              setConflict(false)
              setSyncError('')
            }
          }
        },
      )
      await refreshLocalRecords()
      if (summary.authEnded) {
        onSessionEnded?.(summary.lastError ?? 'Sua sessão terminou. Entre novamente.')
        return
      }
      if (summary.transientFailure) {
        setApiUnavailable(true)
        setDrainError(summary.lastError ?? 'Sem confirmação do servidor. Verifique a conexão e tente novamente.')
      } else {
        setDrainError('')
        if (summary.confirmed > 0) setApiUnavailable(false)
      }
      if (summary.confirmed > 0 || summary.conflicts > 0) {
        const packStationId = stationPack?.pack.station.id ?? station?.id ?? activeAssessmentRef.current?.stationId
        if (packStationId && navigator.onLine) {
          void prepareStationOffline(packStationId)
        }
        if (!activeAssessmentRef.current && navigator.onLine) {
          void request<DashboardStation[]>('/dashboard').then(setDashboard).catch(() => {})
        }
      }
    } finally {
      drainInFlight.current = false
      setDraining(false)
    }
  }

  useEffect(() => {
    void run('Carregando…', async () => {
      if (offlineSession) {
        await refreshLocalRecords()
        return
      }
      await refreshLocalRecords()
      const params = new URLSearchParams(location.search)
      const stationId = Number(params.get('estacao'))
      const studentId = Number(params.get('estudante'))
      if (Number.isSafeInteger(stationId) && stationId > 0 && Number.isSafeInteger(studentId) && studentId > 0) {
        try {
          await adoptServer(await request<Assessment>(assessmentPath(stationId, studentId)))
          void drainAllPending()
          return
        } catch (failure) {
          if (failure instanceof HttpError && [401, 403, 404].includes(failure.status)) {
            await clearLease().catch(() => {})
          } else if (scope && unavailable(failure)) {
            const cached = await restoreOfflineSession(params, scope.account).catch(() => undefined)
            if (cached?.lease.account === scope.account && cached.activeRecord) {
              setStationPack(cached.pack)
              setStationLease(cached.lease)
              setExpired(cached.expired)
              setLocalRecords(cached.records)
              setActiveRecord(cached.activeRecord)
              setAssessment(displayRecord(cached.activeRecord))
              if (cached.activeRecord.syncState === 'editing') {
                setPrepared({
                  lease: { ...cached.lease, student: cached.activeRecord.studentId },
                  data: { server: cached.activeRecord.server, queue: cached.activeRecord.queue },
                })
              }
              return
            }
          }
          throw failure
        }
      }
      setDashboard(await request<DashboardStation[]>('/dashboard'))
      void drainAllPending()
    })
  }, [])

  async function synchronize(retry = false) {
    if (!navigator.onLine) return
    if (pendingRecords.length > 0) {
      void drainAllPending(retry)
    }
    if (activeRecord?.syncState === 'editing' && !activeRecord.serverExists && assessment) {
      if (expired || retry) {
        await prepareStationOffline(assessment.station.id)
      }
      return
    }
    if (!prepared || activeRecord?.syncState !== 'editing' || !activeRecord.serverExists || syncInFlight.current || (conflict && !retry)) {
      return
    }
    const { lease } = prepared
    syncInFlight.current = true
    setSyncing(true)
    setSyncError('')
    if (retry) setConflict(false)
    const path = assessmentPath(lease.station, lease.student)
    try {
      await syncDraft(lease, ({ id, ...change }) => request(path + '/draft-operations/' + id, 'PUT', change),
        data => updatePrepared({ lease, data }))
      const refreshed = scope ? await loadLocalAssessment(scope, lease.station, lease.student) : undefined
      if (refreshed) setActiveRecord(refreshed)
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

  const pendingRecords = localRecords.filter(r => r.syncState === 'pending')
  const conflictRecords = localRecords.filter(r => r.syncState === 'conflict')
  const remaining = activeRecord?.syncState === 'editing' && activeRecord.serverExists
    ? activeRecord.queue.length
    : (prepared && activeRecord?.syncState === 'editing' ? prepared.data.queue.length : 0)
  const activeLeaseUntil = stationLease?.until ?? prepared?.lease.until

  useEffect(() => {
    const online = () => {
      setConnected(true)
      void drainAllPending()
      if (prepared || (activeRecord?.syncState === 'editing' && !activeRecord.serverExists)) {
        void synchronize()
      }
    }
    const offline = () => setConnected(false)
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    const tick = window.setInterval(() => {
      const nowExpired = Boolean(activeLeaseUntil && Date.now() >= activeLeaseUntil)
      if (nowExpired) setExpired(true)
      if (navigator.onLine) {
        if (pendingRecords.length > 0 && !drainInFlight.current && !drainError) {
          void drainAllPending()
        }
        if (prepared && (remaining || nowExpired) && !conflict) {
          void synchronize()
        } else if (activeRecord?.syncState === 'editing' && !activeRecord.serverExists && (expired || nowExpired)) {
          void synchronize()
        }
      }
    }, 5000)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
      window.clearInterval(tick)
    }
  }, [activeLeaseUntil, prepared?.lease, remaining, conflict, pendingRecords.length, drainError, activeRecord?.syncState, activeRecord?.serverExists, expired])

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
        setActiveRecord(undefined)
        setAssessment(view)
      } else {
        const nextPrepared = await prepareDraft(scope, view, true)
        const rec = await loadLocalAssessment(scope, view.station.id, view.student.id)
        setActiveRecord(rec)
        updatePrepared(nextPrepared)
      }
      await refreshLocalRecords()
      setConflict(false)
      setSyncError('')
      setExpired(false)
      setDiscarding(false)
    })
  }

  async function confirmDiscardEditingDraft() {
    if (!scope || !assessment) return
    await run('Descartando rascunho…', async () => {
      const stationId = assessment.station.id
      await discardEditingDraft(scope, stationId, assessment.student.id)
      await setActiveStationStudent(scope, stationId, undefined)
      await refreshLocalRecords()
      setDiscardingDraft(false)
      setAssessment(undefined)
      setActiveRecord(undefined)
      setPrepared(undefined)
      setConflict(false)
      setSyncError('')
      setSaveFailed(false)
      setConfirming(false)
      if (stationPack && stationPack.pack.station.id === stationId) {
        setStation(stationPack.pack.station)
        setEligible(stationPack.pack.students.map(s => s.student))
      }
      history.replaceState(null, '', tenant ? `?instituicao=${tenant}&estacao=${stationId}` : '/')
    })
  }

  async function confirmDiscardConflict() {
    if (!scope || !assessment) return
    await run('Descartando ficha em conflito…', async () => {
      const stationId = assessment.station.id
      await discardConflictRecord(scope, stationId, assessment.student.id)
      const updated = await refreshLocalRecords()
      setDiscardingConflict(false)
      setConflict(false)
      setSyncError('')
      setActiveRecord(undefined)
      setPrepared(undefined)
      setAssessment(undefined)
      if (connected) {
        await prepareStationOffline(stationId)
        setDashboard(await request<DashboardStation[]>('/dashboard'))
      } else if (stationPack && stationPack.pack.station.id === stationId) {
        setStation(stationPack.pack.station)
        setEligible(stationPack.pack.students.map(s => s.student))
        setRoster(mergeRosterWithLocal(stationId, updated, undefined, stationPack.pack))
      }
      history.replaceState(null, '', tenant ? `?instituicao=${tenant}` : '/')
    })
  }

  function search(event: FormEvent) {
    event.preventDefault()
    if (!station || !registration.trim() || pending || !connected) return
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
      if (!connected && scope && offlineEnabled) {
        const cachedPack = stationPack?.pack.station.id === item.id
          ? stationPack
          : await loadStationPack(scope, item.id)
        if (!cachedPack) {
          throw new Error('Esta estação ainda não foi preparada para uso offline. Conecte-se à internet.')
        }
        const cachedLease = await getStationLease(scope, item.id)
        if (cachedLease) {
          setStationLease(cachedLease)
          setExpired(cachedLease.until <= Date.now())
        }
        setStationPack(cachedPack)
        setEligible(cachedPack.pack.students.map(s => s.student))
        await refreshLocalRecords()
        return
      }
      setEligible(await request<Student[]>('/' + item.id + '/eligible-students'))
      if (item.status === 'OPEN') {
        await prepareStationOffline(item.id)
      }
      await refreshLocalRecords()
    })
  }

  async function openLocalOrRecord(stationId: number, studentId: number) {
    if (!scope) return
    const existing = await loadLocalAssessment(scope, stationId, studentId)
    if (existing && (existing.syncState === 'pending' || existing.syncState === 'conflict' || existing.syncState === 'confirmed')) {
      setActiveRecord(existing)
      setAssessment(displayRecord(existing))
      setPrepared(undefined)
      setConflict(existing.syncState === 'conflict')
      setSyncError(existing.conflict?.message ?? '')
      setDiscarding(false)
      setDiscardingConflict(false)
      setDiscardingDraft(false)
      setConfirming(false)
      setPickerOpen(false)
      setCompletionNotice(undefined)
      const query = new URLSearchParams({ estacao: String(stationId), estudante: String(studentId) })
      if (tenant) query.set('instituicao', String(tenant))
      history.replaceState(null, '', '?' + query)
      await setActiveStationStudent(scope, stationId, studentId)
      return
    }
    const pack = stationPack?.pack.station.id === stationId
      ? stationPack.pack
      : (await loadStationPack(scope, stationId))?.pack
    if (!pack) {
      throw new Error('Pacote offline desta estação indisponível. Reconecte para abrir a avaliação.')
    }
    const { record: rec, lease } = await openLocalAssessment(scope, pack, studentId)
    setStationLease(lease)
    setExpired(lease.until <= Date.now())
    setActiveRecord(rec)
    setAssessment(displayRecord(rec))
    setConflict(false)
    setSyncError('')
    setSaveFailed(false)
    setConfirming(false)
    setPickerOpen(false)
    setCompletionNotice(undefined)
    if (rec.serverExists && rec.syncState === 'editing') {
      setPrepared({
        lease: { ...lease, student: studentId },
        data: { server: rec.server, queue: rec.queue },
      })
    } else {
      setPrepared(undefined)
    }
    const query = new URLSearchParams({ estacao: String(stationId), estudante: String(studentId) })
    if (tenant) query.set('instituicao', String(tenant))
    history.replaceState(null, '', '?' + query)
    await refreshLocalRecords()
  }

  function start() {
    if (!station || !selection || pending) return
    void run('Abrindo avaliação…', async () => {
      if (!connected && scope && offlineEnabled) {
        await openLocalOrRecord(station.id, selection.student.id)
        return
      }
      const existing = scope && offlineEnabled
        ? await loadLocalAssessment(scope, station.id, selection.student.id)
        : undefined
      if (existing && (existing.syncState === 'pending' || existing.syncState === 'conflict')) {
        await openLocalOrRecord(station.id, selection.student.id)
        return
      }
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
      setPrepared(undefined)
      setActiveRecord(undefined)
      setSyncError('')
      setStorageError('')
      setSaveFailed(false)
      setConflict(false)
      setExpired(false)
      setDiscarding(false)
      setDiscardingDraft(false)
      setDiscardingConflict(false)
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
    void run('Carregando painel…', async () => {
      setDashboard(await request<DashboardStation[]>('/dashboard'))
      await refreshLocalRecords()
      void drainAllPending()
    })
  }

  function review(stationId: number, studentId: number) {
    void run('Abrindo avaliação…', async () => {
      await showAssessment(await request<Assessment>(assessmentPath(stationId, studentId)))
    })
  }

  function backToStations() {
    if (!connected && stationPack) {
      const currentStation = stationPack.pack.station
      if (scope) void setActiveStationStudent(scope, currentStation.id, undefined)
      history.replaceState(null, '', tenant ? `?instituicao=${tenant}&estacao=${currentStation.id}` : '/')
      setAssessment(undefined)
      setActiveRecord(undefined)
      setPrepared(undefined)
      setConflict(false)
      setSyncError('')
      setConfirming(false)
      setSaveFailed(false)
      setError('')
      setStation(currentStation)
      setEligible(stationPack.pack.students.map(s => s.student))
      setSelection(undefined)
      setStudentFilter('')
      return
    }
    history.replaceState(null, '', tenant ? '?instituicao=' + tenant : '/')
    if (offlineSession && !connected) {
      location.reload()
      return
    }
    setAssessment(undefined)
    setActiveRecord(undefined)
    setPrepared(undefined)
    setConflict(false)
    setSyncError('')
    setStorageError('')
    setExpired(false)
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
    if (!assessment || pending || expired || conflict || isPendingLocal || isConflictLocal) return
    const path = assessmentPath(assessment.station.id, assessment.student.id)
    void run(connected && activeRecord?.serverExists !== false ? savingAnswer : 'Salvando no dispositivo…', async () => {
      if (scope && activeRecord && (!activeRecord.serverExists || !prepared)) {
        setSaveFailed(false)
        const updated = await saveLocalAnswer(scope, assessment.station.id, assessment.student.id, position, optionId)
        setActiveRecord(updated)
        setAssessment(displayRecord(updated))
        await refreshLocalRecords()
        return
      }
      if (prepared) {
        setSaveFailed(false)
        const data = await enqueue(prepared.lease, position, optionId)
        setSyncError('')
        updatePrepared({ lease: prepared.lease, data })
        if (scope) {
          const rec = await loadLocalAssessment(scope, assessment.station.id, assessment.student.id)
          if (rec) setActiveRecord(rec)
          await refreshLocalRecords()
        }
      } else {
        setAssessment(await request<Assessment>(path + '/answers/' + position, 'PUT',
          { optionId, revision: scope ? assessment.revision : undefined }))
        setSaveFailed(false)
      }
    }, () => setSaveFailed(true))
  }

  function handleNotesChange(value: string) {
    setNotesDraft(value)
    if (scope && offlineEnabled && assessment && activeRecord?.syncState === 'editing') {
      void saveLocalNotes(scope, assessment.station.id, assessment.student.id, value).then(updated => {
        if (updated) setActiveRecord(updated)
      }).catch(() => {})
    }
  }

  const isPendingLocal = activeRecord?.syncState === 'pending'
  const isConflictLocal = activeRecord?.syncState === 'conflict'
  const isEditingLocal = activeRecord?.syncState === 'editing'
  const isOfflineFinalizationPath = Boolean(
    scope && offlineEnabled && isEditingLocal && (!connected || apiUnavailable || !activeRecord.serverExists),
  )

  const summary = assessment && evaluationSummary(assessment)
  const count = summary?.answered ?? 0
  const total = assessment?.criteria.length ?? 0
  const finalized = Boolean(assessment?.finalizedAt)
  const closed = assessment?.station.status !== 'OPEN'
  const busy = Boolean(pending)

  const notesDirty = Boolean(scope && assessment && !finalized && !isPendingLocal && !isConflictLocal && notesDraft !== (assessment.notes ?? ''))
  const blockedFinalization = isOfflineFinalizationPath
    ? Boolean(saveFailed || conflict || expired || !assessment?.station.checklistId)
    : Boolean(saveFailed || !connected || remaining || syncing || conflict || expired)

  // Rule: when editing offline, examiner must finalize or explicitly discard draft before switching student.
  const offlineEditBlockingLeave = Boolean(!connected && isEditingLocal && !finalized && !isPendingLocal && !isConflictLocal)
  const leaveBlocked = isPendingLocal || isConflictLocal || finalized
    ? Boolean(pending)
    : offlineEditBlockingLeave || Boolean(pending || syncing || remaining || conflict || saveFailed || notesDirty)
  const switchBlocked = isPendingLocal || isConflictLocal || finalized
    ? Boolean(pending || (!connected && !stationPack))
    : offlineEditBlockingLeave || Boolean(leaveBlocked || (!connected && !stationPack))

  async function fetchRoster(stationId: number) {
    const records = await refreshLocalRecords()
    if (!connected) {
      const pack = stationPack?.pack.station.id === stationId
        ? stationPack.pack
        : (scope ? (await loadStationPack(scope, stationId))?.pack : undefined)
      if (!pack) throw new Error('Pacote offline indisponível para esta estação.')
      setRoster(mergeRosterWithLocal(stationId, records, undefined, pack))
      return
    }
    const entries = await request<DashboardStation[]>('/dashboard')
    setDashboard(entries)
    const serverStudents = entries.find(entry => entry.station.id === stationId)?.students ?? []
    const pack = stationPack?.pack.station.id === stationId ? stationPack.pack : undefined
    setRoster(mergeRosterWithLocal(stationId, records, serverStudents, pack))
  }

  function openStudentPicker() {
    if (!assessment || switchBlocked) return
    setRoster(undefined)
    setCompletionNotice(undefined)
    setPickerOpen(true)
    void run('Carregando estudantes…', () => fetchRoster(assessment.station.id))
  }

  function switchStudent(item: PickerStudent) {
    if (!assessment || switchBlocked || item.student.id === assessment.student.id) return
    void run('Abrindo avaliação…', async () => {
      if (item.pickerStatus === 'pending' || item.pickerStatus === 'conflict') {
        await openLocalOrRecord(assessment.station.id, item.student.id)
        return
      }
      if (!connected && scope && offlineEnabled) {
        await openLocalOrRecord(assessment.station.id, item.student.id)
        return
      }
      const path = assessmentPath(assessment.station.id, item.student.id)
      const view = await request<Assessment>(path, item.finalizedAt ? 'GET' : 'PUT')
      await showAssessment(view)
      setPickerOpen(false)
      setCompletionNotice(undefined)
    })
  }

  function saveNotes() {
    if (!assessment || !scope || pending || finalized || isPendingLocal || isConflictLocal || closed || !connected || syncing || remaining || conflict || expired || !activeRecord?.serverExists) return
    if (activeRecord?.queue.length) return
    const path = assessmentPath(assessment.station.id, assessment.student.id)
    void run('Salvando observação…', async () => {
      const saved = await request<Assessment>(path + '/notes', 'PUT', {
        notes: notesDraft,
        revision: assessment.revision,
      })
      await adoptServer(saved, true)
      setSaveFailed(false)
    })
  }

  function finalize() {
    if (!assessment || pending || blockedFinalization || count !== total || finalized || isPendingLocal || isConflictLocal || closed || summary?.score == null) return
    if (isOfflineFinalizationPath && scope) {
      void run('Salvando conclusão no dispositivo…', async () => {
        const committed = await commitOfflineFinalization(scope, assessment.station.id, assessment.student.id, notesDraft)
        const updatedRecords = await refreshLocalRecords()
        setActiveRecord(committed)
        setAssessment(displayRecord(committed))
        setPrepared(undefined)
        setConfirming(false)
        setCompletionNotice(`Avaliação de ${assessment.student.name} salva neste dispositivo e pendente de envio.`)
        const pack = stationPack?.pack.station.id === assessment.station.id
          ? stationPack.pack
          : (await loadStationPack(scope, assessment.station.id))?.pack
        if (pack) {
          setRoster(mergeRosterWithLocal(assessment.station.id, updatedRecords, undefined, pack))
        } else {
          setRoster(undefined)
        }
        setPickerOpen(true)
        if (navigator.onLine) {
          void drainAllPending()
        }
      })
      return
    }
    if (activeRecord?.queue.length) return
    const path = assessmentPath(assessment.station.id, assessment.student.id)
    void run('Finalizando…', async () => {
      try {
        const submit = () => request<Assessment>(path + '/finalization', 'PUT',
          scope ? { revision: assessment.revision, notes: notesDirty ? notesDraft : undefined } : undefined)
        const view = prepared ? await finalizeDraft(prepared.lease, assessment.revision, submit) : await submit()
        setAssessment(view)
        setActiveRecord(undefined)
        setPrepared(undefined)
        setConfirming(false)
        setCompletionNotice(`Avaliação de ${view.student.name} finalizada.`)
        setRoster(undefined)
        setPickerOpen(true)
        await refreshLocalRecords()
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

  const showLocalDraftWarning = !connected || conflict || expired || Boolean(syncError) || (apiUnavailable && remaining > 0)
  const awaitingAnswerConfirmation = pending === savingAnswer ||
    (!showLocalDraftWarning && (syncing || remaining > 0))
  const filter = searchable(studentFilter.trim())

  const stationRoster = station
    ? mergeRosterWithLocal(
        station.id,
        localRecords,
        dashboard?.find(d => d.station.id === station.id)?.students,
        stationPack?.pack.station.id === station.id ? stationPack.pack : undefined,
      )
    : []
  const filteredStationRoster = stationRoster.length > 0
    ? stationRoster.filter(item =>
        searchable(item.student.name).includes(filter) || searchable(item.student.registration).includes(filter),
      )
    : eligible?.filter(
        student => searchable(student.name).includes(filter) || searchable(student.registration).includes(filter),
      ).map<PickerStudent>(student => ({
        student,
        finalizedAt: null,
        ownDraft: false,
        ownScore: null,
        cohorts: [],
        pickerStatus: 'available',
      }))

  const serverUnavailable = apiUnavailable || saveFailed || Boolean((syncError || drainError) && !conflict)
  const connectionState = resolveConnectionState({
    online: connected,
    serverUnavailable,
    syncing: syncing || draining,
    offlineDraft: Boolean(prepared || activeRecord || stationPack) && !expired,
  })
  const retryConnection = assessment
    ? () => {
        if (pendingRecords.length > 0) void drainAllPending(true)
        if (activeRecord?.syncState === 'editing' && !activeRecord.serverExists) {
          void prepareStationOffline(assessment.station.id)
        } else if (prepared && (remaining > 0 || syncError || expired)) {
          void synchronize(true)
        } else if (connected && !isPendingLocal && !isConflictLocal) {
          void run('Recarregando avaliação…', async () => {
            await adoptServer(await request<Assessment>(assessmentPath(assessment.station.id, assessment.student.id)))
            setSaveFailed(false)
          })
        }
      }
    : () => {
        if (pendingRecords.length > 0) void drainAllPending(true)
        if (connected) loadDashboard()
      }

  const menu: AppMenu = {
    label: 'Painel do avaliador',
    items: examinerSections,
    active: section,
    onSelect: id => {
      const next = id as ExaminerSection
      if (station) backToStations()
      setSection(next)
      setError('')
      window.scrollTo(0, 0)
    },
  }
  const headerConnection: HeaderConnection = {
    connected,
    offlineDraft: Boolean(prepared || activeRecord || stationPack) && !expired,
    pendingOfflineCount: localRecords.filter(isPendingOrDirty).length,
    state: connectionState,
    onRetry: retryConnection,
  }

  const pendingSyncBanner = scope && offlineEnabled && (pendingRecords.length > 0 || conflictRecords.length > 0) && (
    <Alert
      variant={conflictRecords.length > 0 ? 'destructive' : 'warning'}
      role={conflictRecords.length > 0 || drainError ? 'alert' : 'status'}
      className="mb-4"
    >
      {conflictRecords.length > 0 ? <AlertCircle /> : <CloudUpload />}
      <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 text-sm">
          {pendingRecords.length > 0 && (
            <p className="font-medium">
              {pendingRecords.length}{' '}
              {pendingRecords.length === 1 ? 'avaliação pendente de envio' : 'avaliações pendentes de envio'}
              {draining ? ' · Sincronizando…' : !connected ? ' · Aguardando reconexão para enviar' : ''}
            </p>
          )}
          {conflictRecords.length > 0 && (
            <p className="font-medium">
              {conflictRecords.length}{' '}
              {conflictRecords.length === 1 ? 'avaliação com conflito preservada neste dispositivo' : 'avaliações com conflito preservadas neste dispositivo'}
            </p>
          )}
          {drainError && <p className="text-xs">{drainError}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {pendingRecords.length > 0 && connected && (
            <Button size="sm" variant="outline" disabled={draining || busy} onClick={() => void drainAllPending(true)}>
              {draining ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              Enviar pendentes agora
            </Button>
          )}
          {conflictRecords.length > 0 && (!assessment || !isConflictLocal) && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void run('Abrindo conflito…', () => openLocalOrRecord(conflictRecords[0].stationId, conflictRecords[0].studentId))}
            >
              Ver conflito
            </Button>
          )}
        </div>
      </AlertDescription>
    </Alert>
  )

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
                className="flex w-full cursor-pointer items-center justify-between gap-4 bg-card px-4 py-3.5 text-left transition-colors duration-150 hover:bg-accent/50 disabled:cursor-not-allowed disabled:opacity-50"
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

  if (expired && !connected && (prepared || isEditingLocal)) {
    return (
      <AppShell>
        {header(busy, { ...menu, disabled: true }, headerConnection)}
        <main className="page-content space-y-4">
          {pendingSyncBanner}
          <Alert variant="warning" role="status">
            <Lock />
            <AlertDescription>O acesso offline expirou. Reconecte para recuperar a avaliação.</AlertDescription>
          </Alert>
        </main>
      </AppShell>
    )
  }

  const stationOfflineReady = Boolean(station && stationPack && stationPack.pack.station.id === station.id && !expired)

  return (
    <AppShell>
      {!assessment && header(busy, menu, headerConnection)}

      <main
        hidden={Boolean(assessment)}
        className="page-content"
      >
        {!assessment && pendingSyncBanner}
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
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <span>{station.examTitle}</span>
                  {stationOfflineReady && stationPack && (
                    <Badge variant="secondary" className="inline-flex items-center gap-1 text-xs">
                      <CloudCheck className="size-3.5" aria-hidden />
                      Pronta para uso offline às {preparedTime.format(new Date(stationPack.savedAt))}
                    </Badge>
                  )}
                </div>
              </div>
              <Button variant="outline" disabled={busy || (!connected && !dashboard)} onClick={backToStations}>
                <ArrowLeft /> Voltar às estações
              </Button>
            </div>
            <Card aria-labelledby="identify">
              <CardHeader>
                <CardTitle id="identify">Identificar estudante</CardTitle>
                <CardDescription>
                  {connected
                    ? 'Selecione o estudante elegível na lista abaixo ou busque diretamente pela matrícula.'
                    : 'Sem conexão: selecione o próximo estudante na lista preparada desta estação.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {!filteredStationRoster && busy && (
                  <div className="space-y-2.5" aria-hidden="true">
                    <Skeleton className="h-11 w-full" />
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-16 w-full" />
                  </div>
                )}

                {filteredStationRoster && (stationRoster.length > 0 || (eligible && eligible.length > 0)) && (
                  <div className="space-y-3">
                    <div className="space-y-2">
                      <Label htmlFor="student-filter">Filtrar por nome ou matrícula</Label>
                      <div className="relative">
                        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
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
                      {filteredStationRoster.map(item => {
                        const selected = selection?.student.id === item.student.id
                        const unavailableOffline = item.pickerStatus === 'other_examiner' || item.pickerStatus === 'occurrence' ||
                          (!connected && item.pickerStatus === 'confirmed')
                        const statusLabel = selected
                          ? 'Selecionado'
                          : item.pickerStatus === 'pending'
                            ? 'Pendente de envio'
                            : item.pickerStatus === 'conflict'
                              ? 'Conflito'
                              : item.pickerStatus === 'confirmed'
                                ? 'Confirmada'
                                : item.pickerStatus === 'editing'
                                  ? 'Em edição'
                                  : item.pickerStatus === 'other_examiner'
                                    ? 'Outro avaliador'
                                    : item.pickerStatus === 'occurrence'
                                      ? (item.occurrenceKind === 'CANCELLED' ? 'Cancelado' : 'Ausente')
                                      : 'Selecionar'
                        const badgeVariant = selected
                          ? 'default'
                          : item.pickerStatus === 'pending' || item.pickerStatus === 'editing'
                            ? 'warning'
                            : item.pickerStatus === 'conflict'
                              ? 'destructive'
                              : item.pickerStatus === 'confirmed'
                                ? 'success'
                                : 'outline'
                        return (
                          <li key={item.student.id}>
                            <button
                              type="button"
                              disabled={busy || unavailableOffline}
                              aria-pressed={selected}
                              onClick={() => {
                                setSelection({ student: item.student })
                                setError('')
                              }}
                              className={cn(
                                'flex w-full cursor-pointer items-center justify-between gap-4 px-4 py-3.5 text-left transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50',
                                selected ? 'bg-accent text-accent-foreground' : 'bg-card hover:bg-accent/50',
                              )}
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="truncate text-sm font-medium text-foreground">{item.student.name}</div>
                                <div className="text-xs text-muted-foreground">
                                  Matrícula {item.student.registration}
                                </div>
                              </div>
                              <Badge variant={badgeVariant}>
                                {selected && <Check className="size-3" />}
                                {statusLabel}
                              </Badge>
                            </button>
                          </li>
                        )
                      })}
                    </ul>

                    {filteredStationRoster.length === 0 && (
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

                {connected && (
                  <>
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
                  </>
                )}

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
            key={`${assessment.station.id}:${assessment.student.id}:${activeRecord?.syncState ?? 'srv'}`}
            assessment={assessment}
            summary={summary}
            busy={busy}
            locked={busy || finalized || isPendingLocal || isConflictLocal || confirming || closed || conflict || expired || (!connected && !prepared && !activeRecord)}
            connected={connected}
            connectionState={connectionState}
            onRetryConnection={retryConnection}
            finalized={finalized || isPendingLocal || isConflictLocal}
            closed={closed}
            saving={busy || syncing || draining}
            awaitingAnswerConfirmation={awaitingAnswerConfirmation}
            saveStatus={(pending === savingAnswer ? '' : pending) || (
              finalized ? 'Finalização confirmada pelo servidor' :
                isConflictLocal ? 'Conflito de sincronização' :
                  isPendingLocal ? 'Pendente de envio — salva neste dispositivo' :
                    conflict ? 'Conflito de sincronização' :
                      expired ? 'Acesso offline expirado' :
                        saveFailed ? 'Salvamento sem confirmação' :
                          showLocalDraftWarning && (remaining > 0 || (isEditingLocal && (!activeRecord?.serverExists || notesDirty))) ? 'Rascunho salvo neste dispositivo' :
                            !connected ? 'Sem conexão' : closed ? 'Rascunho disponível para consulta' : undefined
            )}
            backLabel={section === 'reports' ? 'Voltar a notas e relatórios' : 'Voltar às estações'}
            leaveBlocked={leaveBlocked}
            switchBlocked={switchBlocked}
            onBack={backToStations}
            onSelectStudent={openStudentPicker}
            onAnswer={save}
            onConfirm={() => { setError(''); setConfirming(true) }}
            canFinalize={!blockedFinalization && count === total && summary.score !== null}
            finalizationHint={saveFailed ? 'Recarregue para conferir as respostas.' :
              !isOfflineFinalizationPath && !connected ? 'Reconecte para finalizar.' :
                blockedFinalization && showLocalDraftWarning ? 'Aguarde a confirmação das respostas.' :
                  count < total ? 'Responda aos critérios pendentes.' :
                    summary.score === null ? 'O checklist precisa ter uma pontuação máxima positiva.' :
                      isOfflineFinalizationPath ? 'Será salva neste dispositivo como pendente de envio.' : undefined}
            notesEditor={scope && (!finalized && !isPendingLocal && !isConflictLocal && !closed ? (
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
                      disabled={busy || confirming || conflict || expired || (!connected && !activeRecord)}
                      value={notesDraft}
                      onChange={e => handleNotesChange(e.target.value)}
                      placeholder="Registre observações relevantes sobre o desempenho do estudante..."
                      className="flex w-full rounded-lg border border-input bg-card px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-primary disabled:cursor-not-allowed disabled:bg-accent/50"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs text-muted-foreground">
                        {!connected
                          ? 'Observação salva automaticamente neste dispositivo.'
                          : notesDirty && activeRecord?.serverExists !== false
                            ? 'Salve a observação para voltar ou trocar de estudante.'
                            : `${notesDraft.length} / 2000`}
                      </span>
                      {connected && activeRecord?.serverExists !== false && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy || confirming || conflict || expired || !connected || syncing || Boolean(remaining) || !notesDirty}
                          onClick={saveNotes}
                        >
                          Salvar observação
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ) : (assessment.notes || notesDraft.trim()) ? (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Observações do examinador</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="whitespace-pre-wrap text-sm text-foreground">{assessment.notes ?? notesDraft.trim()}</p>
                  </CardContent>
                </Card>
              ) : null)}
            syncWarning={
              isConflictLocal && activeRecord?.conflict ? (
                <Alert variant="destructive" role="alert">
                  <AlertCircle />
                  <AlertDescription className="space-y-3">
                    <div>
                      <p className="font-semibold">{conflictTitle(activeRecord.conflict.code)}</p>
                      <p className="text-sm">{activeRecord.conflict.message}</p>
                      <p className="mt-1 text-xs">
                        As respostas, observações e nota prevista permanecem preservadas neste dispositivo para conferência com a coordenação.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="destructive" disabled={busy} onClick={() => setDiscardingConflict(true)}>
                        <Trash2 className="size-3.5" /> Descartar ficha local
                      </Button>
                    </div>
                  </AlertDescription>
                </Alert>
              ) : isPendingLocal ? (
                <Alert variant="warning" role="status">
                  <CloudUpload />
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Avaliação concluída neste dispositivo e pendente de envio ao servidor.
                      {!connected ? ' Será enviada automaticamente ao reconectar.' : ''}
                    </span>
                    {connected && (
                      <Button size="sm" variant="outline" disabled={draining || busy} onClick={() => void drainAllPending(true)}>
                        {draining ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                        Enviar agora
                      </Button>
                    )}
                  </AlertDescription>
                </Alert>
              ) : prepared && !finalized && showLocalDraftWarning ? (
                <Alert variant={conflict ? 'destructive' : 'warning'} role={conflict || syncError ? 'alert' : 'status'}>
                  <AlertCircle />
                  <AlertDescription className="space-y-3">
                    <p>{syncError || (remaining > 0
                      ? `${remaining} ${remaining === 1 ? 'alteração' : 'alterações'} aguardando confirmação do servidor.`
                      : 'Sem conexão: conclua a avaliação para salvar neste dispositivo e seguir para o próximo estudante.')}</p>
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
              ) : undefined
            }
          >
            {pendingSyncBanner}
            {offlineEditBlockingLeave && (
              <Alert variant="warning" role="status">
                <AlertCircle />
                <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                  <span>Sem conexão: conclua esta avaliação ou descarte o rascunho antes de abrir outro estudante.</span>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => {
                    if (count === 0 && !notesDraft.trim()) {
                      void confirmDiscardEditingDraft()
                    } else {
                      setDiscardingDraft(true)
                    }
                  }}>
                    <Trash2 className="size-3.5" /> Descartar rascunho
                  </Button>
                </AlertDescription>
              </Alert>
            )}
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
              blocked={blockedFinalization} offline={isOfflineFinalizationPath} error={error}
              onCancel={() => { setConfirming(false); setError('') }} onSubmit={finalize}
            />
          )}
          {pickerOpen && (
            <EvaluationStudentPicker
              current={assessment.student.id} roster={roster} notice={completionNotice} loading={busy}
              closed={closed} connected={connected} canOpen={!switchBlocked} error={error}
              onClose={() => { setPickerOpen(false); setError('') }}
              onRetry={openStudentPicker} onOpen={switchStudent}
            />
          )}
          {discardingDraft && (
            <ConfirmDialog
              title="Descartar rascunho em edição?"
              dismissible={!busy}
              onClose={() => setDiscardingDraft(false)}
              actions={<>
                <Button autoFocus variant="outline" disabled={busy} onClick={() => setDiscardingDraft(false)}>Continuar avaliando</Button>
                <Button variant="destructive" disabled={busy} onClick={() => void confirmDiscardEditingDraft()}>Descartar rascunho</Button>
              </>}
            >
              <p className="text-sm text-muted-foreground">
                As respostas e observações ainda não concluídas de <strong>{assessment.student.name}</strong> serão descartadas deste dispositivo para liberar a seleção de outro estudante.
              </p>
            </ConfirmDialog>
          )}
          {discardingConflict && (
            <ConfirmDialog
              title="Descartar ficha em conflito?"
              dismissible={!busy}
              onClose={() => setDiscardingConflict(false)}
              actions={<>
                <Button autoFocus variant="outline" disabled={busy} onClick={() => setDiscardingConflict(false)}>Cancelar</Button>
                <Button variant="destructive" disabled={busy} onClick={() => void confirmDiscardConflict()}>Confirmar descarte</Button>
              </>}
            >
              <p className="text-sm text-muted-foreground">
                Esta ação remove permanentemente do dispositivo a ficha em conflito de <strong>{assessment.student.name}</strong>. Confirme apenas após conferir com a coordenação.
              </p>
            </ConfirmDialog>
          )}
        </>
      )}
    </AppShell>
  )
}

type Institution = { id: number; name: string; canEvaluate: boolean; canCoordinate: boolean }

function AuthenticatedApp() {
  const [account, setAccount] = useState<string>()
  const [offlineSession, setOfflineSession] = useState<RestoredOfflineSession>()
  const [institutions, setInstitutions] = useState<Institution[] | null>(null)
  const [institution, setInstitution] = useState<Institution>()
  const [pending, setPending] = useState(true)
  const [coordinate, setCoordinate] = useState(false)
  const [error, setError] = useState('')
  const [globalPendingOfflineCount, setGlobalPendingOfflineCount] = useState(0)

  useEffect(() => {
    if (!account || !institution || !offlineEnabled || !coordinate) {
      setGlobalPendingOfflineCount(0)
      return
    }
    void countAccountPending(account, institution.id).then(setGlobalPendingOfflineCount).catch(() => {})
  }, [account, institution?.id, coordinate])

  async function loadInstitutions() {
    const available = await signedRequest<Institution[]>('/institutions')
    const current = activeAccount()
    setAccount(current)
    setOfflineSession(undefined)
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
          const cached = await restoreOfflineSession(new URLSearchParams(location.search), lastAccount()).catch(() => undefined)
          if (cached && cached.lease.account === lastAccount()) {
            setAccount(cached.lease.account)
            setOfflineSession(cached)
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
    void clearAllLeases().catch(() => {})
    setAccount(undefined)
    setOfflineSession(undefined)
    setInstitutions(null)
    setInstitution(undefined)
    setError(message)
  }

  async function performExit() {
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

  async function requestExit() {
    if (pending) return
    await performExit()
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
  const header = (sectionBusy = false, menu?: AppMenu, connection?: HeaderConnection, settings?: HeaderSettings) => (
    <AppHeader
      institution={institution?.name}
      accountEmail={currentAccountEmail()}
      onSwitch={switchInstitution}
      role={coordinate ? 'coordinator' : 'examiner'}
      onRole={changeRole}
      onLogout={institutions || institution ? () => void requestExit() : undefined}
      busy={pending || sectionBusy}
      menu={menu}
      connection={connection ?? (globalPendingOfflineCount > 0 ? { pendingOfflineCount: globalPendingOfflineCount } : undefined)}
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
            header={header}
            onSessionEnded={closeSession}
          />
        ) : (
          <AssessmentApp
            key={institution.id}
            tenant={institution.id}
            request={institutionRequest(institution.id, account)}
            scope={account ? { account, tenant: institution.id, institution: institution.name } : undefined}
            offlineSession={offlineSession}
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
                  className="flex w-full cursor-pointer items-center justify-between gap-4 px-5 py-4 text-left transition-colors duration-150 hover:bg-accent/50 disabled:cursor-not-allowed disabled:opacity-50"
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
        header={(busy, menu, connection) => <AppHeader home busy={busy} menu={menu} connection={connection} />}
      />
    )}
    <Toaster />
  </>,
)
