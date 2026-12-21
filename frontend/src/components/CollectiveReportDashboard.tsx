import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ReferenceLine,
  XAxis,
  YAxis,
} from 'recharts'
import {
  ArrowUpDown,
  BarChart3,
  CheckCircle2,
  FilterX,
  Layers,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { pluralize } from '@/lib/format'
import { cn } from '@/lib/utils'

export type ExamStatus = 'PREPARATION' | 'OPEN' | 'CLOSED' | 'PUBLISHED'

export type DistributionBucket = {
  label: string
  count: number
}

export type CriterionPerformance = {
  position: number
  label: string
  denominator: number
  averagePoints: number | null
  maxPoints: number
  averagePercent: number | null
}

export type StationPerformance = {
  stationId: number
  title: string
  weight: number
  expectedCount: number
  finalizedCount: number
  averageScore: number | null
  minScore: number | null
  maxScore: number | null
  criteria: CriterionPerformance[]
}

export type CollectiveReport = {
  examId: number
  examTitle: string
  examStatus: ExamStatus
  eligibleStudents: number
  completeStudents: number
  incompleteStudents: number
  absentStudents: number
  completionRatePercent: number
  averageFinalScore: number | null
  minFinalScore: number | null
  maxFinalScore: number | null
  distribution: DistributionBucket[]
  stations: StationPerformance[]
}

export type CollectiveStudentSummary = {
  studentId: number
  name: string
  registration: string
  status: 'COMPLETE' | 'INCOMPLETE' | 'ABSENT'
  finalScore: number | null
}

export type ReconciliationSummary = {
  expected: number
  finalized: number
  drafts: number
  pending: number
  absent: number
  cancelled: number
}

const BUCKET_COLORS = ['#a83b2d', '#ad583e', '#965313', '#23374d', '#376357'] as const

const distributionChartConfig = {
  count: { label: 'Estudantes', color: 'var(--chart-1)' },
} satisfies ChartConfig

const studentStatusChartConfig = {
  complete: { label: 'Completas', color: '#376357' },
  incomplete: { label: 'Incompletas', color: '#965313' },
  absent: { label: 'Ausentes', color: '#64748b' },
} satisfies ChartConfig

const stationChartConfig = {
  averageScore: { label: 'Média da estação', color: 'var(--chart-1)' },
} satisfies ChartConfig

const criterionChartConfig = {
  averagePercent: { label: 'Aproveitamento (%)', color: 'var(--chart-2)' },
} satisfies ChartConfig

const formatScore = (value: number | null) =>
  value === null ? '—' : value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function truncateLabel(value: string, maxLength = 26) {
  return value.length > maxLength ? value.slice(0, maxLength - 1) + '…' : value
}

function bucketIndexForScore(score: number): number {
  if (score < 3) return 0
  if (score < 5) return 1
  if (score < 7) return 2
  if (score < 9) return 3
  return 4
}

function criterionColor(percent: number | null): string {
  if (percent === null) return '#94a3b8'
  if (percent < 50) return '#a83b2d'
  if (percent < 75) return '#965313'
  return '#376357'
}

export function CollectiveReportDashboard({
  report,
  students,
  counts,
  title = 'Relatório coletivo da prova',
  description = 'Indicadores agregados calculados exclusivamente sobre avaliações finalizadas (rascunhos e ausências não entram nas médias).',
  action,
}: {
  report: CollectiveReport
  students?: CollectiveStudentSummary[]
  counts?: ReconciliationSummary
  title?: string
  description?: string
  action?: ReactNode
}) {
  const [selectedStationId, setSelectedStationId] = useState<number | null>(
    report.stations[0]?.stationId ?? null,
  )
  const [selectedBucketIndex, setSelectedBucketIndex] = useState<number | null>(null)
  const [sortCriteriaByLowest, setSortCriteriaByLowest] = useState(false)

  useEffect(() => {
    setSelectedStationId(current => {
      if (current !== null && report.stations.some(st => st.stationId === current)) {
        return current
      }
      return report.stations[0]?.stationId ?? null
    })
    setSelectedBucketIndex(null)
  }, [report.examId, report.stations])

  const selectedStation = useMemo(
    () => report.stations.find(st => st.stationId === selectedStationId) ?? report.stations[0] ?? null,
    [report.stations, selectedStationId],
  )

  const distributionData = useMemo(
    () =>
      report.distribution.map((bucket, index) => ({
        ...bucket,
        index,
        percent:
          report.completeStudents > 0
            ? Number(((bucket.count * 100) / report.completeStudents).toFixed(1))
            : 0,
        fill: BUCKET_COLORS[index] ?? '#23374d',
      })),
    [report.distribution, report.completeStudents],
  )

  const studentStatusData = useMemo(
    () =>
      [
        { key: 'complete', name: 'Completas', value: report.completeStudents, fill: '#376357' },
        { key: 'incomplete', name: 'Incompletas', value: report.incompleteStudents, fill: '#965313' },
        { key: 'absent', name: 'Ausentes', value: report.absentStudents, fill: '#64748b' },
      ].filter(item => item.value > 0),
    [report.completeStudents, report.incompleteStudents, report.absentStudents],
  )

  const stationData = useMemo(
    () =>
      report.stations.map(st => ({
        stationId: st.stationId,
        title: st.title,
        shortTitle: truncateLabel(st.title, 22),
        averageScore: st.averageScore ?? 0,
        hasScore: st.averageScore !== null,
        rawAverageScore: st.averageScore,
        minScore: st.minScore,
        maxScore: st.maxScore,
        weight: st.weight,
        finalizedCount: st.finalizedCount,
        expectedCount: st.expectedCount,
        completionPercent:
          st.expectedCount > 0 ? Math.round((st.finalizedCount * 100) / st.expectedCount) : 0,
      })),
    [report.stations],
  )

  const criteriaData = useMemo(() => {
    if (!selectedStation) return []
    const mapped = selectedStation.criteria.map(c => ({
      ...c,
      shortLabel: `${c.position}. ${truncateLabel(c.label, 36)}`,
      chartPercent: c.averagePercent ?? 0,
      fill: criterionColor(c.averagePercent),
    }))
    if (!sortCriteriaByLowest) return mapped
    return [...mapped].sort((a, b) => {
      if (a.averagePercent === null && b.averagePercent === null) return a.position - b.position
      if (a.averagePercent === null) return 1
      if (b.averagePercent === null) return -1
      return a.averagePercent - b.averagePercent || a.position - b.position
    })
  }, [selectedStation, sortCriteriaByLowest])

  const studentsInSelectedBucket = useMemo(() => {
    if (selectedBucketIndex === null || !students) return []
    return students
      .filter(
        s =>
          s.status === 'COMPLETE' &&
          s.finalScore !== null &&
          bucketIndexForScore(s.finalScore) === selectedBucketIndex,
      )
      .sort((a, b) => (b.finalScore ?? 0) - (a.finalScore ?? 0))
  }, [selectedBucketIndex, students])

  const reconciliationSegments = useMemo(() => {
    if (!counts || counts.expected === 0) return []
    return [
      { key: 'finalized', label: 'Finalizadas', value: counts.finalized, color: '#376357' },
      { key: 'drafts', label: 'Rascunhos', value: counts.drafts, color: '#965313' },
      { key: 'pending', label: 'Pendentes', value: counts.pending, color: '#cbd5e1' },
      { key: 'absent', label: 'Ausentes', value: counts.absent, color: '#64748b' },
      { key: 'cancelled', label: 'Canceladas', value: counts.cancelled, color: '#a83b2d' },
    ].filter(seg => seg.value > 0)
  }, [counts])

  const criteriaChartHeight = Math.max(180, criteriaData.length * 42 + 24)

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <BarChart3 className="size-4 text-primary" />
            {title}
          </CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </CardHeader>

      <CardContent className="space-y-6">
        {/* KPIs principais */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-border bg-card p-3.5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Conclusão</span>
              <CheckCircle2 className="size-3.5 text-station-action" aria-hidden />
            </div>
            <div className="mt-1.5 font-mono text-xl font-semibold text-foreground">
              {formatScore(report.completionRatePercent)}%
            </div>
            <Progress value={Math.min(100, Math.max(0, report.completionRatePercent))} className="mt-2 h-1.5" />
            <div className="mt-1.5 text-xs text-muted-foreground">
              {report.completeStudents} de {pluralize(report.eligibleStudents, 'estudante', 'estudantes')}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-3.5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Média final</span>
              <TrendingUp className="size-3.5 text-primary" aria-hidden />
            </div>
            <div className="mt-1.5 font-mono text-xl font-semibold text-foreground">
              {formatScore(report.averageFinalScore)}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              {report.completeStudents > 0
                ? `Escala 0–10 · n = ${report.completeStudents}`
                : 'Sem concluintes (n = 0)'}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-3.5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Menor nota</span>
              <Target className="size-3.5 text-brand-accent" aria-hidden />
            </div>
            <div className="mt-1.5 font-mono text-xl font-semibold text-foreground">
              {formatScore(report.minFinalScore)}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">Entre provas completas</div>
          </div>

          <div className="rounded-xl border border-border bg-card p-3.5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Maior nota</span>
              <Users className="size-3.5 text-station-action" aria-hidden />
            </div>
            <div className="mt-1.5 font-mono text-xl font-semibold text-foreground">
              {formatScore(report.maxFinalScore)}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              {pluralize(report.stations.length, 'estação', 'estações')} na prova
            </div>
          </div>
        </div>

        {/* Distribuição de notas + Situação dos estudantes */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-3 rounded-xl border border-border bg-zinc-50/40 p-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Distribuição de notas finais
                </h3>
                <p className="text-xs text-muted-foreground">
                  Faixas de desempenho entre estudantes completos (n = {report.completeStudents})
                  {students ? ' · clique em uma faixa para filtrar' : ''}
                </p>
              </div>
              {selectedBucketIndex !== null && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedBucketIndex(null)}
                  className="h-7 px-2 text-xs"
                >
                  <FilterX className="size-3.5" />
                  Limpar faixa
                </Button>
              )}
            </div>

            {report.completeStudents > 0 ? (
              <ChartContainer config={distributionChartConfig} className="h-[220px] aspect-auto">
                <BarChart data={distributionData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    tickMargin={8}
                    fontSize={11}
                  />
                  <YAxis
                    allowDecimals={false}
                    tickLine={false}
                    axisLine={false}
                    width={36}
                    fontSize={11}
                  />
                  <ChartTooltip
                    cursor={{ fill: 'rgba(35, 55, 77, 0.06)' }}
                    content={
                      <ChartTooltipContent
                        valueFormatter={(value, _name, item) => {
                          const pct = typeof item.payload?.percent === 'number' ? item.payload.percent : 0
                          return `${value} (${pct.toLocaleString('pt-BR')}%)`
                        }}
                      />
                    }
                  />
                  <Bar
                    dataKey="count"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={48}
                    className={students ? 'cursor-pointer' : undefined}
                    onClick={(_entry, index) => {
                      if (!students || typeof index !== 'number') return
                      setSelectedBucketIndex(current => (current === index ? null : index))
                    }}
                  >
                    {distributionData.map(entry => (
                      <Cell
                        key={entry.label}
                        fill={entry.fill}
                        fillOpacity={
                          selectedBucketIndex === null || selectedBucketIndex === entry.index ? 0.92 : 0.3
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ChartContainer>
            ) : (
              <div className="flex h-[180px] items-center justify-center rounded-lg border border-dashed border-border bg-card/60 px-4 text-center text-xs text-muted-foreground">
                Ainda não há estudantes com todas as estações finalizadas para compor a distribuição.
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {distributionData.map(bucket => {
                const active = selectedBucketIndex === bucket.index
                return (
                  <button
                    key={bucket.label}
                    type="button"
                    disabled={!students}
                    onClick={() =>
                      students &&
                      setSelectedBucketIndex(current => (current === bucket.index ? null : bucket.index))
                    }
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-xs transition-colors',
                      active
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-card text-foreground hover:bg-accent',
                      !students && 'cursor-default hover:bg-card',
                    )}
                  >
                    <span
                      className="size-2 rounded-full"
                      style={{ backgroundColor: active ? '#ffffff' : bucket.fill }}
                      aria-hidden
                    />
                    <span>{bucket.label}:</span>
                    <span className="font-semibold">{bucket.count}</span>
                  </button>
                )
              })}
            </div>

            {selectedBucketIndex !== null && students && (
              <div className="space-y-2 rounded-lg border border-border bg-card p-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-foreground">
                    Estudantes na faixa {report.distribution[selectedBucketIndex]?.label} (
                    {studentsInSelectedBucket.length})
                  </span>
                </div>
                {studentsInSelectedBucket.length > 0 ? (
                  <ul className="divide-y divide-border text-xs">
                    {studentsInSelectedBucket.map(student => (
                      <li
                        key={student.studentId}
                        className="flex items-center justify-between gap-2 py-1.5"
                      >
                        <span className="truncate text-foreground">
                          {student.name}{' '}
                          <span className="text-muted-foreground">({student.registration})</span>
                        </span>
                        <span className="font-mono font-semibold text-foreground">
                          {formatScore(student.finalScore)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Nenhum estudante concluído nesta faixa de nota.
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-col justify-between space-y-4 rounded-xl border border-border bg-zinc-50/40 p-4 lg:col-span-5">
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Situação dos estudantes</h3>
                <p className="text-xs text-muted-foreground">
                  Proporção sobre {pluralize(report.eligibleStudents, 'estudante elegível', 'estudantes elegíveis')}
                </p>
              </div>

              {studentStatusData.length > 0 ? (
                <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-[170px_1fr]">
                  <ChartContainer config={studentStatusChartConfig} className="h-[170px] aspect-auto">
                    <PieChart>
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Pie
                        data={studentStatusData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={46}
                        outerRadius={70}
                        paddingAngle={2}
                        strokeWidth={2}
                      >
                        {studentStatusData.map(entry => (
                          <Cell key={entry.key} fill={entry.fill} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ChartContainer>

                  <ul className="space-y-2 text-xs">
                    {[
                      { label: 'Completas', value: report.completeStudents, color: '#376357' },
                      { label: 'Incompletas', value: report.incompleteStudents, color: '#965313' },
                      { label: 'Ausentes', value: report.absentStudents, color: '#64748b' },
                    ].map(row => {
                      const pct =
                        report.eligibleStudents > 0
                          ? Math.round((row.value * 100) / report.eligibleStudents)
                          : 0
                      return (
                        <li key={row.label} className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2 text-muted-foreground">
                            <span
                              className="size-2.5 rounded-full"
                              style={{ backgroundColor: row.color }}
                              aria-hidden
                            />
                            {row.label}
                          </span>
                          <span className="font-mono font-medium text-foreground">
                            {row.value} <span className="text-muted-foreground">({pct}%)</span>
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ) : (
                <div className="flex h-[150px] items-center justify-center rounded-lg border border-dashed border-border bg-card/60 px-4 text-center text-xs text-muted-foreground">
                  Nenhum estudante elegível vinculado a esta prova.
                </div>
              )}
            </div>

            {counts && counts.expected > 0 && (
              <div className="space-y-2 border-t border-border pt-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">Reconciliação de avaliações</span>
                  <span className="font-mono text-muted-foreground">
                    {counts.finalized} / {counts.expected}
                  </span>
                </div>
                <div
                  className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted"
                  role="img"
                  aria-label={`Reconciliação: ${counts.finalized} finalizadas de ${counts.expected} esperadas`}
                >
                  {reconciliationSegments.map(seg => (
                    <div
                      key={seg.key}
                      style={{
                        width: `${(seg.value * 100) / counts.expected}%`,
                        backgroundColor: seg.color,
                      }}
                      title={`${seg.label}: ${seg.value}`}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                  {reconciliationSegments.map(seg => (
                    <span key={seg.key} className="inline-flex items-center gap-1">
                      <span
                        className="size-2 rounded-full"
                        style={{ backgroundColor: seg.color }}
                        aria-hidden
                      />
                      {seg.label}: <strong className="font-mono text-foreground">{seg.value}</strong>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <Separator />

        {/* Desempenho por estação + drill-down por critério */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <Layers className="size-4 text-primary" aria-hidden />
                Desempenho por estação e critério
              </h3>
              <p className="text-xs text-muted-foreground">
                Selecione uma estação no gráfico ou nos botões abaixo para explorar o aproveitamento por critério.
              </p>
            </div>
          </div>

          {report.stations.length > 0 ? (
            <>
              <div className="rounded-xl border border-border bg-zinc-50/40 p-4">
                <ChartContainer config={stationChartConfig} className="h-[230px] aspect-auto">
                  <BarChart data={stationData} margin={{ top: 12, right: 16, left: -12, bottom: 4 }}>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" />
                    <XAxis
                      dataKey="shortTitle"
                      tickLine={false}
                      axisLine={false}
                      tickMargin={8}
                      fontSize={11}
                    />
                    <YAxis
                      domain={[0, 10]}
                      ticks={[0, 2, 4, 6, 8, 10]}
                      tickLine={false}
                      axisLine={false}
                      width={34}
                      fontSize={11}
                    />
                    <ChartTooltip
                      cursor={{ fill: 'rgba(35, 55, 77, 0.06)' }}
                      content={
                        <ChartTooltipContent
                          labelFormatter={(_label, items) => String(items[0]?.payload?.title ?? '')}
                          valueFormatter={(_value, _name, item) => {
                            const raw = item.payload?.rawAverageScore as number | null | undefined
                            const finalized = item.payload?.finalizedCount as number | undefined
                            const expected = item.payload?.expectedCount as number | undefined
                            return raw === null || raw === undefined
                              ? `Sem finalizações (0/${expected ?? 0})`
                              : `${formatScore(raw)} / 10 (${finalized ?? 0}/${expected ?? 0})`
                          }}
                        />
                      }
                    />
                    {report.averageFinalScore !== null && (
                      <ReferenceLine
                        y={report.averageFinalScore}
                        stroke="#ad583e"
                        strokeDasharray="4 4"
                        label={{
                          value: `Média ${formatScore(report.averageFinalScore)}`,
                          position: 'insideTopRight',
                          fill: '#ad583e',
                          fontSize: 11,
                        }}
                      />
                    )}
                    <Bar
                      dataKey="averageScore"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={56}
                      className="cursor-pointer"
                      onClick={(entry) => {
                        const payload = entry?.payload as { stationId?: number } | undefined
                        if (typeof payload?.stationId === 'number') {
                          setSelectedStationId(payload.stationId)
                        }
                      }}
                    >
                      {stationData.map(entry => {
                        const isSelected = selectedStation?.stationId === entry.stationId
                        return (
                          <Cell
                            key={entry.stationId}
                            fill={!entry.hasScore ? '#cbd5e1' : isSelected ? '#23374d' : '#5b7688'}
                          />
                        )
                      })}
                    </Bar>
                  </BarChart>
                </ChartContainer>

                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {report.stations.map(st => {
                    const isSelected = selectedStation?.stationId === st.stationId
                    return (
                      <button
                        key={st.stationId}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setSelectedStationId(st.stationId)}
                        className={cn(
                          'flex flex-col gap-1.5 rounded-lg border p-3 text-left transition-colors',
                          isSelected
                            ? 'border-primary bg-primary/5 ring-1 ring-primary'
                            : 'border-border bg-card hover:bg-accent/50',
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-sm font-medium text-foreground">{st.title}</span>
                          <Badge variant="outline" className="shrink-0 font-mono text-[11px]">
                            peso {st.weight}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span>
                            Finalizadas:{' '}
                            <strong className="font-mono text-foreground">
                              {st.finalizedCount}/{st.expectedCount}
                            </strong>
                          </span>
                          <span>
                            Média:{' '}
                            <strong className="font-mono text-foreground">
                              {formatScore(st.averageScore)}
                            </strong>
                          </span>
                        </div>
                        {st.averageScore !== null && (
                          <div className="text-[11px] text-muted-foreground">
                            Mín {formatScore(st.minScore)} · Máx {formatScore(st.maxScore)}
                          </div>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>

              {selectedStation && (
                <div className="space-y-3 rounded-xl border border-border bg-card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-semibold text-foreground">
                        Critérios — {selectedStation.title}
                      </h4>
                      <p className="text-xs text-muted-foreground">
                        Aproveitamento percentual médio por critério ({selectedStation.finalizedCount} de{' '}
                        {selectedStation.expectedCount} avaliações finalizadas)
                      </p>
                    </div>
                    {selectedStation.criteria.length > 1 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setSortCriteriaByLowest(prev => !prev)}
                        className="h-8 text-xs"
                      >
                        <ArrowUpDown className="size-3.5" />
                        {sortCriteriaByLowest ? 'Ordem do checklist' : 'Menores acertos primeiro'}
                      </Button>
                    )}
                  </div>

                  {criteriaData.length > 0 ? (
                    <>
                      <ChartContainer
                        config={criterionChartConfig}
                        className="aspect-auto"
                        style={{ height: criteriaChartHeight }}
                      >
                        <BarChart
                          data={criteriaData}
                          layout="vertical"
                          margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
                        >
                          <CartesianGrid horizontal={false} strokeDasharray="3 3" />
                          <XAxis
                            type="number"
                            domain={[0, 100]}
                            tickFormatter={v => `${v}%`}
                            tickLine={false}
                            axisLine={false}
                            fontSize={11}
                          />
                          <YAxis
                            type="category"
                            dataKey="shortLabel"
                            width={185}
                            tickLine={false}
                            axisLine={false}
                            fontSize={11}
                          />
                          <ChartTooltip
                            cursor={{ fill: 'rgba(35, 55, 77, 0.05)' }}
                            content={
                              <ChartTooltipContent
                                labelFormatter={(_label, items) => {
                                  const row = items[0]?.payload
                                  return row ? `${row.position}. ${row.label}` : ''
                                }}
                                valueFormatter={(_value, _name, item) => {
                                  const row = item.payload as CriterionPerformance | undefined
                                  if (!row || row.denominator === 0) return 'Sem finalizações (n = 0)'
                                  return `${formatScore(row.averagePercent)}% (${formatScore(row.averagePoints)} / ${formatScore(row.maxPoints)} pt · n=${row.denominator})`
                                }}
                              />
                            }
                          />
                          <Bar dataKey="chartPercent" radius={[0, 6, 6, 0]} maxBarSize={26}>
                            {criteriaData.map(entry => (
                              <Cell key={entry.position} fill={entry.fill} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ChartContainer>

                      <ul className="divide-y divide-border rounded-lg border border-border bg-zinc-50/50 text-xs">
                        {criteriaData.map(c => (
                          <li
                            key={c.position}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                          >
                            <span className="flex items-center gap-2 text-foreground">
                              <span
                                className="size-2 shrink-0 rounded-full"
                                style={{ backgroundColor: c.fill }}
                                aria-hidden
                              />
                              <span>
                                {c.position}. {c.label}
                              </span>
                            </span>
                            <span className="font-mono text-muted-foreground">
                              {c.denominator > 0
                                ? `${formatScore(c.averagePoints)} / ${formatScore(c.maxPoints)} pt (${formatScore(c.averagePercent)}% · n=${c.denominator})`
                                : 'Sem finalizações (n=0)'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Esta estação não possui critérios cadastrados.
                    </p>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              Nenhuma estação cadastrada para esta prova.
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
