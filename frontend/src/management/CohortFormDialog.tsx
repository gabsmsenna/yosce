import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DialogError } from './StudentDialogs'
import { courseCycle, type Actions, type ManagedCohort } from './shared'

const CLINICAL_AREAS = [
  'Clínica Médica',
  'Cirurgia Geral',
  'Pediatria',
  'Ginecologia e Obstetrícia',
  'Saúde Coletiva',
  'Urgência e Emergência',
  'Semiologia',
] as const

export function CohortFormDialog({ cohort, pending, error, save, perform, onClose, onSaved }: Actions & {
  cohort?: ManagedCohort
  onClose: () => void
  onSaved: (cohort: ManagedCohort) => void
}) {
  const [form, setForm] = useState({
    name: cohort?.name ?? '',
    academicTerm: cohort?.academicTerm ?? '2026.2',
    coursePeriod: String(cohort?.coursePeriod ?? 6),
    code: cohort?.code ?? '',
    clinicalArea: cohort?.clinicalArea ?? '',
    subgroup: cohort?.subgroup ?? '',
    notes: cohort?.notes ?? '',
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    const payload = {
      name: form.name.trim(),
      academicTerm: form.academicTerm.trim(),
      coursePeriod: Number(form.coursePeriod),
      code: form.code.trim() || null,
      clinicalArea: form.clinicalArea.trim() || null,
      subgroup: form.subgroup.trim() || null,
      notes: form.notes.trim() || null,
      studentIds: cohort?.studentIds ?? [],
    }
    void perform(
      () => save<ManagedCohort>(cohort ? `/cohorts/${cohort.id}` : '/cohorts', cohort ? 'PUT' : 'POST', payload),
      saved => { onSaved(saved); onClose() },
      cohort ? `Turma "${payload.name}" atualizada.` : `Turma "${payload.name}" criada com sucesso.`,
    )
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose() }}>
      <DialogContent showCloseButton={false} disableClose={pending} className="max-w-[560px]">
        <DialogHeader>
          <DialogTitle>{cohort ? 'Editar turma' : 'Nova turma'}</DialogTitle>
          <DialogDescription>
            Informe os dados acadêmicos da turma para organizar provas e relatórios.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <fieldset disabled={pending} className="space-y-4">
            <DialogError message={error} />
            <div className="space-y-2">
              <Label htmlFor="cohort-dialog-name">Nome da turma *</Label>
              <Input
                id="cohort-dialog-name"
                required
                maxLength={160}
                value={form.name}
                placeholder="Ex.: Turma XLII · Subgrupo A"
                onChange={e => setForm(current => ({ ...current, name: e.target.value }))}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="cohort-dialog-term">Semestre letivo *</Label>
                <Input
                  id="cohort-dialog-term"
                  required
                  maxLength={32}
                  value={form.academicTerm}
                  placeholder="Ex.: 2026.2"
                  onChange={e => setForm(current => ({ ...current, academicTerm: e.target.value }))}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="cohort-dialog-period">Período do curso *</Label>
                <Select
                  value={form.coursePeriod}
                  onValueChange={value => setForm(current => ({ ...current, coursePeriod: value }))}
                >
                  <SelectTrigger id="cohort-dialog-period">
                    <SelectValue placeholder="Selecione o período" />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 12 }, (_, idx) => idx + 1).map(period => (
                      <SelectItem key={period} value={String(period)}>
                        {period}º período · {courseCycle(period)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="cohort-dialog-code">Código / Sigla</Label>
                <Input
                  id="cohort-dialog-code"
                  maxLength={32}
                  value={form.code}
                  placeholder="Ex.: MED-6P-A"
                  onChange={e => setForm(current => ({ ...current, code: e.target.value }))}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="cohort-dialog-subgroup">Subgrupo / Lote</Label>
                <Input
                  id="cohort-dialog-subgroup"
                  maxLength={40}
                  value={form.subgroup}
                  placeholder="Ex.: Subgrupo A, G1"
                  onChange={e => setForm(current => ({ ...current, subgroup: e.target.value }))}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="cohort-dialog-area">Área / Módulo / Rodízio</Label>
              <Input
                id="cohort-dialog-area"
                list="clinical-areas-suggestions"
                maxLength={120}
                value={form.clinicalArea}
                placeholder="Ex.: Clínica Médica, Pediatria, Internato..."
                onChange={e => setForm(current => ({ ...current, clinicalArea: e.target.value }))}
              />
              <datalist id="clinical-areas-suggestions">
                {CLINICAL_AREAS.map(area => (
                  <option key={area} value={area} />
                ))}
              </datalist>
            </div>

            <div className="space-y-2">
              <Label htmlFor="cohort-dialog-notes">Observações</Label>
              <textarea
                id="cohort-dialog-notes"
                rows={3}
                maxLength={500}
                value={form.notes}
                placeholder="Notas internas da coordenação (opcional)"
                onChange={e => setForm(current => ({ ...current, notes: e.target.value }))}
                className="flex w-full rounded-lg border border-input bg-card px-3.5 py-2.5 text-sm text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-primary/20 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onClose()}>
                Cancelar
              </Button>
              <Button type="submit" disabled={!form.name.trim() || !form.academicTerm.trim()}>
                {cohort ? 'Salvar alterações' : 'Criar turma'}
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  )
}
