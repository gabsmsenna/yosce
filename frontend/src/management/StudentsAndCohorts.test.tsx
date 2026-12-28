import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Management from '../Management'
import type { AppMenu } from '../components/AppHeader'
import { HttpError, signedRequest } from '../session'

vi.mock('../session', async importOriginal => ({
  ...await importOriginal<typeof import('../session')>(),
  signedRequest: vi.fn(),
}))

const base = '/institutions/1/management'
const request = vi.mocked(signedRequest)
const ana = { id: 1, name: 'Ana Souza', registration: 'YOSCE-1', code: 'A1B2C3' }
const bruno = { id: 2, name: 'Bruno Lima', registration: 'YOSCE-2', code: 'D4E5F6' }
const elisa = { id: 3, name: 'Elisa Martins', registration: 'YOSCE-5', code: 'G7H8I9' }
const medicina = {
  id: 91, name: 'Medicina 2026.2', academicTerm: '2026.2', coursePeriod: 6, code: 'MED-6P-1A',
  clinicalArea: null, subgroup: null, notes: null, studentIds: [1, 2],
}
const internato = { ...medicina, id: 92, name: 'Internato 2026.2', coursePeriod: 9, code: 'MED-9P-1A', studentIds: [] }
const latest = [
  { studentId: 1, examId: 7, examTitle: 'Prova final', examStatus: 'OPEN', progress: 'COMPLETE', finalScore: 7.5 },
  { studentId: 2, examId: 7, examTitle: 'Prova final', examStatus: 'OPEN', progress: 'IN_PROGRESS', finalScore: null },
]
const history = {
  studentId: 1, name: ana.name, registration: ana.registration, code: ana.code,
  exams: [{
    examId: 7, examTitle: 'Prova final', examStatus: 'OPEN', publishedVersion: null, publishedAt: null,
    studentStatus: 'COMPLETE', finalScore: 7.5,
    stations: [{ stationId: 4, stationTitle: 'Clínica médica', weight: 1, checklistId: 8, checklistVersion: 1, status: 'FINALIZED', score: 7.5, finalizedAt: null }],
  }],
}

type Reply = unknown | ((body?: object) => unknown)
let replies: Record<string, Reply>

beforeEach(() => {
  replies = {
    [`GET ${base}`]: { students: [ana, bruno, elisa], examiners: [], drafts: [], versions: [], exams: [], stations: [] },
    [`GET ${base}/cohorts`]: [medicina, internato],
    [`GET ${base}/dashboard`]: { totalExams: 0, openExams: 0, exams: [] },
    [`GET ${base}/students/latest-exams`]: latest,
    [`GET ${base}/students/1/history`]: history,
  }
  request.mockReset()
  request.mockImplementation(async (path, method = 'GET', body) => {
    const key = `${method} ${path}`
    if (!(key in replies)) throw new Error('Requisição inesperada: ' + key)
    const reply = replies[key]
    return typeof reply === 'function' ? reply(body) : reply
  })
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function openSection(name: 'Estudantes' | 'Turmas') {
  const user = userEvent.setup()
  render(
    <Management
      tenant={1}
      header={(_, menu: AppMenu) => (
        <nav>{menu.items.map(item => <button key={item.id} onClick={() => menu.onSelect(item.id)}>{item.label}</button>)}</nav>
      )}
      onSessionEnded={vi.fn()}
    />,
  )
  await screen.findByRole('heading', { level: 1, name: 'Dashboard' })
  await user.click(await screen.findByRole('button', { name }))
  await screen.findByRole('heading', { level: 1, name })
  return user
}

const calls = (method: string) => request.mock.calls.filter(([, m]) => m === method)

it('mostra turma, última prova e nota de cada estudante e filtra por texto', async () => {
  const user = await openSection('Estudantes')
  expect(screen.getByText('3 estudantes na instituição, 1 ainda sem turma.')).toBeVisible()
  const table = screen.getByRole('table', { name: 'Estudantes' })
  const anaRow = await within(table).findByRole('row', { name: /Ana Souza/ })
  expect(await within(anaRow).findByRole('cell', { name: '7,50' })).toBeInTheDocument()
  expect(within(within(table).getByRole('row', { name: /Bruno Lima/ })).getByRole('cell', { name: 'Em avaliação' })).toBeInTheDocument()
  expect(within(table).getByRole('row', { name: /Elisa Martins/ })).toHaveTextContent('Nenhuma prova')

  await user.type(screen.getByLabelText('Buscar por nome ou matrícula'), 'Marina')
  expect(screen.getByText('Nenhum resultado para “Marina”')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Limpar busca' }))
  expect(screen.getByRole('row', { name: /Ana Souza/ })).toBeVisible()
})

it('mantém a lista utilizável quando a consulta das últimas provas falha', async () => {
  replies[`GET ${base}/students/latest-exams`] = () => { throw new HttpError(503, 'Indisponível') }
  await openSection('Estudantes')
  expect(await screen.findByText(/Não foi possível carregar as últimas provas/)).toBeVisible()
  expect(screen.getByRole('row', { name: /Ana Souza/ })).not.toHaveTextContent('Nenhuma prova')
})

it('abre a ficha com histórico e código e edita os dados do estudante', async () => {
  replies[`PUT ${base}/students/1`] = { ...ana, name: 'Ana Souza Reis' }
  const user = await openSection('Estudantes')
  await user.click(screen.getByRole('button', { name: 'Ana Souza' }))
  const sheet = screen.getByRole('dialog', { name: 'Ana Souza' })
  expect(await within(sheet).findByText('Clínica médica, peso 1')).toBeVisible()
  expect(within(sheet).getByText('nota final')).toBeVisible()
  expect(within(sheet).getByText('A1B2C3')).toBeVisible()

  await user.click(within(sheet).getByRole('button', { name: 'Editar dados' }))
  const name = within(sheet).getByLabelText('Nome completo')
  await user.clear(name)
  await user.type(name, 'Ana Souza Reis')
  await user.click(within(sheet).getByRole('button', { name: 'Salvar' }))
  expect(await screen.findByRole('dialog', { name: 'Ana Souza Reis' })).toBeVisible()
  expect(request).toHaveBeenCalledWith(`${base}/students/1`, 'PUT', { name: 'Ana Souza Reis', registration: 'YOSCE-1' })

  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Medicina 2026.2' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Medicina 2026.2' })).toBeVisible()
})

it('valida a matrícula, cadastra o estudante e já o coloca na turma em uma única requisição', async () => {
  const gustavo = { id: 4, name: 'Gustavo Prado', registration: 'YOSCE-7', code: 'J1', cohortIds: [91] }
  replies[`POST ${base}/students`] = gustavo
  const user = await openSection('Estudantes')
  await user.click(screen.getByRole('button', { name: 'Cadastrar estudante' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Cadastrar estudante' }))
  await user.type(dialog.getByLabelText('Nome completo'), 'Gustavo Prado')
  await user.click(dialog.getByRole('button', { name: 'Cadastrar estudante' }))
  expect(dialog.getByText('Informe a matrícula para continuar.')).toBeVisible()
  expect(dialog.getByLabelText('Matrícula')).toHaveAttribute('aria-invalid', 'true')
  expect(calls('POST')).toHaveLength(0)

  await user.type(dialog.getByLabelText('Matrícula'), 'YOSCE-7')
  dialog.getByRole('combobox', { name: 'Turma (opcional)' }).focus()
  await user.keyboard('{Enter}')
  await user.click(await screen.findByRole('option', { name: 'Medicina 2026.2' }))
  await user.click(dialog.getByRole('button', { name: 'Cadastrar estudante' }))
  expect(await screen.findByText('Gustavo Prado foi cadastrado')).toBeVisible()
  expect(screen.getByText('O estudante já está na turma Medicina 2026.2.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Ver ficha do estudante' })).toBeVisible()
  expect(within(screen.getByRole('row', { name: /Gustavo Prado/ })).getByRole('cell', { name: 'Medicina 2026.2' })).toBeInTheDocument()
  expect(calls('POST').map(([path, , body]) => [path, body])).toEqual([
    [`${base}/students`, { name: 'Gustavo Prado', registration: 'YOSCE-7', cohortIds: [91] }],
  ])
})

it('cadastra estudante sem turma enviando cohortIds vazio', async () => {
  replies[`POST ${base}/students`] = { id: 4, name: 'Gustavo Prado', registration: 'YOSCE-7', code: 'J1', cohortIds: [] }
  const user = await openSection('Estudantes')
  await user.click(screen.getByRole('button', { name: 'Cadastrar estudante' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Cadastrar estudante' }))
  await user.type(dialog.getByLabelText('Nome completo'), 'Gustavo Prado')
  await user.type(dialog.getByLabelText('Matrícula'), 'YOSCE-7')
  await user.click(dialog.getByRole('button', { name: 'Cadastrar estudante' }))
  expect(await screen.findByText('O estudante ainda não está em nenhuma turma.')).toBeVisible()
  expect(calls('POST').map(([path, , body]) => [path, body])).toEqual([
    [`${base}/students`, { name: 'Gustavo Prado', registration: 'YOSCE-7', cohortIds: [] }],
  ])
})

it('pré-seleciona a turma ao cadastrar novo estudante a partir da turma e atualiza a lista sem GET extra', async () => {
  replies[`POST ${base}/students`] = { id: 4, name: 'Gustavo Prado', registration: 'YOSCE-7', code: 'J1', cohortIds: [92] }
  const user = await openSection('Turmas')
  const row = screen.getByRole('row', { name: /Internato 2026.2/ })
  await user.click(within(row).getByRole('button', { name: 'Adicionar estudantes a Internato 2026.2' }))
  await user.click(screen.getByRole('button', { name: 'Cadastrar um estudante novo nesta turma' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Cadastrar estudante' }))
  await user.type(dialog.getByLabelText('Nome completo'), 'Gustavo Prado')
  await user.type(dialog.getByLabelText('Matrícula'), 'YOSCE-7')
  await user.click(dialog.getByRole('button', { name: 'Cadastrar estudante' }))
  expect(await screen.findByText('Gustavo Prado foi cadastrado')).toBeVisible()
  expect(screen.getByText('O estudante já está na turma Internato 2026.2.')).toBeVisible()
  expect(within(screen.getByRole('row', { name: /Internato 2026.2/ })).getByText('1 estudante')).toBeVisible()
  expect(calls('POST').map(([path, , body]) => [path, body])).toEqual([
    [`${base}/students`, { name: 'Gustavo Prado', registration: 'YOSCE-7', cohortIds: [92] }],
  ])
})

it('mantém o diálogo aberto com os campos preenchidos quando o cadastro falha com 422 ou 409', async () => {
  replies[`POST ${base}/students`] = () => { throw new HttpError(422, 'Há turma indisponível nesta instituição.') }
  const user = await openSection('Estudantes')
  await user.click(screen.getByRole('button', { name: 'Cadastrar estudante' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Cadastrar estudante' }))
  await user.type(dialog.getByLabelText('Nome completo'), 'Gustavo Prado')
  await user.type(dialog.getByLabelText('Matrícula'), 'YOSCE-7')
  dialog.getByRole('combobox', { name: 'Turma (opcional)' }).focus()
  await user.keyboard('{Enter}')
  await user.click(await screen.findByRole('option', { name: 'Medicina 2026.2' }))
  await user.click(dialog.getByRole('button', { name: 'Cadastrar estudante' }))

  expect(await dialog.findByRole('alert')).toHaveTextContent('Há turma indisponível nesta instituição.')
  expect(dialog.getByLabelText('Nome completo')).toHaveValue('Gustavo Prado')
  expect(dialog.getByLabelText('Matrícula')).toHaveValue('YOSCE-7')
  expect(screen.queryByRole('row', { name: /Gustavo Prado/ })).not.toBeInTheDocument()
  expect(calls('POST')).toHaveLength(1)
})

it('oculta o campo de turma no cadastro quando não há turmas cadastradas', async () => {
  replies[`GET ${base}/cohorts`] = []
  const user = await openSection('Estudantes')
  await user.click(screen.getByRole('button', { name: 'Cadastrar estudante' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Cadastrar estudante' }))
  expect(dialog.queryByRole('combobox', { name: 'Turma (opcional)' })).not.toBeInTheDocument()
})

it('coloca em turma um estudante que ainda não tem turma', async () => {
  replies[`POST ${base}/cohorts/92/students`] = { ...internato, studentIds: [3] }
  const user = await openSection('Estudantes')
  await user.click(screen.getByRole('button', { name: 'Colocar Elisa Martins em turma' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Colocar em turma' }))
  dialog.getByRole('combobox', { name: 'Turma' }).focus()
  await user.keyboard('{Enter}')
  await user.click(await screen.findByRole('option', { name: 'Internato 2026.2' }))
  await user.click(dialog.getByRole('button', { name: 'Colocar em turma' }))
  expect(await screen.findByText('3 estudantes na instituição.')).toBeVisible()
  expect(request).toHaveBeenCalledWith(`${base}/cohorts/92/students`, 'POST', { studentIds: [3] })
})

it('explica corretamente o efeito de excluir uma turma quando há estudantes em outra', async () => {
  replies[`GET ${base}/cohorts`] = [medicina, { ...internato, studentIds: [2] }]
  replies[`DELETE ${base}/cohorts/91`] = undefined
  const user = await openSection('Turmas')
  await user.click(screen.getByRole('button', { name: 'Ações da turma Medicina 2026.2' }))
  await user.click(screen.getByRole('button', { name: 'Excluir turma' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Excluir a turma Medicina 2026.2?' }))
  expect(dialog.getByText('Os 2 estudantes continuam cadastrados, e 1 fica sem turma. Não é possível desfazer a exclusão.')).toBeVisible()
  await user.click(dialog.getByRole('button', { name: 'Manter turma' }))
  expect(calls('DELETE')).toHaveLength(0)
})
