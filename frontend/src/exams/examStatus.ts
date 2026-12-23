import { createElement } from 'react'
import type { ExamStatus } from '@/api'
import { cn } from '@/lib/utils'

export type ExamStatusToken = {
  label: string
  badgeClass: string
  dotClass: string
}

export const EXAM_STATUS_META: Record<ExamStatus, ExamStatusToken> = {
  PREPARATION: {
    label: 'Em preparação',
    badgeClass: 'border-[#D6DFE3] bg-[#EBEFEF] text-[#263E50]',
    dotClass: 'bg-[#49606E]',
  },
  OPEN: {
    label: 'Aberta',
    badgeClass: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]',
    dotClass: 'bg-[#047857]',
  },
  CLOSED: {
    label: 'Encerrada',
    badgeClass: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
    dotClass: 'bg-[#B45309]',
  },
  PUBLISHED: {
    label: 'Publicada',
    badgeClass: 'border-[#C4D4DB] bg-[#E7EEF1] text-[#263E50]',
    dotClass: 'bg-[#23374D]',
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
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium leading-4 whitespace-nowrap',
        token.badgeClass,
        className,
      ),
    },
    createElement('span', {
      'aria-hidden': 'true',
      className: cn('size-1.5 shrink-0 rounded-full', token.dotClass),
    }),
    token.label,
  )
}
