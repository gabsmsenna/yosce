import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { AlertCircle } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { pluralize } from '@/lib/format'
import { cn } from '@/lib/utils'

export type NewExamCohortOption = {
  id: number
  name: string
  academicTerm: string
  code: string | null
  studentIds: number[]
}

export type EditableExam = {
  id: number
  title: string
  cohortIds: number[]
}

export function NewExamDialog({
  open,
  onOpenChange,
  exam,
  cohorts,
  pending,
  error = '',
  onCreate,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  exam?: EditableExam
  cohorts: NewExamCohortOption[]
  pending: boolean
  error?: string
  onCreate: (input: { title: string; cohortIds: number[] }) => Promise<boolean>
}) {
  const isEditing = Boolean(exam)
  const [title, setTitle] = useState(exam?.title ?? '')
  const [cohortIds, setCohortIds] = useState<number[]>(exam?.cohortIds ?? [])
  const titleInputRef = useRef<HTMLInputElement>(null)
  const triggerRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)
  const helperId = useId()
  const cohortsLabelId = useId()

  if (open && !wasOpenRef.current && typeof document !== 'undefined') {
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
  }
  wasOpenRef.current = open

  const cohortMap = useMemo(() => new Map(cohorts.map(group => [group.id, group])), [cohorts])
  const selectedCohortIds = useMemo(
    () => cohortIds.filter(id => (cohortMap.get(id)?.studentIds.length ?? 0) > 0),
    [cohortIds, cohortMap],
  )
  const selectedUniqueStudents = useMemo(
    () => new Set(selectedCohortIds.flatMap(id => cohortMap.get(id)?.studentIds ?? [])).size,
    [selectedCohortIds, cohortMap],
  )

  useEffect(() => {
    if (open) {
      setTitle(exam?.title ?? '')
      setCohortIds(exam?.cohortIds ?? [])
    } else {
      setTitle('')
      setCohortIds([])
    }
  }, [open, exam?.id, exam?.title, exam?.cohortIds])

  const trimmedTitle = title.trim()
  const canSubmit = !pending && trimmedTitle.length > 0 && selectedCohortIds.length > 0

  const helperText = useMemo(() => {
    if (!trimmedTitle && selectedCohortIds.length === 0) {
      return 'Informe o título da prova e selecione ao menos uma turma com estudantes.'
    }
    if (!trimmedTitle) {
      return 'Informe o título da prova para continuar.'
    }
    if (selectedCohortIds.length === 0) {
      return 'Selecione ao menos uma turma com estudantes vinculados.'
    }
    return `${pluralize(selectedCohortIds.length, 'turma selecionada', 'turmas selecionadas')} · ${pluralize(selectedUniqueStudents, 'estudante único', 'estudantes únicos')}`
  }, [trimmedTitle, selectedCohortIds.length, selectedUniqueStudents])

  function toggleCohort(id: number, checked: boolean) {
    setCohortIds(current => (checked ? [...current, id] : current.filter(item => item !== id)))
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!canSubmit) return
    const created = await onCreate({ title: trimmedTitle, cohortIds: selectedCohortIds })
    if (created) {
      setTitle('')
      setCohortIds([])
      onOpenChange(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={nextOpen => {
        if (!pending) onOpenChange(nextOpen)
      }}
    >
      <DialogContent
        disableClose={pending}
        overlayClassName="bg-[rgba(24,38,50,0.45)] backdrop-blur-none"
        onOpenAutoFocus={event => {
          event.preventDefault()
          titleInputRef.current?.focus()
        }}
        onCloseAutoFocus={event => {
          const trigger = triggerRef.current
          if (trigger && trigger.isConnected) {
            event.preventDefault()
            trigger.focus()
          }
        }}
        className="flex flex-col gap-5 sm:max-w-[560px] sm:rounded-2xl max-sm:inset-0 max-sm:left-0 max-sm:top-0 max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:overflow-x-hidden max-sm:rounded-none max-sm:border-0 max-sm:px-5 max-sm:pb-5 max-sm:pt-[max(1.25rem,env(safe-area-inset-top))]"
      >
        <DialogHeader className="space-y-1.5 pr-0">
          <DialogTitle className="pr-10 text-[20px] font-semibold leading-7 text-foreground">
            {isEditing ? 'Editar prova' : 'Nova prova'}
          </DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
            {isEditing
              ? 'Altere o título ou as turmas elegíveis enquanto a prova estiver em preparação. As estações já configuradas serão atualizadas com os estudantes das turmas selecionadas.'
              : 'Os estudantes das turmas selecionadas serão elegíveis em todas as estações da prova. Estações e avaliadores são configurados depois.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={event => void handleSubmit(event)} className="flex min-w-0 flex-1 flex-col gap-5">
          {error && (
            <Alert variant="destructive" role="alert">
              <AlertCircle />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <fieldset disabled={pending} className="flex min-w-0 flex-1 flex-col gap-5">
            <div className="min-w-0 space-y-2">
              <Label htmlFor="new-exam-title" className="text-sm font-medium text-foreground">
                Título da prova
              </Label>
              <Input
                ref={titleInputRef}
                id="new-exam-title"
                required
                maxLength={150}
                value={title}
                aria-describedby={helperId}
                placeholder="Ex.: OSCE Clínica Médica · 2026.2"
                onChange={event => setTitle(event.target.value)}
                className="h-11 w-full rounded-[10px]"
              />
            </div>

            <fieldset
              aria-labelledby={cohortsLabelId}
              aria-describedby={helperId}
              className="flex min-w-0 flex-1 flex-col gap-2.5"
            >
              <div className="flex min-w-0 items-center justify-between gap-2">
                <span id={cohortsLabelId} className="text-sm font-medium text-foreground">
                  Turmas elegíveis
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {selectedCohortIds.length} de {cohorts.length}{' '}
                  {selectedCohortIds.length === 1 ? 'selecionada' : 'selecionadas'}
                </span>
              </div>

              {cohorts.length > 0 ? (
                <div className="max-h-64 min-w-0 space-y-2 overflow-y-auto pr-0.5 max-sm:max-h-none max-sm:flex-1 max-sm:pr-0">
                  {cohorts.map(group => {
                    const disabled = group.studentIds.length === 0
                    const checked = !disabled && selectedCohortIds.includes(group.id)
                    const label = group.code ? `${group.name} (${group.code})` : group.name
                    const meta = group.studentIds.length > 0
                      ? `${group.academicTerm} · ${pluralize(group.studentIds.length, 'estudante', 'estudantes')}`
                      : `${group.academicTerm} · Sem estudantes`
                    return (
                      <label
                        key={group.id}
                        className={cn(
                          'flex min-h-[52px] min-w-0 items-start gap-3 rounded-[10px] border px-3.5 py-2.5 text-sm transition-colors focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-ring sm:items-center',
                          disabled
                            ? 'cursor-not-allowed border-border bg-accent/50 text-muted-foreground opacity-65'
                            : checked
                              ? 'cursor-pointer border-accent-border bg-accent text-foreground'
                              : 'cursor-pointer border-border bg-card text-foreground hover:bg-accent/50',
                        )}
                      >
                        <Checkbox
                          checked={checked}
                          disabled={disabled}
                          onChange={event => toggleCohort(group.id, event.target.checked)}
                          className="max-sm:mt-0.5"
                        />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                          <span className={cn('min-w-0 truncate', checked && 'font-medium')}>{label}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">{meta}</span>
                        </span>
                      </label>
                    )
                  })}
                </div>
              ) : (
                <div className="rounded-[10px] border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
                  Cadastre uma turma com estudantes na aba Turmas antes de criar a prova.
                </div>
              )}
            </fieldset>

            <p id={helperId} className="text-xs text-muted-foreground" aria-live="polite">
              {helperText}
            </p>

            <DialogFooter className="mt-auto gap-2 border-t border-muted pt-4 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => onOpenChange(false)}
                className="h-11 rounded-[10px]"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={!canSubmit}
                aria-describedby={helperId}
                className="h-11 rounded-[10px] bg-primary px-4 text-white hover:bg-primary-hover"
              >
                {isEditing ? 'Salvar alterações' : 'Criar e configurar estações'}
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  )
}
