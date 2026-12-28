import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { formatScore } from '@/lib/format'
import { cn } from '@/lib/utils'
import { progressLabel, type LatestExam, type LatestExams } from './shared'

/** Lista em colunas a partir de `md` e em cartões no celular, com papéis de tabela nos dois casos. */
export function DataTable({ label, columns, grid, children }: {
  label: string
  columns: string[]
  grid: string
  children: ReactNode
}) {
  return (
    <div role="table" aria-label={label} className="overflow-hidden rounded-2xl border border-border bg-card">
      <div role="rowgroup" className="hidden border-b border-border md:block">
        <div role="row" className={cn('grid min-h-12 items-center gap-x-3 px-6 text-[15px] font-medium text-muted-foreground', grid)}>
          {columns.map(column => <span role="columnheader" key={column}>{column}</span>)}
          <span role="columnheader"><span className="sr-only">Ações</span></span>
        </div>
      </div>
      <div role="rowgroup" className="divide-y divide-border">{children}</div>
    </div>
  )
}

export function DataRow({ grid, className, children }: { grid: string; className?: string; children: ReactNode }) {
  return (
    <div
      role="row"
      className={cn(
        'relative grid min-h-[72px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3 text-[15px] transition-colors hover:bg-accent/40 md:px-6 md:py-2.5',
        grid,
        className,
      )}
    >
      {children}
    </div>
  )
}

/** O botão cobre a linha inteira; controles irmãos precisam de `relative z-10`. */
export function RowTitle({ title, detail, mobile, disabled, onOpen }: {
  title: string
  detail: ReactNode
  mobile?: ReactNode
  disabled?: boolean
  onOpen: () => void
}) {
  return (
    <div role="cell" className="min-w-0">
      <button
        type="button"
        disabled={disabled}
        onClick={onOpen}
        className="block max-w-full cursor-pointer text-left text-[15px] leading-6 font-semibold wrap-anywhere after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring disabled:cursor-default"
      >
        {title}
      </button>
      {detail && <div className="text-sm leading-5 text-muted-foreground wrap-anywhere">{detail}</div>}
      {mobile && <div className="mt-1 text-sm leading-5 wrap-anywhere md:hidden">{mobile}</div>}
    </div>
  )
}

export function RowChevron() {
  return <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
}

export function LatestExamCells({ exams, studentId }: { exams: LatestExams; studentId: number }) {
  const latest = exams?.get(studentId)
  return (
    <>
      <div role="cell" className={cn('min-w-0 xl:pr-4 wrap-anywhere max-md:hidden', !latest && 'text-muted-foreground')}>
        {latest ? latest.examTitle : exams ? 'Nenhuma prova' : exams === undefined ? 'Carregando…' : 'Indisponível'}
      </div>
      <div role="cell" className="max-md:hidden">{latest && <Grade latest={latest} />}</div>
    </>
  )
}

export function Grade({ latest }: { latest: LatestExam }) {
  return latest.finalScore !== null
    ? <span className="font-semibold">{formatScore(latest.finalScore)}</span>
    : <span className="text-muted-foreground">{progressLabel[latest.progress]}</span>
}

export function LatestExamsNotice({ exams, onRetry }: { exams: LatestExams; onRetry: () => void }) {
  if (exams !== null) return null
  return (
    <p role="status" className="mb-4 text-[15px] text-muted-foreground">
      Não foi possível carregar as últimas provas.{' '}
      <button type="button" onClick={onRetry} className="min-h-11 cursor-pointer font-semibold text-primary underline underline-offset-4">
        Tentar de novo
      </button>
    </p>
  )
}
