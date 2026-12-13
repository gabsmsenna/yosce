import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import type { DashboardStation, DashboardStudent, Station } from './api'
import { ExaminerDashboard, type ExaminerSection } from './ExaminerDashboard'

const ana: DashboardStudent = {
  student: { id: 1, name: 'Ana Souza', registration: 'A-01' },
  finalizedAt: null, ownDraft: false, ownScore: null, cohorts: [{ id: 1, name: 'Clínica Médica' }],
}
const belo: DashboardStudent = {
  student: { id: 2, name: 'Belo Dias', registration: 'B-02' },
  finalizedAt: null, ownDraft: true, ownScore: null, cohorts: [],
}
const finalizedAt = '2026-12-13T13:00:00Z'

function station(id: number, title: string, status: Station['status'], students: DashboardStudent[]): DashboardStation {
  return { station: { id, title, examTitle: 'Prova prática', status, version: 1 }, students, criteriaCount: 2 }
}

function renderDashboard(section: ExaminerSection, entries?: DashboardStation[], connected = true) {
  const callbacks = { onOpen: vi.fn(), onReview: vi.fn(), onReload: vi.fn() }
  const props = { section, entries, connected, busy: false, ...callbacks }
  return { ...props, ...render(<ExaminerDashboard {...props} />), user: userEvent.setup() }
}

it('encontra estações pelo nome da turma e restringe a consulta de prova encerrada a avaliações finalizadas', async () => {
  const finished = { ...ana, finalizedAt, ownScore: 8 }
  const closed = station(1, 'Exame físico', 'CLOSED', [finished, belo])
  const preparing = station(2, 'Entrevista', 'PREPARATION', [])
  const open = station(3, 'Triagem', 'OPEN', [belo])
  const { user, onOpen, onReview } = renderDashboard('stations', [closed, preparing, open])
  const search = screen.getByLabelText('Buscar estação, turma ou prova')
  await user.type(search, 'CLINICA MEDICA')
  const article = screen.getByRole('article')
  expect(within(article).getByRole('heading', { name: 'Exame físico' })).toBeVisible()
  await user.click(within(article).getByRole('button', { name: 'Revisar avaliações' }))
  const dialog = screen.getByRole('dialog', { name: 'Exame físico' })
  expect(within(dialog).queryByRole('button', { name: /Belo Dias|Abrir tela de avaliação/ })).not.toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: /Ana Souza/ }))
  expect(onReview).toHaveBeenCalledWith(closed.station, ana.student)
  expect(onOpen).not.toHaveBeenCalled()

  await user.clear(search)
  await user.click(screen.getByRole('button', { name: /Indisponíveis/ }))
  const preparationCard = screen.getByRole('heading', { name: 'Entrevista' }).closest('article')!
  expect(within(preparationCard).getByText('Em preparação')).toBeVisible()
  expect(within(preparationCard).queryByRole('button')).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Triagem' })).not.toBeInTheDocument()
})

it('deduplica estudantes da mesma turma em estações diferentes e exibe os que não têm turma', () => {
  renderDashboard('students', [
    station(1, 'Triagem', 'OPEN', [ana, belo]),
    station(2, 'Orientação', 'OPEN', [ana]),
  ])
  const assigned = screen.getByRole('heading', { name: 'Clínica Médica' }).closest('section')!
  expect(within(assigned).getByText('2 estações atribuídas · 1 estudante')).toBeVisible()
  expect(within(assigned).getAllByText('Ana Souza')).toHaveLength(1)
  const unassigned = screen.getByRole('heading', { name: 'Estudantes sem turma vinculada' }).closest('section')!
  expect(within(unassigned).getByText('Belo Dias')).toBeVisible()
  expect(within(unassigned).getByText('1 estação atribuída · 1 estudante')).toBeVisible()
})

it('calcula a média apenas com avaliações próprias e finalizadas, incluindo nota zero', async () => {
  const zero = { ...ana, finalizedAt, ownScore: 0 }
  const shared = { ...belo, finalizedAt, ownDraft: false }
  const result = station(1, 'Triagem', 'OPEN', [zero, shared])
  const draft = station(2, 'Orientação', 'OPEN', [belo])
  const { user, onReview } = renderDashboard('reports', [result, draft])
  expect(screen.getAllByText('0 / 10')).toHaveLength(2)
  expect(screen.queryByRole('button', { name: /Belo Dias/ })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /Ana Souza/ }))
  expect(onReview).toHaveBeenCalledWith(result.station, ana.student)
})
