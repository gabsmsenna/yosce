import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { ConfiguredExam } from '@/api'
import { ExamList } from './ExamList'

function makeExam(overrides: Partial<ConfiguredExam> = {}): ConfiguredExam {
  return {
    id: 1,
    title: 'OSCE Clínica Médica',
    status: 'PREPARATION',
    cohortIds: [10],
    studentCount: 12,
    stationCount: 2,
    assessments: { expected: 0, finalized: 0, absent: 0, cancelled: 0 },
    latestPublication: null,
    ...overrides,
  }
}

const cohorts = [
  { id: 10, name: 'Turma Clínica A', code: 'MED-6A' },
  { id: 20, name: 'Turma Pediatria B', code: 'PED-8B' },
]

describe('ExamList', () => {
  it('renderiza cabecalho, filtros com contagem, busca acessivel e linhas clicaveis com progressbar', async () => {
    const user = userEvent.setup()
    const onSelectExam = vi.fn()
    const onOpenNewExam = vi.fn()

    const exams: ConfiguredExam[] = [
      makeExam({
        id: 1,
        title: 'OSCE Pediatria',
        status: 'OPEN',
        cohortIds: [20],
        stationCount: 2,
        studentCount: 5,
        assessments: { expected: 10, finalized: 6, absent: 1, cancelled: 0 },
      }),
      makeExam({
        id: 2,
        title: 'OSCE Clínica',
        status: 'PREPARATION',
        cohortIds: [10],
        stationCount: 0,
        studentCount: 8,
      }),
    ]

    render(
      <ExamList
        exams={exams}
        cohorts={cohorts}
        onSelectExam={onSelectExam}
        onOpenNewExam={onOpenNewExam}
      />,
    )

    expect(screen.getByRole('heading', { level: 1, name: 'Provas' })).toBeVisible()
    expect(
      screen.getByText('Acompanhe as provas da instituição e veja o que cada uma precisa a seguir.'),
    ).toBeVisible()

    await user.click(screen.getByRole('button', { name: /Nova prova/i }))
    expect(onOpenNewExam).toHaveBeenCalledTimes(1)

    expect(screen.getByRole('button', { name: /Todas\s*2/i })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /Abertas\s*1/i })).toHaveAttribute('aria-pressed', 'false')

    const progress = screen.getByRole('progressbar')
    expect(progress).toHaveAttribute('aria-valuenow', '7')
    expect(progress).toHaveAttribute('aria-valuemin', '0')
    expect(progress).toHaveAttribute('aria-valuemax', '10')

    const openRowButton = screen.getByRole('button', {
      name: 'OSCE Pediatria — Aberta — Acompanhar avaliações',
    })
    await user.click(openRowButton)
    expect(onSelectExam).toHaveBeenCalledWith(1)
  })

  it('exibe os tres estados vazios: sem provas, filtro vazio e busca sem resultado', async () => {
    const user = userEvent.setup()
    const onOpenNewExam = vi.fn()

    const { rerender } = render(
      <ExamList
        exams={[]}
        cohorts={cohorts}
        onSelectExam={vi.fn()}
        onOpenNewExam={onOpenNewExam}
      />,
    )

    expect(screen.getByText('Nenhuma prova cadastrada')).toBeVisible()
    const emptyCta = within(screen.getByTestId('exam-list-empty')).getByRole('button', { name: /Nova prova/i })
    await user.click(emptyCta)
    expect(onOpenNewExam).toHaveBeenCalledTimes(1)

    rerender(
      <ExamList
        exams={[makeExam({ id: 1, title: 'OSCE Clínica', status: 'PREPARATION' })]}
        cohorts={cohorts}
        onSelectExam={vi.fn()}
        onOpenNewExam={onOpenNewExam}
      />,
    )

    await user.click(screen.getByRole('button', { name: /Publicadas\s*0/i }))
    expect(screen.getByText('Nenhuma prova nesta situação')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Ver todas as provas' }))
    expect(screen.getByRole('button', { name: /OSCE Clínica/ })).toBeVisible()

    const search = screen.getByLabelText('Buscar prova ou turma')
    await user.type(search, 'inexistente')
    expect(screen.getByText('Nenhuma prova encontrada')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Limpar busca e filtros' }))
    expect(search).toHaveValue('')
    expect(screen.getByRole('button', { name: /OSCE Clínica/ })).toBeVisible()
  })
})
