import { useState } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { ConfiguredExam } from '@/api'
import { ExamList } from './ExamList'
import type { ExamStatusFilter } from './examRow'

function StatefulExamList({
  exams,
  cohorts: cohortList,
  onSelectExam,
  onOpenNewExam,
}: {
  exams: ConfiguredExam[]
  cohorts: { id: number; name: string; code?: string | null }[]
  onSelectExam: (examId: number) => void
  onOpenNewExam: () => void
}) {
  const [filter, setFilter] = useState<ExamStatusFilter>('ALL')
  const [query, setQuery] = useState('')
  return (
    <ExamList
      exams={exams}
      cohorts={cohortList}
      filter={filter}
      onFilterChange={setFilter}
      query={query}
      onQueryChange={setQuery}
      onSelectExam={onSelectExam}
      onOpenNewExam={onOpenNewExam}
    />
  )
}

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
      <StatefulExamList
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

    const prepRowButton = screen.getByRole('button', {
      name: 'OSCE Clínica — Em preparação — Adicionar estação',
    })
    expect(within(prepRowButton).getByText('Falta configurar')).toBeVisible()
    expect(within(prepRowButton).getByText('0 estações', { selector: 'div' })).toBeInTheDocument()

    const openRowButton = screen.getByRole('button', {
      name: 'OSCE Pediatria — Aberta — Acompanhar avaliações',
    })
    await user.click(openRowButton)
    expect(onSelectExam).toHaveBeenCalledWith(1)
  })

  it('mantem contagem de estacoes separada e nao truncavel com multiplas turmas', () => {
    render(
      <StatefulExamList
        exams={[
          makeExam({
            id: 3,
            title: 'OSCE Urgência',
            status: 'PREPARATION',
            cohortIds: [10, 20],
            stationCount: 1,
            studentCount: 3,
          }),
        ]}
        cohorts={cohorts}
        onSelectExam={vi.fn()}
        onOpenNewExam={vi.fn()}
      />,
    )

    const rowButton = screen.getByRole('button', {
      name: 'OSCE Urgência — Em preparação — Abrir prova',
    })
    const metadata = within(rowButton).getByTitle('Turma Clínica A, Turma Pediatria B · 1 estação')
    expect(metadata).toBeVisible()
    expect(metadata).toHaveClass('inline-flex', 'max-w-full')
    expect(within(rowButton).getByText('Turma Clínica A, Turma Pediatria B')).toHaveClass('min-w-0', 'truncate')
    expect(within(rowButton).getByText('1 estação')).toHaveClass('shrink-0')
    expect(within(rowButton).getByText('Pronta para abrir')).toBeVisible()
    expect(within(rowButton).getByText('3 estudantes elegíveis')).toBeInTheDocument()
  })

  it('aplica estilos mobile corretos nas pilulas de filtro ativa e inativas', async () => {
    const user = userEvent.setup()

    render(
      <StatefulExamList
        exams={[
          makeExam({ id: 1, title: 'OSCE Clínica', status: 'PREPARATION' }),
          makeExam({ id: 2, title: 'OSCE Pediatria', status: 'OPEN' }),
        ]}
        cohorts={cohorts}
        onSelectExam={vi.fn()}
        onOpenNewExam={vi.fn()}
      />,
    )

    const allPill = screen.getByRole('button', { name: /Todas\s*2/i })
    const openPill = screen.getByRole('button', { name: /Abertas\s*1/i })

    expect(allPill).toHaveAttribute('aria-pressed', 'true')
    expect(allPill).toHaveClass('border', 'border-[#23374D]', 'bg-[#23374D]', 'text-white')
    expect(openPill).toHaveAttribute('aria-pressed', 'false')
    expect(openPill).toHaveClass('border', 'border-[#D6DFE3]', 'bg-card', 'text-[#49606E]')

    await user.click(openPill)

    expect(openPill).toHaveAttribute('aria-pressed', 'true')
    expect(openPill).toHaveClass('border', 'border-[#23374D]', 'bg-[#23374D]', 'text-white')
    expect(allPill).toHaveAttribute('aria-pressed', 'false')
    expect(allPill).toHaveClass('border', 'border-[#D6DFE3]', 'bg-card', 'text-[#49606E]')
  })

  it('exibe os tres estados vazios: sem provas, filtro vazio e busca sem resultado', async () => {
    const user = userEvent.setup()
    const onOpenNewExam = vi.fn()

    const { rerender } = render(
      <StatefulExamList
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
      <StatefulExamList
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
