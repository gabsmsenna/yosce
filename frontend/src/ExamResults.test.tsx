import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import ExamResults from './ExamResults'
import { HttpError, signedRequest } from './session'

vi.mock('./session', async importOriginal => ({
  ...await importOriginal<typeof import('./session')>(),
  signedRequest: vi.fn(),
}))

const exam = { id: 7, title: 'Prova prática', status: 'OPEN' as const }
const examPath = '/institutions/1/management/exams/7'
const occurrencePath = examPath + '/stations/4/students/2/occurrence'
const pendingCell = { stationId: 4, status: 'PENDING', score: null, occurrence: null }
const student = {
  studentId: 2, name: 'Estudante teste', registration: 'P-02',
  status: 'INCOMPLETE', finalScore: null, stations: [pendingCell],
}
const openResults = {
  exam, counts: { expected: 1, finalized: 0, drafts: 0, pending: 1, absent: 0, cancelled: 0 },
  stations: [{ id: 4, title: 'Orientação', weight: 1 }],
  students: [student], publications: [], needsRepublication: false,
}
const request = vi.mocked(signedRequest)

beforeEach(() => {
  request.mockReset()
})

function renderResults() {
  const onSessionEnded = vi.fn()
  render(<ExamResults tenant={1} exam={exam} onExamUpdated={vi.fn()} onSessionEnded={onSessionEnded} />)
  return { onSessionEnded, user: userEvent.setup() }
}

it('avisa sobre pendências e permite cancelar o encerramento sem gravar', async () => {
  request.mockResolvedValueOnce(openResults).mockResolvedValueOnce(undefined).mockResolvedValueOnce([])
  const { user } = renderResults()
  await user.click(await screen.findByRole('button', { name: 'Encerrar prova' }))
  expect(screen.getByText(/0 rascunhos e 1 avaliação pendente/)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(screen.queryByRole('button', { name: 'Confirmar encerramento' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Publicar resultados' })).not.toBeInTheDocument()
  expect(request).toHaveBeenCalledTimes(3)
})

it('preserva a justificativa após falha e registra cancelamento sem atribuir nota zero', async () => {
  const reason = 'Estação cancelada pela coordenação.'
  request.mockResolvedValueOnce(openResults).mockResolvedValueOnce(undefined).mockResolvedValueOnce([])
    .mockRejectedValueOnce(new HttpError(409, 'A ocorrência não foi registrada.'))
    .mockResolvedValueOnce({
      ...openResults,
      counts: { ...openResults.counts, pending: 0, cancelled: 1 },
      students: [{ ...student, status: 'ABSENT', stations: [{
        ...pendingCell, status: 'CANCELLED', occurrence: { kind: 'CANCELLED', reason },
      }] }],
    }).mockResolvedValueOnce([])
  const { user } = renderResults()
  await user.click(await screen.findByRole('button', { name: 'Ocorrência' }))
  await user.selectOptions(screen.getByLabelText('Tipo'), 'CANCELLED')
  const reasonInput = screen.getByLabelText('Motivo')
  await user.click(screen.getByRole('button', { name: 'Salvar ocorrência' }))
  expect(request).toHaveBeenCalledTimes(3)
  await user.type(reasonInput, reason)
  await user.click(screen.getByRole('button', { name: 'Salvar ocorrência' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('A ocorrência não foi registrada.')
  expect(reasonInput).toHaveValue(reason)

  await user.click(screen.getByRole('button', { name: 'Salvar ocorrência' }))
  expect(await screen.findByText('Canceladas: 1')).toBeVisible()
  const row = screen.getByRole('row', { name: /Estudante teste/ })
  expect(within(row).getAllByRole('cell')[2]).toHaveTextContent('—')
  expect(within(row).getByText(reason)).toBeVisible()
  expect(screen.queryByLabelText('Motivo')).not.toBeInTheDocument()
  expect(request).toHaveBeenCalledWith(occurrencePath, 'PUT', { kind: 'CANCELLED', reason })
})

it('exibe a sessão expirada quando o servidor rejeita a consulta', async () => {
  request.mockRejectedValue(new HttpError(401, 'Entre novamente para continuar.'))
  const { onSessionEnded } = renderResults()
  expect(await screen.findByText('Entre novamente para continuar.')).toBeVisible()
  expect(onSessionEnded).toHaveBeenCalledWith('Entre novamente para continuar.')
})

it('retifica uma avaliação publicada com justificativa e libera a republicação', async () => {
  const published = {
    ...openResults,
    exam: { ...exam, status: 'PUBLISHED' },
    counts: { ...openResults.counts, pending: 0, finalized: 1 },
    students: [{ ...student, status: 'COMPLETE', finalScore: 5, stations: [{
      ...pendingCell, status: 'FINALIZED', score: 5, rectificationCount: 0,
    }] }],
  }
  const detail = {
    stationId: 4, stationTitle: 'Orientação', studentId: 2, studentName: student.name,
    studentRegistration: student.registration, examinerName: 'Avaliador de teste', score: 5,
    answers: { 1: 1 }, rectifications: [],
    criteria: [{ position: 1, label: 'Orienta o retorno', options: [
      { id: 1, label: 'Parcial', points: 1 }, { id: 2, label: 'Integral', points: 2 },
    ] }],
  }
  const reason = 'A banca confirmou a orientação integral.'
  const updated = {
    ...detail, score: 10, answers: { 1: 2 },
    rectifications: [{ id: 1, previousScore: 5, newScore: 10, reason, rectifiedAt: '2026-12-13T10:00:00Z' }],
  }
  const republish = { ...published, exam: { ...exam, status: 'CLOSED' }, needsRepublication: true }
  request.mockResolvedValueOnce(published).mockResolvedValueOnce(undefined).mockResolvedValueOnce([])
    .mockResolvedValueOnce(detail).mockResolvedValueOnce(updated)
    .mockResolvedValueOnce(republish).mockResolvedValueOnce(undefined).mockResolvedValueOnce([])
  const { user } = renderResults()

  await user.click(await screen.findByRole('button', { name: 'Retificar' }))
  await user.click(await screen.findByRole('button', { name: 'Integral (2 pt)' }))
  const confirm = screen.getByRole('button', { name: 'Confirmar retificação' })
  await user.click(confirm)
  expect(request).toHaveBeenCalledTimes(4)
  await user.type(screen.getByLabelText('Motivo da retificação'), reason)
  await user.click(confirm)

  expect(await screen.findByRole('button', { name: 'Publicar nova versão' })).toBeVisible()
  expect(screen.getByText('5,00 → 10,00')).toBeVisible()
  expect(screen.getByText(reason)).toBeVisible()
  expect(request).toHaveBeenCalledWith(examPath + '/stations/4/students/2/rectifications', 'POST', {
    answers: { 1: 2 }, reason,
  })
})
