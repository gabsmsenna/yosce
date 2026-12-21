export function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`
}

export function formatPointUnit(value: number): string {
  return Math.abs(value) === 1 ? 'pt' : 'pts'
}

export function formatPoints(value: number, formatter: Intl.NumberFormat): string {
  return `${formatter.format(value)} ${formatPointUnit(value)}`
}
