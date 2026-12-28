import { useState } from 'react'
import { Ellipsis, type LucideIcon } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

export type MenuAction = { label: string; icon: LucideIcon; onSelect: () => void; destructive?: boolean }

export function ActionMenu({ label, actions, disabled, className }: {
  label: string
  actions: MenuAction[]
  disabled?: boolean
  className?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          disabled={disabled}
          className={cn('inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-foreground transition-colors hover:bg-accent disabled:opacity-50', className)}
        >
          <Ellipsis aria-hidden className="size-5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 min-w-0 p-1.5">
        {actions.map(({ label: text, icon: Icon, onSelect, destructive }) => (
          <button
            key={text}
            type="button"
            onClick={() => { setOpen(false); onSelect() }}
            className={cn(
              'flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-left text-[15px] font-medium hover:bg-accent',
              destructive && 'text-destructive hover:bg-destructive-soft',
            )}
          >
            <Icon aria-hidden className="size-4" />
            {text}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}
