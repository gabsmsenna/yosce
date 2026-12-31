import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { searchable } from './ExaminerDashboard'
import type { PickerStudent } from './AssessmentWorkspace'

export const studentFilters = ['Todos', 'Pendentes', 'Avaliados', 'Outros'] as const
export type StudentFilter = typeof studentFilters[number]

function presentation(item: PickerStudent) {
  switch (item.pickerStatus) {
    case 'editing':
      return { filter: 'Pendentes', order: 0, label: 'Em andamento', action: 'Continuar', variant: 'warning' } as const
    case 'pending':
      return { filter: 'Avaliados', order: 2, label: 'Avaliado · envio pendente', action: 'Ver envio', variant: 'warning' } as const
    case 'confirmed':
      return { filter: 'Avaliados', order: 2, label: 'Avaliado', action: 'Ver avaliação', variant: 'success' } as const
    case 'conflict':
      return { filter: 'Outros', order: 1, label: 'Conflito', action: 'Revisar', variant: 'destructive' } as const
    case 'occurrence':
      return { filter: 'Outros', order: 3, label: item.occurrenceKind === 'CANCELLED' ? 'Cancelado' : 'Ausente', action: '', variant: 'outline' } as const
    case 'other_examiner':
      return { filter: 'Outros', order: 3, label: 'Outro avaliador', action: '', variant: 'outline' } as const
    default:
      return { filter: 'Pendentes', order: 0, label: 'Pendente', action: 'Avaliar', variant: 'outline' } as const
  }
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

export function StationStudentList({ students, query, filter, connected, busy, selectedId, onFilter, onSelect }: {
  students: PickerStudent[]
  query: string
  filter: StudentFilter
  connected: boolean
  busy: boolean
  selectedId?: number
  onFilter: (filter: StudentFilter) => void
  onSelect: (student: PickerStudent) => void
}) {
  const rows = students.map(item => ({ item, ...presentation(item) }))
  const evaluated = rows.filter(row => row.filter === 'Avaliados').length
  const pending = rows.filter(row => row.filter === 'Pendentes').length
  const awaitingSync = students.filter(item => item.pickerStatus === 'pending').length
  const term = searchable(query.trim())
  const visibleRows = rows.filter(({ item, filter: group }) =>
    (filter === 'Todos' || group === filter) &&
    [item.student.name, item.student.registration].some(value => searchable(value).includes(term)),
  ).sort((a, b) => a.order - b.order ||
    collator.compare(a.item.student.name, b.item.student.name) ||
    collator.compare(a.item.student.registration, b.item.student.registration) ||
    a.item.student.id - b.item.student.id)

  return (
    <div className="space-y-3">
      <div role="status" className="space-y-1 text-sm">
        <p className="font-semibold">{evaluated} de {students.length} avaliados</p>
        <p className="text-muted-foreground">
          {pending} {pending === 1 ? 'pendente' : 'pendentes'}
          {awaitingSync > 0 && ` · ${awaitingSync} ${awaitingSync === 1 ? 'aguarda' : 'aguardam'} envio`}
        </p>
        <progress className="block h-2 w-full accent-[var(--station-action)]" aria-label="Progresso da estação" value={evaluated} max={students.length} />
      </div>
      <div role="group" aria-label="Filtrar por status" className="flex flex-wrap gap-2">
        {studentFilters.map(value => (
          <Button key={value} type="button" variant={filter === value ? 'default' : 'outline'}
            className="min-h-11" aria-pressed={filter === value} onClick={() => onFilter(value)}>
            {value}
          </Button>
        ))}
      </div>
      {visibleRows.length === 0 ? (
        <p className="text-sm text-muted-foreground" role="status">Nenhum estudante corresponde ao filtro.</p>
      ) : (
        <ul className="max-h-96 divide-y divide-border overflow-y-auto rounded-lg border border-border" aria-label="Estudantes elegíveis">
          {visibleRows.map(({ item, label, action, variant }) => {
            const selected = selectedId === item.student.id
            const requiresConnection = !connected && item.pickerStatus === 'confirmed'
            return (
              <li key={item.student.id}>
                <button type="button" aria-pressed={selected} disabled={busy || !action || requiresConnection}
                  onClick={() => onSelect(item)}
                  className={cn('grid min-h-11 w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 px-4 py-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring enabled:cursor-pointer enabled:hover:bg-accent/50 sm:grid-cols-[1fr_auto_8rem]', selected && 'bg-accent')}>
                  <span className="col-span-2 min-w-0 break-words sm:col-span-1">
                    <span className="block text-sm font-medium">{item.student.name}</span>
                    <span className="block text-xs text-muted-foreground">Matrícula {item.student.registration}</span>
                  </span>
                  <Badge variant={variant} className="max-w-full justify-self-start whitespace-normal">
                    <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />
                    {label}
                  </Badge>
                  <span className="justify-self-end text-right text-sm font-semibold text-primary">
                    {requiresConnection ? 'Requer conexão' : action}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
