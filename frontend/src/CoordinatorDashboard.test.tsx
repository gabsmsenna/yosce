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

const openResults = {
  counts: { expected: 2, finalized: 0, drafts: 1, pending: 1, absent: 0, cancelled: 0 },
  students: [
    { studentId: 1, name: 'Bruno Lima', stations: [{ stationId: 9, stationTitle: 'Pediatria', status: 'DRAFT' }] },
    { studentId: 2, name: 'Carla Mendes', stations: [{ stationId: 9, stationTitle: 'Pediatria', status: 'PENDING' }] },
  ],
}
const emptyReport = { ...sampleReport, examId: 11, completeStudents: 0, averageFinalScore: null, stations: [] }

function renderDashboard() {
  request.mockImplementation(async path => {
    if (path.endsWith('/dashboard')) return sampleDashboard
    if (path.endsWith('/exams/11/results')) return openResults
    if (path.endsWith('/exams/11/collective-report')) return emptyReport
    if (path.endsWith('/exams/10/results')) return { counts: { expected: 6, finalized: 6, drafts: 0, pending: 0, absent: 0, cancelled: 0 }, students: [] }
    if (path.endsWith('/exams/10/collective-report')) return sampleReport
    throw new Error('Requisição inesperada: ' + path)
  })
  const onOpenExam = vi.fn()
  const onNewExam = vi.fn()
  render(
    <CoordinatorDashboard
      tenant={1}
      examCohorts={[{ id: 10, cohortIds: [1] }, { id: 11, cohortIds: [2] }]}
      cohorts={[{ id: 1, name: 'Turma A' }, { id: 2, name: 'Turma B' }]}
      onOpenExam={onOpenExam}
      onNewExam={onNewExam}
      onSessionEnded={vi.fn()}
    />,
  )
  return { onOpenExam, onNewExam, user: userEvent.setup() }
}

it('prioriza a prova aberta e leva cada pendência à avaliação correspondente', async () => {
  const { onOpenExam, onNewExam, user } = renderDashboard()
  expect(await screen.findByRole('heading', { level: 2, name: 'OSCE Pediatria' })).toBeVisible()
  expect(screen.getByText(/1 prova aberta\. /)).toBeVisible()
  expect(screen.getByText('Turma B · 1 estação')).toBeVisible()
  const missing = within(await screen.findByRole('region', { name: 'Falta para encerrar' }))
  expect(missing.getByText('Resolva estas 2 avaliações antes de fechar a prova.')).toBeVisible()
  expect(missing.getByText('Rascunho não finalizado')).toBeVisible()
  await user.click(missing.getByRole('button', { name: 'Ver rascunho de Bruno Lima' }))
  expect(onOpenExam).toHaveBeenLastCalledWith(11, { filter: 'DRAFT' })
  await user.click(missing.getByRole('button', { name: 'Ver situação de Carla Mendes' }))
  expect(onOpenExam).toHaveBeenLastCalledWith(11, { filter: 'PENDING' })
  await user.click(screen.getByRole('button', { name: 'Acompanhar prova' }))
  expect(onOpenExam).toHaveBeenLastCalledWith(11)
  await user.click(screen.getByRole('button', { name: 'Nova prova' }))
  expect(onNewExam).toHaveBeenCalled()
})

it('troca a prova em destaque e ordena os critérios do menor para o maior aproveitamento', async () => {
  const { user } = renderDashboard()
  await user.click(await screen.findByRole('button', { name: /OSCE Clínica Médica/ }))
  expect(await screen.findByRole('heading', { level: 2, name: 'OSCE Clínica Médica' })).toBeVisible()
  const station = await screen.findByRole('combobox', { name: 'Estação' })
  expect(station).toHaveTextContent('Exame físico')
  station.focus()
  await user.keyboard('{Enter}')
  await user.click(await screen.findByRole('option', { name: 'Anamnese dirigida' }))
  const criteria = within(screen.getByRole('list', { name: 'Aproveitamento por critério' })).getAllByRole('listitem')
  expect(criteria.map(item => item.textContent)).toEqual(['Investigou alergias50%', 'Higienizou as mãos100%'])
  expect(screen.getByText('Média final')).toBeVisible()
  expect(screen.getByText('Ainda é cedo para comparar')).toBeVisible()
})

it('oferece nova tentativa quando o dashboard não carrega', async () => {
  request.mockRejectedValueOnce(new Error('Falha')).mockResolvedValueOnce({ ...sampleDashboard, openExams: 0, exams: [] })
  render(<CoordinatorDashboard tenant={1} examCohorts={[]} cohorts={[]} onOpenExam={vi.fn()} onNewExam={vi.fn()} onSessionEnded={vi.fn()} />)
  await userEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
  expect(await screen.findByText('Crie a primeira prova')).toBeVisible()
})
