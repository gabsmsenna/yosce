import { useState, type ReactNode } from 'react'
import { ArrowRight, Clock, BarChart3, ChevronRight, ClipboardList, Eye, Play, Search, Users } from 'lucide-react'
import type { DashboardStation, DashboardStudent, Station } from './api'
import type { ConnectionState } from './components/ConnectionStatus'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'
import { Input } from './components/ui/input'
import { Progress } from './components/ui/progress'
import { Skeleton } from './components/ui/skeleton'
import { ConfirmDialog } from './ConfirmDialog'
import { cn } from './lib/utils'

export const examinerSections = [
  { id: 'stations', label: 'Minhas estações', icon: ClipboardList },
  { id: 'students', label: 'Turmas e alunos', icon: Users },
  { id: 'reports', label: 'Notas e relatórios', icon: BarChart3 },
] as const

export type ExaminerSection = typeof examinerSections[number]['id']
export type ExaminerNavigation = {
  section: ExaminerSection
  onNavigate?: (section: ExaminerSection) => void
  connected: boolean
  offlineDraft?: boolean
  connectionState?: ConnectionState
  onRetryConnection?: () => void
}

const filters = ['Todas', 'Em andamento', 'Aguardando início', 'Concluídas', 'Indisponíveis'] as const
type Filter = typeof filters[number]
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })
const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

export function searchable(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR')
}

function progress(entry: DashboardStation) {
  const total = entry.students.length
  const done = entry.students.filter(item => item.finalizedAt).length
  return { total, done }
}

function status(entry: DashboardStation): Exclude<Filter, 'Todas'> {
  const { total, done } = progress(entry)
  if (total > 0 && done === total) return 'Concluídas'
  if (entry.station.status !== 'OPEN') return 'Indisponíveis'
  if (done || entry.students.some(item => item.ownDraft)) return 'Em andamento'
  return 'Aguardando início'
}

function cohortNames(entry: DashboardStation) {
  return [...new Set(entry.students.flatMap(item => item.cohorts.map(cohort => cohort.name)))]
}

function StationGroup({ entry }: { entry: DashboardStation }) {
  const names = cohortNames(entry)
  return (
    <div className="flex items-center gap-3 rounded-lg bg-accent px-3 py-2.5 text-sm text-accent-foreground">
      <Users aria-hidden className="size-4 shrink-0" />
      <div className="min-w-0 wrap-anywhere">
        <p className="font-medium">{names.length ? names.join(' · ') : entry.station.examTitle}</p>
        {names.length > 0 && <p className="text-xs text-muted-foreground">{entry.station.examTitle}</p>}
      </div>
    </div>
  )
}

function StationStatus({ entry }: { entry: DashboardStation }) {
  const current = status(entry)
  const labels = {
    'Concluídas': 'Concluída',
    'Em andamento': 'Em andamento',
    'Aguardando início': 'Aguardando início',
    'Indisponíveis': entry.station.status === 'PREPARATION' ? 'Em preparação' : 'Prova encerrada',
  }
  return (
    <Badge variant={current === 'Concluídas' ? 'success' : current === 'Em andamento' ? 'warning' : 'secondary'}>
      {labels[current]}
    </Badge>
  )
}

function StationCard({ entry, busy, onSelect }: {
  entry: DashboardStation
  busy: boolean
  onSelect: () => void
}) {
  const { total, done } = progress(entry)
  const current = status(entry)
  const reviewing = current === 'Concluídas' || current === 'Indisponíveis'
  const names = cohortNames(entry)
  const unavailableReason = entry.station.status === 'PREPARATION'
    ? 'Prova em preparação — aguarde a abertura pela coordenação.'
    : 'Prova encerrada — nenhuma avaliação finalizada para consulta.'

  return (
    <article className={cn('flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-5', current === 'Em andamento' && 'border-brand-accent', reviewing && 'bg-muted/70')}>
      <div className="flex items-start justify-between gap-2.5">
        <h2 className="min-w-0 text-lg leading-snug font-semibold tracking-tight wrap-anywhere">{entry.station.title}</h2>
        <StationStatus entry={entry} />
      </div>
      <div className="space-y-1.5 text-sm">
        <div className="flex items-start gap-2 text-foreground/90">
          <Users aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 wrap-anywhere">
            <p className="font-medium leading-snug">{names.length ? names.join(' · ') : entry.station.examTitle}</p>
            {names.length > 0 && <p className="text-xs text-muted-foreground">{entry.station.examTitle}</p>}
          </div>
        </div>
        <p className="text-xs font-medium text-muted-foreground">Checklist v{entry.station.version}</p>
      </div>
      <div className="mt-auto space-y-2 border-t border-border pt-3">
        <div className="flex flex-wrap justify-between gap-1 text-sm text-muted-foreground">
          <span>{entry.criteriaCount} {entry.criteriaCount === 1 ? 'critério' : 'critérios'}</span>
          <span className="font-medium text-foreground">{done} de {total} {total === 1 ? 'estudante avaliado' : 'estudantes avaliados'}</span>
        </div>
        <Progress
          aria-label="Estudantes avaliados"
          value={total ? (done / total) * 100 : 0}
          className="h-1.5 [&>div]:bg-station-action"
        />
      </div>
      {(!reviewing || done > 0) ? (
        <Button
          disabled={busy}
          onClick={onSelect}
          variant={reviewing ? 'outline' : 'default'}
          className={cn('min-h-12 w-full', current === 'Aguardando início' && 'bg-station-action hover:bg-station-action/90 active:bg-station-action/85')}
        >
          {reviewing ? <Eye /> : current === 'Em andamento' ? <ArrowRight /> : <Play />}
          {reviewing ? 'Revisar avaliações' : current === 'Em andamento' ? 'Continuar avaliação' : 'Iniciar estação'}
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">{unavailableReason}</p>
      )}
    </article>
  )
}

function Students({ entries }: { entries: DashboardStation[] }) {
  const [studentQuery, setStudentQuery] = useState('')
  const groups = new Map<number, {
    name: string
    stations: Set<number>
    students: Map<number, DashboardStudent['student']>
    totalAssessments: number
    finalizedAssessments: number
  }>()
  for (const entry of entries) {
    for (const { student, cohorts, finalizedAt } of entry.students) {
      for (const cohort of cohorts.length ? cohorts : [{ id: 0, name: 'Estudantes sem turma vinculada' }]) {
        const group = groups.get(cohort.id) ?? {
          name: cohort.name,
          stations: new Set(),
          students: new Map(),
          totalAssessments: 0,
          finalizedAssessments: 0,
        }
        group.stations.add(entry.station.id)
        group.students.set(student.id, student)
        group.totalAssessments += 1
        if (finalizedAt) group.finalizedAssessments += 1
        groups.set(cohort.id, group)
      }
    }
  }

  const names = new Intl.Collator('pt-BR')
  if (!groups.size) return <p className="text-sm text-muted-foreground">Nenhum estudante vinculado às estações atribuídas.</p>

  const normalizedQuery = searchable(studentQuery.trim())
  const filteredGroups = [...groups]
    .sort(([, a], [, b]) => names.compare(a.name, b.name))
    .map(([id, group]) => {
      const sortedStudents = [...group.students.values()].sort((a, b) => names.compare(a.name, b.name))
      if (!normalizedQuery) return { id, group, students: sortedStudents }
      const cohortMatches = searchable(group.name).includes(normalizedQuery)
      const matchedStudents = cohortMatches
        ? sortedStudents
        : sortedStudents.filter(
            student => searchable(student.name).includes(normalizedQuery) || searchable(student.registration).includes(normalizedQuery),
          )
      return { id, group, students: matchedStudents }
    })
    .filter(item => item.students.length > 0)

  return (
    <div className="space-y-4">
      <div className="relative max-w-md">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          aria-label="Buscar estudante, matrícula ou turma"
          placeholder="Buscar estudante, matrícula ou turma…"
          value={studentQuery}
          onChange={event => setStudentQuery(event.target.value)}
          className="h-12 bg-card pl-10"
        />
      </div>

      {filteredGroups.length === 0 ? (
        <div className="space-y-3 rounded-xl border bg-card p-5" role="status">
          <p className="text-sm text-muted-foreground">Nenhum estudante ou turma corresponde à busca.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setStudentQuery('')}>
            Limpar busca
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredGroups.map(({ id, group, students }) => (
            <section key={id} className="rounded-xl border bg-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="text-lg font-semibold tracking-tight wrap-anywhere">{group.name}</h2>
                <Badge variant="secondary" className="tabular-nums">
                  {group.finalizedAssessments} de {group.totalAssessments}{' '}
                  {group.totalAssessments === 1 ? 'avaliação finalizada' : 'avaliações finalizadas'}
                </Badge>
              </div>
              <p className="mt-1 mb-3 text-sm text-muted-foreground">
                {group.stations.size} {group.stations.size === 1 ? 'estação atribuída' : 'estações atribuídas'} · {group.students.size} {group.students.size === 1 ? 'estudante' : 'estudantes'}
              </p>
              <Progress
                aria-label={`Progresso de avaliações em ${group.name}`}
                value={group.totalAssessments ? (group.finalizedAssessments / group.totalAssessments) * 100 : 0}
                className="mb-3 h-1.5 [&>div]:bg-station-action"
              />
              {students.length ? (
                <ul className="divide-y border-t text-sm">
                  {students.map(student => (
                    <li key={student.id} className="flex flex-wrap justify-between gap-x-4 px-0 py-2.5">
                      <span className="font-medium wrap-anywhere">{student.name}</span>
                      <span className="text-muted-foreground wrap-anywhere">{student.registration}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted-foreground">Nenhum estudante vinculado.</p>}
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

function Reports({ entries, busy, onReview }: {
  entries: DashboardStation[]
  busy: boolean
  onReview: (station: Station, student: DashboardStudent['student']) => void
}) {
  const finalized = entries.flatMap(({ station, students }) => students.flatMap(item =>
    item.finalizedAt && item.ownScore !== null
      ? [{ station, student: item.student, at: item.finalizedAt, score: item.ownScore }]
      : [],
  ))
  const completedStations = entries.filter(entry => status(entry) === 'Concluídas').length
  const average = finalized.length ? number.format(finalized.reduce((sum, item) => sum + item.score, 0) / finalized.length) : '—'
  const latest = finalized.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 10)
  return (
    <>
      <dl className="grid gap-4 sm:grid-cols-3">
        {[
          ['Avaliações finalizadas por você', finalized.length],
          ['Estações concluídas', `${completedStations} de ${entries.length}`],
          ['Média das suas avaliações', finalized.length ? `${average} / 10` : average],
        ].map(([label, value]) => (
          <div key={label} className="flex flex-col justify-between gap-2 rounded-xl border bg-card p-5">
            <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-semibold tracking-tight">{value}</dd>
          </div>
        ))}
      </dl>
      <section className="overflow-hidden rounded-xl border bg-card">
        <h2 className="border-b bg-muted px-5 py-3 text-base font-semibold">Últimas avaliações registradas</h2>
        {latest.length ? (
          <ul className="divide-y">
            {latest.map(item => (
              <li key={`${item.station.id}:${item.student.id}`}>
                <button
                  type="button"
                  className="grid min-h-12 w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-muted focus-visible:-outline-offset-2"
                  disabled={busy}
                  onClick={() => onReview(item.station, item.student)}
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium wrap-anywhere">{item.student.name} · {item.station.title}</span>
                    <span className="block text-xs text-muted-foreground">{item.station.examTitle} · {date.format(new Date(item.at))}</span>
                  </span>
                  <Badge variant="secondary" className="min-w-[5.25rem] justify-center tabular-nums">
                    {number.format(item.score)} / 10
                  </Badge>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="px-5 py-4 text-sm text-muted-foreground">Você ainda não finalizou avaliações nas estações atribuídas.</p>}
      </section>
    </>
  )
}

export function ExaminerDashboard({ section, entries, connected, busy, onOpen, onReview, onReload, consultation }: {
  section: ExaminerSection
  entries?: DashboardStation[]
  connected: boolean
  busy: boolean
  onOpen: (station: Station) => void
  onReview: (station: Station, student: DashboardStudent['student']) => void
  onReload: () => void
  consultation?: ReactNode
}) {
  const [filter, setFilter] = useState<Filter>('Todas')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<DashboardStation>()
  const search = searchable(query.trim())
  const filtered = entries?.filter(entry =>
    [entry.station.title, entry.station.examTitle, ...cohortNames(entry)].some(name => searchable(name).includes(search)),
  )
  const activeFilter = filter === 'Indisponíveis' && !entries?.some(entry => status(entry) === filter) ? 'Todas' : filter
  const visible = filtered?.filter(entry => activeFilter === 'Todas' || status(entry) === activeFilter) ?? []
  const available = visible.filter(entry => {
    const current = status(entry)
    return current === 'Em andamento' || current === 'Aguardando início'
  })
  const completed = visible.filter(entry => status(entry) === 'Concluídas')
  const unavailable = visible.filter(entry => status(entry) === 'Indisponíveis')
  const attention = entries?.filter(entry => entry.station.status === 'OPEN' && entry.students.some(item => !item.finalizedAt)).length ?? 0
  const reviewing = selected && (status(selected) === 'Concluídas' || status(selected) === 'Indisponíveis')

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{examinerSections.find(item => item.id === section)?.label}</h1>
          <p className="text-sm text-muted-foreground">{{
            stations: 'Selecione uma estação para avaliar estudantes ou consultar registros finalizados.',
            students: 'Estudantes vinculados às estações atribuídas a você, por turma.',
            reports: 'Acompanhe suas notas e revise as avaliações finalizadas.',
          }[section]}</p>
        </div>
        {section === 'stations' && attention > 0 && (
          <p className="inline-flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm font-medium">
            <Clock aria-hidden className="size-4 shrink-0 text-brand-accent" />
            {attention} {attention === 1 ? 'estação com avaliações pendentes' : 'estações com avaliações pendentes'}
          </p>
        )}
      </div>

      {!entries ? (
        busy ? <Skeleton aria-label="Carregando painel" role="status" className="h-40 rounded-xl" />
          : <div className="space-y-3 rounded-xl border bg-card p-5">
            <p className="text-sm text-muted-foreground">{connected ? 'O painel não foi carregado.' : 'Conecte-se à internet para carregar o painel.'}</p>
            <Button variant="outline" disabled={!connected} onClick={onReload}>Tentar novamente</Button>
          </div>
      ) : section === 'stations' ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-56 flex-1">
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" aria-label="Buscar estação, turma ou prova" placeholder="Buscar estação, turma ou prova…" value={query} onChange={event => setQuery(event.target.value)} className="h-12 bg-card pl-10" />
            </div>
            <div
              className="-mx-4 flex flex-nowrap gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
              aria-label="Filtrar estações"
              role="group"
            >
              {filters.map(item => {
                if (item === 'Indisponíveis' && !entries.some(entry => status(entry) === item)) return null
                const count = item === 'Todas' ? filtered?.length : filtered?.filter(entry => status(entry) === item).length
                return (
                  <Button key={item} variant={activeFilter === item ? 'default' : 'outline'} aria-pressed={activeFilter === item} className="min-h-12 shrink-0" onClick={() => setFilter(item)}>
                    {item} <span className="rounded-md bg-current/10 px-1.5 text-xs tabular-nums">{count}</span>
                  </Button>
                )
              })}
            </div>
          </div>
          {visible.length === 0 && (
            <div className="space-y-3 rounded-xl border bg-card p-5" role="status">
              <p className="text-sm text-muted-foreground">
                {!entries.length
                  ? 'Nenhuma estação foi atribuída a você.'
                  : search && activeFilter !== 'Todas'
                    ? `Nenhuma estação em "${activeFilter}" corresponde à busca.`
                    : search
                      ? 'Nenhuma estação corresponde à busca.'
                      : `Nenhuma estação em "${activeFilter}" no momento.`}
              </p>
              {entries.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {activeFilter !== 'Todas' && (
                    <Button type="button" variant="outline" size="sm" onClick={() => setFilter('Todas')}>
                      Ver todas as estações
                    </Button>
                  )}
                  {search && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setQuery('')}>
                      Limpar busca
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
          {available.length > 0 && (
            <div className="grid gap-4 md:grid-cols-2">
              {available.map(entry => <StationCard key={entry.station.id} entry={entry} busy={busy || !connected} onSelect={() => setSelected(entry)} />)}
            </div>
          )}
          {completed.length > 0 && (
            <section className="space-y-3">
              {activeFilter === 'Todas' && <h2 className="border-t pt-4 text-sm font-semibold text-muted-foreground">Concluídas ({completed.length})</h2>}
              <div className="grid gap-4 md:grid-cols-2">
                {completed.map(entry => <StationCard key={entry.station.id} entry={entry} busy={busy || !connected} onSelect={() => setSelected(entry)} />)}
              </div>
            </section>
          )}
          {unavailable.length > 0 && (
            <section className="space-y-3">
              {activeFilter === 'Todas' && <h2 className="border-t pt-4 text-sm font-semibold text-muted-foreground">Indisponíveis ({unavailable.length})</h2>}
              <div className="grid gap-4 md:grid-cols-2">
                {unavailable.map(entry => <StationCard key={entry.station.id} entry={entry} busy={busy || !connected} onSelect={() => setSelected(entry)} />)}
              </div>
            </section>
          )}
        </>
      ) : section === 'students' ? (
        entries.length ? <Students entries={entries} /> : <p className="text-sm text-muted-foreground">Nenhuma prova com estações atribuídas.</p>
      ) : (
        <Reports entries={entries} busy={busy || !connected} onReview={onReview} />
      )}
      {section === 'reports' && consultation}

      {selected && (
        <ConfirmDialog
          title={selected.station.title}
          onClose={() => setSelected(undefined)}
          actions={<>
            <Button autoFocus variant="outline" onClick={() => setSelected(undefined)}>Voltar</Button>
            {!reviewing && (
              <Button disabled={busy || !connected} onClick={() => { setSelected(undefined); onOpen(selected.station) }}>
                Abrir tela de avaliação <ArrowRight />
              </Button>
            )}
          </>}
        >
          <div className="flex flex-wrap items-center gap-2">
            <StationStatus entry={selected} />
            <span className="text-sm text-muted-foreground">{selected.criteriaCount} {selected.criteriaCount === 1 ? 'critério' : 'critérios'}</span>
          </div>
          <StationGroup entry={selected} />
          {reviewing ? (
            <ul className="divide-y border-t">
              {selected.students.filter(item => item.finalizedAt).map(({ student }) => (
                <li key={student.id}>
                  <button
                    className="flex min-h-12 w-full items-center justify-between gap-2 rounded-md px-2 text-left hover:bg-muted"
                    disabled={busy || !connected}
                    onClick={() => { setSelected(undefined); onReview(selected.station, student) }}
                  >
                    <span className="text-sm font-medium wrap-anywhere">{student.name} · {student.registration}</span>
                    <ChevronRight aria-hidden className="size-4 shrink-0" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{selected.students.length - progress(selected).done} de {selected.students.length} {selected.students.length === 1 ? 'estudante por avaliar' : 'estudantes por avaliar'}.</p>
          )}
        </ConfirmDialog>
      )}
    </div>
  )
}
