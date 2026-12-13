import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  ChevronsUpDown,
  ClipboardList,
  FileText,
  GraduationCap,
  History,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { HttpError, signedRequest } from './session'
import ExamResults from './ExamResults'
import type { Cohort } from './api'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

type Student = { id: number; name: string; registration: string; code: string }
type Examiner = { id: number; name: string }
type Option = { label: string; points: number | '' }
type Criterion = { label: string; options: Option[] }
type Draft = { id: number; title: string; criteria: Criterion[]; publishedVersionId: number | null }
type Version = { id: number; title: string; version: number }
type Exam = { id: number; title: string; status: 'PREPARATION' | 'OPEN' | 'CLOSED' | 'PUBLISHED' }
type Station = {
  id: number
  examId: number
  title: string
  checklistId: number
  weight: number
  examinerCount: number
  studentCount: number
  cohortIds: number[]
}
type Overview = {
  students: Student[]
  examiners: Examiner[]
  drafts: Draft[]
  versions: Version[]
  exams: Exam[]
  stations: Station[]
}
type ManagedCohort = Cohort & {
  academicTerm: string
  coursePeriod: number
  code: string | null
  clinicalArea: string | null
  subgroup: string | null
  notes: string | null
  studentIds: number[]
}

function courseCycle(period: number): 'Ciclo Básico' | 'Ciclo Clínico' | 'Internato' {
  if (period <= 4) return 'Ciclo Básico'
  if (period <= 8) return 'Ciclo Clínico'
  return 'Internato'
}

const CLINICAL_AREAS = [
  'Clínica Médica',
  'Cirurgia Geral',
  'Pediatria',
  'Ginecologia e Obstetrícia',
  'Saúde Coletiva',
  'Urgência e Emergência',
  'Semiologia',
] as const
type Tab = 'Turmas' | 'Estudantes' | 'Checklists' | 'Provas' | 'Política'
type ReportPolicy = {
  showCriteria: boolean
  showWeights: boolean
  showObservations: boolean
  updatedBy: string | null
  updatedAt: string | null
}
type StudentStationHistory = {
  stationId: number
  stationTitle: string
  weight: number
  checklistId: number
  checklistVersion: number
  status: string
  score: number | null
  finalizedAt: string | null
}
type StudentExamHistoryEntry = {
  examId: number
  examTitle: string
  examStatus: 'PREPARATION' | 'OPEN' | 'CLOSED' | 'PUBLISHED'
  publishedVersion: number | null
  publishedAt: string | null
  studentStatus: 'COMPLETE' | 'INCOMPLETE' | 'ABSENT'
  finalScore: number | null
  stations: StudentStationHistory[]
}
type StudentHistoryView = {
  studentId: number
  name: string
  registration: string
  code: string
  exams: StudentExamHistoryEntry[]
}
type Save = <T>(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: object) => Promise<T>

const examStatus = {
  PREPARATION: 'Em preparação',
  OPEN: 'Aberta',
  CLOSED: 'Encerrada',
  PUBLISHED: 'Publicada',
} as const
const examBadgeVariant = {
  PREPARATION: 'warning',
  OPEN: 'success',
  CLOSED: 'secondary',
  PUBLISHED: 'success',
} as const

const blankCriterion = (): Criterion => ({
  label: '',
  options: [
    { label: 'Não realizou', points: 0 },
    { label: 'Realizou', points: 1 },
  ],
})

export default function Management({
  tenant,
  header,
  onSessionEnded,
}: {
  tenant: number
  header: (busy: boolean) => ReactNode
  onSessionEnded: (message: string) => void
}) {
  const base = '/institutions/' + tenant + '/management'
  const [tab, setTab] = useState<Tab>('Estudantes')
  const [data, setData] = useState<Overview>()
  const [cohorts, setCohorts] = useState<ManagedCohort[]>([])
  const [pending, setPending] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  function showError(failure: unknown) {
    const detail = failure instanceof Error ? failure.message : 'Não foi possível concluir a operação.'
    setError(detail)
    toast.error(detail)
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
    } catch (failure) {
      showError(failure)
    } finally {
      setPending(false)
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
    setCohorts(current => {
      const next = [...current.filter(item => item.id !== group.id), group].sort(
        (a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.id - b.id,
      )
      const membersByCohort = new Map(next.map(item => [item.id, item.studentIds]))
      setData(overview => {
        if (!overview) return overview
        const prepExamIds = new Set(overview.exams.filter(exam => exam.status === 'PREPARATION').map(exam => exam.id))
        const stations = overview.stations.map(station => {
          if (!prepExamIds.has(station.examId) || !station.cohortIds.includes(group.id)) return station
          const uniqueStudents = new Set<number>()
          for (const cid of station.cohortIds) {
            for (const sid of membersByCohort.get(cid) ?? []) uniqueStudents.add(sid)
          }
          return { ...station, studentCount: uniqueStudents.size }
        })
        return { ...overview, stations }
      })
      return next
    })
  }

  function removeCohort(cohortId: number) {
    setCohorts(current => current.filter(item => item.id !== cohortId))
  }

  async function perform<T>(work: () => Promise<T>, apply: (result: T) => void, success: string) {
    if (pending) return
    setPending(true)
    setError('')
    setMessage('')
    try {
      apply(await work())
      setMessage(success)
      toast.success(success)
    } catch (failure) {
      showError(failure)
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="min-h-screen bg-background">
      {header(pending)}
      <main className="mx-auto w-full max-w-5xl px-4 py-8 pb-16 sm:px-6 sm:py-10">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Preparar avaliação
            </h1>
            <p className="text-sm text-muted-foreground">
              Gerencie estudantes, turmas, versões publicadas de checklists e estações da prova.
            </p>
          </div>
          <div role="status" className="min-h-6">
            {pending ? (
              <Badge variant="secondary">
                <Loader2 className="size-3.5 animate-spin" />
                Aguarde…
              </Badge>
            ) : message ? (
              <Badge variant="success">
                <CheckCircle2 className="size-3.5" />
                {message}
              </Badge>
            ) : null}
          </div>
        </div>

        {error && (
          <Alert variant="destructive" role="alert" className="mb-6">
            <AlertCircle />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <Tabs
          value={tab}
          onValueChange={value => {
            setTab(value as Tab)
            setError('')
            setMessage('')
          }}
        >
          <TabsList aria-label="Preparação da prova" className="h-auto w-full flex-wrap sm:w-auto">
            <TabsTrigger value="Estudantes" disabled={pending} className="flex-1 sm:flex-initial">
              <GraduationCap className="size-4" />
              Estudantes
            </TabsTrigger>
            <TabsTrigger value="Turmas" disabled={pending} className="flex-1 sm:flex-initial">
              <Users className="size-4" />
              Turmas
            </TabsTrigger>
            <TabsTrigger value="Checklists" disabled={pending} className="flex-1 sm:flex-initial">
              <FileText className="size-4" />
              Checklists
            </TabsTrigger>
            <TabsTrigger value="Provas" disabled={pending} className="flex-1 sm:flex-initial">
              <ClipboardList className="size-4" />
              Provas
            </TabsTrigger>
            <TabsTrigger value="Política" disabled={pending} className="flex-1 sm:flex-initial">
              <ShieldCheck className="size-4" />
              Política
            </TabsTrigger>
          </TabsList>

          {!data && pending && (
            <div className="mt-6 space-y-4" aria-hidden="true">
              <Skeleton className="h-44 w-full rounded-xl" />
              <Skeleton className="h-28 w-full rounded-xl" />
            </div>
          )}

          {!data && !pending && (
            <Card className="mt-6">
              <CardContent className="flex flex-col items-start gap-3 py-8">
                <p className="text-sm text-muted-foreground">Não foi possível carregar os dados da instituição.</p>
                <Button variant="outline" onClick={() => void load()}>
                  <RefreshCw />
                  Tentar novamente
                </Button>
              </CardContent>
            </Card>
          )}

          {data && (
            <>
              <TabsContent value="Estudantes">
                <Students
                  tenant={tenant}
                  data={data.students}
                  cohorts={cohorts}
                  pending={pending}
                  save={save}
                  perform={perform}
                  onSessionEnded={onSessionEnded}
                  update={upsertStudent}
                />
              </TabsContent>

              <TabsContent value="Turmas">
                <Cohorts
                  cohorts={cohorts}
                  students={data.students}
                  pending={pending}
                  save={save}
                  perform={perform}
                  update={upsertCohort}
                  remove={removeCohort}
                  updateStudent={upsertStudent}
                />
              </TabsContent>

              <TabsContent value="Checklists">
                <Checklists
                  data={data}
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
              </TabsContent>

              <TabsContent value="Provas">
                <Exams
                  tenant={tenant}
                  data={data}
                  cohorts={cohorts}
                  pending={pending}
                  save={save}
                  perform={perform}
                  onSessionEnded={onSessionEnded}
                  updateExam={exam =>
                    setData(
                      current =>
                        current && {
                          ...current,
                          exams: [exam, ...current.exams.filter(item => item.id !== exam.id)],
                        },
                    )
                  }
                  addStation={station =>
                    setData(current => current && { ...current, stations: [...current.stations, station] })
                  }
                />
              </TabsContent>

              <TabsContent value="Política">
                <ReportPolicySettings
                  tenant={tenant}
                  pending={pending}
                  save={save}
                  perform={perform}
                  onSessionEnded={onSessionEnded}
                />
              </TabsContent>
            </>
          )}
        </Tabs>
      </main>
    </div>
  )
}

type Actions = {
  pending: boolean
  save: Save
  perform: <T>(work: () => Promise<T>, apply: (result: T) => void, success: string) => Promise<void>
}

type CohortFormState = {
  name: string
  academicTerm: string
  coursePeriod: string
  code: string
  clinicalArea: string
  subgroup: string
  notes: string
}

const emptyCohortForm = (): CohortFormState => ({
  name: '',
  academicTerm: '2026.2',
  coursePeriod: '6',
  code: '',
  clinicalArea: '',
  subgroup: '',
  notes: '',
})

function normalizeSearch(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function Cohorts({
  cohorts,
  students,
  pending,
  save,
  perform,
  update,
  remove,
  updateStudent,
}: Actions & {
  cohorts: ManagedCohort[]
  students: Student[]
  update: (cohort: ManagedCohort) => void
  remove: (cohortId: number) => void
  updateStudent: (student: Student) => void
}) {
  const [selectedId, setSelectedId] = useState<number>()
  const [search, setSearch] = useState('')
  const [termFilter, setTermFilter] = useState('ALL')
  const [cycleFilter, setCycleFilter] = useState('ALL')
  const [occupancyFilter, setOccupancyFilter] = useState('ALL')

  const [formOpen, setFormOpen] = useState(false)
  const [editingCohort, setEditingCohort] = useState<ManagedCohort>()
  const [form, setForm] = useState<CohortFormState>(emptyCohortForm)

  const [confirmDeleteCohort, setConfirmDeleteCohort] = useState<ManagedCohort>()
  const [confirmRemoveStudent, setConfirmRemoveStudent] = useState<{ cohort: ManagedCohort; student: Student }>()

  const [pickerOpen, setPickerOpen] = useState(false)
  const [studentsToAdd, setStudentsToAdd] = useState<number[]>([])
  const [memberSearch, setMemberSearch] = useState('')

  const [editingStudentId, setEditingStudentId] = useState<number>()
  const [editingStudentName, setEditingStudentName] = useState('')
  const [editingStudentReg, setEditingStudentReg] = useState('')

  const selected = cohorts.find(item => item.id === selectedId)
  const studentMap = new Map(students.map(item => [item.id, item]))
  const selectedStudents = selected
    ? selected.studentIds
        .map(id => studentMap.get(id))
        .filter((item): item is Student => Boolean(item))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.id - b.id)
    : []
  const availableStudents = selected
    ? students.filter(student => !selected.studentIds.includes(student.id))
    : []

  const availableTerms = Array.from(new Set(cohorts.map(c => c.academicTerm))).sort((a, b) => b.localeCompare(a))
  const normalizedQuery = normalizeSearch(search.trim())
  const filteredCohorts = cohorts.filter(group => {
    if (termFilter !== 'ALL' && group.academicTerm !== termFilter) return false
    if (cycleFilter !== 'ALL' && courseCycle(group.coursePeriod) !== cycleFilter) return false
    if (occupancyFilter === 'WITH_STUDENTS' && group.studentIds.length === 0) return false
    if (occupancyFilter === 'EMPTY' && group.studentIds.length > 0) return false
    if (!normalizedQuery) return true
    const haystack = normalizeSearch(
      [group.name, group.code ?? '', group.academicTerm, `${group.coursePeriod}º`, group.clinicalArea ?? '', group.subgroup ?? ''].join(' '),
    )
    return haystack.includes(normalizedQuery)
  })
  const hasActiveFilters =
    Boolean(search.trim()) || termFilter !== 'ALL' || cycleFilter !== 'ALL' || occupancyFilter !== 'ALL'

  const normalizedMemberQuery = normalizeSearch(memberSearch.trim())
  const filteredSelectedStudents = selectedStudents.filter(student => {
    if (!normalizedMemberQuery) return true
    return (
      normalizeSearch(student.name).includes(normalizedMemberQuery) ||
      normalizeSearch(student.registration).includes(normalizedMemberQuery) ||
      normalizeSearch(student.code).includes(normalizedMemberQuery)
    )
  })

  function openCreateDialog() {
    setEditingCohort(undefined)
    setForm(emptyCohortForm())
    setFormOpen(true)
  }

  function openEditDialog(group: ManagedCohort) {
    setEditingCohort(group)
    setForm({
      name: group.name,
      academicTerm: group.academicTerm,
      coursePeriod: String(group.coursePeriod),
      code: group.code ?? '',
      clinicalArea: group.clinicalArea ?? '',
      subgroup: group.subgroup ?? '',
      notes: group.notes ?? '',
    })
    setFormOpen(true)
  }

  function submitCohortForm(event: FormEvent) {
    event.preventDefault()
    const payload = {
      name: form.name.trim(),
      academicTerm: form.academicTerm.trim(),
      coursePeriod: Number(form.coursePeriod),
      code: form.code.trim() || null,
      clinicalArea: form.clinicalArea.trim() || null,
      subgroup: form.subgroup.trim() || null,
      notes: form.notes.trim() || null,
      studentIds: editingCohort ? editingCohort.studentIds : [],
    }
    const path = editingCohort ? `/cohorts/${editingCohort.id}` : '/cohorts'
    const method = editingCohort ? 'PUT' : 'POST'
    void perform(
      () => save<ManagedCohort>(path, method, payload),
      saved => {
        update(saved)
        setSelectedId(saved.id)
        setStudentsToAdd([])
        setFormOpen(false)
        setEditingCohort(undefined)
      },
      editingCohort ? `Turma "${payload.name}" atualizada.` : `Turma "${payload.name}" criada com sucesso.`,
    )
  }

  function executeDeleteCohort() {
    if (!confirmDeleteCohort) return
    const target = confirmDeleteCohort
    void perform(
      () => save<void>(`/cohorts/${target.id}`, 'DELETE'),
      () => {
        remove(target.id)
        if (selectedId === target.id) setSelectedId(undefined)
        setConfirmDeleteCohort(undefined)
      },
      `Turma "${target.name}" excluída.`,
    )
  }

  function toggleStudentSelection(studentId: number) {
    setStudentsToAdd(current =>
      current.includes(studentId) ? current.filter(id => id !== studentId) : [...current, studentId],
    )
  }

  function addSelectedStudents() {
    if (!selected || studentsToAdd.length === 0) return
    const count = studentsToAdd.length
    void perform(
      () => save<ManagedCohort>(`/cohorts/${selected.id}/students`, 'POST', { studentIds: studentsToAdd }),
      updated => {
        update(updated)
        setStudentsToAdd([])
        setPickerOpen(false)
      },
      count === 1 ? '1 estudante adicionado à turma.' : `${count} estudantes adicionados à turma.`,
    )
  }

  function executeRemoveStudent() {
    if (!confirmRemoveStudent) return
    const { cohort, student } = confirmRemoveStudent
    void perform(
      () => save<ManagedCohort>(`/cohorts/${cohort.id}/students/${student.id}`, 'DELETE'),
      updated => {
        update(updated)
        if (editingStudentId === student.id) setEditingStudentId(undefined)
        setConfirmRemoveStudent(undefined)
      },
      `${student.name} removido(a) da turma ${cohort.name}.`,
    )
  }

  function startEditStudent(student: Student) {
    setEditingStudentId(student.id)
    setEditingStudentName(student.name)
    setEditingStudentReg(student.registration)
  }

  function submitEditStudent(event: FormEvent, studentId: number) {
    event.preventDefault()
    void perform(
      () =>
        save<Student>(`/students/${studentId}`, 'PUT', {
          name: editingStudentName,
          registration: editingStudentReg,
        }),
      updated => {
        updateStudent(updated)
        setEditingStudentId(undefined)
      },
      `Dados de ${editingStudentName.trim()} atualizados.`,
    )
  }

  function openCohort(groupId: number) {
    setSelectedId(groupId)
    setStudentsToAdd([])
    setMemberSearch('')
    setEditingStudentId(undefined)
  }

  return (
    <div className="space-y-6">
      {selected ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => {
                setSelectedId(undefined)
                setStudentsToAdd([])
                setMemberSearch('')
                setEditingStudentId(undefined)
              }}
            >
              <ArrowLeft className="size-4" />
              Voltar para turmas
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={pending} onClick={() => openEditDialog(selected)}>
                <Pencil className="size-3.5" />
                Editar turma
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                aria-label={`Excluir turma ${selected.name}`}
                onClick={() => setConfirmDeleteCohort(selected)}
              >
                <Trash2 className="size-3.5 text-destructive" />
              </Button>
            </div>
          </div>

          <Card>
            <CardHeader className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-xl">{selected.name}</CardTitle>
                {selected.code && (
                  <code className="rounded border border-border bg-muted px-2 py-0.5 font-mono text-xs text-foreground">
                    {selected.code}
                  </code>
                )}
                <Badge variant="secondary">{selected.academicTerm}</Badge>
                <Badge variant="outline">
                  {selected.coursePeriod}º período · {courseCycle(selected.coursePeriod)}
                </Badge>
              </div>
              <CardDescription>
                {[
                  `${selectedStudents.length} ${selectedStudents.length === 1 ? 'estudante vinculado' : 'estudantes vinculados'}`,
                  selected.clinicalArea,
                  selected.subgroup,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </CardDescription>
              {selected.notes && (
                <p className="pt-1 text-xs text-muted-foreground">{selected.notes}</p>
              )}
            </CardHeader>

            <CardContent className="space-y-6">
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-foreground">Adicionar estudantes à turma</h3>
                {availableStudents.length > 0 ? (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          role="combobox"
                          aria-expanded={pickerOpen}
                          disabled={pending}
                          className="h-11 flex-1 justify-between font-normal"
                        >
                          <span className="truncate">
                            {studentsToAdd.length > 0
                              ? `${studentsToAdd.length} ${studentsToAdd.length === 1 ? 'estudante selecionado' : 'estudantes selecionados'}`
                              : 'Selecionar estudantes por nome ou matrícula...'}
                          </span>
                          <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="start">
                        <Command>
                          <CommandInput placeholder="Buscar estudante por nome ou matrícula..." />
                          <CommandList>
                            <CommandEmpty>Nenhum estudante disponível encontrado.</CommandEmpty>
                            <CommandGroup>
                              {availableStudents.map(student => {
                                const checked = studentsToAdd.includes(student.id)
                                return (
                                  <CommandItem
                                    key={student.id}
                                    value={`${student.name} ${student.registration} ${student.code}`}
                                    onSelect={() => toggleStudentSelection(student.id)}
                                  >
                                    <span
                                      className={cn(
                                        'flex size-4 shrink-0 items-center justify-center rounded border transition-colors',
                                        checked ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card',
                                      )}
                                      aria-hidden="true"
                                    >
                                      {checked && <Check className="size-3 stroke-[3]" />}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate text-sm font-medium">{student.name}</div>
                                      <div className="font-mono text-xs text-muted-foreground">
                                        Matrícula {student.registration}
                                      </div>
                                    </div>
                                  </CommandItem>
                                )
                              })}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>

                    <Button
                      type="button"
                      disabled={pending || studentsToAdd.length === 0}
                      onClick={addSelectedStudents}
                    >
                      <UserPlus />
                      Adicionar {studentsToAdd.length > 1 ? `(${studentsToAdd.length})` : 'à turma'}
                    </Button>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {students.length
                      ? 'Todos os estudantes cadastrados na instituição já estão nesta turma.'
                      : 'Nenhum estudante cadastrado. Cadastre estudantes na aba Estudantes para vinculá-los aqui.'}
                  </p>
                )}
              </div>

              <Separator />

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-foreground">Estudantes da turma</h3>
                    <Badge variant="secondary">{selectedStudents.length}</Badge>
                  </div>
                  {selectedStudents.length > 3 && (
                    <div className="relative w-full sm:w-64">
                      <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        aria-label="Buscar aluno nesta turma"
                        value={memberSearch}
                        placeholder="Buscar aluno nesta turma..."
                        onChange={e => setMemberSearch(e.target.value)}
                        className="h-9 pl-8 text-xs"
                      />
                    </div>
                  )}
                </div>

                {filteredSelectedStudents.length > 0 ? (
                  <ul className="overflow-hidden rounded-lg border border-border divide-y divide-border">
                    {filteredSelectedStudents.map(student => {
                      const isEditing = editingStudentId === student.id
                      return (
                        <li key={student.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                          {isEditing ? (
                            <form
                              onSubmit={event => submitEditStudent(event, student.id)}
                              className="grid w-full grid-cols-1 gap-2.5 sm:grid-cols-[1fr_200px_auto] sm:items-end"
                            >
                              <div className="space-y-1">
                                <Label htmlFor={`cohort-edit-student-name-${student.id}`}>Nome</Label>
                                <Input
                                  id={`cohort-edit-student-name-${student.id}`}
                                  required
                                  maxLength={120}
                                  value={editingStudentName}
                                  onChange={e => setEditingStudentName(e.target.value)}
                                />
                              </div>
                              <div className="space-y-1">
                                <Label htmlFor={`cohort-edit-student-reg-${student.id}`}>Matrícula</Label>
                                <Input
                                  id={`cohort-edit-student-reg-${student.id}`}
                                  required
                                  maxLength={64}
                                  value={editingStudentReg}
                                  onChange={e => setEditingStudentReg(e.target.value)}
                                />
                              </div>
                              <div className="flex items-center gap-2">
                                <Button type="submit" size="sm" disabled={pending}>
                                  <Check className="size-3.5" />
                                  Salvar
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={pending}
                                  onClick={() => setEditingStudentId(undefined)}
                                >
                                  <X className="size-3.5" />
                                  Cancelar
                                </Button>
                              </div>
                            </form>
                          ) : (
                            <>
                              <div className="min-w-0">
                                <div className="truncate text-sm font-medium text-foreground">{student.name}</div>
                                <div className="text-xs text-muted-foreground">Matrícula {student.registration}</div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <code className="rounded-md border border-border bg-muted px-2.5 py-1 font-mono text-xs text-foreground">
                                  {student.code}
                                </code>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={pending}
                                  onClick={() => startEditStudent(student)}
                                >
                                  <Pencil className="size-3.5" />
                                  Editar
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={pending}
                                  onClick={() => setConfirmRemoveStudent({ cohort: selected, student })}
                                >
                                  <UserMinus className="size-3.5" />
                                  Remover da turma
                                </Button>
                              </div>
                            </>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {selectedStudents.length === 0
                      ? 'Nenhum estudante vinculado a esta turma.'
                      : 'Nenhum estudante encontrado para esta busca.'}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h2 className="text-base font-semibold text-foreground">Turmas da instituição</h2>
              <Badge variant="secondary">
                {hasActiveFilters ? `${filteredCohorts.length} de ${cohorts.length}` : cohorts.length}
              </Badge>
            </div>
            <Button onClick={openCreateDialog} disabled={pending}>
              <Plus />
              Nova turma
            </Button>
          </div>

          <Card>
            <CardContent className="p-5 sm:p-6">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-[1fr_170px_195px_170px]">
                <div className="relative sm:col-span-3 lg:col-span-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    aria-label="Buscar turmas"
                    value={search}
                    placeholder="Buscar por nome, código, área ou subgrupo..."
                    onChange={e => setSearch(e.target.value)}
                    className="pl-10"
                  />
                </div>

                <Select value={termFilter} onValueChange={setTermFilter}>
                  <SelectTrigger aria-label="Filtrar por semestre letivo">
                    <SelectValue placeholder="Semestre" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Todos os semestres</SelectItem>
                    {availableTerms.map(term => (
                      <SelectItem key={term} value={term}>
                        {term}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={cycleFilter} onValueChange={setCycleFilter}>
                  <SelectTrigger aria-label="Filtrar por ciclo de formação">
                    <SelectValue placeholder="Ciclo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Todos os ciclos</SelectItem>
                    <SelectItem value="Ciclo Básico">Ciclo Básico (1º–4º)</SelectItem>
                    <SelectItem value="Ciclo Clínico">Ciclo Clínico (5º–8º)</SelectItem>
                    <SelectItem value="Internato">Internato (9º–12º)</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={occupancyFilter} onValueChange={setOccupancyFilter}>
                  <SelectTrigger aria-label="Filtrar por ocupação">
                    <SelectValue placeholder="Ocupação" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Todas as turmas</SelectItem>
                    <SelectItem value="WITH_STUDENTS">Com estudantes</SelectItem>
                    <SelectItem value="EMPTY">Sem estudantes</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {hasActiveFilters && (
                <div className="mt-3 flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSearch('')
                      setTermFilter('ALL')
                      setCycleFilter('ALL')
                      setOccupancyFilter('ALL')
                    }}
                  >
                    <X className="size-3.5" />
                    Limpar filtros
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          {filteredCohorts.length ? (
            <ul className="overflow-hidden rounded-xl border border-border bg-card divide-y divide-border">
              {filteredCohorts.map(group => {
                const cycle = courseCycle(group.coursePeriod)
                return (
                  <li
                    key={group.id}
                    onClick={() => !pending && openCohort(group.id)}
                    className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-5 py-4 transition-colors duration-150 hover:bg-accent/50"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-semibold text-foreground">{group.name}</span>
                        {group.code && (
                          <code className="rounded border border-border bg-muted px-2 py-0.5 font-mono text-xs text-foreground">
                            {group.code}
                          </code>
                        )}
                        <Badge variant="secondary">{group.academicTerm}</Badge>
                        <Badge variant="outline">
                          {group.coursePeriod}º período · {cycle}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>
                          {group.studentIds.length} {group.studentIds.length === 1 ? 'estudante' : 'estudantes'}
                        </span>
                        {group.clinicalArea && <span>· {group.clinicalArea}</span>}
                        {group.subgroup && <span>· {group.subgroup}</span>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2" onClick={e => e.stopPropagation()}>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={pending}
                        onClick={() => openCohort(group.id)}
                      >
                        <Users className="size-3.5" />
                        Alunos
                        <ChevronRight className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={pending}
                        aria-label={`Editar turma ${group.name}`}
                        onClick={() => openEditDialog(group)}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={pending}
                        aria-label={`Excluir turma ${group.name}`}
                        onClick={() => setConfirmDeleteCohort(group)}
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : (
            <Card>
              <CardContent className="flex flex-col items-start gap-3 p-6 text-sm text-muted-foreground">
                {cohorts.length === 0 ? (
                  <>
                    <p>Nenhuma turma cadastrada na instituição.</p>
                    <Button variant="outline" size="sm" onClick={openCreateDialog}>
                      <Plus />
                      Cadastrar primeira turma
                    </Button>
                  </>
                ) : (
                  <p>Nenhuma turma encontrada para os filtros aplicados.</p>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingCohort ? 'Editar turma' : 'Nova turma'}</DialogTitle>
            <DialogDescription>
              Informe os dados acadêmicos da turma de Medicina para organização de estações e relatórios OSCE.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={submitCohortForm} className="space-y-4">
            <fieldset disabled={pending} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="cohort-dialog-name">Nome da turma *</Label>
                <Input
                  id="cohort-dialog-name"
                  required
                  maxLength={160}
                  value={form.name}
                  placeholder="Ex.: Turma XLII · Subgrupo A"
                  onChange={e => setForm(current => ({ ...current, name: e.target.value }))}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="cohort-dialog-term">Semestre letivo *</Label>
                  <Input
                    id="cohort-dialog-term"
                    required
                    maxLength={32}
                    value={form.academicTerm}
                    placeholder="Ex.: 2026.2"
                    onChange={e => setForm(current => ({ ...current, academicTerm: e.target.value }))}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="cohort-dialog-period">Período do curso *</Label>
                  <Select
                    value={form.coursePeriod}
                    onValueChange={value => setForm(current => ({ ...current, coursePeriod: value }))}
                  >
                    <SelectTrigger id="cohort-dialog-period">
                      <SelectValue placeholder="Selecione o período" />
                    </SelectTrigger>
                    <SelectContent>
                      {Array.from({ length: 12 }, (_, idx) => idx + 1).map(period => (
                        <SelectItem key={period} value={String(period)}>
                          {period}º período · {courseCycle(period)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="cohort-dialog-code">Código / Sigla</Label>
                  <Input
                    id="cohort-dialog-code"
                    maxLength={32}
                    value={form.code}
                    placeholder="Ex.: MED-6P-A"
                    onChange={e => setForm(current => ({ ...current, code: e.target.value }))}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="cohort-dialog-subgroup">Subgrupo / Lote</Label>
                  <Input
                    id="cohort-dialog-subgroup"
                    maxLength={40}
                    value={form.subgroup}
                    placeholder="Ex.: Subgrupo A, G1"
                    onChange={e => setForm(current => ({ ...current, subgroup: e.target.value }))}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="cohort-dialog-area">Área / Módulo / Rodízio</Label>
                <Input
                  id="cohort-dialog-area"
                  list="clinical-areas-suggestions"
                  maxLength={120}
                  value={form.clinicalArea}
                  placeholder="Ex.: Clínica Médica, Pediatria, Internato..."
                  onChange={e => setForm(current => ({ ...current, clinicalArea: e.target.value }))}
                />
                <datalist id="clinical-areas-suggestions">
                  {CLINICAL_AREAS.map(area => (
                    <option key={area} value={area} />
                  ))}
                </datalist>
              </div>

              <div className="space-y-2">
                <Label htmlFor="cohort-dialog-notes">Observações</Label>
                <textarea
                  id="cohort-dialog-notes"
                  rows={3}
                  maxLength={500}
                  value={form.notes}
                  placeholder="Notas internas da coordenação (opcional)"
                  onChange={e => setForm(current => ({ ...current, notes: e.target.value }))}
                  className="flex w-full rounded-lg border border-input bg-card px-3.5 py-2.5 text-sm text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-primary/20 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
                />
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={!form.name.trim() || !form.academicTerm.trim()}>
                  {editingCohort ? 'Salvar alterações' : 'Criar turma'}
                </Button>
              </DialogFooter>
            </fieldset>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(confirmDeleteCohort)} onOpenChange={open => !open && setConfirmDeleteCohort(undefined)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Excluir turma</DialogTitle>
            <DialogDescription>
              Tem certeza que deseja excluir a turma{' '}
              <strong className="text-foreground">{confirmDeleteCohort?.name}</strong>? Os estudantes cadastrados na
              instituição não serão apagados, apenas o vínculo com esta turma.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setConfirmDeleteCohort(undefined)}>
              Cancelar
            </Button>
            <Button type="button" variant="destructive" disabled={pending} onClick={executeDeleteCohort}>
              Excluir turma
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(confirmRemoveStudent)} onOpenChange={open => !open && setConfirmRemoveStudent(undefined)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Remover estudante da turma</DialogTitle>
            <DialogDescription>
              Remover <strong className="text-foreground">{confirmRemoveStudent?.student.name}</strong> da turma{' '}
              <strong className="text-foreground">{confirmRemoveStudent?.cohort.name}</strong>? Provas já abertas ou
              encerradas preservam o histórico existente.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setConfirmRemoveStudent(undefined)}
            >
              Cancelar
            </Button>
            <Button type="button" variant="destructive" disabled={pending} onClick={executeRemoveStudent}>
              Remover da turma
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Students({
  tenant,
  data,
  cohorts,
  pending,
  save,
  perform,
  onSessionEnded,
  update,
}: Actions & {
  tenant: number
  data: Student[]
  cohorts: ManagedCohort[]
  onSessionEnded: (message: string) => void
  update: (value: Student) => void
}) {
  const [name, setName] = useState('')
  const [registration, setRegistration] = useState('')
  const [created, setCreated] = useState<Student>()
  const [editingId, setEditingId] = useState<number>()
  const [editName, setEditName] = useState('')
  const [editRegistration, setEditRegistration] = useState('')
  const [history, setHistory] = useState<StudentHistoryView>()
  const [loadingHistory, setLoadingHistory] = useState(false)

  async function loadHistory(studentId: number) {
    setLoadingHistory(true)
    try {
      setHistory(await signedRequest<StudentHistoryView>(`/institutions/${tenant}/management/students/${studentId}/history`))
    } catch (failure) {
      if (failure instanceof HttpError && failure.status === 401) onSessionEnded(failure.message)
    } finally {
      setLoadingHistory(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void perform(
      () => save<Student>('/students', 'POST', { name, registration }),
      student => {
        update(student)
        setCreated(student)
        setName('')
        setRegistration('')
      },
      'Estudante cadastrado.',
    )
  }

  function startEdit(student: Student) {
    setEditingId(student.id)
    setEditName(student.name)
    setEditRegistration(student.registration)
  }

  function submitEdit(event: FormEvent, studentId: number) {
    event.preventDefault()
    void perform(
      () => save<Student>(`/students/${studentId}`, 'PUT', { name: editName, registration: editRegistration }),
      updated => {
        update(updated)
        setEditingId(undefined)
      },
      'Estudante atualizado.',
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Cadastrar estudante</CardTitle>
          <CardDescription>
            O código institucional do estudante é gerado automaticamente após o cadastro.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={submit}>
            <fieldset disabled={pending} className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_240px_auto] sm:items-end">
              <div className="space-y-2">
                <Label htmlFor="student-name">Nome</Label>
                <Input
                  id="student-name"
                  required
                  maxLength={120}
                  value={name}
                  placeholder="Nome completo"
                  onChange={e => setName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="student-reg">Matrícula</Label>
                <Input
                  id="student-reg"
                  required
                  maxLength={64}
                  value={registration}
                  placeholder="Ex.: 2026-001"
                  onChange={e => setRegistration(e.target.value)}
                />
              </div>
              <Button type="submit">
                <Plus />
                Cadastrar estudante
              </Button>
            </fieldset>
          </form>

          {created && (
            <Alert variant="success">
              <CheckCircle2 />
              <AlertDescription className="flex flex-wrap items-center gap-2">
                <span>Código de {created.name}:</span>
                <code className="rounded bg-emerald-100 px-2 py-0.5 font-mono text-xs font-semibold text-emerald-950">
                  {created.code}
                </code>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-foreground">Estudantes da instituição</h2>
          <Badge variant="secondary">{data.length}</Badge>
        </div>

        {data.length ? (
          <ul className="overflow-hidden rounded-xl border border-border bg-card divide-y divide-border">
            {data.map(student => {
              const isEditing = editingId === student.id
              const studentCohorts = cohorts.filter(group => group.studentIds.includes(student.id))
              return (
                <li key={student.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                  {isEditing ? (
                    <form
                      onSubmit={event => submitEdit(event, student.id)}
                      className="grid w-full grid-cols-1 gap-2.5 sm:grid-cols-[1fr_220px_auto] sm:items-end"
                    >
                      <div className="space-y-1">
                        <Label htmlFor={`edit-student-name-${student.id}`}>Nome</Label>
                        <Input
                          id={`edit-student-name-${student.id}`}
                          required
                          maxLength={120}
                          value={editName}
                          onChange={e => setEditName(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`edit-student-reg-${student.id}`}>Matrícula</Label>
                        <Input
                          id={`edit-student-reg-${student.id}`}
                          required
                          maxLength={64}
                          value={editRegistration}
                          onChange={e => setEditRegistration(e.target.value)}
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <Button type="submit" size="sm" disabled={pending}>
                          <Check className="size-3.5" />
                          Salvar
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={pending}
                          onClick={() => setEditingId(undefined)}
                        >
                          <X className="size-3.5" />
                          Cancelar
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="min-w-0 space-y-1">
                        <div className="truncate text-sm font-medium text-foreground">{student.name}</div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span>Matrícula {student.registration}</span>
                          {studentCohorts.map(group => (
                            <Badge key={group.id} variant="outline" className="text-[11px]">
                              {group.name}
                            </Badge>
                          ))}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="rounded-md border border-border bg-zinc-50 px-2.5 py-1 font-mono text-xs text-foreground">
                          {student.code}
                        </code>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={pending}
                          onClick={() => startEdit(student)}
                        >
                          <Pencil className="size-3.5" />
                          Editar
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={pending || loadingHistory}
                          onClick={() => void loadHistory(student.id)}
                        >
                          <History className="size-3.5" />
                          Histórico
                        </Button>
                      </div>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <Card>
            <CardContent className="py-8 text-sm text-muted-foreground">
              Nenhum estudante cadastrado.
            </CardContent>
          </Card>
        )}
      </div>

      {history && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                Histórico individual — {history.name}
              </CardTitle>
              <CardDescription>
                Matrícula {history.registration} · {history.exams.length} prova(s) registrada(s)
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setHistory(undefined)}>
              Fechar
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {history.exams.length > 0 ? (
              history.exams.map(entry => (
                <div key={entry.examId} className="space-y-2 rounded-lg border border-border p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-foreground">{entry.examTitle}</span>
                      <Badge variant={examBadgeVariant[entry.examStatus]}>{examStatus[entry.examStatus]}</Badge>
                      {entry.publishedVersion !== null && (
                        <Badge variant="outline">Publicação v{entry.publishedVersion}</Badge>
                      )}
                    </div>
                    <span className="font-mono text-sm font-semibold text-foreground">
                      Nota final:{' '}
                      {entry.finalScore !== null
                        ? entry.finalScore.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                        : '—'}
                    </span>
                  </div>
                  <ul className="divide-y divide-border rounded border border-border bg-zinc-50/50 text-xs">
                    {entry.stations.map(st => (
                      <li key={st.stationId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                        <span>
                          {st.stationTitle} (checklist v{st.checklistVersion} · peso {st.weight})
                        </span>
                        <span className="font-mono">
                          {st.score !== null
                            ? st.score.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                            : st.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">Este estudante ainda não participou de nenhuma prova.</p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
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
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3.5">
              <input
                type="checkbox"
                checked={policy.showCriteria}
                onChange={e => setPolicy({ ...policy, showCriteria: e.target.checked })}
                className="mt-0.5 size-4"
              />
              <div>
                <div className="text-sm font-medium text-foreground">Exibir critérios detalhados</div>
                <div className="text-xs text-muted-foreground">
                  Inclui cada critério do checklist e a pontuação obtida por item no PDF individual.
                </div>
              </div>
            </label>

            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3.5">
              <input
                type="checkbox"
                checked={policy.showWeights}
                onChange={e => setPolicy({ ...policy, showWeights: e.target.checked })}
                className="mt-0.5 size-4"
              />
              <div>
                <div className="text-sm font-medium text-foreground">Exibir pesos das estações</div>
                <div className="text-xs text-muted-foreground">
                  Mostra o peso configurado de cada estação no cabeçalho do relatório.
                </div>
              </div>
            </label>

            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3.5">
              <input
                type="checkbox"
                checked={policy.showObservations}
                onChange={e => setPolicy({ ...policy, showObservations: e.target.checked })}
                className="mt-0.5 size-4"
              />
              <div>
                <div className="text-sm font-medium text-foreground">Exibir observações do examinador</div>
                <div className="text-xs text-muted-foreground">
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

function Checklists({
  data,
  pending,
  save,
  perform,
  update,
}: Actions & { data: Overview; update: (draft: Draft) => void }) {
  const [draftId, setDraftId] = useState<number>()
  const [title, setTitle] = useState('')
  const [criteria, setCriteria] = useState<Criterion[]>([])
  const [dirty, setDirty] = useState(false)
  const draft = data.drafts.find(item => item.id === draftId)

  function edit(value?: Draft) {
    setDraftId(value?.id)
    setTitle(value?.title ?? '')
    setCriteria(value?.criteria ?? [])
    setDirty(false)
  }

  function updateCriteria(value: Criterion[]) {
    setCriteria(value)
    setDirty(true)
  }

  function setCriterion(index: number, value: Criterion) {
    updateCriteria(criteria.map((criterion, position) => (position === index ? value : criterion)))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const path = draftId ? '/checklists/' + draftId : '/checklists'
    void perform(
      () => save<Draft>(path, draftId ? 'PUT' : 'POST', { title, criteria }),
      saved => {
        update(saved)
        edit(saved)
      },
      'Rascunho salvo.',
    )
  }

  const unpublishedDrafts = data.drafts.filter(item => item.publishedVersionId === null)

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle>{draftId ? 'Editar checklist' : 'Criar checklist'}</CardTitle>
            <CardDescription>
              Monte os critérios e opções pontuadas em rascunho antes de publicar uma versão imutável.
            </CardDescription>
          </div>
          {draft && (
            <div className="flex flex-wrap gap-2">
              {draft.publishedVersionId === null && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pending || dirty}
                  onClick={() =>
                    void perform(
                      () => save<Draft>(`/checklists/${draft.id}/publication`, 'PUT'),
                      published => {
                        update(published)
                        edit()
                      },
                      'Checklist publicado.',
                    )
                  }
                >
                  <Send />
                  Publicar checklist
                </Button>
              )}
              <Button variant="ghost" size="sm" disabled={pending} onClick={() => edit()}>
                Novo checklist
              </Button>
            </div>
          )}
        </CardHeader>

        <CardContent>
          <form onSubmit={submit}>
            <fieldset disabled={pending || Boolean(draft?.publishedVersionId)} className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="checklist-title">Título do checklist</Label>
                <Input
                  id="checklist-title"
                  required
                  maxLength={150}
                  value={title}
                  placeholder="Ex.: Acolhimento e anamnese inicial"
                  onChange={e => {
                    setTitle(e.target.value)
                    setDirty(true)
                  }}
                />
              </div>

              {criteria.length > 0 && (
                <div className="space-y-4">
                  {criteria.map((criterion, index) => (
                    <fieldset
                      key={index}
                      className="space-y-4 rounded-xl border border-border bg-zinc-50/60 p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <legend className="text-sm font-semibold text-foreground">
                          Critério {index + 1}
                        </legend>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => updateCriteria(criteria.filter((_, i) => i !== index))}
                        >
                          <Trash2 />
                          Remover critério
                        </Button>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor={`criterion-desc-${index}`}>Descrição</Label>
                        <Input
                          id={`criterion-desc-${index}`}
                          required
                          maxLength={240}
                          value={criterion.label}
                          placeholder="Descreva o comportamento esperado"
                          onChange={e => setCriterion(index, { ...criterion, label: e.target.value })}
                        />
                      </div>

                      <div className="space-y-2.5">
                        {criterion.options.map((option, number) => (
                          <div
                            key={number}
                            className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_140px_auto] sm:items-end"
                          >
                            <div className="space-y-1.5">
                              <Label htmlFor={`opt-label-${index}-${number}`}>Opção {number + 1}</Label>
                              <Input
                                id={`opt-label-${index}-${number}`}
                                required
                                maxLength={120}
                                value={option.label}
                                onChange={e =>
                                  setCriterion(index, {
                                    ...criterion,
                                    options: criterion.options.map((value, i) =>
                                      i === number ? { ...value, label: e.target.value } : value,
                                    ),
                                  })
                                }
                              />
                            </div>

                            <div className="space-y-1.5">
                              <Label htmlFor={`opt-pts-${index}-${number}`}>Pontos</Label>
                              <Input
                                id={`opt-pts-${index}-${number}`}
                                required
                                type="number"
                                min="0"
                                max="999999.99"
                                step="0.01"
                                value={option.points}
                                onChange={e =>
                                  setCriterion(index, {
                                    ...criterion,
                                    options: criterion.options.map((value, i) =>
                                      i === number
                                        ? { ...value, points: e.target.value === '' ? '' : Number(e.target.value) }
                                        : value,
                                    ),
                                  })
                                }
                              />
                            </div>

                            <Button
                              type="button"
                              variant="outline"
                              aria-label={`Remover opção ${number + 1} do critério ${index + 1}`}
                              onClick={() =>
                                setCriterion(index, {
                                  ...criterion,
                                  options: criterion.options.filter((_, i) => i !== number),
                                })
                              }
                            >
                              <Trash2 />
                              Remover
                            </Button>
                          </div>
                        ))}
                      </div>

                      <div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={criterion.options.length >= 8}
                          onClick={() =>
                            setCriterion(index, {
                              ...criterion,
                              options: [...criterion.options, { label: '', points: 0 }],
                            })
                          }
                        >
                          <Plus />
                          Adicionar opção
                        </Button>
                      </div>
                    </fieldset>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  disabled={criteria.length >= 30}
                  onClick={() => updateCriteria([...criteria, blankCriterion()])}
                >
                  <Plus />
                  Adicionar critério
                </Button>
                <Button type="submit">Salvar rascunho</Button>
              </div>
            </fieldset>
          </form>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">Rascunhos</h2>
            <Badge variant="secondary">{unpublishedDrafts.length}</Badge>
          </div>
          {unpublishedDrafts.length ? (
            <ul className="overflow-hidden rounded-xl border border-border bg-card divide-y divide-border">
              {unpublishedDrafts.map(item => (
                <li key={item.id} className="flex items-center justify-between gap-3 px-4 py-3.5">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-foreground">{item.title}</div>
                    <div className="text-xs text-muted-foreground">{item.criteria.length} critério(s)</div>
                  </div>
                  <Button variant="outline" size="sm" disabled={pending} onClick={() => edit(item)}>
                    <Pencil />
                    Editar rascunho
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <Card>
              <CardContent className="py-6 text-sm text-muted-foreground">Nenhum rascunho salvo.</CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">Versões publicadas</h2>
            <Badge variant="secondary">{data.versions.length}</Badge>
          </div>
          {data.versions.length ? (
            <ul className="overflow-hidden rounded-xl border border-border bg-card divide-y divide-border">
              {data.versions.map(item => (
                <li key={item.id} className="flex items-center justify-between gap-3 px-4 py-3.5">
                  <span className="truncate text-sm font-medium text-foreground">{item.title}</span>
                  <Badge variant="success">Versão {item.version}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <Card>
              <CardContent className="py-6 text-sm text-muted-foreground">Nenhuma versão publicada.</CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}

function Exams({
  tenant,
  data,
  cohorts,
  pending,
  save,
  perform,
  onSessionEnded,
  updateExam,
  addStation,
}: Actions & {
  tenant: number
  data: Overview
  cohorts: ManagedCohort[]
  onSessionEnded: (message: string) => void
  updateExam: (exam: Exam) => void
  addStation: (station: Station) => void
}) {
  const [title, setTitle] = useState('')
  const [examId, setExamId] = useState<number>()
  const [stationTitle, setStationTitle] = useState('')
  const [version, setVersion] = useState('')
  const [weight, setWeight] = useState('1')
  const [examinerIds, setExaminerIds] = useState<number[]>([])
  const [cohortIds, setCohortIds] = useState<number[]>([])
  const exam = data.exams.find(item => item.id === examId)
  const stations = data.stations.filter(item => item.examId === examId)
  const cohortMap = new Map(cohorts.map(group => [group.id, group]))
  const selectedUniqueStudents = new Set(
    cohortIds.flatMap(id => cohortMap.get(id)?.studentIds ?? []),
  ).size

  function createExam(event: FormEvent) {
    event.preventDefault()
    void perform(
      () => save<Exam>('/exams', 'POST', { title }),
      created => {
        updateExam(created)
        selectExam(created.id)
        setTitle('')
      },
      'Prova criada em preparação.',
    )
  }

  function selectExam(id: number) {
    setExamId(id)
    setStationTitle('')
    setVersion('')
    setWeight('1')
    setExaminerIds([])
    setCohortIds([])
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
          cohortIds,
        }),
      created => {
        addStation(created)
        selectExam(created.examId)
      },
      'Estação adicionada.',
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Criar prova</CardTitle>
          <CardDescription>
            Novas provas iniciam em preparação para configuração de estações, avaliadores e turmas.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={createExam}>
            <fieldset disabled={pending} className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1 space-y-2">
                <Label htmlFor="exam-title">Título da prova</Label>
                <Input
                  id="exam-title"
                  required
                  maxLength={150}
                  value={title}
                  placeholder="Ex.: OSCE Clínica Médica · 2026.2"
                  onChange={e => setTitle(e.target.value)}
                />
              </div>
              <Button type="submit">
                <Plus />
                Criar prova
              </Button>
            </fieldset>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-foreground">Provas da instituição</h2>
          <Badge variant="secondary">{data.exams.length}</Badge>
        </div>

        {data.exams.length ? (
          <ul className="overflow-hidden rounded-xl border border-border bg-card divide-y divide-border">
            {data.exams.map(item => {
              const selected = item.id === examId
              return (
                <li
                  key={item.id}
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition-colors duration-150',
                    selected && 'bg-accent/50',
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-sm font-medium text-foreground">{item.title}</span>
                    <Badge variant={examBadgeVariant[item.status]}>{examStatus[item.status]}</Badge>
                  </div>
                  <Button
                    variant={selected ? 'default' : 'outline'}
                    size="sm"
                    disabled={pending}
                    aria-pressed={selected}
                    onClick={() => selectExam(item.id)}
                  >
                    Ver prova
                  </Button>
                </li>
              )
            })}
          </ul>
        ) : (
          <Card>
            <CardContent className="py-6 text-sm text-muted-foreground">Nenhuma prova cadastrada.</CardContent>
          </Card>
        )}
      </div>

      {exam && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <CardTitle>{exam.title}</CardTitle>
                <Badge variant={examBadgeVariant[exam.status]}>{examStatus[exam.status]}</Badge>
              </div>
              <CardDescription>
                {stations.length} estação(ões) configurada(s) nesta prova.
              </CardDescription>
            </div>
            {exam.status === 'PREPARATION' && stations.length > 0 && (
              <Button
                disabled={pending}
                onClick={() =>
                  void perform(
                    () => save<Exam>(`/exams/${exam.id}/opening`, 'PUT'),
                    updateExam,
                    'Prova aberta para os avaliadores atribuídos.',
                  )
                }
              >
                <Play />
                Abrir prova
              </Button>
            )}
          </CardHeader>

          <CardContent className="space-y-6">
            {stations.length ? (
              <ul className="overflow-hidden rounded-lg border border-border divide-y divide-border">
                {stations.map(item => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                    <div>
                      <div className="text-sm font-medium text-foreground">{item.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {data.versions.find(v => v.id === item.checklistId)?.title}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Badge variant="outline">
                        <Users className="size-3" />
                        {item.examinerCount} avaliador(es)
                      </Badge>
                      {item.cohortIds.length > 0 && (
                        <Badge variant="outline">
                          <BookOpen className="size-3" />
                          {item.cohortIds
                            .map(id => cohortMap.get(id)?.name)
                            .filter(Boolean)
                            .join(', ') || `${item.cohortIds.length} turma(s)`}
                        </Badge>
                      )}
                      <Badge variant="outline">{item.studentCount} estudante(s)</Badge>
                      <Badge variant="secondary">Peso {item.weight}</Badge>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Nenhuma estação adicionada.</p>
            )}

            {exam.status === 'PREPARATION' && (
              <>
                <Separator />
                <div className="space-y-4">
                  <h3 className="text-sm font-semibold text-foreground">Adicionar estação</h3>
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

                      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                        <Assignments
                          title="Avaliadores"
                          items={data.examiners.map(item => ({ id: item.id, name: item.name }))}
                          selected={examinerIds}
                          setSelected={setExaminerIds}
                        />
                        <Assignments
                          title="Turmas elegíveis"
                          items={cohorts.map(group => ({
                            id: group.id,
                            name: group.code ? `${group.name} (${group.code})` : group.name,
                            meta:
                              group.studentIds.length > 0
                                ? `${group.academicTerm} · ${group.coursePeriod}º per. · ${group.studentIds.length} ${group.studentIds.length === 1 ? 'est.' : 'est.'}`
                                : `${group.academicTerm} · Sem estudantes`,
                            disabled: group.studentIds.length === 0,
                          }))}
                          selected={cohortIds}
                          setSelected={setCohortIds}
                          emptyMessage="Nenhuma turma cadastrada. Crie uma turma na aba Turmas antes de configurar a estação."
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-xs text-muted-foreground">
                          {cohortIds.length > 0
                            ? `${cohortIds.length} turma(s) selecionada(s) · ${selectedUniqueStudents} estudante(s) único(s) elegível(is) nesta estação.`
                            : 'Selecione uma ou mais turmas com estudantes vinculados.'}
                        </p>
                        <Button type="submit" disabled={!version || !examinerIds.length || !cohortIds.length}>
                          <Plus />
                          Adicionar estação
                        </Button>
                      </div>
                    </fieldset>
                  </form>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {exam && exam.status !== 'PREPARATION' && (
        <ExamResults
          tenant={tenant}
          exam={exam}
          onExamUpdated={updateExam}
          onSessionEnded={onSessionEnded}
        />
      )}
    </div>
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
    <fieldset className="space-y-2.5 rounded-xl border border-border bg-zinc-50/50 p-4">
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
                    ? 'cursor-not-allowed border-border bg-zinc-50 text-muted-foreground opacity-70'
                    : checked
                      ? 'cursor-pointer border-primary bg-accent text-accent-foreground font-medium'
                      : 'cursor-pointer border-border bg-card text-foreground hover:bg-zinc-50',
                )}
              >
                <span className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={item.disabled}
                    onChange={event =>
                      setSelected(
                        event.target.checked
                          ? [...selected, item.id]
                          : selected.filter(id => id !== item.id),
                      )
                    }
                    className="sr-only"
                  />
                  <span
                    className={cn(
                      'flex size-4 shrink-0 items-center justify-center rounded border transition-colors duration-150',
                      checked ? 'border-primary bg-primary text-white' : 'border-zinc-300 bg-card',
                    )}
                    aria-hidden="true"
                  >
                    {checked && <Check className="size-3 stroke-[3]" />}
                  </span>
                  <span>{item.name}</span>
                </span>
                {item.meta && (
                  <span className="font-mono text-xs text-muted-foreground">{item.meta}</span>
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
