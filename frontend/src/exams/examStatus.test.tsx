import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { EXAM_STATUS_META, ExamStatusBadge } from './examStatus'

describe('examStatus', () => {
  it('expoe rotulos e tokens de cor consistentes para os quatro estados', () => {
    expect(EXAM_STATUS_META.PREPARATION.label).toBe('Em preparação')
    expect(EXAM_STATUS_META.OPEN.label).toBe('Aberta')
    expect(EXAM_STATUS_META.CLOSED.label).toBe('Encerrada')
    expect(EXAM_STATUS_META.PUBLISHED.label).toBe('Publicada')

    expect(EXAM_STATUS_META.PREPARATION.badgeClass).toContain('bg-[#EBEFEF]')
    expect(EXAM_STATUS_META.PREPARATION.badgeClass).toContain('text-[#263E50]')

    expect(EXAM_STATUS_META.OPEN.badgeClass).toContain('bg-[#ECFDF5]')
    expect(EXAM_STATUS_META.OPEN.badgeClass).toContain('border-[#A7F3D0]')
    expect(EXAM_STATUS_META.OPEN.badgeClass).toContain('text-[#047857]')

    expect(EXAM_STATUS_META.CLOSED.badgeClass).toContain('bg-[#FFFBEB]')
    expect(EXAM_STATUS_META.CLOSED.badgeClass).toContain('border-[#FDE68A]')
    expect(EXAM_STATUS_META.CLOSED.badgeClass).toContain('text-[#92400E]')

    expect(EXAM_STATUS_META.PUBLISHED.badgeClass).toContain('bg-[#E7EEF1]')
    expect(EXAM_STATUS_META.PUBLISHED.badgeClass).toContain('border-[#C4D4DB]')
    expect(EXAM_STATUS_META.PUBLISHED.badgeClass).toContain('text-[#263E50]')
  })

  it('renderiza badge com ponto decorativo e rotulo textual acessivel', () => {
    render(
      <div>
        <ExamStatusBadge status="PREPARATION" />
        <ExamStatusBadge status="OPEN" />
        <ExamStatusBadge status="CLOSED" />
        <ExamStatusBadge status="PUBLISHED" />
      </div>,
    )

    const openBadge = screen.getByText('Aberta')
    expect(openBadge).toHaveClass('bg-[#ECFDF5]', 'border-[#A7F3D0]', 'text-[#047857]')
    expect(openBadge.querySelector('[aria-hidden="true"]')).toBeInTheDocument()

    expect(screen.getByText('Em preparação')).toHaveClass('bg-[#EBEFEF]', 'text-[#263E50]')
    expect(screen.getByText('Encerrada')).toHaveClass('bg-[#FFFBEB]', 'border-[#FDE68A]', 'text-[#92400E]')
    expect(screen.getByText('Publicada')).toHaveClass('bg-[#E7EEF1]', 'border-[#C4D4DB]', 'text-[#263E50]')
  })
})
