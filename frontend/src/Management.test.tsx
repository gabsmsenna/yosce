import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import Management from './Management'
import { HttpError, signedRequest } from './session'
import { Toaster } from '@/components/ui/sonner'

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
  toast.dismiss()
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
    <>
      <Management
        tenant={1}
        header={(_, menu, connection, settings) => (
          <header>
            <nav aria-label={menu.label}>
              {menu.items.map(item => (
                <button key={item.id} type="button" aria-current={menu.active === item.id ? 'page' : undefined} onClick={() => menu.onSelect(item.id)}>
                  {item.label}
                </button>
              ))}
            </nav>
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
      />
      <Toaster customAriaLabel="Notificações" />
    </>,
  )
  return { sessionEnded, user: userEvent.setup() }
}

function menuItem(name: string) {
  return within(screen.getByRole('navigation', { name: 'Preparação da prova' })).getByRole('button', { name })
}

it('recarrega a gestão quando a consulta inicial falha', async () => {
  request.mockRejectedValueOnce(new HttpError(503, 'Gestão temporariamente indisponível.'))
    .mockResolvedValueOnce([]).mockResolvedValueOnce(overview).mockResolvedValueOnce([])
    .mockResolvedValueOnce(emptyDashboard)
  const { user, sessionEnded } = renderManagement()

  expect(screen.getByRole('status', { name: 'Carregando dados da instituição' })).toBeVisible()
  expect(await screen.findByRole('alert')).toHaveTextContent('Gestão temporariamente indisponível.')
  expect(screen.getByRole('button', { name: 'Servidor indisponível' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  expect(await screen.findByText('Crie a primeira prova')).toBeVisible()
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

const emptyAssessments = { expected: 0, finalized: 0, absent: 0, cancelled: 0 }

it.each([
  { publish: false, title: 'Rascunho salvo com sucesso.', description: /Quando concluir a edição/ },
  { publish: true, title: 'Checklist publicado.', description: /A versão imutável/ },
])('exibe uma única confirmação de checklist ao mostrar "$title"', async ({ publish, title, description }) => {
  const draft = {
    id: 10,
    title: 'Checklist de teste',
    publishedVersionId: null,
    criteria: [{ label: 'Realiza o procedimento', options: [{ label: 'Sim', points: 1 }, { label: 'Não', points: 0 }] }],
  }
  request.mockResolvedValueOnce({ ...overview, drafts: [draft] })
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce(emptyDashboard)
    .mockResolvedValueOnce(publish ? { ...draft, publishedVersionId: 101 } : draft)
  const { user } = renderManagement()

  expect(await screen.findByText('Crie a primeira prova')).toBeVisible()
  await user.click(menuItem('Checklists'))
  await user.click(screen.getByRole('button', { name: 'Editar rascunho' }))
  expect(screen.getByLabelText('Notificações')).toBeEmptyDOMElement()
  if (publish) {
    await user.click(screen.getByRole('button', { name: 'Publicar checklist' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirmar publicação' }))
  } else {
    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }))
  }

  expect(await screen.findByText(description)).toBeInTheDocument()
  expect(screen.getAllByText(title)).toHaveLength(1)
  expect(screen.queryAllByText('Rascunho salvo.')).toHaveLength(0)
})

it('exibe o erro 422 do checklist uma única vez, dentro do editor, e preserva o formulário', async () => {
  const detail = 'O critério 1 tem mais de uma opção com 1 ponto.'
  const draft = {
    id: 10,
    title: 'Checklist de teste',
    publishedVersionId: null,
    criteria: [{ label: 'Realiza o procedimento', options: [{ label: 'Sim', points: 1 }, { label: 'Não', points: 0 }] }],
  }
  request.mockResolvedValueOnce({ ...overview, drafts: [draft] })
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce(emptyDashboard)
    .mockRejectedValueOnce(new HttpError(422, detail))
  const { user } = renderManagement()

  expect(await screen.findByText('Crie a primeira prova')).toBeVisible()
  await user.click(menuItem('Checklists'))
  await user.click(screen.getByRole('button', { name: 'Editar rascunho' }))
  const title = screen.getByLabelText('Título do checklist')
  await user.type(title, ' revisado')
  await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }))

  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(detail)
  expect(title.closest('form')).toContainElement(alert)
  expect(title).toHaveValue('Checklist de teste revisado')
})

it('seleciona turmas no dialogo Nova prova e mantém a seleção após falha', async () => {
  const title = 'Prova de habilidades práticas'
  const group = { academicTerm: '2026.2', coursePeriod: 6, code: null, clinicalArea: null, subgroup: null, notes: null }
  const cohortList = [
    { ...group, id: 91, name: 'Turma A', studentIds: [1, 2] },
    { ...group, id: 92, name: 'Turma B', studentIds: [2, 3] },
    { ...group, id: 93, name: 'Turma vazia', studentIds: [] },
  ]
  const createdExam = {
    id: 17,
    title,
    status: 'PREPARATION' as const,
    cohortIds: [91, 92],
    studentCount: 3,
    stationCount: 0,
    assessments: emptyAssessments,
    latestPublication: null,
  }
  request
    .mockResolvedValueOnce(overview)
    .mockResolvedValueOnce(cohortList)
    .mockResolvedValueOnce(emptyDashboard)
    .mockResolvedValueOnce(overview)
    .mockResolvedValueOnce(cohortList)
    .mockRejectedValueOnce(new HttpError(422, 'Não foi possível salvar a prova.'))
    .mockResolvedValueOnce(createdExam)
    .mockResolvedValueOnce({ ...overview, exams: [createdExam] })
    .mockResolvedValueOnce(cohortList)
  const { user } = renderManagement()
  expect(await screen.findByText('Crie a primeira prova')).toBeVisible()
  await user.click(menuItem('Provas'))
  expect(screen.queryByLabelText('Título da prova')).not.toBeInTheDocument()

  await user.click(screen.getAllByRole('button', { name: /Nova prova/i })[0])
  const dialog = screen.getByRole('dialog', { name: 'Nova prova' })
  const create = within(dialog).getByRole('button', { name: 'Criar e configurar estações' })
  const input = within(dialog).getByLabelText('Título da prova')
  await user.type(input, title)
  expect(create).toBeDisabled()
  expect(within(dialog).getByRole('checkbox', { name: /Turma vazia/ })).toBeDisabled()
  const turmaA = within(dialog).getByRole('checkbox', { name: /Turma A/ })
  const turmaB = within(dialog).getByRole('checkbox', { name: /Turma B/ })
  await user.click(turmaA)
  await user.click(turmaB)
  expect(within(dialog).getByText(/2 turmas selecionadas · 3 estudantes únicos/)).toBeVisible()

  await user.click(create)
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar a prova.')
  expect(input).toHaveValue(title)
  expect(turmaA).toBeChecked()
  expect(turmaB).toBeChecked()

  await user.click(create)
  expect(await screen.findByRole('button', { name: 'Voltar para provas' })).toBeVisible()
  expect(screen.getByText(title)).toBeVisible()
  expect(screen.getByText('Em preparação', { exact: true })).toBeVisible()
  expect(screen.getByText('Turma A, Turma B · 3 estudantes · 0 estações')).toBeVisible()
  expect(screen.queryByRole('dialog', { name: 'Nova prova' })).not.toBeInTheDocument()
  expect(request).toHaveBeenCalledWith(base + '/exams', 'POST', { title, cohortIds: [91, 92] })
  expect(screen.queryByRole('button', { name: 'Abrir prova' })).not.toBeInTheDocument()
  expect(await within(screen.getByLabelText('Notificações')).findByText('Prova criada em preparação.')).toBeInTheDocument()
  expect(screen.getAllByText('Prova criada em preparação.')).toHaveLength(1)

  await user.click(screen.getByRole('button', { name: 'Voltar para provas' }))
  const examRow = await screen.findByRole('button', {
    name: `${title} — Em preparação — Adicionar estação`,
  })
  expect(examRow).toBeVisible()
})

it('abre detalhe da prova ao clicar na linha inteira e executa refresh silencioso ao voltar', async () => {
  const exam = {
    id: 17,
    title: 'Prova prática',
    status: 'PREPARATION' as const,
    cohortIds: [91],
    studentCount: 1,
    stationCount: 0,
    assessments: emptyAssessments,
    latestPublication: null,
  }
  const initialOverview = { ...overview, exams: [exam] }
  request
    .mockResolvedValueOnce(initialOverview)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce(emptyDashboard)
    .mockResolvedValueOnce(initialOverview)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce(initialOverview)
    .mockResolvedValueOnce([])
  const { user } = renderManagement()
  expect(await screen.findByText('Crie a primeira prova')).toBeVisible()
  await user.click(menuItem('Provas'))

  const rowButton = screen.getByRole('button', {
    name: 'Prova prática — Em preparação — Adicionar estação',
  })
  await user.click(rowButton)

  expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
  expect(screen.getByRole('button', { name: 'Voltar para provas' })).toBeVisible()
  expect(screen.queryByRole('button', { name: /Prova prática — Em preparação/ })).not.toBeInTheDocument()

  const callsBeforeBack = request.mock.calls.length
  await user.click(screen.getByRole('button', { name: 'Voltar para provas' }))
  expect(
    await screen.findByRole('button', { name: 'Prova prática — Em preparação — Adicionar estação' }),
  ).toBeVisible()
  expect(request.mock.calls.slice(callsBeforeBack).map(([path]) => path)).toEqual([
    base,
    base + '/cohorts',
  ])
})

it('preserva o filtro e a busca na lista de provas ao abrir um detalhe e voltar', async () => {
  const prepExam = {
    id: 17,
    title: 'OSCE Clínica Médica',
    status: 'PREPARATION' as const,
    cohortIds: [91],
    studentCount: 2,
    stationCount: 1,
    assessments: emptyAssessments,
    latestPublication: null,
  }
  const openExam = {
    id: 18,
    title: 'OSCE Pediatria',
    status: 'OPEN' as const,
    cohortIds: [91],
    studentCount: 2,
    stationCount: 1,
    assessments: { expected: 2, finalized: 1, absent: 0, cancelled: 0 },
    latestPublication: null,
  }
  const initialOverview = { ...overview, exams: [prepExam, openExam] }
  request
    .mockResolvedValueOnce(initialOverview)
    .mockResolvedValueOnce([cohort])
    .mockResolvedValueOnce(emptyDashboard)
    .mockResolvedValueOnce(initialOverview)
    .mockResolvedValueOnce([cohort])
    .mockResolvedValueOnce(initialOverview)
    .mockResolvedValueOnce([cohort])

  const { user } = renderManagement()
  expect(await screen.findByText('Crie a primeira prova')).toBeVisible()
  await user.click(menuItem('Provas'))

  const prepFilter = screen.getByRole('button', { name: /Em preparação\s*1/i })
  await user.click(prepFilter)
  const search = screen.getByLabelText('Buscar prova ou turma')
  await user.type(search, 'Clínica')

  expect(screen.getByRole('button', { name: 'OSCE Clínica Médica — Em preparação — Abrir prova' })).toBeVisible()
  expect(screen.queryByRole('button', { name: /OSCE Pediatria/ })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'OSCE Clínica Médica — Em preparação — Abrir prova' }))
  expect(screen.getByRole('button', { name: 'Voltar para provas' })).toBeVisible()

  await user.click(screen.getByRole('button', { name: 'Voltar para provas' }))
  expect(await screen.findByRole('button', { name: /Em preparação\s*1/i })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByLabelText('Buscar prova ou turma')).toHaveValue('Clínica')
  expect(screen.getByRole('button', { name: 'OSCE Clínica Médica — Em preparação — Abrir prova' })).toBeVisible()
  expect(screen.queryByRole('button', { name: /OSCE Pediatria/ })).not.toBeInTheDocument()
})

it('adiciona uma estação com checklist e avaliador usando as turmas da prova', async () => {
  const station = {
    id: 31, examId: 17, title: 'Triagem', checklistId: 8, weight: 1, examinerCount: 1, studentCount: 1,
  }
  const exam = {
    id: 17,
    title: 'Prova prática',
    status: 'PREPARATION' as const,
    cohortIds: [91],
    studentCount: 1,
    stationCount: 1,
    assessments: emptyAssessments,
    latestPublication: null,
  }
  const initialOverview = {
    ...overview,
    exams: [exam],
    versions: [{ id: 8, title: 'Acolhimento', version: 1 }],
    examiners: [{ id: 4, name: 'Avaliador de teste' }],
    stations: [{ ...station, id: 30, title: 'Anamnese' }],
  }
  request
    .mockResolvedValueOnce(initialOverview)
    .mockResolvedValueOnce([cohort])
    .mockResolvedValueOnce(emptyDashboard)
    .mockResolvedValueOnce(initialOverview)
    .mockResolvedValueOnce([cohort])
    .mockResolvedValueOnce(station)
    .mockResolvedValueOnce({
      ...station,
      checklist: {
        id: 8, title: 'Acolhimento', version: 1,
        criteria: [{ label: 'Confirma a identificação', options: [{ label: 'Realizou', points: 2.5 }] }],
      },
      examiners: initialOverview.examiners,
    })
    .mockRejectedValueOnce(new HttpError(404, 'Estação indisponível.'))
    .mockResolvedValueOnce({
      ...station, id: 30, title: 'Anamnese',
      checklist: {
        id: 7, title: 'Entrevista', version: 2,
        criteria: [{ label: 'Investiga a queixa', options: [{ label: 'Completo', points: 3 }] }],
      },
      examiners: initialOverview.examiners,
    })
  const { user } = renderManagement()
  expect(await screen.findByText('Crie a primeira prova')).toBeVisible()
  await user.click(menuItem('Provas'))
  await user.click(screen.getByRole('button', { name: 'Prova prática — Em preparação — Abrir prova' }))
  const add = screen.getByRole('button', { name: 'Adicionar estação' })
  expect(add).toBeDisabled()

  await user.type(screen.getByLabelText('Nome da estação'), 'Triagem')
  const checklist = screen.getByRole('combobox', { name: 'Checklist publicado' })
  await chooseOption(user, checklist, 'Acolhimento · versão 1')
  expect(screen.getByLabelText('Notificações')).toBeEmptyDOMElement()
  expect(add).toBeDisabled()
  await user.click(screen.getByRole('checkbox', { name: 'Avaliador de teste' }))
  expect(add).toBeEnabled()
  await user.click(add)

  expect(await screen.findByText('Triagem')).toBeVisible()
  expect(await within(screen.getByLabelText('Notificações')).findByText('Estação adicionada.')).toBeInTheDocument()
  expect(screen.getAllByText('Estação adicionada.')).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'Abrir prova' })).toBeEnabled()
  expect(request).toHaveBeenLastCalledWith(base + '/exams/17/stations', 'POST', {
    title: 'Triagem', checklistId: 8, weight: 1, examinerIds: [4],
  })

  await user.type(screen.getByLabelText('Nome da estação'), 'Próxima estação')
  const detailsButton = screen.getByRole('button', { name: 'Ver detalhes de Triagem' })
  await user.click(detailsButton)
  const dialog = within(screen.getByRole('dialog', { name: 'Triagem' }))
  expect(await dialog.findByText('Acolhimento · versão 1')).toBeVisible()
  expect(dialog.getByText('Confirma a identificação')).toBeVisible()
  expect(dialog.getByText('2,5 pontos')).toBeVisible()
  expect(dialog.getByText('Avaliador de teste')).toBeVisible()
  expect(dialog.getByText('1 estudante')).toBeVisible()
  expect(request).toHaveBeenLastCalledWith(base + '/exams/17/stations/31')
  await user.keyboard('{Escape}')
  expect(detailsButton).toHaveFocus()
  expect(screen.getByLabelText('Nome da estação')).toHaveValue('Próxima estação')

  await user.click(screen.getByRole('button', { name: 'Ver detalhes de Anamnese' }))
  const anotherDialog = within(screen.getByRole('dialog', { name: 'Anamnese' }))
  expect(await anotherDialog.findByRole('alert')).toHaveTextContent('Estação indisponível.')
  expect(anotherDialog.queryByText('Confirma a identificação')).not.toBeInTheDocument()
  await user.click(anotherDialog.getByRole('button', { name: 'Tentar novamente' }))
  expect(await anotherDialog.findByText('Entrevista · versão 2')).toBeVisible()
  expect(anotherDialog.getByText('Investiga a queixa')).toBeVisible()
  expect(request).toHaveBeenLastCalledWith(base + '/exams/17/stations/30')
})

const cohort = {
  id: 91, name: 'Turma Clínica A', academicTerm: '2026.2', coursePeriod: 6,
  code: 'CL-A', clinicalArea: 'Clínica Médica', subgroup: 'G1', notes: 'Revisão de vínculos', studentIds: [1],
}
const ana = { id: 1, name: 'Ana Souza', registration: 'M-01', code: 'OSCE-ANA' }
const belo = { id: 2, name: 'Belo Lima', registration: 'M-02', code: 'OSCE-BELO' }
const carla = { id: 3, name: 'Carla Dias', registration: 'M-03', code: 'OSCE-CARLA' }

async function showCohorts(user: ReturnType<typeof userEvent.setup>) {
  expect(await screen.findByText('Crie a primeira prova')).toBeVisible()
  await user.click(menuItem('Turmas'))
  expect(request).toHaveBeenLastCalledWith(base + '/students/latest-exams')
}

async function chooseOption(user: ReturnType<typeof userEvent.setup>, control: HTMLElement, name: string) {
  control.focus()
  await user.keyboard('{Enter}')
  await user.click(await screen.findByRole('option', { name }))
}

async function openAction(user: ReturnType<typeof userEvent.setup>, cohortName: string, action: string) {
  await user.click(screen.getByRole('button', { name: `Ações da turma ${cohortName}` }))
  await user.click(screen.getByRole('button', { name: action }))
}

it('cria uma turma com os dados acadêmicos e mantém os vínculos ao editar os metadados', async () => {
  const newCohort = { ...cohort, id: 92, name: 'Turma de internato', coursePeriod: 10, code: null, clinicalArea: null,
    subgroup: null, notes: null, studentIds: [],
  }
  request.mockResolvedValueOnce({ ...overview, students: [ana] }).mockResolvedValueOnce([cohort])
    .mockResolvedValueOnce(emptyDashboard).mockResolvedValueOnce([])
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
  expect(await screen.findByText('Turma de internato está vazia')).toBeVisible()
  const successMessage = 'Turma "Turma de internato" criada com sucesso.'
  expect(await within(screen.getByLabelText('Notificações')).findByText(successMessage)).toBeInTheDocument()
  expect(screen.getAllByText(successMessage)).toHaveLength(1)
  expect(request).toHaveBeenLastCalledWith(base + '/cohorts', 'POST', {
    name: newCohort.name, academicTerm: '2026.2', coursePeriod: 10, code: null,
    clinicalArea: null, subgroup: null, notes: null, studentIds: [],
  })

  await user.click(screen.getByRole('button', { name: 'Voltar para turmas' }))
  await openAction(user, cohort.name, 'Editar turma')
  dialog = screen.getByRole('dialog', { name: 'Editar turma' })
  const nameInput = within(dialog).getByLabelText(/Nome da turma/)
  expect(nameInput).toHaveValue(cohort.name)
  await user.clear(nameInput)
  await user.type(nameInput, 'Clínica revisada')
  await user.clear(within(dialog).getByLabelText('Código / Sigla'))
  await user.click(within(dialog).getByRole('button', { name: 'Salvar alterações' }))
  expect(await screen.findByText('Ana Souza')).toBeVisible()
  expect(screen.getByRole('heading', { level: 1, name: 'Clínica revisada' })).toBeVisible()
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
  ]).mockResolvedValueOnce(emptyDashboard).mockResolvedValueOnce([])
  const { user } = renderManagement()
  await showCohorts(user)
  const search = screen.getByLabelText('Buscar por nome, código ou área')
  await user.type(search, 'clinica a')
  expect(screen.getByRole('button', { name: 'Turma Clínica A' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Turma Básica' })).not.toBeInTheDocument()
  await user.clear(search)

  await chooseOption(user, screen.getByRole('combobox', { name: 'Filtrar por semestre letivo' }), '2026.2')
  await chooseOption(user, screen.getByRole('combobox', { name: 'Filtrar por ciclo de formação' }), 'Ciclo Clínico (5º–8º)')
  await chooseOption(user, screen.getByRole('combobox', { name: 'Filtrar por ocupação' }), 'Sem estudantes')
  expect(screen.getByText('Nenhuma turma nestes filtros')).toBeVisible()
  await chooseOption(user, screen.getByRole('combobox', { name: 'Filtrar por ocupação' }), 'Com estudantes')
  expect(screen.getByRole('button', { name: 'Turma Clínica A' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Estágio Supervisionado' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Limpar filtros' }))
  expect(screen.getByRole('button', { name: 'Estágio Supervisionado' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Turma Básica' })).toBeVisible()
  expect(request).toHaveBeenCalledTimes(4)
})

it('envia apenas estudantes selecionados e exige confirmação para remover um vínculo', async () => {
  request.mockResolvedValueOnce({ ...overview, students: [ana, belo, carla] }).mockResolvedValueOnce([cohort])
    .mockResolvedValueOnce(emptyDashboard).mockResolvedValueOnce([])
    .mockResolvedValueOnce({ ...cohort, studentIds: [1, 3] })
    .mockResolvedValueOnce({ ...cohort, studentIds: [3] })
  const { user } = renderManagement()
  await showCohorts(user)
  await user.click(screen.getByRole('button', { name: cohort.name }))
  await user.click(screen.getByRole('button', { name: 'Adicionar estudantes' }))
  let dialog = screen.getByRole('dialog', { name: 'Adicionar estudantes' })
  expect(within(dialog).getByRole('button', { name: 'Adicionar estudantes' })).toBeDisabled()
  expect(within(dialog).queryByRole('checkbox', { name: /Ana Souza/ })).not.toBeInTheDocument()
  await user.click(within(dialog).getByRole('checkbox', { name: /Belo Lima/ }))
  await user.click(within(dialog).getByRole('checkbox', { name: /Carla Dias/ }))
  expect(within(dialog).getByRole('button', { name: 'Adicionar 2 estudantes' })).toBeEnabled()
  await user.click(within(dialog).getByRole('checkbox', { name: /Belo Lima/ }))
  await user.click(within(dialog).getByRole('button', { name: 'Adicionar 1 estudante' }))
  expect(await screen.findByRole('button', { name: carla.name })).toBeVisible()
  expect(screen.queryByText(belo.name)).not.toBeInTheDocument()
  expect(request).toHaveBeenLastCalledWith(base + '/cohorts/91/students', 'POST', { studentIds: [carla.id] })

  await user.click(screen.getByRole('button', { name: 'Remover Ana Souza da turma' }))
  dialog = screen.getByRole('dialog', { name: 'Remover Ana Souza da turma?' })
  await user.click(within(dialog).getByRole('button', { name: 'Manter na turma' }))
  expect(screen.getByRole('button', { name: ana.name })).toBeVisible()
  expect(request).toHaveBeenCalledTimes(5)

  await user.click(screen.getByRole('button', { name: 'Remover Ana Souza da turma' }))
  dialog = screen.getByRole('dialog', { name: 'Remover Ana Souza da turma?' })
  await user.click(within(dialog).getByRole('button', { name: 'Remover da turma' }))
  expect(screen.queryByRole('button', { name: ana.name })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: carla.name })).toBeVisible()
  expect(request).toHaveBeenLastCalledWith(base + '/cohorts/91/students/1', 'DELETE', undefined)
})

it('mantém a turma vinculada quando a exclusão é recusada e remove uma turma livre', async () => {
  const free = { ...cohort, id: 92, name: 'Turma sem estação', studentIds: [] }
  request.mockResolvedValueOnce(overview).mockResolvedValueOnce([cohort, free])
    .mockResolvedValueOnce(emptyDashboard).mockResolvedValueOnce([])
    .mockRejectedValueOnce(new HttpError(409, 'Esta turma já está vinculada a uma estação e não pode ser removida.'))
    .mockResolvedValueOnce(undefined)
  const { user } = renderManagement()
  await showCohorts(user)
  const remove = async (name: string, button: string) => {
    await openAction(user, name, 'Excluir turma')
    await user.click(within(screen.getByRole('dialog', { name: `Excluir a turma ${name}?` })).getByRole('button', { name: button }))
  }
  await remove(cohort.name, 'Manter turma')
  expect(request).toHaveBeenCalledTimes(4)
  await remove(cohort.name, 'Excluir turma')
  const dialog = screen.getByRole('dialog', { name: `Excluir a turma ${cohort.name}?` })
  expect(within(dialog).getByRole('alert')).toHaveTextContent('já está vinculada a uma estação')
  await user.click(within(dialog).getByRole('button', { name: 'Manter turma' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('já está vinculada a uma estação')
  expect(screen.getByRole('button', { name: cohort.name })).toBeVisible()
  await remove(free.name, 'Excluir turma')
  expect(screen.queryByRole('button', { name: free.name })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: cohort.name })).toBeVisible()
  expect(request).toHaveBeenLastCalledWith(base + '/cohorts/92', 'DELETE', undefined)
})

it('exibe H1 contextual por seção, mantém 5 itens no menu e acessa Política via Configurações', async () => {
  request
    .mockResolvedValueOnce(overview)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce(emptyDashboard)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce(overview)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce({ showCriteria: true, showWeights: false, showObservations: true, updatedBy: null, updatedAt: null })
  const { user } = renderManagement()

  expect(await screen.findByText('Crie a primeira prova')).toBeVisible()
  expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  expect(within(screen.getByRole('navigation', { name: 'Preparação da prova' })).getAllByRole('button').map(item => item.textContent)).toEqual([
    'Dashboard',
    'Provas',
    'Checklists',
    'Turmas',
    'Estudantes',
  ])

  await user.click(menuItem('Estudantes'))
  expect(screen.getByRole('heading', { level: 1, name: 'Estudantes' })).toBeVisible()

  await user.click(menuItem('Turmas'))
  expect(screen.getByRole('heading', { level: 1, name: 'Turmas' })).toBeVisible()

  await user.click(menuItem('Checklists'))
  expect(screen.getByRole('heading', { level: 1, name: 'Checklists' })).toBeVisible()

  await user.click(menuItem('Provas'))
  expect(screen.getByRole('heading', { level: 1, name: 'Provas' })).toBeVisible()

  await user.click(screen.getByRole('button', { name: 'Configurações' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Política de relatórios' })).toBeVisible()
  expect(screen.getByRole('checkbox', { name: /Exibir critérios detalhados/i })).toBeChecked()
})

it('diferencia visualmente os estados das provas com tokens de examStatus e exibe andamento e proximo passo', async () => {
  const examsOverview = {
    ...overview,
    exams: [
      {
        id: 1,
        title: 'Prova preparação',
        status: 'PREPARATION' as const,
        cohortIds: [],
        studentCount: 0,
        stationCount: 0,
        assessments: emptyAssessments,
        latestPublication: null,
      },
      {
        id: 2,
        title: 'Prova aberta',
        status: 'OPEN' as const,
        cohortIds: [91],
        studentCount: 5,
        stationCount: 2,
        assessments: { expected: 10, finalized: 4, absent: 0, cancelled: 0 },
        latestPublication: null,
      },
      {
        id: 3,
        title: 'Prova encerrada',
        status: 'CLOSED' as const,
        cohortIds: [91],
        studentCount: 3,
        stationCount: 1,
        assessments: { expected: 3, finalized: 3, absent: 0, cancelled: 0 },
        latestPublication: null,
      },
      {
        id: 4,
        title: 'Prova publicada',
        status: 'PUBLISHED' as const,
        cohortIds: [91],
        studentCount: 3,
        stationCount: 1,
        assessments: { expected: 3, finalized: 3, absent: 0, cancelled: 0 },
        latestPublication: { version: 1, publishedAt: '2026-10-15T12:00:00Z', revokedAt: null },
      },
    ],
    stations: [
      { id: 11, examId: 2, title: 'Estação 1', checklistId: 8, weight: 1, examinerCount: 1, studentCount: 5 },
      { id: 12, examId: 2, title: 'Estação 2', checklistId: 8, weight: 1, examinerCount: 1, studentCount: 5 },
    ],
  }
  request
    .mockResolvedValueOnce(examsOverview)
    .mockResolvedValueOnce([cohort])
    .mockResolvedValueOnce(emptyDashboard)
    .mockResolvedValueOnce(examsOverview)
    .mockResolvedValueOnce([cohort])

  const { user } = renderManagement()
  expect(await screen.findByText('Crie a primeira prova')).toBeVisible()
  await user.click(menuItem('Provas'))

  const prepRow = screen.getByRole('button', { name: 'Prova preparação — Em preparação — Adicionar estação' })
  const openRow = screen.getByRole('button', { name: 'Prova aberta — Aberta — Acompanhar avaliações' })
  const closedRow = screen.getByRole('button', { name: 'Prova encerrada — Encerrada — Publicar resultados' })
  const publishedRow = screen.getByRole('button', { name: 'Prova publicada — Publicada — Ver resultados' })

  expect(within(prepRow).getByText('Em preparação')).toHaveClass('bg-secondary', 'text-foreground')
  expect(within(openRow).getByText('Aberta')).toHaveClass('bg-success-soft', 'text-success')
  expect(within(closedRow).getByText('Encerrada')).toHaveClass('bg-warning-soft', 'text-warning')
  expect(within(publishedRow).getByText('Publicada')).toHaveClass('bg-accent', 'text-primary')

  expect(within(openRow).getByTitle('Turma Clínica A · 2 estações')).toBeVisible()
  expect(within(openRow).getByText('4 de 10 avaliações')).toBeVisible()
  expect(within(prepRow).getByText('Falta configurar')).toBeVisible()
  expect(within(prepRow).getByText('0 estações', { selector: 'div' })).toBeInTheDocument()
})

it('edita e exclui prova em preparacao e oculta acoes em prova aberta', async () => {
  const cohortA = {
    id: 91,
    name: 'Turma Clínica A',
    academicTerm: '2026.2',
    coursePeriod: 6,
    code: 'MED-6A',
    clinicalArea: 'Clínica Médica',
    subgroup: null,
    notes: null,
    studentIds: [1, 2],
  }
  const cohortB = {
    id: 92,
    name: 'Turma Cirurgia B',
    academicTerm: '2026.2',
    coursePeriod: 7,
    code: 'MED-7B',
    clinicalArea: 'Cirurgia Geral',
    subgroup: null,
    notes: null,
    studentIds: [2, 3, 4],
  }
  const prepExam = {
    id: 17,
    title: 'OSCE Clínica Inicial',
    status: 'PREPARATION' as const,
    cohortIds: [91],
    studentCount: 2,
    stationCount: 1,
    assessments: { expected: 2, finalized: 0, absent: 0, cancelled: 0 },
    latestPublication: null,
  }
  const openExam = {
    id: 18,
    title: 'OSCE Já Aberta',
    status: 'OPEN' as const,
    cohortIds: [91],
    studentCount: 2,
    stationCount: 1,
    assessments: { expected: 2, finalized: 1, absent: 0, cancelled: 0 },
    latestPublication: null,
  }
  const updatedExam = {
    ...prepExam,
    title: 'OSCE Clínica Revisada',
    cohortIds: [92],
    studentCount: 3,
    assessments: { expected: 3, finalized: 0, absent: 0, cancelled: 0 },
  }
  const examsOverview = {
    ...overview,
    exams: [prepExam, openExam],
    stations: [
      { id: 30, examId: 17, title: 'Anamnese', checklistId: 8, weight: 1, examinerCount: 1, studentCount: 2 },
      { id: 31, examId: 18, title: 'Exame físico', checklistId: 8, weight: 1, examinerCount: 1, studentCount: 2 },
    ],
  }

  request
    .mockResolvedValueOnce(examsOverview)
    .mockResolvedValueOnce([cohortA, cohortB])
    .mockResolvedValueOnce(emptyDashboard)
    .mockResolvedValueOnce(examsOverview)
    .mockResolvedValueOnce([cohortA, cohortB])
    .mockResolvedValueOnce(updatedExam)
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({
      exam: { id: 18, title: 'OSCE Já Aberta', status: 'OPEN' },
      stations: [{ id: 31, title: 'Exame físico', weight: 1, checklistId: 8, checklistVersion: 1 }],
      students: [],
      counts: { expected: 2, finalized: 1, absent: 0, cancelled: 0, pending: 1 },
      publications: [],
      audit: [],
    })
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce([])

  const { user } = renderManagement()
  expect(await screen.findByText('Crie a primeira prova')).toBeVisible()
  await user.click(menuItem('Provas'))

  await user.click(screen.getByRole('button', { name: 'OSCE Clínica Inicial — Em preparação — Abrir prova' }))
  expect(screen.getByRole('button', { name: 'Editar prova' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Excluir prova' })).toBeVisible()

  await user.click(screen.getByRole('button', { name: 'Editar prova' }))
  const editDialog = screen.getByRole('dialog', { name: 'Editar prova' })
  const titleInput = within(editDialog).getByLabelText('Título da prova')
  expect(titleInput).toHaveValue('OSCE Clínica Inicial')
  await user.clear(titleInput)
  await user.type(titleInput, 'OSCE Clínica Revisada')
  await user.click(within(editDialog).getByRole('checkbox', { name: /Turma Clínica A/ }))
  await user.click(within(editDialog).getByRole('checkbox', { name: /Turma Cirurgia B/ }))
  await user.click(within(editDialog).getByRole('button', { name: 'Salvar alterações' }))

  expect(request).toHaveBeenCalledWith(base + '/exams/17', 'PUT', {
    title: 'OSCE Clínica Revisada',
    cohortIds: [92],
  })
  expect(await screen.findByText('OSCE Clínica Revisada')).toBeVisible()
  expect(screen.getByText(/Turma Cirurgia B · 3 estudantes/)).toBeVisible()

  await user.click(screen.getByRole('button', { name: 'Excluir prova' }))
  const deleteDialog = screen.getByRole('dialog', { name: 'Excluir prova' })
  expect(within(deleteDialog).getByText(/\? A estação configurada e os vínculos desta prova/)).toBeVisible()
  await user.click(within(deleteDialog).getByRole('button', { name: 'Excluir prova' }))

  expect(request).toHaveBeenCalledWith(base + '/exams/17', 'DELETE', undefined)
  expect(await screen.findByRole('heading', { level: 1, name: 'Provas' })).toBeVisible()
  expect(screen.queryByText('OSCE Clínica Revisada')).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'OSCE Já Aberta — Aberta — Acompanhar avaliações' }))
  expect(screen.queryByRole('button', { name: 'Editar prova' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Excluir prova' })).not.toBeInTheDocument()
})

it('exibe erro dentro do dialogo de exclusao quando a exclusao falha', async () => {
  const cohortA = {
    id: 91,
    name: 'Turma Clínica A',
    academicTerm: '2026.2',
    coursePeriod: 6,
    code: 'MED-6A',
    clinicalArea: 'Clínica Médica',
    subgroup: null,
    notes: null,
    studentIds: [1, 2],
  }
  const prepExamWithoutStations = {
    id: 19,
    title: 'OSCE Sem Estações',
    status: 'PREPARATION' as const,
    cohortIds: [91],
    studentCount: 2,
    stationCount: 0,
    assessments: { expected: 0, finalized: 0, absent: 0, cancelled: 0 },
    latestPublication: null,
  }
  const examsOverview = {
    ...overview,
    exams: [prepExamWithoutStations],
    stations: [],
  }

  request
    .mockResolvedValueOnce(examsOverview)
    .mockResolvedValueOnce([cohortA])
    .mockResolvedValueOnce(emptyDashboard)
    .mockResolvedValueOnce(examsOverview)
    .mockResolvedValueOnce([cohortA])
    .mockRejectedValueOnce(new HttpError(409, 'A prova já saiu da preparação.'))

  const { user } = renderManagement()
  expect(await screen.findByText('Crie a primeira prova')).toBeVisible()
  await user.click(menuItem('Provas'))

  await user.click(screen.getByRole('button', { name: 'OSCE Sem Estações — Em preparação — Adicionar estação' }))
  await user.click(screen.getByRole('button', { name: 'Excluir prova' }))
  const deleteDialog = screen.getByRole('dialog', { name: 'Excluir prova' })
  expect(within(deleteDialog).getByText(/Esta ação remove a prova em preparação e não pode ser desfeita\./)).toBeVisible()

  await user.click(within(deleteDialog).getByRole('button', { name: 'Excluir prova' }))
  expect(await within(deleteDialog).findByRole('alert')).toHaveTextContent('A prova já saiu da preparação.')
})

it('volta para a lista ao escolher Provas no menu depois de visitar outra seção', async () => {
  const exam = {
    id: 17, title: 'OSCE Clínica Inicial', status: 'PREPARATION' as const, cohortIds: [], studentCount: 0, stationCount: 0,
    assessments: emptyAssessments, latestPublication: null,
  }
  request.mockImplementation(async (path: string) =>
    path === base ? { ...overview, exams: [exam] } : path === base + '/dashboard' ? emptyDashboard : [])

  const { user } = renderManagement()
  await user.click(await screen.findByRole('button', { name: 'Provas' }))
  await user.click(await screen.findByRole('button', { name: /^OSCE Clínica Inicial/ }))
  expect(screen.getByRole('button', { name: 'Voltar para provas' })).toBeVisible()

  await user.click(menuItem('Checklists'))
  await user.click(menuItem('Provas'))
  expect(await screen.findByRole('heading', { level: 1, name: 'Provas' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Voltar para provas' })).not.toBeInTheDocument()
})
