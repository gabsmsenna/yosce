import { randomUUID } from 'node:crypto'
import { expect, request, test, type Page } from '@playwright/test'
import { writeSnapshot } from '../coverage/capture.mjs'

const password = process.env.OSCE_FIXTURE_PASSWORD ?? 'osce-avaliacao-demo'
const management = '/api/v1/institutions/1/management'

async function prepareExam(origin: string, { open = false, withPeer = false } = {}) {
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
    const student = await write('/students', 'POST', { name: 'Estudante E2E ' + tag, registration: 'E2E-' + tag })
    const peer = withPeer
      ? await write('/students', 'POST', { name: 'Segundo estudante ' + tag, registration: 'E2E-P-' + tag })
      : undefined
    const cohort = await write('/cohorts', 'POST', {
      name: 'Turma E2E ' + tag, academicTerm: '2026.2', coursePeriod: 6, studentIds: peer ? [student.id, peer.id] : [student.id],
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
      examTitle: String(exam.title), studentName: String(student.name), stationTitle: String(station.title),
      cohortName: String(cohort.name),
      peerName: peer?.name as string | undefined,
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
    await expect(page.getByText('Reconecte para finalizar.')).toBeVisible()
    await guidance.getByText('Não realizou', { exact: true }).click()
    await expect(page.getByText('Rascunho salvo neste dispositivo')).toBeVisible()
    await captureCoverage(page)
    await page.reload()
    await expect(firstAnswer).toBeChecked()
    await expect(secondAnswer).toBeChecked()
    await expect(page.getByText('Rascunho salvo neste dispositivo')).toBeVisible()
    await expect(finish).toBeDisabled()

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
    await expect(page.getByText('Reconecte para finalizar.')).toBeVisible()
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
  await expect(page.getByText('Reconecte para finalizar.')).toBeVisible()
  const criterion = page.getByRole('group', { name: '1. Identificação segura' })
  await criterion.getByText('Realizou', { exact: true }).click()
  await expect(page.getByText('Rascunho salvo neste dispositivo')).toBeVisible()
  await page.clock.fastForward('31:00')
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
