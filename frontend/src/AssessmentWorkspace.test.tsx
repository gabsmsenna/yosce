import { act, render, screen, within } from '@testing-library/react'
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
      saveStatus="Rascunho salvo neste dispositivo"
      backLabel="Voltar às estações" leaveBlocked={false} switchBlocked
      onBack={vi.fn()} onSelectStudent={vi.fn()} onAnswer={onAnswer} onConfirm={onConfirm}
      canFinalize={false} finalizationHint="Reconecte para finalizar."
    />)

    const firstCriterion = screen.getByRole('group', { name: '1. Identificação' })
    expect(within(firstCriterion).getByRole('radio', { name: /^Parcial/ })).toBeChecked()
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

  it('permite tentar novamente sem exibir badge de conexão quando a API falha', async () => {
    const onRetryConnection = vi.fn()
    const user = userEvent.setup()
    render(<AssessmentWorkspace
      assessment={draft} summary={evaluationSummary(draft)}
      busy={false} locked={false} connected connectionState="server-unavailable" onRetryConnection={onRetryConnection}
      finalized={false} closed={false} saving={false}
      saveStatus="Salvamento sem confirmação"
      backLabel="Voltar às estações" leaveBlocked switchBlocked
      onBack={vi.fn()} onSelectStudent={vi.fn()} onAnswer={vi.fn()} onConfirm={vi.fn()}
      canFinalize={false} finalizationHint="Recarregue para conferir as respostas."
    />)

    expect(screen.queryByText('Servidor indisponível')).not.toBeInTheDocument()
    expect(screen.queryByText('Online')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Tentar novamente/i }))
    expect(onRetryConnection).toHaveBeenCalledOnce()
  })

  it('exibe Sem respostas e — / 10 no rascunho vazio e só mostra 0,0 / 10 após marcação explícita de zero', () => {
    const emptyProps = {
      busy: false,
      locked: false,
      connected: true,
      finalized: false,
      closed: false,
      saving: false,
      backLabel: 'Voltar às estações',
      leaveBlocked: false,
      switchBlocked: false,
      onBack: vi.fn(),
      onSelectStudent: vi.fn(),
      onAnswer: vi.fn(),
      onConfirm: vi.fn(),
      canFinalize: false,
      finalizationHint: 'Responda aos critérios pendentes.',
    }

    const { rerender } = render(
      <AssessmentWorkspace assessment={draft} summary={evaluationSummary(draft)} {...emptyProps} />,
    )

    expect(screen.getByText('Sem respostas')).toBeVisible()
    expect(screen.queryByText('Online')).not.toBeInTheDocument()
    expect(screen.queryByText('Nota parcial')).not.toBeInTheDocument()
    expect(screen.getByText('—')).toHaveTextContent('— / 10')
    expect(screen.queryByText('0,0')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveClass('sm:text-sm')
    expect(screen.getByText('Responda aos critérios pendentes.')).toHaveClass('sm:text-sm')

    const zeroAnswered = { ...draft, answers: { 1: 1 } }
    rerender(
      <AssessmentWorkspace assessment={zeroAnswered} summary={evaluationSummary(zeroAnswered)} {...emptyProps} />,
    )

    expect(screen.getByText('1 de 3 critérios respondidos')).toBeVisible()
    expect(screen.getByText('Nota parcial')).toBeVisible()
    expect(screen.getByText('0,0')).toHaveTextContent('0,0 / 10')
  })

  it('mantém o rodapé estável em envios rápidos e evita piscar nos envios demorados', () => {
    vi.useFakeTimers()
    try {
      const props = {
        assessment: draft, summary: evaluationSummary(draft),
        busy: false, locked: false, connected: true, finalized: false, closed: false, saving: true,
        backLabel: 'Voltar às estações', leaveBlocked: true, switchBlocked: true, canFinalize: false,
        onBack: vi.fn(), onSelectStudent: vi.fn(), onAnswer: vi.fn(), onConfirm: vi.fn(),
      }
      const { rerender } = render(<AssessmentWorkspace {...props} awaitingAnswerConfirmation />)
      const status = screen.getByRole('status')
      act(() => vi.advanceTimersByTime(500))
      expect(status).toHaveTextContent('Salvamento automático')
      rerender(<AssessmentWorkspace {...props} />)
      act(() => vi.advanceTimersByTime(600))
      expect(status).toHaveTextContent('Salvamento automático')

      rerender(<AssessmentWorkspace {...props} awaitingAnswerConfirmation />)
      act(() => vi.advanceTimersByTime(600))
      expect(status).toHaveTextContent('Salvando respostas…')
      rerender(<AssessmentWorkspace {...props} />)
      act(() => vi.advanceTimersByTime(399))
      expect(status).toHaveTextContent('Salvando respostas…')
      act(() => vi.advanceTimersByTime(1))
      expect(status).toHaveTextContent('Salvamento automático')
    } finally {
      vi.useRealTimers()
    }
  })

  it('diferencia visualmente o modo somente leitura em avaliação finalizada com banner de consulta', () => {
    const finalizedView: Assessment = {
      ...draft,
      answers: { 1: 3, 2: 2, 3: 1 },
      finalizedAt: '2026-12-20T21:00:00Z',
      score: 5,
    }
    render(
      <AssessmentWorkspace
        assessment={finalizedView}
        summary={evaluationSummary(finalizedView)}
        busy={false}
        locked
        connected
        finalized
        closed={false}
        saving={false}
        saveStatus="Finalização confirmada pelo servidor"
        backLabel="Voltar às estações"
        leaveBlocked={false}
        switchBlocked={false}
        onBack={vi.fn()}
        onSelectStudent={vi.fn()}
        onAnswer={vi.fn()}
        onConfirm={vi.fn()}
        canFinalize={false}
      />,
    )

    expect(screen.getByText(/Avaliação finalizada — registro disponível apenas para consulta/i)).toBeVisible()
    expect(screen.getByText('Nota final')).toBeVisible()

    const firstCriterion = screen.getByRole('group', { name: '1. Identificação' })
    const selectedLabel = within(firstCriterion).getByRole('radio', { name: /^Realizou/ }).closest('label')!
    const unselectedLabel = within(firstCriterion).getByRole('radio', { name: /^Parcial/ }).closest('label')!

    expect(selectedLabel).toHaveClass('bg-station-action', 'text-white')
    expect(unselectedLabel).toHaveClass('bg-muted/50', 'text-muted-foreground', 'border-border/60', 'cursor-default')
    expect(unselectedLabel).not.toHaveClass('cursor-pointer', 'bg-card')
    expect(within(firstCriterion).getByText('1,0 pt')).toBeVisible()
    expect(within(firstCriterion).getAllByText('2,0 pts').length).toBeGreaterThan(0)
  })
})
