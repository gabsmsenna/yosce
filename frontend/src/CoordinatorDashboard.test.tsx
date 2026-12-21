import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import CoordinatorDashboard, { type CoordinatorDashboardData } from './CoordinatorDashboard'
import { CollectiveReportDashboard, type CollectiveReport } from '@/components/CollectiveReportDashboard'
import { signedRequest } from './session'

vi.mock('./session', async importOriginal => ({
  ...await importOriginal<typeof import('./session')>(),
  signedRequest: vi.fn(),
}))

const request = vi.mocked(signedRequest)

const sampleReport: CollectiveReport = {
  examId: 10,
  examTitle: 'OSCE Clínica Médica',
  examStatus: 'PUBLISHED',
  eligibleStudents: 3,
  completeStudents: 2,
  incompleteStudents: 1,
  absentStudents: 0,
  completionRatePercent: 66.67,
  averageFinalScore: 7.5,
  minFinalScore: 6.0,
  maxFinalScore: 9.0,
  distribution: [
    { label: '0,00 – 2,99', count: 0 },
    { label: '3,00 – 4,99', count: 0 },
    { label: '5,00 – 6,99', count: 1 },
    { label: '7,00 – 8,99', count: 0 },
    { label: '9,00 – 10,00', count: 1 },
  ],
  stations: [
    {
      stationId: 101,
      title: 'Anamnese dirigida',
      weight: 2,
      expectedCount: 3,
      finalizedCount: 2,
      averageScore: 8.0,
      minScore: 7.0,
      maxScore: 9.0,
      criteria: [
        { position: 1, label: 'Higienizou as mãos', denominator: 2, averagePoints: 2, maxPoints: 2, averagePercent: 100 },
        { position: 2, label: 'Investigou alergias', denominator: 2, averagePoints: 1, maxPoints: 2, averagePercent: 50 },
      ],
    },
    {
      stationId: 102,
      title: 'Exame físico',
      weight: 1,
      expectedCount: 3,
      finalizedCount: 2,
      averageScore: 6.5,
      minScore: 4.0,
      maxScore: 9.0,
      criteria: [
        { position: 1, label: 'Ausculta pulmonar', denominator: 2, averagePoints: 1.5, maxPoints: 2, averagePercent: 75 },
      ],
    },
  ],
}

const sampleDashboard: CoordinatorDashboardData = {
  totalExams: 2,
  preparationExams: 0,
  openExams: 1,
  closedExams: 0,
  publishedExams: 1,
  totalCompleteStudents: 2,
  totalEligibleEntries: 4,
  overallCompletionRatePercent: 50,
  overallAverageScore: 7.5,
  overallDistribution: sampleReport.distribution,
  exams: [
    {
      examId: 10,
      title: 'OSCE Clínica Médica',
      status: 'PUBLISHED',
      stationCount: 2,
      eligibleStudents: 3,
      completeStudents: 2,
      incompleteStudents: 1,
      absentStudents: 0,
      completionRatePercent: 66.67,
      averageFinalScore: 7.5,
      minFinalScore: 6.0,
      maxFinalScore: 9.0,
      expectedAssessments: 6,
      finalizedAssessments: 4,
      draftAssessments: 1,
      pendingAssessments: 1,
      absentAssessments: 0,
      cancelledAssessments: 0,
    },
    {
      examId: 11,
      title: 'OSCE Pediatria',
      status: 'OPEN',
      stationCount: 1,
      eligibleStudents: 1,
      completeStudents: 0,
      incompleteStudents: 1,
      absentStudents: 0,
      completionRatePercent: 0,
      averageFinalScore: null,
      minFinalScore: null,
      maxFinalScore: null,
      expectedAssessments: 1,
      finalizedAssessments: 0,
      draftAssessments: 0,
      pendingAssessments: 1,
      absentAssessments: 0,
      cancelledAssessments: 0,
    },
  ],
}

beforeEach(() => {
  request.mockReset()
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

it('permite navegar entre estações, ordenar critérios por menor acerto e filtrar faixa de notas', async () => {
  const user = userEvent.setup()
  render(
    <CollectiveReportDashboard
      report={sampleReport}
      students={[
        { studentId: 1, name: 'Ana Silva', registration: '202601', status: 'COMPLETE', finalScore: 9.0 },
        { studentId: 2, name: 'Bruno Lima', registration: '202602', status: 'COMPLETE', finalScore: 6.0 },
      ]}
      counts={{ expected: 6, finalized: 4, drafts: 1, pending: 1, absent: 0, cancelled: 0 }}
    />,
  )

  expect(screen.getByText('Critérios — Anamnese dirigida')).toBeVisible()
  expect(screen.getByText('1. Higienizou as mãos')).toBeVisible()

  await user.click(screen.getByRole('button', { name: 'Menores acertos primeiro' }))
  const criteriaList = screen.getByText('2. Investigou alergias').closest('ul')!
  const items = within(criteriaList).getAllByRole('listitem')
  expect(items[0]).toHaveTextContent('2. Investigou alergias')
  expect(items[1]).toHaveTextContent('1. Higienizou as mãos')

  await user.click(screen.getByRole('button', { name: /Exame físico/ }))
  expect(screen.getByText('Critérios — Exame físico')).toBeVisible()
  expect(screen.getByText('1. Ausculta pulmonar')).toBeVisible()

  await user.click(screen.getByRole('button', { name: /9,00 – 10,00/ }))
  expect(screen.getByText('Estudantes na faixa 9,00 – 10,00 (1)')).toBeVisible()
  expect(screen.getByText(/Ana Silva/)).toBeVisible()
  expect(screen.queryByText(/Bruno Lima/)).not.toBeInTheDocument()
})

it('carrega o endpoint agregado do dashboard, filtra provas e navega para a gestão da prova', async () => {
  const user = userEvent.setup()
  const onOpenExam = vi.fn()
  request
    .mockResolvedValueOnce(sampleDashboard)
    .mockResolvedValueOnce(sampleReport)
    .mockResolvedValueOnce({
      counts: { expected: 6, finalized: 4, drafts: 1, pending: 1, absent: 0, cancelled: 0 },
      students: [],
    })

  render(
    <CoordinatorDashboard
      tenant={1}
      studentCount={42}
      cohortCount={3}
      publishedChecklistCount={5}
      examCohorts={[
        { id: 10, cohortIds: [1] },
        { id: 11, cohortIds: [2] },
      ]}
      cohorts={[
        { id: 1, name: 'Turma A', academicTerm: '2026.2' },
        { id: 2, name: 'Turma B', academicTerm: '2026.2' },
      ]}
      onOpenExam={onOpenExam}
      onSessionEnded={vi.fn()}
    />,
  )

  expect(await screen.findByText('Comparativo entre provas')).toBeVisible()
  expect(await screen.findByText('Detalhamento da prova — OSCE Clínica Médica')).toBeVisible()
  expect(request).toHaveBeenCalledWith('/institutions/1/management/dashboard')

  await user.click(screen.getByRole('button', { name: 'Abrir gestão da prova' }))
  expect(onOpenExam).toHaveBeenCalledWith(10)

  await user.selectOptions(screen.getByLabelText('Status da prova'), 'OPEN')
  expect(screen.queryByRole('button', { name: /OSCE Clínica Médica/ })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /OSCE Pediatria/ })).toBeVisible()
})
