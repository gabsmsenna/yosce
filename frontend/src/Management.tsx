import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardList,
  FileText,
  GraduationCap,
  History,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react'
import { HttpError, signedRequest } from './session'
import ExamResults from './ExamResults'
import type { Cohort } from './api'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
}
type Overview = {
  students: Student[]
  examiners: Examiner[]
  drafts: Draft[]
  versions: Version[]
  exams: Exam[]
  stations: Station[]
}
type ManagedCohort = Cohort & { studentIds: number[] }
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
type Save = <T>(path: string, method: 'POST' | 'PUT', body?: object) => Promise<T>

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

  async function save<T>(path: string, method: 'POST' | 'PUT', body?: object) {
    return signedRequest<T>(base + path, method, body)
  }

  async function perform<T>(work: () => Promise<T>, apply: (result: T) => void, success: string) {
    if (pending) return
    setPending(true)
    setError('')
    setMessage('')
    try {
      apply(await work())
      setMessage(success)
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
              Gerencie estudantes elegíveis, versões publicadas de checklists e estações da prova.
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
                  pending={pending}
                  save={save}
                  perform={perform}
                  onSessionEnded={onSessionEnded}
                  update={student =>
                    setData(current => current && { ...current, students: [...current.students, student] })
                  }
                />
              </TabsContent>

              <TabsContent value="Turmas">
                <Cohorts
                  cohorts={cohorts}
                  students={data.students}
                  pending={pending}
                  save={save}
                  perform={perform}
                  update={group => setCohorts(current =>
                    [...current.filter(item => item.id !== group.id), group]
                      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
                  )}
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

function Cohorts({ cohorts, students, pending, save, perform, update }: Actions & {
  cohorts: ManagedCohort[]
  students: Student[]
  update: (cohort: ManagedCohort) => void
}) {
  const [editing, setEditing] = useState<ManagedCohort>()
  const [name, setName] = useState('')
  const [studentIds, setStudentIds] = useState<number[]>([])

  function select(group?: ManagedCohort) {
    setEditing(group)
    setName(group?.name ?? '')
    setStudentIds(group?.studentIds ?? [])
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void perform(
      () => save<ManagedCohort>(editing ? `/cohorts/${editing.id}` : '/cohorts', editing ? 'PUT' : 'POST', {
        name: name.trim(), studentIds,
      }),
      group => { update(group); select() },
      editing ? 'Turma atualizada.' : 'Turma cadastrada.',
    )
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1fr_1.2fr]">
      <Card>
        <CardHeader><CardTitle>Turmas cadastradas</CardTitle></CardHeader>
        <CardContent>
          {cohorts.length ? (
            <ul className="divide-y">
              {cohorts.map(group => (
                <li key={group.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0 text-sm">
                    <p className="font-medium wrap-anywhere">{group.name}</p>
                    <p className="text-muted-foreground">{group.studentIds.length} {group.studentIds.length === 1 ? 'estudante' : 'estudantes'}</p>
                  </div>
                  <Button type="button" variant="outline" disabled={pending} aria-label={`Editar turma ${group.name}`} onClick={() => select(group)}>
                    <Pencil /> Editar
                  </Button>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Nenhuma turma cadastrada.</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{editing ? 'Editar turma' : 'Nova turma'}</CardTitle>
          <CardDescription>Selecione os estudantes que pertencem à turma. A elegibilidade para avaliação é definida na estação.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="cohort-name">Nome da turma</Label>
              <Input id="cohort-name" required maxLength={160} disabled={pending} value={name} onChange={event => setName(event.target.value)} />
            </div>
            <fieldset disabled={pending}>
              <Assignments title="Estudantes da turma" items={students} selected={studentIds} setSelected={setStudentIds} />
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={pending || !name.trim()}>{editing ? 'Salvar alterações' : 'Cadastrar turma'}</Button>
              {editing && <Button type="button" variant="outline" disabled={pending} onClick={() => select()}>Cancelar</Button>}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}

function Students({
  tenant,
  data,
  pending,
  save,
  perform,
  onSessionEnded,
  update,
}: Actions & {
  tenant: number
  data: Student[]
  onSessionEnded: (message: string) => void
  update: (value: Student) => void
}) {
  const [name, setName] = useState('')
  const [registration, setRegistration] = useState('')
  const [created, setCreated] = useState<Student>()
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
            {data.map(student => (
              <li key={student.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-foreground">{student.name}</div>
                  <div className="text-xs text-muted-foreground">Matrícula {student.registration}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded-md border border-border bg-zinc-50 px-2.5 py-1 font-mono text-xs text-foreground">
                    {student.code}
                  </code>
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
              </li>
            ))}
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
  pending,
  save,
  perform,
  onSessionEnded,
  updateExam,
  addStation,
}: Actions & {
  tenant: number
  data: Overview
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
  const [studentIds, setStudentIds] = useState<number[]>([])
  const exam = data.exams.find(item => item.id === examId)
  const stations = data.stations.filter(item => item.examId === examId)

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
    setStudentIds([])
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
          studentIds,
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
            Novas provas iniciam em preparação para configuração de estações, avaliadores e estudantes.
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
                          <select
                            id="station-checklist"
                            required
                            value={version}
                            onChange={e => setVersion(e.target.value)}
                            className="flex h-11 w-full rounded-lg border border-input bg-card px-3.5 py-2 text-sm text-foreground transition-colors duration-150 focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-primary/20 disabled:cursor-not-allowed disabled:bg-zinc-50 disabled:text-zinc-500"
                          >
                            <option value="">Selecione uma versão</option>
                            {data.versions.map(item => (
                              <option key={item.id} value={item.id}>
                                {item.title} · versão {item.version}
                              </option>
                            ))}
                          </select>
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
                          items={data.examiners}
                          selected={examinerIds}
                          setSelected={setExaminerIds}
                        />
                        <Assignments
                          title="Estudantes elegíveis"
                          items={data.students}
                          selected={studentIds}
                          setSelected={setStudentIds}
                        />
                      </div>

                      <div className="flex justify-end">
                        <Button type="submit" disabled={!examinerIds.length || !studentIds.length}>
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
}: {
  title: string
  items: { id: number; name: string; registration?: string }[]
  selected: number[]
  setSelected: (ids: number[]) => void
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
                  'flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors duration-150 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-ring',
                  checked
                    ? 'border-primary bg-accent text-accent-foreground font-medium'
                    : 'border-border bg-card text-foreground hover:bg-zinc-50',
                )}
              >
                <span className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={checked}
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
                {item.registration && (
                  <span className="font-mono text-xs text-muted-foreground">{item.registration}</span>
                )}
              </label>
            )
          })}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Nenhum vínculo disponível para seleção.</p>
      )}
    </fieldset>
  )
}
