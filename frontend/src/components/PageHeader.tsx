import type { ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'

export function PageHeader({
  title,
  badge,
  description,
  back,
  actions,
}: {
  title: ReactNode
  badge?: ReactNode
  description?: ReactNode
  back?: { label: string; accessibleName: string; onClick: () => void; disabled?: boolean }
  actions?: ReactNode
}) {
  return (
    <div className="mb-7">
      {back && (
        <button
          type="button"
          aria-label={back.accessibleName}
          disabled={back.disabled}
          onClick={back.onClick}
          className="-mt-2.5 mb-1 -ml-2 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 text-[15px] font-medium text-foreground hover:bg-secondary disabled:cursor-default"
        >
          <ArrowLeft aria-hidden className="size-4" />
          {back.label}
        </button>
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 max-md:w-full md:flex-1">
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
            <h1 className="min-w-0 text-[26px] leading-8 font-semibold tracking-[-0.035em] wrap-anywhere text-foreground md:text-[30px] md:leading-9">
              {title}
            </h1>
            {badge}
          </div>
          {description && <div className="mt-1 text-[15px] leading-6 text-muted-foreground">{description}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-3 max-md:w-full max-md:[&>*]:flex-1">{actions}</div>}
      </div>
    </div>
  )
}
