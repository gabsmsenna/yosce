import { useEffect, useMemo, useRef, useState } from 'react'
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

export function NewExamDialog({
  open,
  onOpenChange,
  cohorts,
  pending,
  error = '',
  onCreate,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  cohorts: NewExamCohortOption[]
  pending: boolean
  error?: string
  onCreate: (input: { title: string; cohortIds: number[] }) => Promise<boolean>
}) {
  const [title, setTitle] = useState('')
  const [cohortIds, setCohortIds] = useState<number[]>([])
  const titleInputRef = useRef<HTMLInputElement>(null)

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
    if (!open) {
      setTitle('')
      setCohortIds([])
    }
  }, [open])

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
        className="flex flex-col gap-5 sm:max-w-[560px] sm:rounded-[14px] max-sm:inset-0 max-sm:left-0 max-sm:top-0 max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0 max-sm:p-5"
      >
        <DialogHeader className="space-y-1.5">
          <DialogTitle className="text-[20px] font-semibold leading-7 text-[#182632]">
            Nova prova
          </DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-[#49606E]">
            Os estudantes das turmas selecionadas serão elegíveis em todas as estações da prova. Estações e avaliadores são configurados depois.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={event => void handleSubmit(event)} className="flex flex-1 flex-col gap-5">
          {error && (
            <Alert variant="destructive" role="alert">
              <AlertCircle />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <fieldset disabled={pending} className="flex flex-1 flex-col gap-5">
            <div className="space-y-2">
              <Label htmlFor="new-exam-title" className="text-sm font-medium text-[#182632]">
                Título da prova
              </Label>
              <Input
                ref={titleInputRef}
                id="new-exam-title"
                required
                maxLength={150}
                value={title}
                placeholder="Ex.: OSCE Clínica Médica · 2026.2"
                onChange={event => setTitle(event.target.value)}
                className="h-11 rounded-[10px]"
              />
            </div>

            <fieldset className="flex flex-1 flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <legend className="text-sm font-medium text-[#182632]">Turmas elegíveis</legend>
                <span className="text-xs text-[#49606E]">
                  {selectedCohortIds.length} de {cohorts.length}{' '}
                  {selectedCohortIds.length === 1 ? 'selecionada' : 'selecionadas'}
                </span>
              </div>

              {cohorts.length > 0 ? (
                <div className="max-h-64 space-y-2 overflow-y-auto pr-0.5 max-sm:max-h-none max-sm:flex-1">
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
                          'flex min-h-[52px] items-center justify-between gap-3 rounded-[10px] border px-3.5 py-2.5 text-sm transition-colors focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-ring',
                          disabled
                            ? 'cursor-not-allowed border-[#D6DFE3] bg-[#F8FAFA] text-[#49606E] opacity-65'
                            : checked
                              ? 'cursor-pointer border-[#C4D4DB] bg-[#E7EEF1] text-[#182632]'
                              : 'cursor-pointer border-[#D6DFE3] bg-card text-[#182632] hover:bg-[#F7FAFB]',
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <Checkbox
                            checked={checked}
                            disabled={disabled}
                            onChange={event => toggleCohort(group.id, event.target.checked)}
                          />
                          <span className={cn('truncate', checked && 'font-medium')}>{label}</span>
                        </span>
                        <span className="shrink-0 text-xs text-[#49606E]">{meta}</span>
                      </label>
                    )
                  })}
                </div>
              ) : (
                <div className="rounded-[10px] border border-dashed border-[#D6DFE3] px-4 py-5 text-sm text-[#49606E]">
                  Cadastre uma turma com estudantes na aba Turmas antes de criar a prova.
                </div>
              )}
            </fieldset>

            <p className="text-xs text-[#49606E]" aria-live="polite">
              {helperText}
            </p>

            <DialogFooter className="mt-auto gap-2 border-t border-[#EBEFEF] pt-4 sm:flex-row sm:justify-end">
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
                className="h-11 rounded-[10px] bg-[#23374D] px-4 text-white hover:bg-[#1B2B3D]"
              >
                Criar e configurar estações
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  )
}
