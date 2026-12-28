import { createElement } from 'react'
import type { ExamStatus } from '@/api'
import { cn } from '@/lib/utils'

export type ExamStatusToken = {
  label: string
  badgeClass: string
}

export const EXAM_STATUS_META: Record<ExamStatus, ExamStatusToken> = {
  PREPARATION: {
    label: 'Em preparação',
    badgeClass: 'bg-secondary text-foreground',
  },
  OPEN: {
    label: 'Aberta',
    badgeClass: 'bg-success-soft text-success',
  },
  CLOSED: {
    label: 'Encerrada',
    badgeClass: 'bg-warning-soft text-warning',
  },
  PUBLISHED: {
    label: 'Publicada',
    badgeClass: 'bg-accent text-primary',
  },
}

export function ExamStatusBadge({
  status,
  className,
}: {
  status: ExamStatus
  className?: string
}) {
  const token = EXAM_STATUS_META[status]
  return createElement(
    'span',
    {
      className: cn(
        'inline-flex items-center rounded-full px-3 py-1 text-[13px] leading-[18px] font-semibold whitespace-nowrap',
        token.badgeClass,
        className,
      ),
    },
    token.label,
  )
}
