import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { EXAM_STATUS_META, ExamStatusBadge } from './examStatus'

describe('examStatus', () => {
  it('expoe rotulos e tokens de cor consistentes para os quatro estados', () => {
    expect(EXAM_STATUS_META.PREPARATION.label).toBe('Em preparação')
    expect(EXAM_STATUS_META.OPEN.label).toBe('Aberta')
    expect(EXAM_STATUS_META.CLOSED.label).toBe('Encerrada')
    expect(EXAM_STATUS_META.PUBLISHED.label).toBe('Publicada')

    expect(EXAM_STATUS_META.PREPARATION.badgeClass).toBe('bg-secondary text-foreground')
    expect(EXAM_STATUS_META.OPEN.badgeClass).toBe('bg-success-soft text-success')
    expect(EXAM_STATUS_META.CLOSED.badgeClass).toBe('bg-warning-soft text-warning')
    expect(EXAM_STATUS_META.PUBLISHED.badgeClass).toBe('bg-accent text-primary')
  })

  it('renderiza badge com rotulo textual acessivel', () => {
    render(
      <div>
        <ExamStatusBadge status="PREPARATION" />
        <ExamStatusBadge status="OPEN" />
        <ExamStatusBadge status="CLOSED" />
        <ExamStatusBadge status="PUBLISHED" />
      </div>,
    )

    const openBadge = screen.getByText('Aberta')
    expect(openBadge).toHaveClass('bg-success-soft', 'text-success')

    expect(screen.getByText('Em preparação')).toHaveClass('bg-secondary', 'text-foreground')
    expect(screen.getByText('Encerrada')).toHaveClass('bg-warning-soft', 'text-warning')
    expect(screen.getByText('Publicada')).toHaveClass('bg-accent', 'text-primary')
  })
})
