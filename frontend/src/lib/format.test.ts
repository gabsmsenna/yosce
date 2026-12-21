import { describe, expect, it } from 'vitest'
import { formatPoints, pluralize } from './format'

describe('formatação pt-BR', () => {
  it('aplica pluralização natural para singular, plural e zero', () => {
    expect(pluralize(0, 'estação configurada', 'estações configuradas')).toBe('0 estações configuradas')
    expect(pluralize(1, 'estação configurada', 'estações configuradas')).toBe('1 estação configurada')
    expect(pluralize(2, 'estação configurada', 'estações configuradas')).toBe('2 estações configuradas')
  })

  it('usa pt apenas para 1 e pts para os demais valores', () => {
    const formatter = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })
    expect(formatPoints(0, formatter)).toBe('0,0 pts')
    expect(formatPoints(0.5, formatter)).toBe('0,5 pts')
    expect(formatPoints(1, formatter)).toBe('1,0 pt')
    expect(formatPoints(2, formatter)).toBe('2,0 pts')
  })
})
