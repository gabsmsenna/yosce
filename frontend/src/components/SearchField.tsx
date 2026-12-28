import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export function SearchField({ label, shortPlaceholder, value, onChange, className }: {
  label: string
  /** Texto mais curto para telas estreitas; o nome acessível continua sendo `label`. */
  shortPlaceholder?: string
  value: string
  onChange: (value: string) => void
  className?: string
}) {
  // Abaixo de 640 px e entre 1152 e 1280 px, o campo divide a linha com os filtros.
  const width = window.innerWidth
  const narrow = width < 640 || (width >= 1152 && width < 1280)
  return (
    <div className={cn('relative min-w-0', className)}>
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        aria-label={label}
        placeholder={shortPlaceholder && narrow ? shortPlaceholder : label}
        value={value}
        onChange={event => onChange(event.target.value)}
        className="pl-11"
      />
    </div>
  )
}
