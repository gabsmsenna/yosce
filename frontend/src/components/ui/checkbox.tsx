import * as React from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface CheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {}

const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(
  ({ className, ...props }, ref) => (
    <span className={cn('relative inline-flex shrink-0 items-center justify-center', className)}>
      <input
        ref={ref}
        type="checkbox"
        className="peer sr-only"
        {...props}
      />
      <span
        aria-hidden="true"
        className={cn(
          'flex size-5 items-center justify-center rounded-[5px] border border-input bg-card text-primary-foreground transition-colors duration-150',
          'peer-hover:border-primary',
          'peer-checked:border-primary peer-checked:bg-primary',
          'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring',
          'peer-disabled:cursor-not-allowed peer-disabled:opacity-50',
          'peer-checked:[&_svg]:opacity-100',
        )}
      >
        <Check className="size-3.5 stroke-[2.5] opacity-0 transition-opacity duration-100" />
      </span>
    </span>
  ),
)
Checkbox.displayName = 'Checkbox'

export { Checkbox }
