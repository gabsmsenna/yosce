import { useMemo } from 'react'
import { ChevronRight, Plus, Search, X } from 'lucide-react'
import type { ConfiguredExam } from '@/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import {
  countExamsByStatus,
  EXAM_FILTER_OPTIONS,
  filterAndSortExams,
  type ExamRowCohort,
  type ExamStatusFilter,
} from './examRow'
import { ExamStatusBadge } from './examStatus'

export function ExamList({
  exams,
  cohorts,
  filter,
  onFilterChange,
  query,
  onQueryChange,
  pending = false,
  onSelectExam,
  onOpenNewExam,
}: {
  exams: ConfiguredExam[]
  cohorts: ExamRowCohort[]
  filter: ExamStatusFilter
  onFilterChange: (filter: ExamStatusFilter) => void
  query: string
  onQueryChange: (query: string) => void
  pending?: boolean
  onSelectExam: (examId: number) => void
  onOpenNewExam: () => void
}) {
  const counts = useMemo(() => countExamsByStatus(exams), [exams])
  const rows = useMemo(
    () => filterAndSortExams(exams, cohorts, filter, query),
    [exams, cohorts, filter, query],
  )

  const hasQuery = query.trim().length > 0

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 sm:grid-rows-[auto_auto]">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-[30px] sm:leading-9">
          Provas
        </h1>
        <Button
          type="button"
          disabled={pending}
          onClick={onOpenNewExam}
          className="h-11 shrink-0 rounded-[10px] bg-[#23374D] px-4 text-sm font-medium text-white hover:bg-[#1B2B3D] sm:row-span-2 sm:self-center"
        >
          <Plus className="size-4" aria-hidden />
          Nova prova
        </Button>
        <p className="col-span-2 text-sm text-muted-foreground sm:col-span-1">
          Acompanhe as provas da instituição e veja o que cada uma precisa a seguir.
        </p>
      </div>

      {exams.length > 0 && (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="group"
            aria-label="Filtrar provas por situação"
            className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-0.5 sm:mx-0 sm:inline-flex sm:w-fit sm:flex-wrap sm:gap-0.5 sm:overflow-visible sm:rounded-[10px] sm:bg-[#EBEFEF] sm:p-1"
          >
            {EXAM_FILTER_OPTIONS.map(option => {
              const active = filter === option.value
              const count = counts[option.value]
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onFilterChange(option.value)}
                  className={cn(
                    'inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors sm:min-h-9 sm:rounded-[8px] sm:px-3 sm:text-[13px]',
                    active
                      ? 'border border-[#23374D] bg-[#23374D] text-white sm:border-transparent sm:bg-white sm:text-[#182632] sm:shadow-xs'
                      : 'border border-[#D6DFE3] bg-card text-[#49606E] hover:text-[#182632] sm:border-transparent sm:bg-transparent',
                  )}
                >
                  <span>{option.label}</span>
                  <span
                    className={cn(
                      'text-xs font-normal',
                      active ? 'text-white/85 sm:text-[#49606E]' : 'text-[#49606E]/80',
                    )}
                  >
                    {count}
                  </span>
                </button>
              )
            })}
          </div>

          <div className="relative w-full lg:w-[280px]">
            <label htmlFor="exam-list-search" className="sr-only">
              Buscar prova ou turma
            </label>
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[#49606E]"
            />
            <Input
              id="exam-list-search"
              type="search"
              value={query}
              onChange={event => onQueryChange(event.target.value)}
              placeholder="Buscar prova ou turma"
              className="h-11 rounded-[10px] border-[#D6DFE3] bg-card pl-10 pr-10 text-sm"
            />
            {query && (
              <button
                type="button"
                aria-label="Limpar busca"
                onClick={() => onQueryChange('')}
                className="absolute right-0.5 top-1/2 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-lg text-[#49606E] hover:text-[#182632]"
              >
                <X className="size-4" aria-hidden />
              </button>
            )}
          </div>
        </div>
      )}

      {exams.length === 0 ? (
        <div
          data-testid="exam-list-empty"
          className="rounded-[14px] border border-[#D6DFE3] bg-card px-6 py-12 text-center"
        >
          <h2 className="text-base font-semibold text-[#182632]">Nenhuma prova cadastrada</h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[#49606E]">
            Crie a primeira prova da instituição para configurar estações, avaliadores e acompanhar os resultados.
          </p>
          <div className="mt-5">
            <Button
              type="button"
              disabled={pending}
              onClick={onOpenNewExam}
              className="h-11 rounded-[10px] bg-[#23374D] px-4 text-sm font-medium text-white hover:bg-[#1B2B3D]"
            >
              <Plus className="size-4" aria-hidden />
              Nova prova
            </Button>
          </div>
        </div>
      ) : rows.length === 0 ? (
        <div
          data-testid="exam-list-empty"
          className="rounded-[14px] border border-[#D6DFE3] bg-card px-6 py-12 text-center"
        >
          {hasQuery ? (
            <>
              <h2 className="text-base font-semibold text-[#182632]">Nenhuma prova encontrada</h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-[#49606E]">
                Não encontramos provas ou turmas correspondentes à busca atual.
              </p>
              <div className="mt-5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    onQueryChange('')
                    onFilterChange('ALL')
                  }}
                  className="h-11 rounded-[10px]"
                >
                  Limpar busca e filtros
                </Button>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-base font-semibold text-[#182632]">Nenhuma prova nesta situação</h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-[#49606E]">
                Não há provas com a situação selecionada no momento.
              </p>
              <div className="mt-5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onFilterChange('ALL')}
                  className="h-11 rounded-[10px]"
                >
                  Ver todas as provas
                </Button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-[14px] border border-[#D6DFE3] bg-card">
          <div
            aria-hidden="true"
            className="hidden border-b border-[#D6DFE3] bg-[#F8FAFA] px-5 py-3 text-xs font-medium text-[#49606E] lg:grid lg:grid-cols-[minmax(0,2.2fr)_140px_minmax(0,1.6fr)_180px_20px] lg:items-center lg:gap-4"
          >
            <span>Prova</span>
            <span>Situação</span>
            <span>Andamento</span>
            <span>Próximo passo</span>
            <span />
          </div>

          <ul className="divide-y divide-[#D6DFE3]">
            {rows.map(row => (
              <li key={row.exam.id}>
                <button
                  type="button"
                  disabled={pending}
                  aria-label={row.accessibleName}
                  onClick={() => onSelectExam(row.exam.id)}
                  className="group grid min-h-[96px] w-full grid-cols-[minmax(0,1fr)_20px] items-center gap-x-3 gap-y-1.5 px-4 py-3 text-left transition-colors hover:bg-[#F7FAFB] focus-visible:bg-[#F7FAFB] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-60 sm:min-h-[76px] sm:grid-cols-[minmax(0,1fr)_auto_20px] sm:gap-x-4 sm:gap-y-2 sm:px-5 sm:py-3.5 lg:min-h-[72px] lg:grid-cols-[minmax(0,2.2fr)_140px_minmax(0,1.6fr)_180px_20px] lg:gap-4"
                >
                  <div className="min-w-0 space-y-0.5 max-sm:col-start-1 max-sm:row-start-1 sm:max-lg:col-start-1 sm:max-lg:row-start-1">
                    <div className="truncate text-[15px] font-semibold leading-5 text-[#182632] sm:text-sm">
                      {row.exam.title}
                    </div>
                    <div
                      title={row.metadataText}
                      className="inline-flex max-w-full items-center gap-1 text-xs text-[#49606E]"
                    >
                      {row.cohortsText && (
                        <>
                          <span className="min-w-0 truncate">{row.cohortsText}</span>
                          <span aria-hidden="true" className="shrink-0">·</span>
                        </>
                      )}
                      <span className="shrink-0 whitespace-nowrap">{row.stationsText}</span>
                    </div>
                  </div>

                  <div className="max-sm:col-start-1 max-sm:row-start-2 max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:gap-x-2.5 max-sm:gap-y-1.5 sm:contents">
                    <div className="shrink-0 sm:max-lg:col-start-2 sm:max-lg:row-start-1 sm:max-lg:justify-self-end">
                      <ExamStatusBadge status={row.exam.status} />
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5 sm:max-lg:col-start-1 sm:max-lg:row-start-2">
                      <div
                        className={cn(
                          'truncate text-xs leading-4 sm:text-[13px] sm:leading-[18px]',
                          row.progressTone === 'warning'
                            ? 'font-medium text-[#92400E]'
                            : 'text-[#182632]',
                        )}
                      >
                        {row.progressPrimary}
                      </div>
                      {row.progressSecondary && (
                        <div className="hidden text-xs leading-4 text-[#49606E] sm:block">
                          {row.progressSecondary}
                        </div>
                      )}
                      {row.progressBar && (
                        <div
                          role="progressbar"
                          aria-valuenow={row.progressBar.value}
                          aria-valuemin={0}
                          aria-valuemax={row.progressBar.max}
                          aria-label={row.progressPrimary}
                          className="mt-1 h-1.5 w-full max-w-[200px] overflow-hidden rounded-full bg-[#EBEFEF]"
                        >
                          <div
                            className="h-full rounded-full bg-[#376357] transition-all"
                            style={{ width: `${row.progressBar.percent}%` }}
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  <div
                    className={cn(
                      'text-xs sm:text-sm max-sm:col-start-1 max-sm:row-start-3 sm:max-lg:col-start-2 sm:max-lg:row-start-2 sm:max-lg:justify-self-end',
                      row.nextStepTone === 'muted'
                        ? 'font-normal text-[#49606E]'
                        : row.nextStepTone === 'action'
                          ? 'font-semibold text-[#23374D]'
                          : 'font-medium text-[#23374D]',
                    )}
                  >
                    <span className="font-normal text-[#49606E] sm:hidden">Próximo: </span>
                    {row.nextStep}
                  </div>

                  <ChevronRight
                    aria-hidden
                    className="size-4 shrink-0 text-[#8297A2] transition-transform group-hover:translate-x-0.5 group-hover:text-[#23374D] max-sm:col-start-2 max-sm:row-start-1 max-sm:row-span-3 max-sm:self-center sm:max-lg:col-start-3 sm:max-lg:row-start-1 sm:max-lg:row-span-2"
                  />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
