import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Management from './Management'
import { HttpError, signedRequest } from './session'

vi.mock('./session', async importOriginal => ({
  ...await importOriginal<typeof import('./session')>(),
  signedRequest: vi.fn(),
}))

const base = '/institutions/1/management'
const overview = { students: [], examiners: [], drafts: [], versions: [], exams: [], stations: [] }
const emptyDashboard = {
  totalExams: 0,
  preparationExams: 0,
  openExams: 0,
  closedExams: 0,
  publishedExams: 0,
  totalCompleteStudents: 0,
  totalEligibleEntries: 0,
  overallCompletionRatePercent: 0,
  overallAverageScore: null,
  overallDistribution: [
    { label: '0,00 – 2,99', count: 0 },
    { label: '3,00 – 4,99', count: 0 },
    { label: '5,00 – 6,99', count: 0 },
    { label: '7,00 – 8,99', count: 0 },
    { label: '9,00 – 10,00', count: 0 },
  ],
  exams: [],
}
const request = vi.mocked(signedRequest)

beforeEach(() => {
  request.mockReset()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function renderManagement() {
  const sessionEnded = vi.fn()
  render(
    <Management
      tenant={1}
      header={(_, tabs, connection, settings) => (
        <header>
          {tabs}
          {settings && (
            <button
              type="button"
              aria-current={settings.active ? 'page' : undefined}
              onClick={settings.onOpen}
            >
              Configurações
            </button>
          )}
          {connection?.serverUnavailable && (
            <button type="button" onClick={connection.onRetry}>
              Servidor indisponível
            </button>
          )}
        </header>
      )}
      onSessionEnded={sessionEnded}
    />,
  )
  return { sessionEnded, user: userEvent.setup() }
}

it('recarrega a gestão quando a consulta inicial falha', async () => {
  request.mockRejectedValueOnce(new HttpError(503, 'Gestão temporariamente indisponível.'))
    .mockResolvedValueOnce([]).mockResolvedValueOnce(overview).mockResolvedValueOnce([])
    .mockResolvedValueOnce(emptyDashboard)
  const { user, sessionEnded } = renderManagement()

  expect(await screen.findByRole('alert')).toHaveTextContent('Gestão temporariamente indisponível.')
  expect(screen.getByRole('button', { name: 'Servidor indisponível' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Tentar novamente' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  expect(await screen.findByText('Provas configuradas')).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Servidor indisponível' })).not.toBeInTheDocument()
  expect(sessionEnded).not.toHaveBeenCalled()
  expect(request.mock.calls.map(([path]) => path)).toEqual([
    base,
    base + '/cohorts',
    base,
    base + '/cohorts',
    base + '/dashboard',
  ])
})

it('seleciona turmas na criação da prova e mantém a seleção após falha', async () => {
  const title = 'Prova de habilidades práticas'
  const group = { academicTerm: '2026.2', coursePeriod: 6, code: null, clinicalArea: null, subgroup: null, notes: null }
  request.mockResolvedValueOnce(overview).mockResolvedValueOnce([
    { ...group, id: 91, name: 'Turma A', studentIds: [1, 2] },
    { ...group, id: 92, name: 'Turma B', studentIds: [2, 3] },
    { ...group, id: 93, name: 'Turma vazia', studentIds: [] },
  ]).mockResolvedValueOnce(emptyDashboard)
    .mockRejectedValueOnce(new HttpError(422, 'Não foi possível salvar a prova.'))
    .mockResolvedValueOnce({ id: 17, title, status: 'PREPARATION', cohortIds: [91, 92], studentCount: 3 })
  const { user } = renderManagement()
  expect(await screen.findByText('Provas configuradas')).toBeVisible()
  await user.click(screen.getByRole('tab', { name: 'Provas' }))
  const create = screen.getByRole('button', { name: 'Criar prova' })
  const input = screen.getByLabelText('Título da prova')
  await user.type(input, title)
  expect(create).toBeDisabled()
  expect(screen.getByRole('checkbox', { name: /Turma vazia/ })).toBeDisabled()
  const turmaA = screen.getByRole('checkbox', { name: /Turma A/ })
  const turmaB = screen.getByRole('checkbox', { name: /Turma B/ })
  await user.click(turmaA)
  await user.click(turmaB)
  expect(screen.getByText(/2 turmas selecionadas · 3 estudantes únicos/)).toBeVisible()

  await user.click(create)
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar a prova.')
  expect(input).toHaveValue(title)
  expect(turmaA).toBeChecked()
  expect(turmaB).toBeChecked()
  expect(screen.queryByRole('button', { name: 'Ver prova' })).not.toBeInTheDocument()

  await user.click(create)
  expect(await screen.findByRole('button', { name: 'Voltar para provas' })).toBeVisible()
  expect(screen.getByText(title)).toBeVisible()
  expect(screen.getByText('Turma A, Turma B')).toBeVisible()
  expect(screen.queryByLabelText('Título da prova')).not.toBeInTheDocument()
  expect(request).toHaveBeenLastCalledWith(base + '/exams', 'POST', { title, cohortIds: [91, 92] })
  expect(screen.queryByRole('button', { name: 'Abrir prova' })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Voltar para provas' }))
  const exam = await screen.findByRole('listitem')
  expect(within(exam).getByText(title)).toBeVisible()
  expect(screen.getByLabelText('Título da prova')).toHaveValue('')
  expect(screen.getByRole('checkbox', { name: /Turma A/ })).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: /Turma B/ })).not.toBeChecked()
})

it('abre Ver prova em subvisão dedicada no topo da tela e permite voltar à lista', async () => {
  const exam = { id: 17, title: 'Prova prática', status: 'PREPARATION', cohortIds: [91], studentCount: 1 }
  request.mockResolvedValueOnce({ ...overview, exams: [exam] }).mockResolvedValueOnce([])
    .mockResolvedValueOnce(emptyDashboard)
  const { user } = renderManagement()
  expect(await screen.findByText('Provas configuradas')).toBeVisible()
  await user.click(screen.getByRole('tab', { name: 'Provas' }))

  expect(screen.getByLabelText('Título da prova')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Ver prova' }))

  expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
  expect(screen.getByRole('button', { name: 'Voltar para provas' })).toBeVisible()
  expect(screen.queryByLabelText('Título da prova')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Ver prova' })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Voltar para provas' }))
  expect(screen.getByLabelText('Título da prova')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Ver prova' })).toBeVisible()
})

it('adiciona uma estação com checklist e avaliador usando as turmas da prova', async () => {
  const exam = { id: 17, title: 'Prova prática', status: 'PREPARATION', cohortIds: [91], studentCount: 1 }
  request.mockResolvedValueOnce({
    ...overview, exams: [exam], versions: [{ id: 8, title: 'Acolhimento', version: 1 }],
    examiners: [{ id: 4, name: 'Avaliador de teste' }],
  }).mockResolvedValueOnce([cohort]).mockResolvedValueOnce(emptyDashboard).mockResolvedValueOnce({
    id: 31, examId: 17, title: 'Triagem', checklistId: 8, weight: 1, examinerCount: 1, studentCount: 1,
  })
  const { user } = renderManagement()
  expect(await screen.findByText('Provas configuradas')).toBeVisible()
  await user.click(screen.getByRole('tab', { name: 'Provas' }))
  await user.click(screen.getByRole('button', { name: 'Ver prova' }))
  const add = screen.getByRole('button', { name: 'Adicionar estação' })
  expect(add).toBeDisabled()

  await user.type(screen.getByLabelText('Nome da estação'), 'Triagem')
  const checklist = screen.getByRole('combobox', { name: 'Checklist publicado' })
  await chooseOption(user, checklist, 'Acolhimento · versão 1')
  expect(add).toBeDisabled()
  await user.click(screen.getByRole('checkbox', { name: 'Avaliador de teste' }))
  expect(add).toBeEnabled()
  await user.click(add)

  expect(await screen.findByText('Triagem')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Abrir prova' })).toBeEnabled()
  expect(request).toHaveBeenLastCalledWith(base + '/exams/17/stations', 'POST', {
    title: 'Triagem', checklistId: 8, weight: 1, examinerIds: [4],
  })
})

const cohort = {
  id: 91, name: 'Turma Clínica A', academicTerm: '2026.2', coursePeriod: 6,
  code: 'CL-A', clinicalArea: 'Clínica Médica', subgroup: 'G1', notes: 'Revisão de vínculos', studentIds: [1],
}
const ana = { id: 1, name: 'Ana Souza', registration: 'M-01', code: 'OSCE-ANA' }
const belo = { id: 2, name: 'Belo Lima', registration: 'M-02', code: 'OSCE-BELO' }
const carla = { id: 3, name: 'Carla Dias', registration: 'M-03', code: 'OSCE-CARLA' }

async function showCohorts(user: ReturnType<typeof userEvent.setup>) {
  expect(await screen.findByText('Provas configuradas')).toBeVisible()
  await user.click(screen.getByRole('tab', { name: 'Turmas' }))
}

async function chooseOption(user: ReturnType<typeof userEvent.setup>, control: HTMLElement, name: string) {
  control.focus()
  await user.keyboard('{Enter}')
  await user.click(await screen.findByRole('option', { name }))
}

it('cria uma turma com os dados acadêmicos e mantém os vínculos ao editar os metadados', async () => {
  const newCohort = { ...cohort, id: 92, name: 'Turma de internato', coursePeriod: 10, code: null, clinicalArea: null,
    subgroup: null, notes: null, studentIds: [],
  }
  request.mockResolvedValueOnce({ ...overview, students: [ana] }).mockResolvedValueOnce([cohort])
    .mockResolvedValueOnce(emptyDashboard)
    .mockResolvedValueOnce(newCohort).mockResolvedValueOnce({ ...cohort, name: 'Clínica revisada', code: null })
  const { user } = renderManagement()
  await showCohorts(user)
  await user.click(screen.getByRole('button', { name: 'Nova turma' }))
  let dialog = screen.getByRole('dialog', { name: 'Nova turma' })
  const create = within(dialog).getByRole('button', { name: 'Criar turma' })
  expect(create).toBeDisabled()
  await user.type(within(dialog).getByLabelText(/Nome da turma/), 'Turma de internato')
  expect(within(dialog).getByLabelText(/Semestre letivo/)).toHaveValue('2026.2')
  await chooseOption(user, within(dialog).getByRole('combobox', { name: /Período do curso/ }), '10º período · Internato')
  await user.click(create)
  expect(await screen.findByText('Nenhum estudante vinculado a esta turma.')).toBeVisible()
  expect(request).toHaveBeenLastCalledWith(base + '/cohorts', 'POST', {
    name: newCohort.name, academicTerm: '2026.2', coursePeriod: 10, code: null,
    clinicalArea: null, subgroup: null, notes: null, studentIds: [],
  })

  await user.click(screen.getByRole('button', { name: 'Voltar para turmas' }))
  await user.click(screen.getByRole('button', { name: 'Editar turma Turma Clínica A' }))
  dialog = screen.getByRole('dialog', { name: 'Editar turma' })
  const nameInput = within(dialog).getByLabelText(/Nome da turma/)
  expect(nameInput).toHaveValue(cohort.name)
  await user.clear(nameInput)
  await user.type(nameInput, 'Clínica revisada')
  await user.clear(within(dialog).getByLabelText('Código / Sigla'))
  await user.click(within(dialog).getByRole('button', { name: 'Salvar alterações' }))
  expect(await screen.findByText('Ana Souza')).toBeVisible()
  expect(screen.getByText('Clínica revisada')).toBeVisible()
  expect(request).toHaveBeenLastCalledWith(base + '/cohorts/91', 'PUT', {
    name: 'Clínica revisada', academicTerm: cohort.academicTerm, coursePeriod: cohort.coursePeriod,
    code: null, clinicalArea: cohort.clinicalArea, subgroup: cohort.subgroup, notes: cohort.notes, studentIds: [ana.id],
  })
})

it('combina filtros de turma e limpa a busca sem perder os registros', async () => {
  request.mockResolvedValueOnce(overview).mockResolvedValueOnce([
    cohort,
    { ...cohort, id: 92, name: 'Turma Básica', code: null, coursePeriod: 2, studentIds: [] },
    { ...cohort, id: 93, name: 'Estágio Supervisionado', code: 'INT', academicTerm: '2027.1', coursePeriod: 10 },
  ]).mockResolvedValueOnce(emptyDashboard)
  const { user } = renderManagement()
  await showCohorts(user)
  const search = screen.getByLabelText('Buscar turmas')
  await user.type(search, 'clinica a')
  expect(screen.getByRole('button', { name: 'Editar turma Turma Clínica A' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Editar turma Turma Básica' })).not.toBeInTheDocument()
  await user.clear(search)

  await chooseOption(user, screen.getByRole('combobox', { name: 'Filtrar por semestre letivo' }), '2026.2')
  await chooseOption(user, screen.getByRole('combobox', { name: 'Filtrar por ciclo de formação' }), 'Ciclo Clínico (5º–8º)')
  await chooseOption(user, screen.getByRole('combobox', { name: 'Filtrar por ocupação' }), 'Sem estudantes')
  expect(screen.getByText('Nenhuma turma encontrada para os filtros aplicados.')).toBeVisible()
  await chooseOption(user, screen.getByRole('combobox', { name: 'Filtrar por ocupação' }), 'Com estudantes')
  expect(screen.getByRole('button', { name: 'Editar turma Turma Clínica A' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Editar turma Estágio Supervisionado' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Limpar filtros' }))
  expect(screen.getByRole('button', { name: 'Editar turma Estágio Supervisionado' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Editar turma Turma Básica' })).toBeVisible()
  expect(request).toHaveBeenCalledTimes(3)
})

it('envia apenas estudantes selecionados e exige confirmação para remover um vínculo', async () => {
  request.mockResolvedValueOnce({ ...overview, students: [ana, belo, carla] }).mockResolvedValueOnce([cohort])
    .mockResolvedValueOnce(emptyDashboard)
    .mockResolvedValueOnce({ ...cohort, studentIds: [1, 3] })
    .mockResolvedValueOnce({ ...cohort, studentIds: [3] })
  const { user } = renderManagement()
  await showCohorts(user)
  await user.click(screen.getByRole('button', { name: 'Alunos' }))
  expect(screen.getByRole('button', { name: 'Adicionar à turma' })).toBeDisabled()
  await user.click(screen.getByText('Selecionar estudantes por nome ou matrícula...'))
  expect(screen.queryByRole('option', { name: /Ana Souza/ })).not.toBeInTheDocument()
  await user.click(screen.getByRole('option', { name: /Belo Lima/ }))
  await user.click(screen.getByRole('option', { name: /Carla Dias/ }))
  expect(screen.getByRole('button', { name: 'Adicionar (2)' })).toBeEnabled()
  await user.click(screen.getByRole('option', { name: /Belo Lima/ }))
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('button', { name: 'Adicionar à turma' }))
  expect(await screen.findByText('Carla Dias', { exact: true })).toBeVisible()
  expect(screen.queryByText('Belo Lima', { exact: true })).not.toBeInTheDocument()
  expect(request).toHaveBeenLastCalledWith(base + '/cohorts/91/students', 'POST', { studentIds: [carla.id] })

  const anaRow = screen.getByText(ana.name).closest('li')!
  await user.click(within(anaRow).getByRole('button', { name: 'Remover da turma' }))
  let dialog = screen.getByRole('dialog', { name: 'Remover estudante da turma' })
  await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
  expect(anaRow).toBeVisible()
  expect(request).toHaveBeenCalledTimes(4)

  await user.click(within(anaRow).getByRole('button', { name: 'Remover da turma' }))
  dialog = screen.getByRole('dialog', { name: 'Remover estudante da turma' })
  await user.click(within(dialog).getByRole('button', { name: 'Remover da turma' }))
  expect(screen.queryByText(ana.name)).not.toBeInTheDocument()
  expect(screen.getByText(carla.name)).toBeVisible()
  expect(request).toHaveBeenLastCalledWith(base + '/cohorts/91/students/1', 'DELETE', undefined)
})

it('mantém a turma vinculada quando a exclusão é recusada e remove uma turma livre', async () => {
  const free = { ...cohort, id: 92, name: 'Turma sem estação', studentIds: [] }
  request.mockResolvedValueOnce(overview).mockResolvedValueOnce([cohort, free])
    .mockResolvedValueOnce(emptyDashboard)
    .mockRejectedValueOnce(new HttpError(409, 'Esta turma já está vinculada a uma estação e não pode ser removida.'))
    .mockResolvedValueOnce(undefined)
  const { user } = renderManagement()
  await showCohorts(user)
  const remove = async (name: string, confirm: boolean) => {
    await user.click(screen.getByRole('button', { name: 'Excluir turma ' + name }))
    await user.click(within(screen.getByRole('dialog', { name: 'Excluir turma' }))
      .getByRole('button', { name: confirm ? 'Excluir turma' : 'Cancelar' }))
  }
  await remove(cohort.name, false)
  expect(request).toHaveBeenCalledTimes(3)
  await remove(cohort.name, true)
  const dialog = screen.getByRole('dialog', { name: 'Excluir turma' })
  expect(dialog).toBeVisible()
  await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('já está vinculada a uma estação')
  expect(screen.getByRole('button', { name: 'Excluir turma ' + cohort.name })).toBeVisible()
  await remove(free.name, true)
  expect(screen.queryByRole('button', { name: 'Excluir turma ' + free.name })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Excluir turma ' + cohort.name })).toBeVisible()
  expect(request).toHaveBeenLastCalledWith(base + '/cohorts/92', 'DELETE', undefined)
})

it('exibe H1 contextual por seção, mantém 5 abas principais e acessa Política via Configurações', async () => {
  request
    .mockResolvedValueOnce(overview)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce(emptyDashboard)
    .mockResolvedValueOnce({ showCriteria: true, showWeights: false, showObservations: true, updatedBy: null, updatedAt: null })
  const { user } = renderManagement()

  expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
    'Dashboard',
    'Estudantes',
    'Turmas',
    'Checklists',
    'Provas',
  ])

  await user.click(screen.getByRole('tab', { name: 'Estudantes' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Estudantes' })).toBeVisible()

  await user.click(screen.getByRole('tab', { name: 'Turmas' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Turmas' })).toBeVisible()

  await user.click(screen.getByRole('tab', { name: 'Checklists' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Checklists' })).toBeVisible()

  await user.click(screen.getByRole('tab', { name: 'Provas' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Provas' })).toBeVisible()

  await user.click(screen.getByRole('button', { name: 'Configurações' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Política de relatórios' })).toBeVisible()
  expect(screen.getByRole('checkbox', { name: /Exibir critérios detalhados/i })).toBeChecked()
})

it('diferencia visualmente os estados das provas e exibe resumo de estações e turmas na lista', async () => {
  request
    .mockResolvedValueOnce({
      ...overview,
      exams: [
        { id: 1, title: 'Prova preparação', status: 'PREPARATION', cohortIds: [], studentCount: 0 },
        { id: 2, title: 'Prova aberta', status: 'OPEN', cohortIds: [91, 92], studentCount: 5 },
        { id: 3, title: 'Prova encerrada', status: 'CLOSED', cohortIds: [91], studentCount: 3 },
        { id: 4, title: 'Prova publicada', status: 'PUBLISHED', cohortIds: [91], studentCount: 3 },
      ],
      stations: [
        { id: 11, examId: 2, title: 'Estação 1', checklistId: 8, weight: 1, examinerCount: 1, studentCount: 5 },
        { id: 12, examId: 2, title: 'Estação 2', checklistId: 8, weight: 1, examinerCount: 1, studentCount: 5 },
      ],
    })
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce(emptyDashboard)

  const { user } = renderManagement()
  expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  await user.click(screen.getByRole('tab', { name: 'Provas' }))

  const prepRow = screen.getByText('Prova preparação').closest('li')!
  const openRow = screen.getByText('Prova aberta').closest('li')!
  const closedRow = screen.getByText('Prova encerrada').closest('li')!
  const publishedRow = screen.getByText('Prova publicada').closest('li')!

  expect(within(prepRow).getByText('Em preparação')).toHaveClass('bg-secondary')
  expect(within(openRow).getByText('Aberta')).toHaveClass('bg-amber-50')
  expect(within(closedRow).getByText('Encerrada')).toHaveClass('bg-zinc-100')
  expect(within(publishedRow).getByText('Publicada')).toHaveClass('bg-emerald-50')

  expect(within(openRow).getByText('2 estações · 2 turmas')).toBeVisible()
  expect(within(prepRow).getByText('Nenhuma estação configurada')).toBeVisible()
})
