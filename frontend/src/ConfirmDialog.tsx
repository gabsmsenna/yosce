import { useEffect, useRef, type ReactNode } from 'react'

export function ConfirmDialog({ title, children, actions, onClose }: {
  title: string
  children: ReactNode
  actions: ReactNode
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={event => { event.preventDefault(); onClose() }}
      className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl border border-border bg-card text-foreground shadow-xl [--ring:var(--primary)] backdrop:bg-foreground/55"
    >
      <div className="space-y-4 p-5 sm:p-6">
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        {children}
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-border bg-muted px-5 py-4 sm:px-6 [&_button]:min-h-12">
        {actions}
      </div>
    </dialog>
  )
}
