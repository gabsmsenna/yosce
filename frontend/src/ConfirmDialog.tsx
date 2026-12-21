import { useEffect, useRef, type ReactNode } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

export function ConfirmDialog({
  title,
  children,
  actions,
  onClose,
  dismissible = true,
}: {
  title: string
  children: ReactNode
  actions: ReactNode
  onClose: () => void
  dismissible?: boolean
}) {
  const contentRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLElement | null>(null)
  const capturedRef = useRef(false)

  if (!capturedRef.current && typeof document !== 'undefined') {
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    capturedRef.current = true
  }

  useEffect(() => {
    return () => {
      const trigger = triggerRef.current
      if (!trigger || !trigger.isConnected) return
      const active = document.activeElement
      const insideDialog = Boolean(active && contentRef.current?.contains(active))
      if (!active || active === document.body || !active.isConnected || insideDialog) {
        trigger.focus()
      }
    }
  }, [])

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && dismissible) onClose()
      }}
    >
      <DialogContent
        ref={contentRef}
        aria-describedby={undefined}
        disableClose={!dismissible}
        onEscapeKeyDown={event => {
          if (!dismissible) event.preventDefault()
        }}
        onPointerDownOutside={event => {
          if (!dismissible) event.preventDefault()
        }}
        onInteractOutside={event => {
          if (!dismissible) event.preventDefault()
        }}
        onOpenAutoFocus={event => {
          const active = document.activeElement
          if (active && contentRef.current?.contains(active) && active !== contentRef.current) {
            event.preventDefault()
          }
        }}
        className="max-h-[85dvh] max-w-lg gap-0 p-0 [--ring:var(--primary)]"
      >
        <div className="space-y-4 p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-xl leading-snug">{title}</DialogTitle>
          </DialogHeader>
          {children}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-border bg-muted px-5 py-4 sm:px-6 [&_button]:min-h-12">
          {actions}
        </div>
      </DialogContent>
    </Dialog>
  )
}
