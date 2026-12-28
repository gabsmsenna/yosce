import { useId, useState, type FormEvent } from 'react'
import { AlertCircle, CheckCircle2, Plus } from 'lucide-react'
import { HttpError } from '@/session'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchField } from '@/components/SearchField'
import { cohortsOf, matchesStudent, type Actions, type ManagedCohort, type Student } from './shared'

const NO_COHORT = 'NONE'

export type StudentRegistration = { student: Student; cohort?: ManagedCohort; linkFailed: boolean }

export function StudentFields({ name, registration, onName, onRegistration, showErrors }: {
  name: string
  registration: string
  onName: (value: string) => void
  onRegistration: (value: string) => void
  showErrors: boolean
}) {
  const id = useId()
  const fields = [
    { key: 'name', label: 'Nome completo', value: name, onChange: onName, maxLength: 120, placeholder: undefined, error: 'Informe o nome para continuar.' },
    { key: 'registration', label: 'Matrícula', value: registration, onChange: onRegistration, maxLength: 64, placeholder: 'Ex.: 2026-001', error: 'Informe a matrícula para continuar.' },
  ]
  return fields.map(field => {
    const invalid = showErrors && !field.value.trim()
    return (
      <div key={field.key} className="space-y-2">
        <Label htmlFor={id + field.key}>{field.label}</Label>
        <Input
          id={id + field.key}
          maxLength={field.maxLength}
          placeholder={field.placeholder}
          value={field.value}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? id + field.key + '-error' : undefined}
          onChange={event => field.onChange(event.target.value)}
          className="aria-invalid:border-destructive"
        />
        {invalid && (
          <p id={id + field.key + '-error'} className="flex items-center gap-1.5 text-sm font-medium text-destructive">
            <AlertCircle aria-hidden className="size-4 shrink-0" />
            {field.error}
          </p>
        )}
      </div>
    )
  })
}

export function DialogError({ message }: { message?: string }) {
  if (!message) return null
  return (
    <Alert variant="destructive" role="alert">
      <AlertCircle />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  )
}

export function NewStudentDialog({ cohorts, initialCohortId, pending, error, save, perform, onClose, onCreated, onLinked }: Actions & {
  cohorts: ManagedCohort[]
  initialCohortId?: number
  onClose: () => void
  onCreated: (registration: StudentRegistration) => void
  onLinked: (cohort: ManagedCohort) => void
}) {
  const [name, setName] = useState('')
  const [registration, setRegistration] = useState('')
  const [cohortId, setCohortId] = useState(initialCohortId ? String(initialCohortId) : NO_COHORT)
  const [another, setAnother] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const [last, setLast] = useState<StudentRegistration>()

  function submit(event: FormEvent) {
    event.preventDefault()
    setShowErrors(true)
    if (!name.trim() || !registration.trim()) return
    setLast(undefined)
    const cohort = cohorts.find(item => String(item.id) === cohortId)
    void perform(
      async (): Promise<StudentRegistration & { updated?: ManagedCohort }> => {
        const student = await save<Student>('/students', 'POST', { name, registration })
        if (!cohort) return { student, linkFailed: false }
        try {
          const updated = await save<ManagedCohort>(`/cohorts/${cohort.id}/students`, 'POST', { studentIds: [student.id] })
          return { student, cohort, updated, linkFailed: false }
        } catch (failure) {
          // O cadastro já foi gravado: informar o vínculo pendente evita um segundo cadastro.
          if (failure instanceof HttpError && failure.status === 401) throw failure
          return { student, cohort, linkFailed: true }
        }
      },
      ({ updated, ...result }) => {
        if (updated) onLinked(updated)
        onCreated(result)
        if (another) {
          setLast(result)
          setName('')
          setRegistration('')
          setShowErrors(false)
        } else {
          onClose()
        }
      },
    )
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose() }}>
      <DialogContent showCloseButton={false} disableClose={pending} className="max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Cadastrar estudante</DialogTitle>
          <DialogDescription>O código institucional é criado automaticamente.</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={submit}>
          <fieldset disabled={pending} className="space-y-5">
            <DialogError message={error} />
            {last && (
              <Alert variant={last.linkFailed ? 'warning' : 'success'} role="status">
                <CheckCircle2 />
                <AlertDescription>{last.student.name} foi cadastrado{last.linkFailed ? ', mas ficou sem turma' : ''}.</AlertDescription>
              </Alert>
            )}
            <StudentFields name={name} registration={registration} onName={setName} onRegistration={setRegistration} showErrors={showErrors} />
            {cohorts.length > 0 && (
              <div className="space-y-2">
                <Label htmlFor="new-student-cohort">Turma <span className="font-normal text-muted-foreground">(opcional)</span></Label>
                <Select value={cohortId} onValueChange={setCohortId} disabled={pending}>
                  <SelectTrigger id="new-student-cohort"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_COHORT}>Sem turma por enquanto</SelectItem>
                    {cohorts.map(group => <SelectItem key={group.id} value={String(group.id)}>{group.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-[15px]">
              <Checkbox checked={another} onChange={event => setAnother(event.target.checked)} />
              Cadastrar outro em seguida
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
              <Button type="submit">Cadastrar estudante</Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function AssignCohortDialog({ student, cohorts, pending, error, save, perform, onClose, onLinked }: Actions & {
  student: Student
  cohorts: ManagedCohort[]
  onClose: () => void
  onLinked: (cohort: ManagedCohort) => void
}) {
  const [cohortId, setCohortId] = useState('')
  const available = cohorts.filter(group => !group.studentIds.includes(student.id))

  function submit(event: FormEvent) {
    event.preventDefault()
    const cohort = available.find(item => String(item.id) === cohortId)
    if (!cohort) return
    void perform(
      () => save<ManagedCohort>(`/cohorts/${cohort.id}/students`, 'POST', { studentIds: [student.id] }),
      updated => { onLinked(updated); onClose() },
      `${student.name} entrou na turma ${cohort.name}.`,
    )
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose() }}>
      <DialogContent showCloseButton={false} disableClose={pending} className="max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Colocar em turma</DialogTitle>
          <DialogDescription>Escolha a turma de {student.name}.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <fieldset disabled={pending} className="space-y-5">
            <DialogError message={error} />
            {available.length ? (
              <div className="space-y-2">
                <Label htmlFor="assign-cohort">Turma</Label>
                <Select value={cohortId} onValueChange={setCohortId} disabled={pending}>
                  <SelectTrigger id="assign-cohort"><SelectValue placeholder="Selecione a turma" /></SelectTrigger>
                  <SelectContent>
                    {available.map(group => <SelectItem key={group.id} value={String(group.id)}>{group.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            ) : <p className="text-[15px] text-muted-foreground">Nenhuma turma disponível. Crie uma turma na seção Turmas.</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
              <Button type="submit" disabled={!cohortId}>Colocar em turma</Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function AddStudentsDialog({ cohort, cohorts, students, pending, error, save, perform, onClose, onLinked, onNewStudent }: Actions & {
  cohort: ManagedCohort
  cohorts: ManagedCohort[]
  students: Student[]
  onClose: () => void
  onLinked: (cohort: ManagedCohort) => void
  onNewStudent: () => void
}) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<number[]>([])
  const available = students.filter(student => !cohort.studentIds.includes(student.id))
  const visible = available.filter(student => matchesStudent(student, query))
  const count = selected.length

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!count) return
    void perform(
      () => save<ManagedCohort>(`/cohorts/${cohort.id}/students`, 'POST', { studentIds: selected }),
      updated => { onLinked(updated); onClose() },
      count === 1 ? '1 estudante adicionado à turma.' : `${count} estudantes adicionados à turma.`,
    )
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose() }}>
      <DialogContent showCloseButton={false} disableClose={pending} className="max-w-[560px]">
        <DialogHeader>
          <DialogTitle>Adicionar estudantes</DialogTitle>
          <DialogDescription>Escolha quem entra na turma {cohort.name}.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <fieldset disabled={pending} className="min-w-0 space-y-4">
            <DialogError message={error} />
            {available.length > 0 && <SearchField label="Buscar por nome ou matrícula" value={query} onChange={setQuery} />}
            {visible.length > 0 ? (
              <ul className="max-h-[min(22rem,40dvh)] divide-y divide-border overflow-y-auto border-y border-border">
                {visible.map(student => {
                  const current = cohortsOf(cohorts, student.id)
                  return (
                    <li key={student.id}>
                      <label className="flex min-h-16 cursor-pointer items-center gap-3.5 py-2.5 hover:bg-accent/50">
                        <Checkbox
                          checked={selected.includes(student.id)}
                          onChange={event => setSelected(ids => event.target.checked ? [...ids, student.id] : ids.filter(id => id !== student.id))}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] font-semibold wrap-anywhere">{student.name}</span>
                          <span className="block text-sm text-muted-foreground wrap-anywhere">{student.registration}</span>
                        </span>
                        <span className="max-w-[45%] text-right text-sm text-muted-foreground wrap-anywhere">
                          {current.length ? current.map(group => group.name).join(', ') : 'Sem turma'}
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p role="status" className="text-[15px] text-muted-foreground">
                {!students.length
                  ? 'Nenhum estudante cadastrado na instituição.'
                  : !available.length
                    ? 'Todos os estudantes cadastrados já estão nesta turma.'
                    : 'Nenhum estudante encontrado. Confira o nome ou a matrícula.'}
              </p>
            )}
            <button
              type="button"
              onClick={onNewStudent}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg text-left text-sm font-semibold text-primary"
            >
              <Plus aria-hidden className="size-4 shrink-0" />
              <span className="underline underline-offset-4">Cadastrar um estudante novo nesta turma</span>
            </button>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
              <Button type="submit" disabled={!count}>
                {count === 0 ? 'Adicionar estudantes' : count === 1 ? 'Adicionar 1 estudante' : `Adicionar ${count} estudantes`}
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  )
}
