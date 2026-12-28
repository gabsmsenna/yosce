import { useEffect, useEffectEvent, useState, type FormEvent } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { Pencil, X } from 'lucide-react'
import type { ExamStatus } from '@/api'
import { HttpError, signedRequest } from '@/session'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ExamStatusBadge } from '@/exams/examStatus'
import { formatScore } from '@/lib/format'
import { DialogError, StudentFields } from './StudentDialogs'
import { cohortsOf, type Actions, type ManagedCohort, type Student } from './shared'

type StationStatus = 'FINALIZED' | 'DRAFT' | 'PENDING' | 'ABSENT' | 'CANCELLED'
type StudentHistory = {
  exams: {
    examId: number
    examTitle: string
    examStatus: ExamStatus
    publishedVersion: number | null
    studentStatus: 'COMPLETE' | 'INCOMPLETE' | 'ABSENT'
    finalScore: number | null
    stations: { stationId: number; stationTitle: string; weight: number; status: StationStatus; score: number | null }[]
  }[]
}

const stationStatus: Record<StationStatus, string> = {
  FINALIZED: 'Finalizada',
  DRAFT: 'Em avaliação',
  PENDING: 'Pendente',
  ABSENT: 'Ausente',
  CANCELLED: 'Cancelada',
}
const weightFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })

export function StudentSheet({
  tenant, student, cohorts, pending, error, save, perform, onClose, onUpdated, onOpenCohort, onAssign, onSessionEnded,
}: Actions & {
  tenant: number
  student: Student
  cohorts: ManagedCohort[]
  onClose: () => void
  onUpdated: (student: Student) => void
  onOpenCohort: (id: number) => void
  onAssign: (student: Student) => void
  onSessionEnded: (message: string) => void
}) {
  const [history, setHistory] = useState<StudentHistory | null>()
  const [attempt, setAttempt] = useState(0)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(student.name)
  const [registration, setRegistration] = useState(student.registration)
  const [showErrors, setShowErrors] = useState(false)
  const [copied, setCopied] = useState('')
  const endSession = useEffectEvent(onSessionEnded)
  const groups = cohortsOf(cohorts, student.id)

  useEffect(() => {
    let active = true
    signedRequest<StudentHistory>(`/institutions/${tenant}/management/students/${student.id}/history`)
      .then(view => { if (active) setHistory(view) })
      .catch((failure: unknown) => {
        if (!active) return
        setHistory(null)
        if (failure instanceof HttpError && failure.status === 401) endSession(failure.message)
      })
    return () => { active = false }
  }, [tenant, student.id, attempt])

  function submit(event: FormEvent) {
    event.preventDefault()
    setShowErrors(true)
    if (!name.trim() || !registration.trim()) return
    void perform(
      () => save<Student>(`/students/${student.id}`, 'PUT', { name, registration }),
      updated => { onUpdated(updated); setEditing(false) },
      'Dados do estudante atualizados.',
    )
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(student.code)
      setCopied('Copiado')
    } catch {
      setCopied('Selecione o código para copiar')
    }
  }

  return (
    <DialogPrimitive.Root open onOpenChange={open => { if (!open && !pending) onClose() }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/55" />
        <DialogPrimitive.Content className="fixed inset-y-0 right-0 z-50 w-full max-w-[520px] overflow-y-auto bg-card px-5 py-6 text-foreground focus:outline-none sm:px-9 sm:py-8">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <DialogPrimitive.Title className="text-[26px] leading-9 font-semibold tracking-[-0.02em] wrap-anywhere">{student.name}</DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-1 text-[15px] text-muted-foreground wrap-anywhere">Matrícula {student.registration}</DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close asChild>
              <Button variant="outline" size="icon" aria-label="Fechar" disabled={pending}><X /></Button>
            </DialogPrimitive.Close>
          </div>

          {editing ? (
            <form noValidate onSubmit={submit} className="mt-5 rounded-xl border border-border p-5">
              <fieldset disabled={pending} className="space-y-4">
                <DialogError message={error} />
                <StudentFields name={name} registration={registration} onName={setName} onRegistration={setRegistration} showErrors={showErrors} />
                <div className="flex flex-wrap gap-3">
                  <Button type="submit">Salvar</Button>
                  <Button type="button" variant="outline" onClick={() => setEditing(false)}>Cancelar</Button>
                </div>
              </fieldset>
            </form>
          ) : (
            <Button
              variant="outline"
              className="mt-5"
              onClick={() => { setName(student.name); setRegistration(student.registration); setShowErrors(false); setEditing(true) }}
            >
              <Pencil /> Editar dados
            </Button>
          )}

          <section aria-labelledby="student-history" className="mt-8">
            <h3 id="student-history" className="border-b border-border pb-4 text-lg font-semibold tracking-tight">Histórico de provas</h3>
            {history === undefined ? (
              <div role="status" aria-label="Carregando histórico" className="space-y-3 py-5">
                <Skeleton className="h-5 w-56 max-w-full" />
                <Skeleton className="h-5 w-24" />
              </div>
            ) : history === null ? (
              <div role="alert" className="space-y-3 py-5 text-[15px] text-muted-foreground">
                <p>Não foi possível carregar o histórico.</p>
                <Button variant="outline" size="sm" onClick={() => { setHistory(undefined); setAttempt(value => value + 1) }}>Tentar de novo</Button>
              </div>
            ) : history.exams.length === 0 ? (
              <p className="py-5 text-[15px] text-muted-foreground">Este estudante ainda não participou de nenhuma prova.</p>
            ) : (
              <ul>
                {history.exams.map(exam => (
                  <li key={exam.examId} className="border-b border-border py-5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold wrap-anywhere">{exam.examTitle}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                          <ExamStatusBadge status={exam.examStatus} />
                          {exam.publishedVersion !== null && <span className="text-sm text-muted-foreground">Publicação v{exam.publishedVersion}</span>}
                        </div>
                      </div>
                      {exam.finalScore !== null ? (
                        <p className="shrink-0 text-right">
                          <span className="block text-[32px] leading-8 font-semibold tracking-[-0.03em]">{formatScore(exam.finalScore)}</span>
                          <span className="mt-1 block text-sm text-muted-foreground">nota final</span>
                        </p>
                      ) : (
                        <p className="shrink-0 text-right text-[15px] text-muted-foreground">
                          {exam.studentStatus === 'ABSENT' ? 'Ausente' : 'Sem nota final'}
                        </p>
                      )}
                    </div>
                    <dl className="mt-5 space-y-2 text-[15px]">
                      {exam.stations.map(station => (
                        <div key={station.stationId} className="flex justify-between gap-4">
                          <dt className="min-w-0 text-muted-foreground wrap-anywhere">{station.stationTitle}, peso {weightFormat.format(station.weight)}</dt>
                          <dd className={station.score !== null ? 'font-medium' : 'text-muted-foreground'}>
                            {station.score !== null ? formatScore(station.score) : stationStatus[station.status]}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="student-academic" className="mt-8">
            <h3 id="student-academic" className="text-lg font-semibold tracking-tight">Dados acadêmicos</h3>
            <dl className="mt-3 text-[15px]">
              <div className="flex min-h-14 items-center justify-between gap-4">
                <dt className="text-muted-foreground">{groups.length > 1 ? 'Turmas' : 'Turma'}</dt>
                <dd className="flex min-w-0 flex-wrap justify-end gap-x-3">
                  {groups.length ? groups.map(group => (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => onOpenCohort(group.id)}
                      className="min-h-11 cursor-pointer text-right font-medium wrap-anywhere underline underline-offset-4 hover:text-primary"
                    >
                      {group.name}
                    </button>
                  )) : (
                    <Button variant="outline" size="sm" onClick={() => onAssign(student)}>Colocar em turma</Button>
                  )}
                </dd>
              </div>
              <div className="flex min-h-14 items-center justify-between gap-4">
                <dt className="text-muted-foreground">Código institucional</dt>
                <dd className="flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-1">
                  <span className="wrap-anywhere">{student.code}</span>
                  <Button variant="outline" size="sm" aria-label="Copiar código institucional" onClick={() => void copyCode()}>Copiar</Button>
                </dd>
              </div>
            </dl>
            <p role="status" className="min-h-5 text-right text-sm text-muted-foreground">{copied}</p>
          </section>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
