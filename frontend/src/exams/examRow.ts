import type { ConfiguredExam, ExamStatus } from '@/api'
import { pluralize } from '@/lib/format'
import { EXAM_STATUS_META } from './examStatus'

export type ExamStatusFilter = 'ALL' | ExamStatus

export type ExamRowCohort = {
  id: number
  name: string
  code?: string | null
}

export type ExamProgressBar = {
  value: number
  max: number
  percent: number
}

export type DerivedExamRow = {
  exam: ConfiguredExam
  statusLabel: string
  metadataText: string
  progressText: string
  progressTone: 'default' | 'warning' | 'muted'
  progressBar: ExamProgressBar | null
  nextStep: string
  nextStepTone: 'default' | 'action' | 'muted'
  allAssessmentsResolved: boolean
  accessibleName: string
}

export const EXAM_FILTER_OPTIONS: { value: ExamStatusFilter; label: string }[] = [
  { value: 'ALL', label: 'Todas' },
  { value: 'PREPARATION', label: 'Em preparação' },
  { value: 'OPEN', label: 'Abertas' },
  { value: 'CLOSED', label: 'Encerradas' },
  { value: 'PUBLISHED', label: 'Publicadas' },
]

export function normalizeExamSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function formatPublishedDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)
}

function isAllResolved(exam: ConfiguredExam): boolean {
  const expected = exam.assessments.expected
  const resolved = exam.assessments.finalized + exam.assessments.absent + exam.assessments.cancelled
  return expected > 0 && resolved >= expected
}

function priorityRank(exam: ConfiguredExam): number {
  if (exam.status === 'OPEN') return isAllResolved(exam) ? 0 : 2
  if (exam.status === 'CLOSED') return 1
  if (exam.status === 'PREPARATION') return 3
  return 4
}

export function deriveExamRow(exam: ConfiguredExam, cohorts: ExamRowCohort[]): DerivedExamRow {
  const cohortMap = new Map(cohorts.map(group => [group.id, group]))
  const cohortNames = exam.cohortIds
    .map(id => cohortMap.get(id)?.name)
    .filter((name): name is string => Boolean(name))

  const stationsText = pluralize(exam.stationCount, 'estação', 'estações')
  const metadataText = cohortNames.length > 0
    ? `${cohortNames.join(', ')} · ${stationsText}`
    : stationsText

  const statusLabel = EXAM_STATUS_META[exam.status].label

  let progressText: string
  let progressTone: DerivedExamRow['progressTone'] = 'default'
  let progressBar: ExamProgressBar | null = null
  let nextStep: string
  let nextStepTone: DerivedExamRow['nextStepTone'] = 'default'
  let allAssessmentsResolved = false

  if (exam.status === 'PREPARATION') {
    if (exam.stationCount === 0) {
      progressText = 'Falta configurar · 0 estações'
      progressTone = 'warning'
      nextStep = 'Adicionar estação'
    } else {
      progressText = `Pronta para abrir · ${pluralize(exam.studentCount, 'estudante elegível', 'estudantes elegíveis')}`
      nextStep = 'Abrir prova'
    }
  } else if (exam.status === 'OPEN') {
    const expected = exam.assessments.expected
    const resolved = exam.assessments.finalized + exam.assessments.absent + exam.assessments.cancelled
    allAssessmentsResolved = expected > 0 && resolved >= expected
    const clampedValue = expected > 0 ? Math.min(resolved, expected) : 0
    const percent = expected > 0 ? Math.min(100, Math.round((clampedValue / expected) * 100)) : 0
    progressBar = { value: clampedValue, max: expected, percent }

    if (allAssessmentsResolved) {
      progressText = 'Todas finalizadas'
      nextStep = 'Encerrar prova'
      nextStepTone = 'action'
    } else {
      progressText = expected === 1 ? `${resolved} de 1 avaliação` : `${resolved} de ${expected} avaliações`
      nextStep = 'Acompanhar avaliações'
    }
  } else if (exam.status === 'CLOSED') {
    if (exam.latestPublication?.revokedAt != null) {
      progressText = `Retificada · versão ${exam.latestPublication.version} revogada`
      progressTone = 'warning'
      nextStep = 'Republicar resultados'
    } else {
      progressText = 'Resultados prontos · ainda não publicados'
      nextStep = 'Publicar resultados'
    }
  } else {
    progressText = exam.latestPublication
      ? `Versão ${exam.latestPublication.version} · publicada em ${formatPublishedDate(exam.latestPublication.publishedAt)}`
      : 'Resultados publicados'
    progressTone = 'muted'
    nextStep = 'Ver resultados'
    nextStepTone = 'muted'
  }

  return {
    exam,
    statusLabel,
    metadataText,
    progressText,
    progressTone,
    progressBar,
    nextStep,
    nextStepTone,
    allAssessmentsResolved,
    accessibleName: `${exam.title} — ${statusLabel} — ${nextStep}`,
  }
}

export function countExamsByStatus(exams: ConfiguredExam[]): Record<ExamStatusFilter, number> {
  const counts: Record<ExamStatusFilter, number> = {
    ALL: exams.length,
    PREPARATION: 0,
    OPEN: 0,
    CLOSED: 0,
    PUBLISHED: 0,
  }
  for (const exam of exams) {
    counts[exam.status] += 1
  }
  return counts
}

export function filterAndSortExams(
  exams: ConfiguredExam[],
  cohorts: ExamRowCohort[],
  filter: ExamStatusFilter,
  query: string,
): DerivedExamRow[] {
  const cohortMap = new Map(cohorts.map(group => [group.id, group]))
  const normalizedQuery = normalizeExamSearch(query.trim())

  const matching = exams.filter(exam => {
    if (filter !== 'ALL' && exam.status !== filter) return false
    if (!normalizedQuery) return true
    const cohortText = exam.cohortIds
      .map(id => {
        const group = cohortMap.get(id)
        return group ? `${group.name} ${group.code ?? ''}` : ''
      })
      .join(' ')
    return normalizeExamSearch(`${exam.title} ${cohortText}`).includes(normalizedQuery)
  })

  const sorted = [...matching].sort((a, b) => {
    if (filter === 'ALL') {
      const rankDiff = priorityRank(a) - priorityRank(b)
      if (rankDiff !== 0) return rankDiff
    }
    return b.id - a.id
  })

  return sorted.map(exam => deriveExamRow(exam, cohorts))
}
