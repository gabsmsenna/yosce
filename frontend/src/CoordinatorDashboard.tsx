import { useEffect, useMemo, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
} from 'recharts'
import {
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  GraduationCap,
  RefreshCw,
  TrendingUp,
} from 'lucide-react'
import { HttpError, signedRequest } from './session'
import {
  CollectiveReportDashboard,
  type CollectiveReport,
  type CollectiveStudentSummary,
  type DistributionBucket,
  type ExamStatus,
  type ReconciliationSummary,
} from '@/components/CollectiveReportDashboard'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { pluralize } from '@/lib/format'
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

type ExamCohortLink = {
  id: number
  cohortIds: number[]
}

type CohortOption = {
  id: number
  name: string
  academicTerm: string
}

type ExamResultsSnippet = {
  counts: ReconciliationSummary
  students: CollectiveStudentSummary[]
}

const STATUS_LABELS: Record<ExamStatus, string> = {
  PREPARATION: 'Em preparação',
  OPEN: 'Aberta',
  CLOSED: 'Encerrada',
  PUBLISHED: 'Publicada',
}

const STATUS_BADGE_VARIANT: Record<ExamStatus, 'secondary' | 'warning' | 'neutral' | 'success'> = {
  PREPARATION: 'secondary',
  OPEN: 'warning',
  CLOSED: 'neutral',
  PUBLISHED: 'success',
}

const BUCKET_COLORS = ['#a83b2d', '#ad583e', '#965313', '#23374d', '#376357'] as const

const comparisonChartConfig = {
  averageScore: { label: 'Média final (0–10)', color: '#23374d' },
  completionRatePercent: { label: 'Conclusão (%)', color: '#ad583e' },
} satisfies ChartConfig

const globalDistributionConfig = {
  count: { label: 'Provas concluídas', color: '#23374d' },
} satisfies ChartConfig

const reconciliationChartConfig = {
  finalizedAssessments: { label: 'Finalizadas', color: '#376357' },
  draftAssessments: { label: 'Rascunhos', color: '#965313' },
  pendingAssessments: { label: 'Pendentes', color: '#cbd5e1' },
  occurrences: { label: 'Ausentes/Canceladas', color: '#64748b' },
} satisfies ChartConfig

const formatScore = (value: number | null) =>
  value === null ? '—' : value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function truncate(value: string, maxLength = 22) {
  return value.length > maxLength ? value.slice(0, maxLength - 1) + '…' : value
}

export default function CoordinatorDashboard({
  tenant,
  studentCount,
  cohortCount,
  publishedChecklistCount,
  examCohorts,
  cohorts,
  onOpenExam,
  onSessionEnded,
}: {
  tenant: number
  studentCount: number
  cohortCount: number
  publishedChecklistCount: number
  examCohorts: ExamCohortLink[]
  cohorts: CohortOption[]
  onOpenExam: (examId: number) => void
  onSessionEnded: (message: string) => void
}) {
  const base = `/institutions/${tenant}/management`
  const [dashboard, setDashboard] = useState<CoordinatorDashboardData>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [statusFilter, setStatusFilter] = useState<'ALL' | ExamStatus>('ALL')
  const [cohortFilter, setCohortFilter] = useState<string>('ALL')
  const [selectedExamId, setSelectedExamId] = useState<number | null>(null)

  const [examReport, setExamReport] = useState<CollectiveReport>()
  const [examResults, setExamResults] = useState<ExamResultsSnippet>()
  const [loadingExam, setLoadingExam] = useState(false)
  const [examError, setExamError] = useState('')

  const examCohortMap = useMemo(() => {
    const map = new Map<number, number[]>()
    for (const item of examCohorts) map.set(item.id, item.cohortIds)
    return map
  }, [examCohorts])

  function handleError(failure: unknown, setTargetError: (msg: string) => void) {
    const message = failure instanceof Error ? failure.message : 'Não foi possível carregar o dashboard.'
    setTargetError(message)
    if (failure instanceof HttpError && failure.status === 401) onSessionEnded(message)
  }

  async function loadDashboard() {
    setLoading(true)
    setError('')
    try {
      const data = await signedRequest<CoordinatorDashboardData>(`${base}/dashboard`)
      setDashboard(data)
    } catch (failure) {
      handleError(failure, setError)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadDashboard()
  }, [tenant])

  const filteredExams = useMemo(() => {
    if (!dashboard?.exams) return []
    return dashboard.exams.filter(exam => {
      if (statusFilter !== 'ALL' && exam.status !== statusFilter) return false
      if (cohortFilter !== 'ALL') {
        const cid = Number(cohortFilter)
        const linked = examCohortMap.get(exam.examId) ?? []
        if (!linked.includes(cid)) return false
      }
      return true
    })
  }, [dashboard, statusFilter, cohortFilter, examCohortMap])

  useEffect(() => {
    setSelectedExamId(current => {
      if (current !== null && filteredExams.some(e => e.examId === current)) {
        return current
      }
      const preferred =
        filteredExams.find(e => e.completeStudents > 0 || e.finalizedAssessments > 0) ??
        filteredExams.find(e => e.status !== 'PREPARATION') ??
        filteredExams[0]
      return preferred?.examId ?? null
    })
  }, [filteredExams])

  useEffect(() => {
    if (selectedExamId === null) {
      setExamReport(undefined)
      setExamResults(undefined)
      setExamError('')
      return
    }
    let cancelled = false
    setLoadingExam(true)
    setExamError('')
    Promise.all([
      signedRequest<CollectiveReport>(`${base}/exams/${selectedExamId}/collective-report`),
      signedRequest<ExamResultsSnippet>(`${base}/exams/${selectedExamId}/results`),
    ])
      .then(([reportData, resultsData]) => {
        if (cancelled) return
        setExamReport(reportData)
        setExamResults(resultsData)
      })
      .catch(failure => {
        if (cancelled) return
        setExamReport(undefined)
        setExamResults(undefined)
        handleError(failure, setExamError)
      })
      .finally(() => {
        if (!cancelled) setLoadingExam(false)
      })
    return () => {
      cancelled = true
    }
  }, [base, selectedExamId])

  const comparisonData = useMemo(
    () =>
      filteredExams.map(exam => ({
        examId: exam.examId,
        title: exam.title,
        shortTitle: truncate(exam.title, 20),
        averageScore: exam.averageFinalScore ?? 0,
        rawAverageScore: exam.averageFinalScore,
        completionRatePercent: exam.completionRatePercent,
        completeStudents: exam.completeStudents,
        eligibleStudents: exam.eligibleStudents,
        finalizedAssessments: exam.finalizedAssessments,
        draftAssessments: exam.draftAssessments,
        pendingAssessments: exam.pendingAssessments,
        occurrences: exam.absentAssessments + exam.cancelledAssessments,
      })),
    [filteredExams],
  )

  const globalDistributionData = useMemo(
    () =>
      (dashboard?.overallDistribution ?? []).map((bucket, index) => ({
        ...bucket,
        fill: BUCKET_COLORS[index] ?? '#23374d',
      })),
    [dashboard],
  )

  const selectedExamSummary = useMemo(
    () => filteredExams.find(e => e.examId === selectedExamId) ?? null,
    [filteredExams, selectedExamId],
  )

  if (loading && !dashboard) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} className="h-28 rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Skeleton className="h-72 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {error && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => void loadDashboard()}>
              Tentar novamente
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {dashboard && (
        <>
          {/* Barra de filtros */}
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-xs">
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label htmlFor="dashboard-status-filter" className="text-xs text-muted-foreground">
                  Status da prova
                </Label>
                <select
                  id="dashboard-status-filter"
                  value={statusFilter}
                  onChange={e => setStatusFilter(e.target.value as 'ALL' | ExamStatus)}
                  className="flex h-9 min-w-[160px] rounded-lg border border-input bg-card px-3 text-sm"
                >
                  <option value="ALL">Todos os status ({dashboard.totalExams})</option>
                  <option value="OPEN">Abertas ({dashboard.openExams})</option>
                  <option value="CLOSED">Encerradas ({dashboard.closedExams})</option>
                  <option value="PUBLISHED">Publicadas ({dashboard.publishedExams})</option>
                  <option value="PREPARATION">Em preparação ({dashboard.preparationExams})</option>
                </select>
              </div>

              {cohorts.length > 0 && (
                <div className="space-y-1">
                  <Label htmlFor="dashboard-cohort-filter" className="text-xs text-muted-foreground">
                    Turma
                  </Label>
                  <select
                    id="dashboard-cohort-filter"
                    value={cohortFilter}
                    onChange={e => setCohortFilter(e.target.value)}
                    className="flex h-9 min-w-[190px] rounded-lg border border-input bg-card px-3 text-sm"
                  >
                    <option value="ALL">Todas as turmas</option>
                    {cohorts.map(c => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name} ({c.academicTerm})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={() => void loadDashboard()}
            >
              <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
              Atualizar dados
            </Button>
          </div>

          {/* KPIs institucionais consolidados */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Provas configuradas</span>
                  <ClipboardList className="size-4 text-primary" aria-hidden />
                </div>
                <div className="mt-1.5 font-mono text-2xl font-semibold text-foreground">
                  {dashboard.totalExams}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                  <span>{dashboard.openExams} abertas</span>
                  <span>·</span>
                  <span>{dashboard.closedExams} encerradas</span>
                  <span>·</span>
                  <span>{dashboard.publishedExams} publicadas</span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Conclusão global</span>
                  <CheckCircle2 className="size-4 text-station-action" aria-hidden />
                </div>
                <div className="mt-1.5 font-mono text-2xl font-semibold text-foreground">
                  {formatScore(dashboard.overallCompletionRatePercent)}%
                </div>
                <div className="mt-1.5 text-xs text-muted-foreground">
                  {dashboard.totalCompleteStudents} de{' '}
                  {pluralize(dashboard.totalEligibleEntries, 'participação', 'participações')}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Média global das provas</span>
                  <TrendingUp className="size-4 text-brand-accent" aria-hidden />
                </div>
                <div className="mt-1.5 font-mono text-2xl font-semibold text-foreground">
                  {formatScore(dashboard.overallAverageScore)}
                </div>
                <div className="mt-1.5 text-xs text-muted-foreground">
                  {dashboard.totalCompleteStudents > 0
                    ? `Apenas finalizadas · n = ${dashboard.totalCompleteStudents}`
                    : 'Sem avaliações finalizadas'}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Base institucional</span>
                  <GraduationCap className="size-4 text-primary" aria-hidden />
                </div>
                <div className="mt-1.5 font-mono text-2xl font-semibold text-foreground">
                  {studentCount}
                </div>
                <div className="mt-1.5 text-xs text-muted-foreground">
                  {pluralize(cohortCount, 'turma', 'turmas')} ·{' '}
                  {pluralize(publishedChecklistCount, 'checklist publicado', 'checklists publicados')}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Visão multi-prova */}
          {filteredExams.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              <Card className="xl:col-span-7">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <BarChart3 className="size-4 text-primary" />
                    Comparativo entre provas
                  </CardTitle>
                  <CardDescription>
                    Média final (barras, 0–10) e taxa de conclusão (linha, %). Clique em uma prova para detalhar abaixo.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <ChartContainer config={comparisonChartConfig} className="h-[250px] aspect-auto">
                    <ComposedChart
                      data={comparisonData}
                      margin={{ top: 10, right: 12, left: -12, bottom: 4 }}
                    >
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <XAxis
                        dataKey="shortTitle"
                        tickLine={false}
                        axisLine={false}
                        tickMargin={8}
                        fontSize={11}
                      />
                      <YAxis
                        yAxisId="score"
                        domain={[0, 10]}
                        ticks={[0, 2, 4, 6, 8, 10]}
                        tickLine={false}
                        axisLine={false}
                        width={34}
                        fontSize={11}
                      />
                      <YAxis
                        yAxisId="pct"
                        orientation="right"
                        domain={[0, 100]}
                        tickFormatter={v => `${v}%`}
                        tickLine={false}
                        axisLine={false}
                        width={42}
                        fontSize={11}
                      />
                      <ChartTooltip
                        content={
                          <ChartTooltipContent
                            labelFormatter={(_label, items) => String(items[0]?.payload?.title ?? '')}
                            valueFormatter={(value, name, item) => {
                              if (item.dataKey === 'averageScore') {
                                const raw = item.payload?.rawAverageScore as number | null | undefined
                                return raw === null || raw === undefined
                                  ? 'Sem concluintes'
                                  : `${formatScore(raw)} / 10`
                              }
                              return `${formatScore(typeof value === 'number' ? value : null)}%`
                            }}
                          />
                        }
                      />
                      <Bar
                        yAxisId="score"
                        dataKey="averageScore"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={44}
                        className="cursor-pointer"
                        onClick={(entry) => {
                          const payload = entry?.payload as { examId?: number } | undefined
                          if (typeof payload?.examId === 'number') setSelectedExamId(payload.examId)
                        }}
                      >
                        {comparisonData.map(entry => (
                          <Cell
                            key={entry.examId}
                            fill={
                              entry.rawAverageScore === null
                                ? '#cbd5e1'
                                : entry.examId === selectedExamId
                                  ? '#23374d'
                                  : '#5b7688'
                            }
                          />
                        ))}
                      </Bar>
                      <Line
                        yAxisId="pct"
                        type="monotone"
                        dataKey="completionRatePercent"
                        stroke="#ad583e"
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: '#ad583e' }}
                        activeDot={{ r: 6 }}
                      />
                    </ComposedChart>
                  </ChartContainer>

                  {/* Seletor rápido de provas */}
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-muted-foreground">
                      Selecione uma prova para explorar seus indicadores detalhados:
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {filteredExams.map(exam => {
                        const active = exam.examId === selectedExamId
                        return (
                          <button
                            key={exam.examId}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setSelectedExamId(exam.examId)}
                            className={cn(
                              'flex flex-col gap-1.5 rounded-lg border p-3 text-left transition-colors',
                              active
                                ? 'border-primary bg-primary/5 ring-1 ring-primary'
                                : 'border-border bg-card hover:bg-accent/50',
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-sm font-medium text-foreground">{exam.title}</span>
                              <Badge variant={STATUS_BADGE_VARIANT[exam.status]} className="shrink-0">
                                {STATUS_LABELS[exam.status]}
                              </Badge>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                              <span>
                                Média:{' '}
                                <strong className="font-mono text-foreground">
                                  {formatScore(exam.averageFinalScore)}
                                </strong>
                              </span>
                              <span>
                                Conclusão:{' '}
                                <strong className="font-mono text-foreground">
                                  {formatScore(exam.completionRatePercent)}%
                                </strong>{' '}
                                ({exam.completeStudents}/{exam.eligibleStudents})
                              </span>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </CardContent>
              </Card>

              <div className="space-y-4 xl:col-span-5">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Distribuição global de notas</CardTitle>
                    <CardDescription>
                      Consolidado de todas as provas concluídas (n = {dashboard.totalCompleteStudents})
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {dashboard.totalCompleteStudents > 0 ? (
                      <ChartContainer config={globalDistributionConfig} className="h-[180px] aspect-auto">
                        <BarChart
                          data={globalDistributionData}
                          margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                        >
                          <CartesianGrid vertical={false} strokeDasharray="3 3" />
                          <XAxis
                            dataKey="label"
                            tickLine={false}
                            axisLine={false}
                            tickMargin={6}
                            fontSize={10}
                          />
                          <YAxis
                            allowDecimals={false}
                            tickLine={false}
                            axisLine={false}
                            width={32}
                            fontSize={11}
                          />
                          <ChartTooltip content={<ChartTooltipContent />} />
                          <Bar dataKey="count" radius={[5, 5, 0, 0]} maxBarSize={40}>
                            {globalDistributionData.map(entry => (
                              <Cell key={entry.label} fill={entry.fill} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ChartContainer>
                    ) : (
                      <div className="flex h-[150px] items-center justify-center rounded-lg border border-dashed border-border text-xs text-muted-foreground">
                        Nenhuma nota finalizada consolidada ainda.
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Andamento das avaliações por prova</CardTitle>
                    <CardDescription>
                      Volume de finalizadas, rascunhos, pendentes e ocorrências
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <ChartContainer config={reconciliationChartConfig} className="h-[190px] aspect-auto">
                      <BarChart
                        data={comparisonData}
                        layout="vertical"
                        margin={{ top: 4, right: 12, left: 4, bottom: 4 }}
                      >
                        <CartesianGrid horizontal={false} strokeDasharray="3 3" />
                        <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} />
                        <YAxis
                          type="category"
                          dataKey="shortTitle"
                          width={120}
                          tickLine={false}
                          axisLine={false}
                          fontSize={11}
                        />
                        <ChartTooltip
                          content={
                            <ChartTooltipContent
                              labelFormatter={(_label, items) => String(items[0]?.payload?.title ?? '')}
                            />
                          }
                        />
                        <Bar dataKey="finalizedAssessments" stackId="a" fill="#376357" radius={[0, 0, 0, 0]} />
                        <Bar dataKey="draftAssessments" stackId="a" fill="#965313" />
                        <Bar dataKey="pendingAssessments" stackId="a" fill="#cbd5e1" />
                        <Bar dataKey="occurrences" stackId="a" fill="#64748b" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ChartContainer>
                  </CardContent>
                </Card>
              </div>
            </div>
          ) : (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                Nenhuma prova encontrada para os filtros selecionados.
              </CardContent>
            </Card>
          )}

          {/* Detalhamento da prova selecionada (mesmo componente do Relatório Coletivo) */}
          {selectedExamSummary && (
            <div className="space-y-3">
              {examError && (
                <Alert variant="destructive">
                  <AlertCircle className="size-4" />
                  <AlertDescription>{examError}</AlertDescription>
                </Alert>
              )}

              {loadingExam ? (
                <Skeleton className="h-80 rounded-xl" />
              ) : (
                examReport && (
                  <CollectiveReportDashboard
                    report={examReport}
                    students={examResults?.students}
                    counts={examResults?.counts}
                    title={`Detalhamento da prova — ${examReport.examTitle}`}
                    description="Relatório coletivo interativo da prova selecionada. Clique nas faixas de notas ou estações para explorar."
                    action={
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onOpenExam(examReport.examId)}
                      >
                        Abrir gestão da prova
                        <ArrowUpRight className="size-3.5" />
                      </Button>
                    }
                  />
                )
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
