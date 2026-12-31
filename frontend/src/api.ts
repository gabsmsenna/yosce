import { apiFetch, signedRequest } from './session'

export type ExamStatus = 'PREPARATION' | 'OPEN' | 'CLOSED' | 'PUBLISHED'

export type ExamAssessmentSummary = {
  expected: number
  finalized: number
  absent: number
  cancelled: number
}

export type LatestPublication = {
  version: number
  publishedAt: string
  revokedAt: string | null
}

export type ConfiguredExam = {
  id: number
  title: string
  status: ExamStatus
  cohortIds: number[]
  studentCount: number
  stationCount: number
  assessments: ExamAssessmentSummary
  latestPublication: LatestPublication | null
}

export type Station = {
  id: number
  title: string
  examTitle: string
  status: ExamStatus
  checklistId?: number
  version: number
}

export type Student = { id: number; registration: string; name: string }

export type Assessment = {
  station: Station
  student: Student
  criteria: { position: number; label: string; options: { id: number; label: string; points: number }[] }[]
  answers: Record<number, number>
  finalizedAt: string | null
  score: number | null
  revision: number
  notes?: string | null
}

export type ApiRequest = <T>(path: string, method?: string, payload?: object) => Promise<T>

export const demoRequest: ApiRequest = async <T>(path: string, method = 'GET', payload?: object) => {
  const response = await apiFetch('/stations' + path, method, { 'X-OSCE-Demo': '1' }, payload)
  return response.json() as Promise<T>
}

export function institutionRequest(tenant: number, account?: string): ApiRequest {
  return (path, method, payload) => signedRequest('/institutions/' + tenant + '/stations' + path, method, payload, account)
}

export function assessmentPath(station: number, student: number) {
  return '/' + station + '/assessments/' + student
}

export type Cohort = { id: number; name: string }

export type DashboardStudent = {
  student: Student
  finalizedAt: string | null
  ownDraft: boolean
  ownScore: number | null
  cohorts: Cohort[]
}

export type DashboardStation = {
  station: Station
  criteriaCount: number
  students: DashboardStudent[]
}

export type OfflineAvailability = 'AVAILABLE' | 'OWN_DRAFT' | 'OTHER_EXAMINER' | 'FINALIZED' | 'OCCURRENCE'

export type OfflinePackDraft = {
  revision: number
  answers: Record<number, number>
  notes: string | null
}

export type OfflinePackStudent = {
  student: Student
  availability: OfflineAvailability
  finalizedAt: string | null
  ownScore: number | null
  occurrenceKind: 'ABSENT' | 'CANCELLED' | null
  ownDraft: OfflinePackDraft | null
  cohorts: Cohort[]
}

export type EligibleStudent = Student & Pick<OfflinePackStudent, 'availability' | 'occurrenceKind'>

export type OfflinePack = {
  station: Station
  criteria: Assessment['criteria']
  students: OfflinePackStudent[]
  preparedAt: string
}

export type OfflineSubmissionPayload = {
  checklistId: number
  checklistVersion?: number | null
  baseRevision: number
  pendingOperationIds: string[]
  answers: Record<number, number>
  notes: string | null
  clientFinalizedAt: string
}
