import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { AlertCircle, ChartColumn, CircleAlert, ClipboardList, GraduationCap, ListChecks, Pencil, Play, Plus, RefreshCw, Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { HttpError, signedRequest, unavailable } from './session'
import { ChecklistEditor, type ChecklistDraft, type ChecklistVersion } from './ChecklistEditor'
import CoordinatorDashboard, { type OpenExam } from './CoordinatorDashboard'
import ExamResults from './ExamResults'
import type { ConfiguredExam } from './api'
import type { AppMenu, HeaderConnection, HeaderSettings } from './components/AppHeader'
import { AppShell } from './components/AppShell'
import { PageHeader } from './components/PageHeader'
import { ListSkeleton, StatePanel } from './components/StatePanel'
import { ExamList } from './exams/ExamList'
import type { ExamStatusFilter } from './exams/examRow'
import { ExamStatusBadge } from './exams/examStatus'
import { NewExamDialog } from './exams/NewExamDialog'
import { StationDetailsDialog } from './exams/StationDetailsDialog'
import { CohortsSection } from './management/CohortsSection'
import { AssignCohortDialog, DialogError } from './management/StudentDialogs'
import { StudentSheet } from './management/StudentSheet'
import { StudentsSection } from './management/StudentsSection'
import { addStudentToCohorts, type Actions, type LatestExam, type LatestExams, type ManagedCohort, type PerformManagementAction, type Student } from './management/shared'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { pluralize } from '@/lib/format'
import { cn } from '@/lib/utils'

export type { PerformManagementAction } from './management/shared'

type Examiner = { id: number; name: string }
type Exam = ConfiguredExam
type Station = {
  id: number
  examId: number
  title: string
  checklistId: number
  weight: number
  examinerCount: number
  studentCount: number
}
type Overview = {
  students: Student[]
  examiners: Examiner[]
  drafts: ChecklistDraft[]
  versions: ChecklistVersion[]
  exams: Exam[]
  stations: Station[]
}
type ExamTarget = Parameters<OpenExam>[1]

const managementSections = [
  { id: 'Dashboard', label: 'Dashboard', icon: ChartColumn },
  { id: 'Provas', label: 'Provas', icon: ClipboardList },
  { id: 'Checklists', label: 'Checklists', icon: ListChecks },
  { id: 'Turmas', label: 'Turmas', icon: Users },
  { id: 'Estudantes', label: 'Estudantes', icon: GraduationCap },
] as const

type ManagementView = typeof managementSections[number]['id'] | 'Configurações'

const weightFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })

type ReportPolicy = {
  showCriteria: boolean
  showWeights: boolean
  showObservations: boolean
  updatedBy: string | null
  updatedAt: string | null
}

export default function Management({
  tenant,
  header,
  onSessionEnded,
}: {
  tenant: number
  header: (busy: boolean, menu: AppMenu, connection?: HeaderConnection, settings?: HeaderSettings) => ReactNode
  onSessionEnded: (message: string) => void
}) {
  const base = '/institutions/' + tenant + '/management'
  const [view, setView] = useState<ManagementView>('Dashboard')
  const [selectedExamId, setSelectedExamId] = useState<number>()
  const [examTarget, setExamTarget] = useState<ExamTarget>()
  const [newExamOpen, setNewExamOpen] = useState(false)
  const [selectedCohortId, setSelectedCohortId] = useState<number>()
  const [openStudentId, setOpenStudentId] = useState<number>()
  const [assigning, setAssigning] = useState<Student>()
  const [latestExams, setLatestExams] = useState<LatestExams>()
  const [data, setData] = useState<Overview>()
  const [cohorts, setCohorts] = useState<ManagedCohort[]>([])
  const [pending, setPending] = useState(true)
  const [serverUnavailable, setServerUnavailable] = useState(false)
  const [error, setError] = useState('')
  const latestRequest = useRef(0)

  function isServerFailure(failure: unknown) {
    return unavailable(failure) || (failure instanceof HttpError && failure.status >= 500)
  }

  function showError(failure: unknown) {
    const detail = failure instanceof Error ? failure.message : 'Não foi possível concluir a operação.'
    setError(detail)
    toast.error(detail)
    if (isServerFailure(failure)) setServerUnavailable(true)
    if (failure instanceof HttpError && failure.status === 401) onSessionEnded(detail)
  }

  async function load() {
    setPending(true)
    setError('')
    try {
      const [overview, groups] = await Promise.all([
        signedRequest<Overview>(base),
        signedRequest<ManagedCohort[]>(base + '/cohorts'),
      ])
      setData(overview)
      setCohorts(groups)
      setServerUnavailable(false)
    } catch (failure) {
      showError(failure)
    } finally {
      setPending(false)
    }
  }

  async function refresh() {
    try {
      const [overview, groups] = await Promise.all([
        signedRequest<Overview>(base),
        signedRequest<ManagedCohort[]>(base + '/cohorts'),
      ])
      if (overview && Array.isArray(overview.exams)) setData(overview)
      if (Array.isArray(groups)) setCohorts(groups)
      setServerUnavailable(false)
    } catch (failure) {
      if (failure instanceof HttpError && failure.status === 401) onSessionEnded(failure.message)
    }
  }

  async function loadLatestExams() {
    const current = ++latestRequest.current
    setLatestExams(undefined)
    try {
      const entries = await signedRequest<LatestExam[]>(base + '/students/latest-exams')
      if (current === latestRequest.current) setLatestExams(new Map(entries.map(entry => [entry.studentId, entry])))
    } catch (failure) {
      if (current === latestRequest.current) setLatestExams(null)
      if (failure instanceof HttpError && failure.status === 401) onSessionEnded(failure.message)
    }
  }

  useEffect(() => {
    void load()
  }, [tenant])

  async function save<T>(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: object) {
    return signedRequest<T>(base + path, method, body)
  }

  function upsertStudent(student: Student) {
    setData(current => {
      if (!current) return current
      const students = [...current.students.filter(item => item.id !== student.id), student].sort(
        (a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.id - b.id,
      )
      return { ...current, students }
    })
  }

  function upsertCohort(group: ManagedCohort) {
    setCohorts(current => [...current.filter(item => item.id !== group.id), group].sort(
      (a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.id - b.id,
    ))
  }

  function removeCohort(cohortId: number) {
    setCohorts(current => current.filter(item => item.id !== cohortId))
  }

  const perform: PerformManagementAction = async (work, apply, success, toastOptions, onInvalid) => {
    if (pending) return
    setPending(true)
    setError('')
    try {
      apply(await work())
      setServerUnavailable(false)
      if (success) toast.success(success, toastOptions)
    } catch (failure) {
      if (onInvalid && failure instanceof HttpError && failure.status === 422) {
        onInvalid(failure.message)
        toast.error(failure.message)
      } else {
        showError(failure)
      }
    } finally {
      setPending(false)
    }
  }

  function navigate(next: ManagementView) {
    setView(next)
    setError('')
    setOpenStudentId(undefined)
    window.scrollTo(0, 0)
    if (next === 'Estudantes' || next === 'Turmas') void loadLatestExams()
  }

  function select(next: ManagementView) {
    setSelectedCohortId(undefined)
    setSelectedExamId(undefined)
    setExamTarget(undefined)
    if (next === view) {
      window.scrollTo(0, 0)
      return
    }
    navigate(next)
    if (next === 'Provas' && data) void refresh()
  }

  function registerStudent(student: Student, cohortIds: number[]) {
    upsertStudent(student)
    if (cohortIds.length) {
      setCohorts(current => addStudentToCohorts(current, student.id, cohortIds))
    }
  }

  const openStudent = data?.students.find(student => student.id === openStudentId)
  const actions: Actions = { pending, error, save, perform }
  const peopleProps = {
    ...actions,
    cohorts,
    latestExams,
    onReloadExams: () => void loadLatestExams(),
    onOpenStudent: setOpenStudentId,
    onAssign: (student: Student) => { setError(''); setAssigning(student) },
    onCreated: registerStudent,
  }

  return (
    <AppShell>
      {header(
        pending,
        { label: 'Preparação da prova', items: managementSections, active: view, onSelect: id => select(id as ManagementView) },
        { serverUnavailable, onRetry: () => void load() },
        { active: view === 'Configurações', onOpen: () => navigate('Configurações') },
      )}
      <main className="page-content">
        <div role="status" className="sr-only">
          {pending && 'Aguarde…'}
        </div>

        {error && data && (
          <Alert variant="destructive" role="alert" className="mb-6">
            <AlertCircle />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!data && (
          <>
            <PageHeader title={view} />
            {pending ? <ListSkeleton label="Carregando dados da instituição" /> : (
              <StatePanel
                role="alert"
                icon={CircleAlert}
                tone="destructive"
                title="Não foi possível carregar os dados da instituição"
                action={<Button variant="outline" onClick={() => void load()}><RefreshCw />Tentar de novo</Button>}
              >
                {error && <p>{error}</p>}
                <p>Verifique sua conexão e tente de novo. Se o problema continuar, fale com o suporte.</p>
              </StatePanel>
            )}
          </>
        )}

        {data && view === 'Dashboard' && (
          <CoordinatorDashboard
            tenant={tenant}
            examCohorts={data.exams.map(exam => ({ id: exam.id, cohortIds: exam.cohortIds }))}
            cohorts={cohorts}
            onOpenExam={(examId, target) => {
              setSelectedExamId(examId)
              setExamTarget(target)
              navigate('Provas')
              void refresh()
            }}
            onNewExam={() => {
              setSelectedExamId(undefined)
              navigate('Provas')
              setNewExamOpen(true)
            }}
            onSessionEnded={onSessionEnded}
          />
        )}

        {data && view === 'Estudantes' && (
          <StudentsSection {...peopleProps} students={data.students} />
        )}

        {data && view === 'Turmas' && (
          <CohortsSection
            {...peopleProps}
            students={data.students}
            selectedId={selectedCohortId}
            onSelect={setSelectedCohortId}
            onUpdated={upsertCohort}
            onRemoved={removeCohort}
          />
        )}

        {data && view === 'Checklists' && (
          <>
            <PageHeader title="Checklists" description="Crie rascunhos de critérios e publique versões imutáveis para as estações." />
            <ChecklistEditor
              drafts={data.drafts}
              versions={data.versions}
              pending={pending}
              save={save}
              perform={perform}
              update={draft =>
                setData(current => {
                  if (!current) return current
                  const versions =
                    draft.publishedVersionId !== null &&
                    !current.versions.some(version => version.id === draft.publishedVersionId)
                      ? [{ id: draft.publishedVersionId, title: draft.title, version: 1 }, ...current.versions]
                      : current.versions
                  return {
                    ...current,
                    drafts: [draft, ...current.drafts.filter(item => item.id !== draft.id)],
                    versions,
                  }
                })
              }
            />
          </>
        )}

        {data && view === 'Provas' && (
          <Exams
            tenant={tenant}
            data={data}
            cohorts={cohorts}
            examId={selectedExamId}
            target={examTarget}
            newExamOpen={newExamOpen}
            onNewExamOpenChange={setNewExamOpen}
            onSelectExamId={id => { setExamTarget(undefined); setSelectedExamId(id) }}
            onRefresh={() => void refresh()}
            pending={pending}
            error={error}
            save={save}
            perform={perform}
            onSessionEnded={onSessionEnded}
            updateExam={exam =>
              setData(
                current =>
                  current && {
                    ...current,
                    exams: current.exams.some(item => item.id === exam.id)
                      ? current.exams.map(item => (item.id === exam.id ? exam : item))
                      : [exam, ...current.exams],
                    stations:
                      exam.status === 'PREPARATION'
                        ? current.stations.map(item =>
                            item.examId === exam.id ? { ...item, studentCount: exam.studentCount } : item,
                          )
                        : current.stations,
                  },
              )
            }
            removeExam={removedId =>
              setData(
                current =>
                  current && {
                    ...current,
                    exams: current.exams.filter(item => item.id !== removedId),
                    stations: current.stations.filter(item => item.examId !== removedId),
                  },
              )
            }
            addStation={station =>
              setData(
                current =>
                  current && {
                    ...current,
                    stations: [...current.stations, station],
                    exams: current.exams.map(item =>
                      item.id === station.examId
                        ? { ...item, stationCount: item.stationCount + 1 }
                        : item,
                    ),
                  },
              )
            }
          />
        )}

        {data && view === 'Configurações' && (
          <>
            <PageHeader
              title="Política de relatórios"
              description="Defina quais informações aparecem nos relatórios individuais entregues aos estudantes."
            />
            <ReportPolicySettings tenant={tenant} pending={pending} save={save} perform={perform} onSessionEnded={onSessionEnded} />
          </>
        )}

        {openStudent && (
          <StudentSheet
            key={openStudent.id}
            {...actions}
            tenant={tenant}
            student={openStudent}
            cohorts={cohorts}
            onClose={() => setOpenStudentId(undefined)}
            onUpdated={upsertStudent}
            onOpenCohort={id => { setSelectedCohortId(id); navigate('Turmas') }}
            onAssign={peopleProps.onAssign}
            onSessionEnded={onSessionEnded}
          />
        )}
        {assigning && (
          <AssignCohortDialog
            {...actions}
            student={assigning}
            cohorts={cohorts}
            onClose={() => setAssigning(undefined)}
            onLinked={upsertCohort}
          />
        )}
      </main>
    </AppShell>
  )
}

function ReportPolicySettings({
  tenant,
  pending,
  save,
  perform,
  onSessionEnded,
}: Actions & { tenant: number; onSessionEnded: (message: string) => void }) {
  const [policy, setPolicy] = useState<ReportPolicy>()
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    void signedRequest<ReportPolicy>(`/institutions/${tenant}/management/report-policy`)
      .then(setPolicy)
      .catch(failure => {
        if (failure instanceof HttpError && failure.status === 401) onSessionEnded(failure.message)
      })
      .finally(() => setLoading(false))
  }, [tenant])

  if (loading || !policy) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">Carregando política institucional…</CardContent>
      </Card>
    )
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!policy) return
    void perform(
      () =>
        save<ReportPolicy>('/report-policy', 'PUT', {
          showCriteria: policy.showCriteria,
          showWeights: policy.showWeights,
          showObservations: policy.showObservations,
        }),
      setPolicy,
      'Política de visibilidade atualizada e auditada.',
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Política institucional de relatórios</CardTitle>
        <CardDescription>
          Defina quais informações são exibidas na emissão do relatório individual em PDF entregue ao estudante. Toda alteração é registrada na trilha de auditoria.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit}>
          <fieldset disabled={pending} className="space-y-4">
            <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-border p-3.5 transition-colors hover:bg-muted/30">
              <Checkbox
                checked={policy.showCriteria}
                onChange={e => setPolicy({ ...policy, showCriteria: e.target.checked })}
                className="mt-0.5"
              />
              <div>
                <div className="text-[15px] font-semibold text-foreground">Exibir critérios detalhados</div>
                <div className="text-sm text-muted-foreground">
                  Inclui cada critério do checklist e a pontuação obtida por item no PDF individual.
                </div>
              </div>
            </label>

            <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-border p-3.5 transition-colors hover:bg-muted/30">
              <Checkbox
                checked={policy.showWeights}
                onChange={e => setPolicy({ ...policy, showWeights: e.target.checked })}
                className="mt-0.5"
              />
              <div>
                <div className="text-[15px] font-semibold text-foreground">Exibir pesos das estações</div>
                <div className="text-sm text-muted-foreground">
                  Mostra o peso configurado de cada estação no cabeçalho do relatório.
                </div>
              </div>
            </label>

            <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-border p-3.5 transition-colors hover:bg-muted/30">
              <Checkbox
                checked={policy.showObservations}
                onChange={e => setPolicy({ ...policy, showObservations: e.target.checked })}
                className="mt-0.5"
              />
              <div>
                <div className="text-[15px] font-semibold text-foreground">Exibir observações do examinador</div>
                <div className="text-sm text-muted-foreground">
                  Inclui o comentário textual registrado pelo avaliador em cada estação.
                </div>
              </div>
            </label>

            <div className="flex justify-end">
              <Button type="submit">Salvar política</Button>
            </div>
          </fieldset>
        </form>
      </CardContent>
    </Card>
  )
}

function examDeletionEffect(stationCount: number) {
  if (stationCount === 0) return 'Esta ação remove a prova em preparação e não pode ser desfeita.'
  const stations = stationCount === 1 ? 'A estação configurada' : `As ${stationCount} estações configuradas`
  return `${stations} e os vínculos desta prova em preparação também serão removidos. Esta ação não pode ser desfeita.`
}

function Exams({
  tenant,
  data,
  cohorts,
  examId,
  target,
  newExamOpen,
  onNewExamOpenChange,
  onSelectExamId,
  onRefresh,
  pending,
  error,
  save,
  perform,
  onSessionEnded,
  updateExam,
  removeExam,
  addStation,
}: Actions & {
  tenant: number
  data: Overview
  cohorts: ManagedCohort[]
  examId?: number
  target?: ExamTarget
  newExamOpen: boolean
  onNewExamOpenChange: (open: boolean) => void
  onSelectExamId: (id: number | undefined) => void
  onRefresh: () => void
  error: string
  onSessionEnded: (message: string) => void
  updateExam: (exam: Exam) => void
  removeExam: (examId: number) => void
  addStation: (station: Station) => void
}) {
  const [filter, setFilter] = useState<ExamStatusFilter>('ALL')
  const [query, setQuery] = useState('')
  const [editExamOpen, setEditExamOpen] = useState(false)
  const [confirmDeleteExam, setConfirmDeleteExam] = useState(false)
  const [stationTitle, setStationTitle] = useState('')
  const [version, setVersion] = useState('')
  const [weight, setWeight] = useState('1')
  const [examinerIds, setExaminerIds] = useState<number[]>([])

  const exam = data.exams.find(item => item.id === examId)
  const stations = data.stations.filter(item => item.examId === examId)
  const cohortMap = new Map(cohorts.map(group => [group.id, group]))
  const examStudentCount = exam?.status === 'PREPARATION' ? countStudents(exam.cohortIds) : exam?.studentCount

  function countStudents(ids: number[]) {
    return new Set(ids.flatMap(id => cohortMap.get(id)?.studentIds ?? [])).size
  }

  async function createExam(input: { title: string; cohortIds: number[] }) {
    let createdExam: Exam | undefined
    await perform(
      () => save<Exam>('/exams', 'POST', input),
      created => {
        createdExam = created
        updateExam(created)
        selectExam(created.id)
      },
      'Prova criada em preparação.',
    )
    return Boolean(createdExam)
  }

  async function editExam(input: { title: string; cohortIds: number[] }) {
    if (!exam) return false
    let updatedExam: Exam | undefined
    await perform(
      () => save<Exam>(`/exams/${exam.id}`, 'PUT', input),
      updated => {
        updatedExam = updated
        updateExam(updated)
      },
      'Prova atualizada.',
    )
    return Boolean(updatedExam)
  }

  function deleteExam() {
    if (!exam) return
    const deletedId = exam.id
    void perform(
      () => save<void>(`/exams/${deletedId}`, 'DELETE'),
      () => {
        setConfirmDeleteExam(false)
        setEditExamOpen(false)
        removeExam(deletedId)
        onSelectExamId(undefined)
        resetStationForm()
        window.scrollTo(0, 0)
      },
      'Prova excluída.',
    )
  }

  function resetStationForm() {
    setStationTitle('')
    setVersion('')
    setWeight('1')
    setExaminerIds([])
  }

  function selectExam(id: number) {
    onSelectExamId(id)
    setEditExamOpen(false)
    setConfirmDeleteExam(false)
    resetStationForm()
    window.scrollTo(0, 0)
  }

  function backToExams() {
    onSelectExamId(undefined)
    setEditExamOpen(false)
    setConfirmDeleteExam(false)
    resetStationForm()
    window.scrollTo(0, 0)
    onRefresh()
  }

  function createStation(event: FormEvent) {
    event.preventDefault()
    void perform(
      () =>
        save<Station>(`/exams/${examId}/stations`, 'POST', {
          title: stationTitle,
          checklistId: Number(version),
          weight: Number(weight),
          examinerIds,
        }),
      created => {
        addStation(created)
        resetStationForm()
      },
      'Estação adicionada.',
    )
  }

  const cohortNames = exam?.cohortIds.map(id => cohortMap.get(id)?.name ?? `Turma ${id}`).join(', ')
  const description = exam && [
    cohortNames,
    pluralize(examStudentCount ?? 0, 'estudante', 'estudantes'),
    pluralize(stations.length, 'estação', 'estações'),
    // Com mais de uma estação, o total de avaliadores distintos não é informado pela API.
    stations.length === 1 && pluralize(stations[0].examinerCount, 'avaliador', 'avaliadores'),
  ].filter(Boolean).join(' · ')

  const stationList = exam && (stations.length ? (
    <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
      {stations.map(item => (
        <li key={item.id} className="flex min-h-[76px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3 text-[15px] md:px-6">
          <div className="min-w-0 flex-1 max-md:basis-full">
            <div className="font-semibold wrap-anywhere">{item.title}</div>
            <div className="text-sm text-muted-foreground wrap-anywhere">
              {data.versions.find(checklist => checklist.id === item.checklistId)?.title}
            </div>
          </div>
          <span className="text-muted-foreground">
            {[
              `Peso ${weightFormat.format(item.weight)}`,
              pluralize(exam.status === 'PREPARATION' ? (examStudentCount ?? 0) : item.studentCount, 'estudante', 'estudantes'),
              pluralize(item.examinerCount, 'avaliador', 'avaliadores'),
            ].join(' · ')}
          </span>
          <StationDetailsDialog tenant={tenant} examId={exam.id} stationId={item.id} title={item.title} onSessionEnded={onSessionEnded} />
        </li>
      ))}
    </ul>
  ) : (
    <p className="text-[15px] text-muted-foreground">Nenhuma estação adicionada.</p>
  ))

  return exam ? (
    exam.status !== 'PREPARATION' ? (
      <ExamResults
        key={exam.id}
        tenant={tenant}
        exam={exam}
        description={description}
        stations={stationList}
        initialFilter={target?.filter}
        initialTab={target?.tab}
        onBack={backToExams}
        onExamUpdated={updated => updateExam({ ...exam, ...updated })}
        onSessionEnded={onSessionEnded}
      />
    ) : (
      <>
        <PageHeader
          back={{ label: 'Provas', accessibleName: 'Voltar para provas', disabled: pending, onClick: backToExams }}
          title={exam.title}
          badge={<ExamStatusBadge status={exam.status} />}
          description={description}
          actions={<>
            <Button variant="outline-destructive" disabled={pending} onClick={() => setConfirmDeleteExam(true)}>
              <Trash2 />
              Excluir prova
            </Button>
            <Button variant="outline" disabled={pending} onClick={() => setEditExamOpen(true)}>
              <Pencil />
              Editar prova
            </Button>
            {stations.length > 0 && (
              <Button
                disabled={pending}
                onClick={() => void perform(
                  () => save<Exam>(`/exams/${exam.id}/opening`, 'PUT'),
                  updateExam,
                  'Prova aberta para os avaliadores atribuídos.',
                )}
              >
                <Play />
                Abrir prova
              </Button>
            )}
          </>}
        />
        <h2 className="mb-4 text-lg font-semibold tracking-tight">Estações</h2>
        {stationList}
        <Card className="mt-8">
          <CardHeader><CardTitle>Nova estação</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={createStation}>
              <fieldset disabled={pending} className="space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_1fr_140px]">
                  <div className="space-y-2">
                    <Label htmlFor="station-title">Nome da estação</Label>
                    <Input
                      id="station-title"
                      required
                      maxLength={150}
                      value={stationTitle}
                      placeholder="Ex.: Exame cardiovascular"
                      onChange={e => setStationTitle(e.target.value)}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="station-checklist">Checklist publicado</Label>
                    <Select value={version} onValueChange={setVersion} disabled={pending}>
                      <SelectTrigger id="station-checklist">
                        <SelectValue placeholder="Selecione uma versão" />
                      </SelectTrigger>
                      <SelectContent>
                        {data.versions.map(item => (
                          <SelectItem key={item.id} value={String(item.id)}>
                            {item.title} · versão {item.version}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="station-weight">Peso da estação</Label>
                    <Input
                      id="station-weight"
                      required
                      type="number"
                      min="0.01"
                      max="9999.99"
                      step="0.01"
                      value={weight}
                      onChange={e => setWeight(e.target.value)}
                    />
                  </div>
                </div>

                <Assignments
                  title="Avaliadores"
                  items={data.examiners.map(item => ({ id: item.id, name: item.name }))}
                  selected={examinerIds}
                  setSelected={setExaminerIds}
                />

                <Button type="submit" disabled={!version || !examinerIds.length}>
                  <Plus />
                  Adicionar estação
                </Button>
              </fieldset>
            </form>
          </CardContent>
        </Card>
        <NewExamDialog
          open={editExamOpen}
          onOpenChange={setEditExamOpen}
          exam={exam}
          cohorts={cohorts}
          pending={pending}
          error={error}
          onCreate={editExam}
        />
        {confirmDeleteExam && (
          <Dialog open onOpenChange={open => { if (!open && !pending) setConfirmDeleteExam(false) }}>
            <DialogContent showCloseButton={false} className="max-w-[520px]">
              <DialogHeader className="pr-0">
                <DialogTitle>Excluir prova</DialogTitle>
                <DialogDescription>
                  Excluir a prova <strong className="wrap-anywhere text-foreground">{exam.title}</strong>?{' '}
                  {examDeletionEffect(stations.length)}
                </DialogDescription>
              </DialogHeader>
              <DialogError message={error} />
              <DialogFooter>
                <Button variant="outline" disabled={pending} onClick={() => setConfirmDeleteExam(false)}>Manter prova</Button>
                <Button variant="destructive" disabled={pending} onClick={deleteExam}>Excluir prova</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </>
    )
  ) : (
        <>
          <ExamList
            exams={data.exams}
            cohorts={cohorts}
            filter={filter}
            onFilterChange={setFilter}
            query={query}
            onQueryChange={setQuery}
            pending={pending}
            onSelectExam={selectExam}
            onOpenNewExam={() => onNewExamOpenChange(true)}
          />
          <NewExamDialog
            open={newExamOpen}
            onOpenChange={onNewExamOpenChange}
            cohorts={cohorts}
            pending={pending}
            error={error}
            onCreate={createExam}
          />
        </>
  )
}

function Assignments({
  title,
  items,
  selected,
  setSelected,
  emptyMessage = 'Nenhum vínculo disponível para seleção.',
}: {
  title: string
  items: { id: number; name: string; meta?: string; disabled?: boolean }[]
  selected: number[]
  setSelected: (ids: number[]) => void
  emptyMessage?: string
}) {
  return (
    <fieldset className="space-y-2.5 rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between">
        <legend className="text-sm font-semibold text-foreground">{title}</legend>
        <Badge variant="secondary">
          {selected.length} de {items.length}
        </Badge>
      </div>
      {items.length > 0 ? (
        <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
          {items.map(item => {
            const checked = selected.includes(item.id)
            return (
              <label
                key={item.id}
                className={cn(
                  'flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors duration-150 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-ring',
                  item.disabled
                    ? 'cursor-not-allowed border-border bg-accent/50 text-muted-foreground opacity-70'
                    : checked
                      ? 'cursor-pointer border-primary bg-accent text-accent-foreground font-medium'
                      : 'cursor-pointer border-border bg-card text-foreground hover:bg-accent/50',
                )}
              >
                <span className="flex items-center gap-2.5">
                  <Checkbox
                    checked={checked}
                    disabled={item.disabled}
                    onChange={event =>
                      setSelected(
                        event.target.checked
                          ? [...selected, item.id]
                          : selected.filter(id => id !== item.id),
                      )
                    }
                  />
                  <span>{item.name}</span>
                </span>
                {item.meta && (
                  <span className="text-xs text-muted-foreground">{item.meta}</span>
                )}
              </label>
            )
          })}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{emptyMessage}</p>
      )}
    </fieldset>
  )
}
