import type { Cohort, ExamStatus } from '@/api'
import { normalizeSearch } from '@/lib/format'

export type Student = { id: number; name: string; registration: string; code: string }
export type RegisteredStudent = Student & { cohortIds: number[] }

export type ManagedCohort = Cohort & {
  academicTerm: string
  coursePeriod: number
  code: string | null
  clinicalArea: string | null
  subgroup: string | null
  notes: string | null
  studentIds: number[]
}

export type LatestExam = {
  studentId: number
  examId: number
  examTitle: string
  examStatus: ExamStatus
  progress: 'PENDING' | 'IN_PROGRESS' | 'COMPLETE' | 'ABSENT'
  finalScore: number | null
}

/** Última prova por estudante; `undefined` enquanto carrega e `null` se a consulta falhou. */
export type LatestExams = Map<number, LatestExam> | null | undefined

export type Save = <T>(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: object) => Promise<T>

export type PerformManagementAction = <T>(
  work: () => Promise<T>,
  apply: (result: T) => void,
  success?: string,
  toastOptions?: { description: string; duration: number },
  onInvalid?: (detail: string) => void,
) => Promise<void>

export type Actions = {
  pending: boolean
  error?: string
  save: Save
  perform: PerformManagementAction
}

export const progressLabel: Record<LatestExam['progress'], string> = {
  PENDING: 'Pendente',
  IN_PROGRESS: 'Em avaliação',
  COMPLETE: 'Finalizada',
  ABSENT: 'Ausente',
}

export function courseCycle(period: number): 'Ciclo Básico' | 'Ciclo Clínico' | 'Internato' {
  if (period <= 4) return 'Ciclo Básico'
  if (period <= 8) return 'Ciclo Clínico'
  return 'Internato'
}

export function matchesStudent(student: Student, query: string) {
  const search = normalizeSearch(query.trim())
  return !search || [student.name, student.registration, student.code].some(value => normalizeSearch(value).includes(search))
}

export function cohortsOf(cohorts: ManagedCohort[], studentId: number) {
  return cohorts.filter(group => group.studentIds.includes(studentId))
}

export function addStudentToCohorts(cohorts: ManagedCohort[], studentId: number, cohortIds: number[]): ManagedCohort[] {
  if (!cohortIds.length) return cohorts
  const targets = new Set(cohortIds)
  return cohorts.map(group => (
    targets.has(group.id) && !group.studentIds.includes(studentId)
      ? { ...group, studentIds: [...group.studentIds, studentId].sort((a, b) => a - b) }
      : group
  ))
}
