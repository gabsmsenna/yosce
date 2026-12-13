import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { AssessmentWorkspace, EvaluationReview, evaluationSummary } from './AssessmentWorkspace'
import type { Assessment } from './api'

const options = [
  { id: 1, label: 'Não realizou', points: 0 },
  { id: 2, label: 'Parcial', points: 1 },
  { id: 3, label: 'Realizou', points: 2 },
]
const draft: Assessment = {
  station: { id: 1, title: 'Acolhimento', examTitle: 'Prova prática', status: 'OPEN', version: 1 },
  student: { id: 2, name: 'Estudante de teste', registration: 'T-02' },
  criteria: [
    { position: 1, label: 'Identificação', options },
    { position: 2, label: 'Orientação', options },
    { position: 3, label: 'Despedida', options },
  ],
  answers: {},
  finalizedAt: null,
  revision: 0,
  score: null,
}

describe('avaliação de estação', () => {
  it('mantém os critérios pendentes no máximo e arredonda a nota parcial', () => {
    expect(evaluationSummary({ ...draft, answers: { 1: 2, 2: 99 } })).toEqual({
      answered: 1,
      score: 1.67,
      groups: { complete: { count: 0, cents: 0 }, partial: { count: 1, cents: 100 }, zero: { count: 0, cents: 0 } },
    })
  })

  it('conta uma resposta de zero ponto como respondida e agrupa os pontos', () => {
    expect(evaluationSummary({ ...draft, answers: { 1: 3, 2: 2, 3: 1 } })).toEqual({
      answered: 3,
      score: 5,
      groups: { complete: { count: 1, cents: 200 }, partial: { count: 1, cents: 100 }, zero: { count: 1, cents: 0 } },
    })
  })

  it('mostra o rascunho retomado, permite responder offline e bloqueia a finalização', async () => {
    const view = { ...draft, answers: { 1: 2 } }
    const onAnswer = vi.fn()
    const onConfirm = vi.fn()
    const user = userEvent.setup()
    render(<AssessmentWorkspace
      assessment={view} summary={evaluationSummary(view)}
      busy={false} locked={false} connected={false} finalized={false} closed={false} saving={false}
      pendingPositions={new Set([1])} saveStatus="Rascunho salvo neste dispositivo"
      backLabel="Voltar às estações" leaveBlocked={false} switchBlocked
      onBack={vi.fn()} onSelectStudent={vi.fn()} onAnswer={onAnswer} onConfirm={onConfirm}
      canFinalize={false} finalizationHint="Reconecte para finalizar."
    />)

    const firstCriterion = screen.getByRole('group', { name: '1. Identificação' })
    expect(within(firstCriterion).getByRole('radio', { name: /^Parcial/ })).toBeChecked()
    expect(within(firstCriterion).getByText('Salvo neste dispositivo')).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Rascunho salvo neste dispositivo')
    const finish = screen.getByRole('button', { name: 'Finalizar avaliação' })
    expect(finish).toBeDisabled()
    expect(finish).toHaveAccessibleDescription('Reconecte para finalizar.')
    await user.click(within(screen.getByRole('group', { name: '2. Orientação' })).getByRole('radio', { name: /^Realizou/ }))
    expect(onAnswer).toHaveBeenCalledOnce()
    expect(onAnswer).toHaveBeenCalledWith(2, 3)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('apresenta nota e observação na revisão e exige confirmação explícita', async () => {
    const view = { ...draft, answers: { 1: 3, 2: 2, 3: 1 } }
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    const props = {
      assessment: view, summary: evaluationSummary(view), notes: '  Orientou o retorno.  ',
      busy: false, onCancel: vi.fn(), onSubmit,
    }
    const { rerender } = render(<EvaluationReview {...props} blocked error="Rascunho alterado em outro dispositivo." />)
    const dialog = screen.getByRole('dialog', { name: 'Resumo da avaliação' })
    expect(within(dialog).getByText('5,0')).toBeVisible()
    expect(within(dialog).getByText('Orientou o retorno.')).toBeVisible()
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Rascunho alterado em outro dispositivo.')
    expect(within(dialog).getByRole('button', { name: 'Confirmar finalização' })).toBeDisabled()
    expect(onSubmit).not.toHaveBeenCalled()

    rerender(<EvaluationReview {...props} blocked={false} error="" />)
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar finalização' }))
    expect(onSubmit).toHaveBeenCalledOnce()
  })
})
