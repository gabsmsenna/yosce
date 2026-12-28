import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

const tones = {
  neutral: 'text-primary',
  success: 'text-success',
  warning: 'text-warning',
  destructive: 'text-destructive',
}

/** Estado vazio, de erro ou de conclusão: diz o que houve e oferece o próximo passo. */
export function StatePanel({
  icon: Icon,
  title,
  children,
  action,
  tone = 'neutral',
  role,
  className,
}: {
  icon: LucideIcon
  title: ReactNode
  children?: ReactNode
  action?: ReactNode
  tone?: keyof typeof tones
  role?: 'status' | 'alert'
  className?: string
}) {
  return (
    <div role={role} className={cn('rounded-2xl border border-border bg-card p-6 sm:p-8', className)}>
      <Icon aria-hidden className={cn('size-8 stroke-[1.5]', tones[tone])} />
      <h2 className="mt-4 text-lg leading-6 font-semibold tracking-tight wrap-anywhere text-foreground">{title}</h2>
      {children && <div className="mt-1.5 max-w-[52ch] text-[15px] leading-6 text-muted-foreground">{children}</div>}
      {action && <div className="mt-5 flex flex-wrap gap-3">{action}</div>}
    </div>
  )
}

export function ListSkeleton({ label = 'Carregando', rows = 4 }: { label?: string; rows?: number }) {
  return (
    <div role="status" aria-label={label} className="overflow-hidden rounded-2xl border border-border bg-card">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex min-h-[72px] items-center gap-6 border-b border-border px-6 last:border-0">
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-40 max-w-full" />
            <Skeleton className="h-3.5 w-24" />
          </div>
          <Skeleton className="h-4 w-24 max-md:hidden" />
          <Skeleton className="h-9 w-28 rounded-[10px]" />
        </div>
      ))}
    </div>
  )
}
