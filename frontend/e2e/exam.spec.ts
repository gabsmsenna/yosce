import { randomUUID } from 'node:crypto'
import { expect, request, test, type Page } from '@playwright/test'
import { writeSnapshot } from '../coverage/capture.mjs'

const password = process.env.OSCE_FIXTURE_PASSWORD ?? 'osce-avaliacao-demo'
const management = '/api/v1/institutions/1/management'

async function prepareExam(origin: string, { open = false, withPeer = false, studentCount }: { open?: boolean; withPeer?: boolean; studentCount?: number } = {}) {
  const api = await request.newContext({ baseURL: origin, ignoreHTTPSErrors: true, failOnStatusCode: true })
  try {
    const session = await api.post('/api/v1/auth/login', {
      headers: { Origin: origin, 'X-OSCE-Intent': 'session' },
      data: { email: 'coordenador@example.test', password },
    })
    const { accessToken } = await session.json()
    async function write(path: string, method: 'POST' | 'PUT', data?: object) {
      const response = await api.fetch(management + path, { method, data, headers: { Authorization: 'Bearer ' + accessToken } })
      return response.json()
    }

    const tag = randomUUID().slice(0, 8)
    const count = studentCount ?? (withPeer ? 2 : 1)
    const students: { id: number; name: string; registration: string }[] = []
    for (let i = 0; i < count; i++) {
      const label = i === 0 ? 'Estudante E2E ' + tag : i === 1 ? 'Segundo estudante ' + tag : `Estudante ${i + 1} E2E ${tag}`
      const reg = i === 0 ? 'E2E-' + tag : `E2E-P${i}-${tag}`
      const created = await write('/students', 'POST', { name: label, registration: reg })
      students.push({ id: Number(created.id), name: String(created.name), registration: String(created.registration) })
    }
    const student = students[0]
    const peer = students[1]
    const cohort = await write('/cohorts', 'POST', {
      name: 'Turma E2E ' + tag, academicTerm: '2026.2', coursePeriod: 6, studentIds: students.map(s => s.id),
    })
    const draft = await write('/checklists', 'POST', {
      title: 'Checklist E2E ' + tag,
      criteria: ['Identificação segura', 'Orientação de retorno'].map(label => ({
        label, options: [{ label: 'Realizou', points: 2 }, { label: 'Não realizou', points: 0 }],
      })),
    })
    const published = await write('/checklists/' + draft.id + '/publication', 'PUT')
    const exam = await write('/exams', 'POST', { title: 'Prova E2E ' + tag, cohortIds: [cohort.id] })
    const station = await write('/exams/' + exam.id + '/stations', 'POST', {
      title: 'Estação E2E ' + tag, checklistId: published.publishedVersionId, weight: 1,
      examinerIds: [1],
    })
    if (open) await write('/exams/' + exam.id + '/opening', 'PUT')
    return {
      examId: Number(exam.id),
      stationId: Number(station.id),
      examTitle: String(exam.title),
      studentName: String(student.name),
      stationTitle: String(station.title),
      cohortName: String(cohort.name),
      peerName: peer?.name as string | undefined,
      students,
    }
  } finally {
    await api.dispose()
  }
}

async function signIn(page: Page, email: string) {
  await page.goto('/')
  await page.getByLabel('E-mail institucional').fill(email)
  await page.getByLabel('Senha', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
}

function menuItem(page: Page, name: string) {
  return page.getByRole('navigation', { name: 'Preparação da prova' }).getByRole('button', { name, exact: true })
}

async function openAssessment(page: Page, stationTitle: string, studentName: string) {
  await signIn(page, 'avaliador@example.test')
  const station = page.getByRole('article').filter({ has: page.getByRole('heading', { name: stationTitle }) })
  await station.getByRole('button', { name: /Iniciar estação|Continuar avaliação/ }).click()
  await page.getByRole('dialog', { name: stationTitle }).getByRole('button', { name: 'Abrir tela de avaliação' }).click()
  await page.getByRole('button', { name: new RegExp(studentName) }).click()
  await page.getByRole('button', { name: 'Confirmar estudante' }).click()
}

async function captureCoverage(page: Page) {
  if (!process.env.OSCE_COVERAGE_DATA) return
  const coverage = await page.evaluate(() => (globalThis as typeof globalThis & { __coverage__?: object }).__coverage__)
  writeSnapshot('chromium', coverage)
}

test('filtra os estudantes da estação e mantém o status após finalizar offline', async ({ page, context, baseURL }) => {
  const { stationTitle, students } = await prepareExam(baseURL!, { open: true, studentCount: 2 })
  const [first, second] = students
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, 'avaliador@example.test')
  const station = page.getByRole('article').filter({ has: page.getByRole('heading', { name: stationTitle }) })
  await station.getByRole('button', { name: /Iniciar estação|Continuar avaliação/ }).click()
  await page.getByRole('dialog', { name: stationTitle }).getByRole('button', { name: 'Abrir tela de avaliação' }).click()

  const roster = page.getByRole('list', { name: 'Estudantes elegíveis' })
  const firstRow = roster.getByRole('button', { name: new RegExp(first.name) })
  const secondRow = roster.getByRole('button', { name: new RegExp(second.name) })
  await expect(firstRow).toContainText('Pendente')
  await expect(page.getByText('0 de 2 avaliados')).toBeVisible()
  await page.getByRole('searchbox', { name: 'Filtrar por nome ou matrícula' }).fill(first.registration)
  await expect(secondRow).toHaveCount(0)
  await firstRow.click()
  await expect(firstRow).toHaveAttribute('aria-pressed', 'true')
  await expect(firstRow).toContainText('Pendente')
  await expect(page.getByText(/Pronta para uso offline às/)).toBeVisible()
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)

  await page.getByRole('button', { name: 'Confirmar estudante' }).click()
  await expect(page.getByRole('group', { name: '1. Identificação segura' })).toBeVisible()
  await context.setOffline(true)
  for (const name of ['1. Identificação segura', '2. Orientação de retorno']) {
    await page.getByRole('group', { name }).getByText('Realizou', { exact: true }).click()
  }
  await page.getByRole('button', { name: 'Finalizar avaliação', exact: true }).click()
  await page.getByRole('dialog', { name: 'Resumo da avaliação' }).getByRole('button', { name: 'Confirmar finalização' }).click()
  await page.getByRole('dialog', { name: 'Selecionar estudante' }).getByRole('button', { name: 'Voltar ao checklist' }).click()
  await page.getByRole('button', { name: 'Voltar às estações' }).click()

  await expect(page.getByText('1 de 2 avaliados')).toBeVisible()
  await expect(firstRow).toContainText('Avaliado · envio pendente')
  await page.getByRole('button', { name: 'Pendentes', exact: true }).click()
  await expect(firstRow).toHaveCount(0)
  await expect(secondRow).toContainText('Pendente')
  await page.getByRole('button', { name: 'Avaliados', exact: true }).click()
  await expect(secondRow).toHaveCount(0)

  await context.setOffline(false)
  await expect(firstRow).toContainText('Ver avaliação')
  await expect(firstRow).not.toContainText('envio pendente')
  await expect(page.getByText('1 de 2 avaliados')).toBeVisible()
  await captureCoverage(page)
})

test('consulta detalhes de uma estação antes e depois de abrir a prova', async ({ page, baseURL }) => {
  const { examTitle, stationTitle } = await prepareExam(baseURL!)
  await signIn(page, 'coordenador@example.test')
  await menuItem(page, 'Provas').click()
  await page.getByRole('button', { name: `${examTitle} — Em preparação — Abrir prova` }).click()
  const stationDetails = page.getByRole('button', { name: `Ver detalhes de ${stationTitle}` })
  await stationDetails.click()
  const details = page.getByRole('dialog', { name: stationTitle })
  await expect(details.getByText('Identificação segura', { exact: true })).toBeVisible()
  await expect(details.getByText('Orientação de retorno', { exact: true })).toBeVisible()
  await expect(details.getByText('1 estudante', { exact: true })).toBeVisible()
  await details.getByRole('button', { name: 'Fechar' }).click()
  await expect(stationDetails).toBeFocused()

  await page.getByRole('button', { name: 'Abrir prova', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Encerrar prova' })).toBeVisible()
  await page.getByRole('button', { name: 'Voltar para provas' }).click()
  await page.getByRole('button', { name: `${examTitle} — Aberta — Acompanhar avaliações` }).click()
  await expect(page.getByRole('button', { name: 'Adicionar estação' })).toHaveCount(0)
  await page.getByRole('tab', { name: 'Estações' }).click()
  await expect(stationDetails).toBeVisible({ timeout: 3000 })
  await stationDetails.click()
  await expect(details.getByText('Identificação segura', { exact: true })).toBeVisible()
  await expect(details.getByText('1 estudante', { exact: true })).toBeVisible()
})

test('abre a prova, retoma a avaliação offline e publica a nota confirmada', async ({ page, context, browser, baseURL }) => {
  const { examTitle, studentName, stationTitle } = await prepareExam(baseURL!)
  const coordination = await browser.newContext({ baseURL })
  try {
    const coordinator = await coordination.newPage()
    await signIn(coordinator, 'coordenador@example.test')
    await menuItem(coordinator, 'Provas').click()
    await coordinator.getByRole('button', { name: new RegExp(`^${examTitle} — Em preparação — Abrir prova$`) }).click()
    await coordinator.getByRole('button', { name: 'Abrir prova' }).click()
    await expect(coordinator.getByRole('button', { name: 'Encerrar prova' })).toBeVisible()

    await page.setViewportSize({ width: 390, height: 844 })
    await openAssessment(page, stationTitle, studentName)
    const identification = page.getByRole('group', { name: '1. Identificação segura' })
    const guidance = page.getByRole('group', { name: '2. Orientação de retorno' })
    const firstAnswer = identification.getByRole('radio', { name: /^Realizou/ })
    const secondAnswer = guidance.getByRole('radio', { name: /^Não realizou/ })
    const finish = page.getByRole('button', { name: 'Finalizar avaliação' })
    const back = page.getByRole('button', { name: 'Voltar às estações' })
    await expect(finish).toBeDisabled()
    await expect(back).toBeEnabled()
    const criterionTop = await identification.evaluate(element => element.getBoundingClientRect().top)
    const draftEndpoint = '**/draft-operations/*'
    let confirmSave!: () => void
    const confirmation = new Promise<void>(resolve => { confirmSave = resolve })
    await page.route(draftEndpoint, async route => {
      await confirmation
      await route.continue()
    }, { times: 1 })
    try {
      await identification.getByText('Realizou', { exact: true }).click()
      await expect(page.getByText('1 de 2 critérios respondidos')).toBeVisible()
      await expect(firstAnswer).toBeChecked()
      await expect(page.getByRole('button', { name: 'Tentar sincronizar' })).toHaveCount(0)
      await expect(identification.getByText('Salvo neste dispositivo')).toHaveCount(0)
      const saveStatus = page.locator('footer').getByRole('status')
      await expect(saveStatus).toHaveText('Salvando respostas…')
      await expect(saveStatus.locator('svg')).toHaveCount(0)
      expect(await identification.evaluate(element => element.getBoundingClientRect().top)).toBe(criterionTop)
      await expect(back).toBeDisabled()
    } finally {
      confirmSave()
    }
    await expect(back).toBeEnabled()
    await expect(page.locator('footer').getByRole('status')).toHaveText('Salvamento automático')
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)

    await context.setOffline(true)
    await expect(page.getByText('Sem conexão', { exact: true })).toBeVisible()
    await guidance.getByText('Não realizou', { exact: true }).click()
    await expect(page.getByText('Rascunho salvo neste dispositivo')).toBeVisible()
    await captureCoverage(page)
    await page.reload()
    await expect(firstAnswer).toBeChecked()
    await expect(secondAnswer).toBeChecked()
    await expect(page.getByText('Rascunho salvo neste dispositivo')).toBeVisible()
    await expect(finish).toBeEnabled()

    await context.setOffline(false)
    await expect(finish).toBeEnabled()
    await page.getByRole('textbox', { name: 'Observação adicional' }).fill('Orientação de retorno pendente.')
    await finish.click()
    const review = page.getByRole('dialog', { name: 'Resumo da avaliação' })
    await expect(review.getByText('5,0 / 10', { exact: true })).toBeVisible()
    await expect(review.getByText('Orientação de retorno pendente.')).toBeVisible()
    await review.getByRole('button', { name: 'Confirmar finalização' }).click()
    await expect(page.getByText('Finalização confirmada pelo servidor')).toBeVisible()
    await captureCoverage(page)
    await page.reload()
    await expect(page.getByText('Nota final', { exact: true })).toBeVisible()
    await expect(secondAnswer).toBeChecked()
    await expect(secondAnswer).toBeDisabled()
    await expect(page.getByText('Orientação de retorno pendente.')).toBeVisible()

    await coordinator.getByRole('button', { name: 'Atualizar', exact: true }).click()
    await expect(coordinator.getByRole('button', { name: 'Finalizadas 1' })).toBeVisible()
    await coordinator.getByRole('button', { name: 'Encerrar prova' }).click()
    await coordinator.getByRole('dialog', { name: 'Encerrar a prova?' }).getByRole('button', { name: 'Encerrar prova' }).click()
    await expect(coordinator.getByText('A avaliação foi finalizada. O relatório da turma está pronto para consulta.')).toBeVisible()
    await coordinator.getByRole('button', { name: 'Publicar resultados' }).click()
    await expect(coordinator.getByText(/Versão publicada v1/)).toBeVisible()
    const publishedStudent = coordinator.getByRole('row').filter({ hasText: studentName })
    await expect(publishedStudent.getByRole('cell').nth(2)).toHaveText('5,00', { useInnerText: true })
    await captureCoverage(page)
    await captureCoverage(coordinator)
  } finally {
    await coordination.close()
  }
})

test('preserva o rascunho em conflito até confirmar a versão do servidor', async ({ page, context, browser, baseURL }) => {
  const { stationTitle, studentName } = await prepareExam(baseURL!, { open: true })
  const secondSession = await browser.newContext({ baseURL })
  try {
    const otherPage = await secondSession.newPage()
    await openAssessment(page, stationTitle, studentName)
    await openAssessment(otherPage, stationTitle, studentName)

    const criterion = page.getByRole('group', { name: '1. Identificação segura' })
    const otherCriterion = otherPage.getByRole('group', { name: '1. Identificação segura' })
    const localChoice = criterion.getByRole('radio', { name: /^Não realizou/ })
    const serverChoice = criterion.getByRole('radio', { name: /^Realizou/ })
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
    await context.setOffline(true)
    await expect(page.getByText('Sem conexão', { exact: true })).toBeVisible()
    await criterion.getByText('Não realizou', { exact: true }).click()
    await expect(page.getByText('Rascunho salvo neste dispositivo')).toBeVisible()

    await otherCriterion.getByText('Realizou', { exact: true }).click()
    await expect(otherCriterion.getByRole('radio', { name: /^Realizou/ })).toBeChecked()
    await expect(otherPage.getByRole('button', { name: 'Voltar às estações' })).toBeEnabled()
    await context.setOffline(false)

    const discard = page.getByRole('button', { name: 'Descartar alterações locais' })
    await expect(page.getByText('Conflito de sincronização', { exact: true })).toBeVisible()
    await expect(localChoice).toBeChecked()
    await expect(localChoice).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Finalizar avaliação' })).toBeDisabled()

    await discard.click()
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click()
    await expect(localChoice).toBeChecked()
    await expect(discard).toBeVisible()

    await discard.click()
    await page.getByRole('button', { name: 'Descartar e carregar versão do servidor' }).click()
    await expect(serverChoice).toBeChecked()
    await expect(page.getByRole('button', { name: 'Voltar às estações' })).toBeEnabled()
    await expect(discard).toHaveCount(0)
    await captureCoverage(page)
    await captureCoverage(otherPage)
  } finally {
    await secondSession.close()
  }
})

test('reenvia uma resposta após indisponibilidade e só troca de estudante após salvar a observação', async ({ page, baseURL }) => {
  const { stationTitle, studentName, peerName } = await prepareExam(baseURL!, { open: true, withPeer: true })
  await openAssessment(page, stationTitle, studentName)
  const criterion = page.getByRole('group', { name: '1. Identificação segura' })
  await expect(criterion).toBeVisible()

  const draftEndpoint = '**/draft-operations/*'
  await page.route(draftEndpoint, route => route.fulfill({ status: 503, json: { detail: 'Indisponível' } }))
  const failedSave = page.waitForResponse(response =>
    response.url().includes('/draft-operations/') && response.status() === 503,
  )
  await criterion.getByText('Realizou', { exact: true }).click()
  await failedSave
  await expect(page.getByText('Sem confirmação do servidor. Verifique a conexão e tente novamente.')).toBeVisible()
  await expect(criterion.getByRole('radio', { name: /^Realizou/ })).toBeChecked()
  await expect(page.getByRole('button', { name: 'Finalizar avaliação' })).toBeDisabled()

  await page.unroute(draftEndpoint)
  await page.getByRole('button', { name: 'Tentar sincronizar' }).click()
  await expect(page.getByRole('button', { name: 'Voltar às estações' })).toBeEnabled()
  const switchStudent = page.getByRole('button', { name: /Selecionar estudante\. Atual/ })
  const notes = page.getByRole('textbox', { name: 'Observação adicional' })
  await notes.fill('Revisar identificação no próximo atendimento.')
  await expect(switchStudent).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Voltar às estações' })).toBeDisabled()
  await page.getByRole('button', { name: 'Salvar observação' }).click()
  await expect(switchStudent).toBeEnabled()
  await switchStudent.click()
  const picker = page.getByRole('dialog', { name: 'Selecionar estudante' })
  await expect(picker.getByRole('button', { name: new RegExp(studentName) })).toBeDisabled()
  await picker.getByRole('button', { name: new RegExp(peerName!) }).click()
  await picker.getByRole('button', { name: 'Abrir avaliação' }).click()
  await expect(switchStudent).toHaveAccessibleName(new RegExp(peerName!))
  await expect(criterion.getByRole('radio', { name: /^Realizou/ })).not.toBeChecked()
  await expect(notes).toHaveValue('')

  await switchStudent.click()
  await picker.getByRole('button', { name: new RegExp(studentName) }).click()
  await picker.getByRole('button', { name: 'Abrir avaliação' }).click()
  await expect(criterion.getByRole('radio', { name: /^Realizou/ })).toBeChecked()
  await expect(notes).toHaveValue('Revisar identificação no próximo atendimento.')
  await captureCoverage(page)
})

test('bloqueia a edição ao expirar o acesso offline e recupera a resposta ao reconectar', async ({ page, context, baseURL }) => {
  const { stationTitle, studentName } = await prepareExam(baseURL!, { open: true })
  await page.clock.install()
  await openAssessment(page, stationTitle, studentName)
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)

  await context.setOffline(true)
  await expect(page.getByText('Sem conexão', { exact: true })).toBeVisible()
  const criterion = page.getByRole('group', { name: '1. Identificação segura' })
  await criterion.getByText('Realizou', { exact: true }).click()
  await expect(page.getByText('Rascunho salvo neste dispositivo')).toBeVisible()
  await page.clock.fastForward('02:01:00')
  await expect(page.getByText('O acesso offline expirou. Reconecte para recuperar a avaliação.')).toBeVisible()
  await expect(criterion).toHaveCount(0)

  await context.setOffline(false)
  await expect(page.getByRole('button', { name: 'Voltar às estações' })).toBeEnabled()
  await expect(criterion.getByRole('radio', { name: /^Realizou/ })).toBeChecked()
  await captureCoverage(page)
  await page.reload()
  await expect(criterion.getByRole('radio', { name: /^Realizou/ })).toBeChecked()
  await captureCoverage(page)
})

test('cria prova pelo dialogo Nova prova e filtra na lista de provas', async ({ page, baseURL }) => {
  const { cohortName } = await prepareExam(baseURL!)
  const newTitle = 'Prova Dialogo E2E ' + randomUUID().slice(0, 6)

  await signIn(page, 'coordenador@example.test')
  await menuItem(page, 'Provas').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Provas' })).toBeVisible()
  await expect(page.getByLabel('Título da prova')).toHaveCount(0)

  await page.getByRole('button', { name: 'Nova prova' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Nova prova' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Título da prova')).toBeFocused()
  await expect(dialog.getByRole('button', { name: 'Criar e configurar estações' })).toBeDisabled()

  await dialog.getByLabel('Título da prova').fill(newTitle)
  await dialog.getByText(cohortName).click()
  await expect(dialog.getByRole('button', { name: 'Criar e configurar estações' })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Criar e configurar estações' }).click()

  await expect(page.getByRole('button', { name: 'Voltar para provas' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: newTitle })).toBeVisible()
  await page.getByRole('button', { name: 'Voltar para provas' }).click()

  await page.getByLabel('Buscar prova ou turma').fill(newTitle)
  const createdRow = page.getByRole('button', {
    name: `${newTitle} — Em preparação — Adicionar estação`,
  })
  await expect(createdRow).toBeVisible()
  await captureCoverage(page)
})

test('exibe a primeira prova acima da dobra em 1440x900 e 390x844 e abre Nova prova em tela cheia no mobile', async ({ page, baseURL }) => {
  await prepareExam(baseURL!)

  await page.setViewportSize({ width: 1440, height: 900 })
  await signIn(page, 'coordenador@example.test')
  await menuItem(page, 'Provas').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Provas' })).toBeVisible()

  const firstRow = page.locator('main ul li button').first()
  await expect(firstRow).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  const desktopBox = await firstRow.boundingBox()
  expect(desktopBox).not.toBeNull()
  expect(desktopBox!.y).toBeGreaterThanOrEqual(0)
  expect(desktopBox!.y + desktopBox!.height).toBeLessThanOrEqual(900)

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(firstRow).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  const mobileBox = await firstRow.boundingBox()
  expect(mobileBox).not.toBeNull()
  expect(mobileBox!.y).toBeGreaterThanOrEqual(0)
  expect(mobileBox!.y + mobileBox!.height).toBeLessThanOrEqual(844)

  await page.getByRole('button', { name: 'Nova prova' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Nova prova' })
  await expect(dialog).toBeVisible()

  const dialogBox = await dialog.boundingBox()
  expect(dialogBox).not.toBeNull()
  expect(Math.round(dialogBox!.x)).toBe(0)
  expect(Math.round(dialogBox!.y)).toBe(0)
  expect(Math.round(dialogBox!.width)).toBe(390)
  expect(Math.round(dialogBox!.height)).toBe(844)

  const inputBox = await dialog.getByLabel('Título da prova').boundingBox()
  expect(inputBox).not.toBeNull()
  expect(inputBox!.x).toBeGreaterThanOrEqual(16)
  expect(390 - (inputBox!.x + inputBox!.width)).toBeGreaterThanOrEqual(16)
  await captureCoverage(page)
})

test('permite navegar na lista de provas e no dialogo Nova prova apenas por teclado', async ({ page, baseURL }) => {
  const { examTitle, cohortName } = await prepareExam(baseURL!)

  await page.setViewportSize({ width: 1440, height: 900 })
  await signIn(page, 'coordenador@example.test')
  await menuItem(page, 'Provas').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Provas' })).toBeVisible()

  const newExamButton = page.getByRole('button', { name: 'Nova prova' }).first()
  await newExamButton.focus()
  await page.keyboard.press('Enter')

  const dialog = page.getByRole('dialog', { name: 'Nova prova' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Título da prova')).toBeFocused()
  await page.keyboard.type('Prova Teclado E2E')

  const cohortCheckbox = dialog.getByRole('checkbox', { name: new RegExp(cohortName) })
  let focusedCohort = false
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Tab')
    if (await cohortCheckbox.evaluate(element => element === document.activeElement)) {
      focusedCohort = true
      break
    }
  }
  expect(focusedCohort).toBe(true)
  await page.keyboard.press('Space')
  await expect(cohortCheckbox).toBeChecked()
  await expect(dialog.getByRole('button', { name: 'Criar e configurar estações' })).toBeEnabled()

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(newExamButton).toBeFocused()

  const searchInput = page.getByLabel('Buscar prova ou turma')
  await searchInput.fill(examTitle)
  const examRow = page.getByRole('button', { name: new RegExp(`^${examTitle} — `) })
  await expect(examRow).toBeVisible()

  let focusedRow = false
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('Tab')
    if (await examRow.evaluate(element => element === document.activeElement)) {
      focusedRow = true
      break
    }
  }
  expect(focusedRow).toBe(true)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Voltar para provas' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: examTitle })).toBeVisible()
  await captureCoverage(page)
})

test('avalia e conclui três estudantes consecutivos sem internet e sincroniza na coordenação mesmo após queda no envio', async ({ page, context, browser, baseURL }) => {
  const { examTitle, stationTitle, students } = await prepareExam(baseURL!, { open: true, studentCount: 3 })
  const [s1, s2, s3] = students

  await signIn(page, 'avaliador@example.test')
  const stationCard = page.getByRole('article').filter({ has: page.getByRole('heading', { name: stationTitle }) })
  await stationCard.getByRole('button', { name: /Iniciar estação|Continuar avaliação/ }).click()
  await page.getByRole('dialog', { name: stationTitle }).getByRole('button', { name: 'Abrir tela de avaliação' }).click()
  await expect(page.getByText(/Pronta para uso offline às/)).toBeVisible()
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)

  // Abre o primeiro estudante online e desliga a rede ainda na primeira ficha
  await page.getByRole('button', { name: new RegExp(s1.name) }).click()
  await page.getByRole('button', { name: 'Confirmar estudante' }).click()

  const identification = page.getByRole('group', { name: '1. Identificação segura' })
  const guidance = page.getByRole('group', { name: '2. Orientação de retorno' })
  const switchStudent = page.getByRole('button', { name: /Selecionar estudante\. Atual/ })
  const finish = page.getByRole('button', { name: 'Finalizar avaliação' })
  await expect(identification).toBeVisible()

  await context.setOffline(true)
  await expect(page.getByText('Sem conexão', { exact: true })).toBeVisible()
  await expect(switchStudent).toBeDisabled()

  // Estudante 1: resposta de 2 pts + resposta de 0 pts + observação + recarga offline
  await identification.getByText('Realizou', { exact: true }).click()
  await guidance.getByText('Não realizou', { exact: true }).click()
  await page.getByRole('textbox', { name: 'Observação adicional' }).fill('Observação offline aluno 1')
  await expect(switchStudent).toBeDisabled()
  await captureCoverage(page)
  await page.reload()

  await expect(identification.getByRole('radio', { name: /^Realizou/ })).toBeChecked()
  await expect(guidance.getByRole('radio', { name: /^Não realizou/ })).toBeChecked()
  await expect(page.getByRole('textbox', { name: 'Observação adicional' })).toHaveValue('Observação offline aluno 1')
  await expect(switchStudent).toBeDisabled()

  await finish.click()
  await page.getByRole('dialog', { name: 'Resumo da avaliação' }).getByRole('button', { name: 'Confirmar finalização' }).click()

  // Picker abre automaticamente após commit local; seleciona Estudante 2
  const picker = page.getByRole('dialog', { name: 'Selecionar estudante' })
  await expect(picker).toBeVisible()
  await expect(picker.getByText(/pendente de envio/i)).toBeVisible()
  await picker.getByRole('button', { name: new RegExp(s2.name) }).click()
  await picker.getByRole('button', { name: 'Abrir avaliação' }).click()

  // Estudante 2: 10,0 + observação
  await identification.getByText('Realizou', { exact: true }).click()
  await guidance.getByText('Realizou', { exact: true }).click()
  await page.getByRole('textbox', { name: 'Observação adicional' }).fill('Observação offline aluno 2')
  await finish.click()
  await page.getByRole('dialog', { name: 'Resumo da avaliação' }).getByRole('button', { name: 'Confirmar finalização' }).click()

  // Seleciona Estudante 3: 0,0
  await expect(picker).toBeVisible()
  await picker.getByRole('button', { name: new RegExp(s3.name) }).click()
  await picker.getByRole('button', { name: 'Abrir avaliação' }).click()
  await identification.getByText('Não realizou', { exact: true }).click()
  await guidance.getByText('Não realizou', { exact: true }).click()
  await finish.click()
  await page.getByRole('dialog', { name: 'Resumo da avaliação' }).getByRole('button', { name: 'Confirmar finalização' }).click()
  await expect(picker).toBeVisible()
  await picker.getByRole('button', { name: 'Voltar ao checklist' }).click()

  // Recarga offline mantém as 3 avaliações pendentes
  await expect(page.getByText(/3 avaliações pendentes de envio/)).toBeVisible()
  await captureCoverage(page)
  await page.reload()
  await expect(page.getByText(/3 avaliações pendentes de envio/)).toBeVisible()

  // Simula 1 queda ANTES do commit (s1) e 1 perda de confirmação DEPOIS do commit (s2)
  let s1Aborted = false
  let s2LostAck = false
  const forwardApi = await request.newContext({ ignoreHTTPSErrors: true })
  await page.route('**/offline-submissions/*', async route => {
    const req = route.request()
    const url = req.url()
    if (url.includes(`/assessments/${s1.id}/`) && !s1Aborted) {
      s1Aborted = true
      await route.abort('failed')
      return
    }
    if (url.includes(`/assessments/${s2.id}/`) && !s2LostAck) {
      s2LostAck = true
      const headers = req.headers()
      const committed = await forwardApi.fetch(url, {
        method: req.method(),
        headers: {
          authorization: headers.authorization,
          'content-type': headers['content-type'] ?? 'application/json',
        },
        data: req.postData() ?? undefined,
      })
      expect(committed.status()).toBe(200)
      await route.abort('failed')
      return
    }
    await route.continue()
  })

  try {
    await context.setOffline(false)
    await expect.poll(() => s1Aborted).toBe(true)
    await page.getByRole('button', { name: 'Enviar pendentes agora' }).click()
    await expect.poll(() => s2LostAck).toBe(true)
    await page.getByRole('button', { name: 'Enviar pendentes agora' }).click()

    // Todas as 3 confirmadas sem conflito
    await expect(page.getByText(/avaliaç(?:ão|ões) pendentes? de envio/)).toHaveCount(0, { timeout: 10000 })
    await expect(page.getByText(/com conflito/)).toHaveCount(0)
  } finally {
    await page.unroute('**/offline-submissions/*')
    await forwardApi.dispose()
  }
  await captureCoverage(page)

  // Confere na coordenação: 3 finalizadas, notas exatas (5,00 / 10,00 / 0,00) e zero duplicidade
  const coordination = await browser.newContext({ baseURL })
  try {
    const coordinator = await coordination.newPage()
    await signIn(coordinator, 'coordenador@example.test')
    await menuItem(coordinator, 'Provas').click()
    await coordinator.getByRole('button', { name: new RegExp(`^${examTitle} — Aberta — `) }).click()
    await expect(coordinator.getByRole('button', { name: 'Finalizadas 3' })).toBeVisible()
    await expect(coordinator.getByRole('row').filter({ hasText: s1.name })).toContainText('5,00')
    await expect(coordinator.getByRole('row').filter({ hasText: s2.name })).toContainText('10,00')
    await expect(coordinator.getByRole('row').filter({ hasText: s3.name })).toContainText('0,00')
    await captureCoverage(coordinator)
  } finally {
    await coordination.close()
  }
})

test('isola conflito de ocorrência sem travar outra ficha pendente e confirma saída com pendências', async ({ page, context, baseURL }) => {
  const { examId, stationId, stationTitle, students } = await prepareExam(baseURL!, { open: true, studentCount: 2 })
  const [s1, s2] = students

  await signIn(page, 'avaliador@example.test')
  const stationCard = page.getByRole('article').filter({ has: page.getByRole('heading', { name: stationTitle }) })
  await stationCard.getByRole('button', { name: /Iniciar estação|Continuar avaliação/ }).click()
  await page.getByRole('dialog', { name: stationTitle }).getByRole('button', { name: 'Abrir tela de avaliação' }).click()
  await expect(page.getByText(/Pronta para uso offline às/)).toBeVisible()
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)

  await page.getByRole('button', { name: new RegExp(s1.name) }).click()
  await page.getByRole('button', { name: 'Confirmar estudante' }).click()
  const identification = page.getByRole('group', { name: '1. Identificação segura' })
  const guidance = page.getByRole('group', { name: '2. Orientação de retorno' })
  const finish = page.getByRole('button', { name: 'Finalizar avaliação' })
  await expect(identification).toBeVisible()
  await context.setOffline(true)

  await identification.getByText('Realizou', { exact: true }).click()
  await guidance.getByText('Realizou', { exact: true }).click()
  await page.getByRole('textbox', { name: 'Observação adicional' }).fill('Ficha preservada em conflito')
  await finish.click()
  await page.getByRole('dialog', { name: 'Resumo da avaliação' }).getByRole('button', { name: 'Confirmar finalização' }).click()

  const picker = page.getByRole('dialog', { name: 'Selecionar estudante' })
  await expect(picker).toBeVisible()
  await picker.getByRole('button', { name: new RegExp(s2.name) }).click()
  await picker.getByRole('button', { name: 'Abrir avaliação' }).click()
  await identification.getByText('Realizou', { exact: true }).click()
  await guidance.getByText('Não realizou', { exact: true }).click()
  await finish.click()
  await page.getByRole('dialog', { name: 'Resumo da avaliação' }).getByRole('button', { name: 'Confirmar finalização' }).click()
  await expect(picker).toBeVisible()
  await picker.getByRole('button', { name: 'Voltar ao checklist' }).click()

  // Volta à estação para testar confirmação de logout com 2 pendências
  await page.getByRole('button', { name: 'Voltar às estações' }).click()
  await expect(page.getByText(/2 avaliações pendentes de envio/)).toBeVisible()
  await page.getByRole('button', { name: /Minha conta/ }).first().click()
  await page.getByRole('button', { name: 'Sair', exact: true }).click()
  const logoutDialog = page.getByRole('dialog', { name: 'Deseja sair da plataforma?' })
  await expect(logoutDialog).toBeVisible()
  await expect(logoutDialog).toContainText('2 avaliações pendentes')
  await logoutDialog.getByRole('button', { name: 'Continuar conectado' }).click()
  await expect(logoutDialog).toHaveCount(0)

  // Coordenação registra ocorrência ABSENT no aluno 1 antes da reconexão
  const api = await request.newContext({ baseURL, ignoreHTTPSErrors: true, failOnStatusCode: true })
  try {
    const loginResp = await api.post('/api/v1/auth/login', {
      headers: { Origin: baseURL!, 'X-OSCE-Intent': 'session' },
      data: { email: 'coordenador@example.test', password },
    })
    const { accessToken } = await loginResp.json()
    await api.put(`${management}/exams/${examId}/stations/${stationId}/students/${s1.id}/occurrence`, {
      headers: { Authorization: 'Bearer ' + accessToken },
      data: { kind: 'ABSENT', reason: 'Não compareceu à estação' },
    })

    // Reconecta: s1 entra em conflito preservado, s2 sincroniza normalmente!
    await context.setOffline(false)
    await expect(page.getByText(/1 avaliação com conflito preservada neste dispositivo/)).toBeVisible({ timeout: 10000 })
    await expect(page.getByText(/avaliaç(?:ão|ões) pendentes? de envio/)).toHaveCount(0)

    // Abre conflito de s1, verifica dados preservados somente leitura e descarta explicitamente
    await page.getByRole('button', { name: 'Ver conflito' }).click()
    await expect(page.getByText('Ocorrência registrada pela coordenação', { exact: true })).toBeVisible()
    await expect(page.getByText('Ficha preservada em conflito')).toBeVisible()
    await page.getByRole('button', { name: 'Descartar ficha local' }).click()
    await page.getByRole('dialog', { name: 'Descartar ficha em conflito?' }).getByRole('button', { name: 'Confirmar descarte' }).click()
    await expect(page.getByText(/com conflito/)).toHaveCount(0)

    // Confere resultados na API da coordenação: s2 finalizada (5.00), s1 ausente
    const resultsResp = await api.get(`${management}/exams/${examId}/results`, {
      headers: { Authorization: 'Bearer ' + accessToken },
    })
    const results = await resultsResp.json()
    expect(results.counts.finalized).toBe(1)
    expect(results.counts.absent).toBe(1)
  } finally {
    await api.dispose()
  }
  await captureCoverage(page)
})
