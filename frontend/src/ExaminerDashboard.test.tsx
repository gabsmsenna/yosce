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
  const rowButton = screen.getByRole('button', { name: /Ana Souza/ })
  expect(rowButton).toHaveClass('grid')
  const scoreBadge = within(rowButton).getByText('0 / 10')
  expect(scoreBadge).toHaveClass('bg-accent')
  expect(scoreBadge).not.toHaveClass('bg-emerald-50')
  await user.click(rowButton)
  expect(onReview).toHaveBeenCalledWith(result.station, ana.student)
})

it('posiciona o título da estação no topo do cartão e mantém estações indisponíveis abaixo das concluídas', () => {
  const finished = { ...ana, finalizedAt, ownScore: 8 }
  const unavailable = station(1, 'Estação encerrada', 'CLOSED', [belo])
  const completed = station(2, 'Estação concluída', 'OPEN', [finished])
  const active = station(3, 'Estação ativa', 'OPEN', [ana])
  renderDashboard('stations', [unavailable, completed, active])

  expect(screen.queryByText(/com avaliações pendentes/)).not.toBeInTheDocument()
  const articles = screen.getAllByRole('article')
  expect(articles.map(card => within(card).getByRole('heading', { level: 2 }).textContent)).toEqual([
    'Estação ativa',
    'Estação concluída',
    'Estação encerrada',
  ])

  const activeCard = articles[0]
  const heading = within(activeCard).getByRole('heading', { level: 2, name: 'Estação ativa' })
  const version = within(activeCard).getByText('Checklist v1')
  expect(heading.compareDocumentPosition(version) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

  expect(within(articles[2]).getByText(/Prova encerrada — nenhuma avaliação finalizada para consulta/i)).toBeVisible()
})

it('personaliza o estado vazio por filtro e oferece retorno rápido para todas as estações', async () => {
  const open = station(1, 'Triagem', 'OPEN', [ana])
  const { user } = renderDashboard('stations', [open])

  await user.click(screen.getByRole('button', { name: /Concluídas/ }))
  expect(screen.getByText(/Nenhuma estação em "Concluídas" no momento/i)).toBeVisible()
  expect(screen.getByRole('group', { name: 'Filtrar estações' })).toHaveClass('overflow-x-auto', 'flex-nowrap')
  await user.click(screen.getByRole('button', { name: 'Ver todas as estações' }))
  expect(screen.getByRole('heading', { name: 'Triagem' })).toBeVisible()
})

it('permite buscar estudantes e exibe progresso de avaliações em Turmas e alunos', async () => {
  const finishedAna = { ...ana, finalizedAt, ownScore: 9 }
  const { user } = renderDashboard('students', [
    station(1, 'Triagem', 'OPEN', [finishedAna, belo]),
    station(2, 'Orientação', 'OPEN', [ana]),
  ])

  const cohortSection = screen.getByRole('heading', { name: 'Clínica Médica' }).closest('section')!
  expect(within(cohortSection).getByText('1 de 2 avaliações finalizadas')).toBeVisible()

  const search = screen.getByLabelText('Buscar estudante, matrícula ou turma')
  await user.type(search, 'Belo')
  expect(screen.getByText('Belo Dias')).toBeVisible()
  expect(screen.queryByText('Ana Souza')).not.toBeInTheDocument()
})

it('explica quando ainda não há estações e permite atualizar a lista', async () => {
  const { user, onReload } = renderDashboard('stations', [])
  expect(screen.getByRole('heading', { name: 'Você ainda não tem estações para avaliar' })).toBeVisible()
  expect(screen.queryByLabelText('Buscar estação, turma ou prova')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Atualizar lista' }))
  expect(onReload).toHaveBeenCalledOnce()
})

it('oferece nova tentativa quando as avaliações não carregam', async () => {
  const { user, onReload } = renderDashboard('stations', undefined)
  expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível carregar as avaliações')
  await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))
  expect(onReload).toHaveBeenCalledOnce()
})
