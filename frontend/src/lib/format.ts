export function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`
}

export function formatPointUnit(value: number): string {
  return Math.abs(value) === 1 ? 'pt' : 'pts'
}

export function formatPoints(value: number, formatter: Intl.NumberFormat): string {
  return `${formatter.format(value)} ${formatPointUnit(value)}`
}

export function formatScore(value: number): string {
  return value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function normalizeSearch(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR')
}
