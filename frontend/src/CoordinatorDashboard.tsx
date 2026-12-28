import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { ChevronRight, CircleAlert, CircleCheck, ClipboardList, Plus, RefreshCw } from 'lucide-react'
import { HttpError, signedRequest } from './session'
import type { AssessmentFilter } from './ExamResults'
import type {
  CollectiveReport, DistributionBucket, ExamStatus, ReconciliationSummary,
} from '@/components/CollectiveReportDashboard'
import { PageHeader } from '@/components/PageHeader'
import { StatePanel } from '@/components/StatePanel'
import { UpdatedAgo } from '@/components/UpdatedAgo'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { ExamStatusBadge } from '@/exams/examStatus'
import { formatScore, pluralize } from '@/lib/format'
import { cn } from '@/lib/utils'

export type ExamDashboardSummary = {
  examId: number
  title: string
  status: ExamStatus
  stationCount: number
  eligibleStudents: number
  completeStudents: number
  incompleteStudents: number
  absentStudents: number
  completionRatePercent: number
  averageFinalScore: number | null
  minFinalScore: number | null
  maxFinalScore: number | null
  expectedAssessments: number
  finalizedAssessments: number
  draftAssessments: number
  pendingAssessments: number
  absentAssessments: number
  cancelledAssessments: number
}

export type CoordinatorDashboardData = {
  totalExams: number
  preparationExams: number
  openExams: number
  closedExams: number
  publishedExams: number
  totalCompleteStudents: number
  totalEligibleEntries: number
  overallCompletionRatePercent: number
  overallAverageScore: number | null
  overallDistribution: DistributionBucket[]
  exams: ExamDashboardSummary[]
}

type ExamResultsSnippet = {
  counts: ReconciliationSummary
  students: { studentId: number; name: string; stations: { stationId: number; stationTitle: string; status: string }[] }[]
}
type ExamInsight = { examId: number; report?: CollectiveReport; results?: ExamResultsSnippet; failed?: boolean }

export type OpenExam = (examId: number, target?: { filter?: AssessmentFilter; tab?: 'report' }) => void

const VISIBLE_MISSING = 5
const MIN_GRADES_FOR_DISTRIBUTION = 5
const statusPriority: Record<ExamStatus, number> = { OPEN: 0, CLOSED: 1, PREPARATION: 2, PUBLISHED: 3 }
const mainAction: Record<ExamStatus, string> = {
  OPEN: 'Acompanhar prova',
  CLOSED: 'Revisar e publicar',
  PREPARATION: 'Continuar preparação',
  PUBLISHED: 'Ver resultados',
}

export default function CoordinatorDashboard({
  tenant, examCohorts, cohorts, onOpenExam, onNewExam, onSessionEnded,
}: {
  tenant: number
  examCohorts: { id: number; cohortIds: number[] }[]
  cohorts: { id: number; name: string }[]
  onOpenExam: OpenExam
  onNewExam: () => void
  onSessionEnded: (message: string) => void
}) {
  const base = `/institutions/${tenant}/management`
  const [dashboard, setDashboard] = useState<CoordinatorDashboardData>()
  const [updatedAt, setUpdatedAt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [cohortFilter, setCohortFilter] = useState('ALL')
  const [chosenExamId, setChosenExamId] = useState<number>()
  const [insight, setInsight] = useState<ExamInsight>()
  const endSession = useEffectEvent(onSessionEnded)

  function checkSession(failure: unknown) {
    if (failure instanceof HttpError && failure.status === 401) endSession(failure.message)
  }

  async function load() {
    setLoading(true)
    setFailed(false)
    try {
      setDashboard(await signedRequest<CoordinatorDashboardData>(`${base}/dashboard`))
      setUpdatedAt(Date.now())
    } catch (failure) {
      setFailed(true)
      if (failure instanceof HttpError && failure.status === 401) onSessionEnded(failure.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [tenant])

  const cohortIdsByExam = useMemo(() => new Map(examCohorts.map(item => [item.id, item.cohortIds])), [examCohorts])
  const exams = useMemo(() => (dashboard?.exams ?? [])
    .filter(exam => cohortFilter === 'ALL' || cohortIdsByExam.get(exam.examId)?.includes(Number(cohortFilter)))
    .sort((a, b) => statusPriority[a.status] - statusPriority[b.status] || b.examId - a.examId),
  [dashboard, cohortFilter, cohortIdsByExam])
  const exam = exams.find(item => item.examId === chosenExamId) ?? exams[0]
  const examId = exam?.examId
  const hasStarted = Boolean(exam && exam.status !== 'PREPARATION')

  useEffect(() => {
    if (examId === undefined || !hasStarted) return
    let active = true
    Promise.all([
      signedRequest<CollectiveReport>(`${base}/exams/${examId}/collective-report`),
      signedRequest<ExamResultsSnippet>(`${base}/exams/${examId}/results`),
    ]).then(([report, results]) => {
      if (active) setInsight({ examId, report, results })
    }).catch((failure: unknown) => {
      if (!active) return
      setInsight({ examId, failed: true })
      checkSession(failure)
    })
    return () => { active = false }
  }, [base, examId, hasStarted, updatedAt])

  const current = insight?.examId === examId ? insight : undefined
  const openText = !dashboard
    ? 'Acompanhe as provas da instituição.'
    : dashboard.openExams ? `${pluralize(dashboard.openExams, 'prova aberta', 'provas abertas')}.` : 'Nenhuma prova aberta.'

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={
          <span className="inline-flex flex-wrap items-center gap-x-1">
            <span>{openText}{dashboard && <> <UpdatedAgo at={updatedAt} />.</>}</span>
            {dashboard && (
              <Button variant="ghost" size="icon" aria-label="Atualizar" title="Atualizar" disabled={loading} onClick={() => void load()} className="-my-2.5">
                <RefreshCw className={cn(loading && 'animate-spin')} />
              </Button>
            )}
          </span>
        }
        actions={dashboard && dashboard.exams.length > 0 && <>
          {cohorts.length > 0 && (
            <Select value={cohortFilter} onValueChange={setCohortFilter}>
              <SelectTrigger aria-label="Filtrar por turma" className="max-md:flex-[1.4]! md:w-auto md:min-w-[178px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Todas as turmas</SelectItem>
                {cohorts.map(group => <SelectItem key={group.id} value={String(group.id)}>{group.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Button variant="outline" onClick={onNewExam} className="border-primary bg-transparent"><Plus aria-hidden />Nova prova</Button>
        </>}
      />

      {failed && (
        <StatePanel
          role="alert"
          icon={CircleAlert}
          tone="destructive"
          className="mb-6"
          title={dashboard ? 'Não foi possível atualizar o dashboard' : 'Não foi possível carregar o dashboard'}
          action={<Button variant="outline" onClick={() => void load()}><RefreshCw />Tentar de novo</Button>}
        >
          Verifique sua conexão e tente de novo. Se o problema continuar, fale com o suporte.
        </StatePanel>
      )}
      {!dashboard && !failed && (
        <div role="status" aria-label="Carregando dashboard" className="space-y-8">
          <Skeleton className="h-[336px] w-full rounded-2xl" />
          <Skeleton className="h-60 w-full rounded-2xl" />
        </div>
      )}
      {dashboard && dashboard.exams.length === 0 && (
        <StatePanel icon={ClipboardList} title="Crie a primeira prova" action={<Button onClick={onNewExam}><Plus aria-hidden />Nova prova</Button>}>
          Depois de configurar as estações e abrir a prova, o andamento das avaliações aparece aqui.
        </StatePanel>
      )}
      {dashboard && dashboard.exams.length > 0 && !exam && (
        <StatePanel
          role="status"
          icon={ClipboardList}
          title="Nenhuma prova para esta turma"
          action={<Button variant="outline" onClick={() => setCohortFilter('ALL')}>Ver todas as turmas</Button>}
        />
      )}

      {exam && (
        <>
          <div className="grid overflow-hidden rounded-2xl border border-border bg-card lg:grid-cols-[minmax(0,1.52fr)_minmax(0,1fr)]">
            <ExamProgress
              exam={exam}
              cohortNames={(cohortIdsByExam.get(exam.examId) ?? []).flatMap(id => cohorts.find(group => group.id === id)?.name ?? [])}
              onOpen={() => onOpenExam(exam.examId)}
            />
            <Missing exam={exam} insight={current} onOpenExam={onOpenExam} />
          </div>
          {hasStarted && current?.report && <Performance key={exam.examId} report={current.report} status={exam.status} />}
          {exams.length > 1 && (
            <section aria-labelledby="other-exams" className="mt-12">
              <h2 id="other-exams" className="mb-4 text-lg font-semibold tracking-tight">Outras provas</h2>
              <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                {exams.filter(item => item !== exam).map(item => (
                  <li key={item.examId}>
                    <button
                      type="button"
                      onClick={() => { setChosenExamId(item.examId); window.scrollTo(0, 0) }}
                      className="flex min-h-16 w-full cursor-pointer flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 text-left text-[15px] hover:bg-accent/40 focus-visible:-outline-offset-2 md:px-6"
                    >
                      <span className="min-w-0 flex-1 font-semibold wrap-anywhere max-md:basis-full">{item.title}</span>
                      <span className="text-muted-foreground">
                        {item.status === 'PREPARATION'
                          ? pluralize(item.stationCount, 'estação', 'estações')
                          : `${item.finalizedAssessments} de ${pluralize(item.expectedAssessments, 'avaliação', 'avaliações')}`}
                      </span>
                      <ExamStatusBadge status={item.status} />
                      <ChevronRight aria-hidden className="size-5 text-muted-foreground max-md:ml-auto" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  )
}

function ExamProgress({ exam, cohortNames, onOpen }: { exam: ExamDashboardSummary; cohortNames: string[]; onOpen: () => void }) {
  const segments = [
    { label: ['finalizada', 'finalizadas'], count: exam.finalizedAssessments, color: 'bg-success', always: true },
    { label: ['rascunho', 'rascunhos'], count: exam.draftAssessments, color: 'bg-warning', always: true },
    { label: ['pendente', 'pendentes'], count: exam.pendingAssessments, color: 'bg-pending', always: true },
    { label: ['ocorrência', 'ocorrências'], count: exam.absentAssessments + exam.cancelledAssessments, color: 'bg-muted-foreground', always: false },
  ].filter(segment => segment.always || segment.count > 0)
  return (
    <div className="flex flex-col items-start p-5 sm:p-8">
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
        <h2 className="text-xl leading-7 font-semibold tracking-tight wrap-anywhere">{exam.title}</h2>
        <ExamStatusBadge status={exam.status} />
      </div>
      <p className="mt-1 text-sm text-muted-foreground wrap-anywhere">
        {[cohortNames.join(', '), pluralize(exam.stationCount, 'estação', 'estações')].filter(Boolean).join(' · ')}
      </p>
      {exam.status !== 'PREPARATION' && (
        <>
          <p className="mt-8 flex flex-wrap items-baseline gap-x-2.5">
            <span className="text-[40px] leading-[48px] font-semibold tracking-[-0.04em] sm:text-[44px]">{exam.finalizedAssessments} de {exam.expectedAssessments}</span>
            <span className="text-base text-muted-foreground">{exam.expectedAssessments === 1 ? 'avaliação finalizada' : 'avaliações finalizadas'}</span>
          </p>
          <div aria-hidden className="mt-3 flex h-3 w-full gap-1">
            {segments.filter(segment => segment.count > 0).map(segment => (
              <span key={segment.color} className={cn('min-w-3 rounded-full', segment.color)} style={{ flexGrow: segment.count, flexBasis: 0 }} />
            ))}
          </div>
          <ul className="mt-3.5 flex flex-wrap gap-x-6 gap-y-1.5 text-sm">
            {segments.map(segment => (
              <li key={segment.color} className="inline-flex items-center gap-2">
                <span aria-hidden className={cn('size-2.5 rounded-full', segment.color)} />
                {pluralize(segment.count, segment.label[0], segment.label[1])}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-auto pt-8 max-sm:w-full"><Button onClick={onOpen} className="px-5 max-sm:w-full">{mainAction[exam.status]}</Button></div>
    </div>
  )
}

function Missing({ exam, insight, onOpenExam }: { exam: ExamDashboardSummary; insight?: ExamInsight; onOpenExam: OpenExam }) {
  const missing = (insight?.results?.students ?? [])
    .flatMap(student => student.stations
      .filter(cell => cell.status === 'DRAFT' || cell.status === 'PENDING')
      .map(cell => ({ student, cell })))
    .sort((a, b) => a.cell.status.localeCompare(b.cell.status))
  const title = exam.status === 'OPEN' ? 'Falta para encerrar'
    : exam.status === 'PREPARATION' ? 'Falta para abrir'
      : missing.length ? 'Sem nota' : 'Prova encerrada'
  return (
    <section aria-labelledby="exam-missing" className="border-t border-border p-5 sm:p-8 lg:border-t-0 lg:border-l">
      <h2 id="exam-missing" className="text-lg leading-7 font-semibold tracking-tight">{title}</h2>
      {exam.status === 'PREPARATION' ? (
        <p className="mt-1 text-sm text-muted-foreground">
          {exam.stationCount ? 'Confira as estações e os avaliadores e abra a prova.' : 'Adicione ao menos uma estação com checklist publicado e avaliador.'}
        </p>
      ) : insight?.failed ? (
        <p role="alert" className="mt-1 text-sm text-muted-foreground">Não foi possível carregar as avaliações desta prova. Atualize o dashboard.</p>
      ) : !insight ? (
        <div role="status" aria-label="Carregando avaliações" className="mt-4 space-y-3"><Skeleton className="h-5 w-full" /><Skeleton className="h-16 w-full" /></div>
      ) : missing.length === 0 ? (
        <>
          <p className="mt-1 flex items-start gap-2 text-sm text-muted-foreground">
            <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-success" />
            {exam.status === 'OPEN'
              ? 'Nenhuma avaliação em aberto. A prova já pode ser encerrada.'
              : 'Nenhuma avaliação ficou em aberto. O relatório da turma está pronto para consulta.'}
          </p>
          {exam.status !== 'OPEN' && (
            <Button variant="outline" size="sm" className="mt-5" onClick={() => onOpenExam(exam.examId, { tab: 'report' })}>Ver relatório</Button>
          )}
        </>
      ) : (
        <>
          <p className="mt-1 text-sm text-muted-foreground">
            {exam.status === 'OPEN'
              ? missing.length === 1 ? 'Resolva esta avaliação antes de fechar a prova.' : `Resolva estas ${missing.length} avaliações antes de fechar a prova.`
              : missing.length === 1 ? 'Esta avaliação não foi finalizada.' : `Estas ${missing.length} avaliações não foram finalizadas.`}
          </p>
          <ul className="mt-4 divide-y divide-border">
            {missing.slice(0, VISIBLE_MISSING).map(({ student, cell }) => {
              const draft = cell.status === 'DRAFT'
              const label = draft ? 'Ver rascunho' : 'Ver situação'
              return (
                <li key={`${student.studentId}:${cell.stationId}`} className="flex items-center justify-between gap-4 py-4 text-sm leading-[22px]">
                  <div className="min-w-0 wrap-anywhere">
                    <p className="font-semibold">{student.name}</p>
                    <p className={draft ? 'text-warning' : 'text-muted-foreground'}>{draft ? 'Rascunho não finalizado' : 'Avaliação não iniciada'}</p>
                    <p className="text-muted-foreground">{cell.stationTitle}</p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`${label} de ${student.name}`}
                    onClick={() => onOpenExam(exam.examId, { filter: draft ? 'DRAFT' : 'PENDING' })}
                  >
                    {label}
                  </Button>
                </li>
              )
            })}
          </ul>
          {missing.length > VISIBLE_MISSING && (
            <Button variant="outline" size="sm" onClick={() => onOpenExam(exam.examId)}>Ver todas as {missing.length}</Button>
          )}
        </>
      )}
    </section>
  )
}

function performanceTone(percent: number) {
  if (percent < 50) return { bar: 'bg-destructive', text: 'text-destructive' }
  if (percent < 75) return { bar: 'bg-warning', text: 'text-warning' }
  return { bar: 'bg-success', text: 'text-success' }
}

function Performance({ report, status }: { report: CollectiveReport; status: ExamStatus }) {
  const stations = report.stations
    .filter(station => station.finalizedCount > 0)
    .sort((a, b) => (a.averageScore ?? 0) - (b.averageScore ?? 0))
  const [stationId, setStationId] = useState<string>()
  const station = stations.find(item => String(item.stationId) === stationId) ?? stations[0]
  const criteria = [...(station?.criteria ?? [])].sort((a, b) => (a.averagePercent ?? 101) - (b.averagePercent ?? 101))
  const grades = report.completeStudents
  const highest = Math.max(1, ...report.distribution.map(bucket => bucket.count))
  const partial = status === 'OPEN'

  return (
    <div className="mt-10 grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1.83fr)_minmax(0,1fr)]">
      <section aria-labelledby="performance-title" className="min-w-0">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="performance-title" className="text-lg leading-7 font-semibold tracking-tight">Onde os estudantes mais perdem pontos</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {station
                ? `Aproveitamento por critério em ${station.title}, com ${pluralize(station.finalizedCount, 'avaliação finalizada', 'avaliações finalizadas')}.`
                : 'O aproveitamento por critério aparece depois da primeira avaliação finalizada.'}
            </p>
          </div>
          {stations.length > 1 && (
            <Select value={String(station.stationId)} onValueChange={setStationId}>
              <SelectTrigger aria-label="Estação" className="w-auto max-w-full min-w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                {stations.map(item => <SelectItem key={item.stationId} value={String(item.stationId)}>{item.title}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </div>
        {criteria.length > 0 && (
          <ul aria-label="Aproveitamento por critério" className="mt-4 divide-y divide-border border-t border-border">
            {criteria.map(criterion => {
              const percent = criterion.averagePercent
              const tone = performanceTone(percent ?? 0)
              return (
                <li key={criterion.position} className="grid min-h-11 grid-cols-[minmax(0,1fr)_3.25rem] items-center gap-x-4 gap-y-1.5 py-2 text-sm sm:grid-cols-[minmax(0,0.66fr)_minmax(0,1fr)_3.25rem]">
                  <span className="wrap-anywhere">{criterion.label}</span>
                  <span aria-hidden className="h-2 overflow-hidden rounded-full bg-border max-sm:order-last max-sm:col-span-2">
                    <span className={cn('block h-full rounded-full', tone.bar)} style={{ width: `${percent ?? 0}%` }} />
                  </span>
                  <span className={cn('text-right font-semibold', percent === null ? 'text-muted-foreground' : tone.text)}>
                    {percent === null ? 'Sem nota' : `${Math.round(percent)}%`}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="average-title" className="min-w-0">
        <h2 id="average-title" className="text-lg leading-7 font-semibold tracking-tight">{partial ? 'Média parcial' : 'Média final'}</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">Só avaliações finalizadas.</p>
        {report.averageFinalScore !== null ? (
          <p className="mt-3 flex flex-wrap items-baseline gap-x-2.5">
            <span className="text-[44px] leading-[52px] font-semibold tracking-[-0.045em]">{formatScore(report.averageFinalScore)}</span>
            <span className="text-base text-muted-foreground">de 10, com {pluralize(grades, 'nota', 'notas')}</span>
          </p>
        ) : <p className="mt-3 text-sm">Nenhum estudante tem nota final ainda.</p>}
        {grades >= MIN_GRADES_FOR_DISTRIBUTION ? (
          <ul aria-label="Distribuição das notas" className="mt-5 space-y-2.5">
            {report.distribution.map(bucket => (
              <li key={bucket.label} className="grid grid-cols-[6.5rem_minmax(0,1fr)_2rem] items-center gap-3 text-sm">
                <span className="text-muted-foreground">{bucket.label}</span>
                <span aria-hidden className="h-2 overflow-hidden rounded-full bg-border">
                  <span className="block h-full rounded-full bg-primary" style={{ width: `${(bucket.count / highest) * 100}%` }} />
                </span>
                <span className="text-right font-semibold">{bucket.count}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-4 rounded-xl bg-secondary px-[18px] py-4 text-sm">
            <p className="font-semibold">Ainda é cedo para comparar</p>
            <p className="mt-0.5 leading-[22px] text-muted-foreground">
              A distribuição de notas aparece aqui a partir de {MIN_GRADES_FOR_DISTRIBUTION} notas finais.
            </p>
          </div>
        )}
      </section>
    </div>
  )
}
