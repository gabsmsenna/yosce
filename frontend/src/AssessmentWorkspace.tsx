import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ChevronDown, CircleCheck, CircleX, ClipboardCheck, Contrast, Loader2, Lock } from 'lucide-react'
import type { Assessment, DashboardStudent } from './api'
import { ConnectionStatus, resolveConnectionState, type ConnectionState } from './components/ConnectionStatus'
import { ConfirmDialog } from './ConfirmDialog'
import darkLogo from './assets/yosce-dark.webp'
import lightLogo from './assets/yosce-light.webp'
import { Alert, AlertDescription } from './components/ui/alert'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'
import { Progress } from './components/ui/progress'
import { formatPoints } from './lib/format'
import { cn } from './lib/utils'

const number = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })
const outcomes = {
  complete: { label: 'Realizado', icon: CircleCheck, button: 'border-station-action bg-station-action text-white', card: 'border-station-action', summary: 'bg-success-soft text-success' },
  partial: { label: 'Parcial', icon: Contrast, button: 'border-evaluation-partial bg-evaluation-partial text-white', card: 'border-evaluation-partial', summary: 'bg-warning-soft text-warning' },
  zero: { label: 'Não realizado', icon: CircleX, button: 'border-evaluation-zero bg-evaluation-zero text-white', card: 'border-evaluation-zero', summary: 'bg-destructive-soft text-destructive' },
}

function outcome(points: number, maximum: number) {
  return points === 0 ? 'zero' : points === maximum ? 'complete' : 'partial'
}

export function evaluationSummary({ criteria, answers }: Assessment) {
  const groups = { complete: { count: 0, cents: 0 }, partial: { count: 0, cents: 0 }, zero: { count: 0, cents: 0 } }
  let earned = 0
  let maximum = 0
  let answered = 0
  for (const criterion of criteria) {
    const max = Math.max(0, ...criterion.options.map(option => option.points))
    maximum += Math.round(max * 100)
    const choice = criterion.options.find(option => option.id === answers[criterion.position])
    if (!choice) continue
    answered++
    const cents = Math.round(choice.points * 100)
    const group = groups[outcome(choice.points, max)]
    group.count++
    group.cents += cents
    earned += cents
  }

  // Match the server's decimal HALF_UP calculation on cent values.
  const score = maximum ? Math.floor((earned * 2000 + maximum) / (2 * maximum)) / 100 : null
  return { groups, score, answered }
}

export function AssessmentWorkspace({
  assessment, summary, busy, locked, connected, connectionState, onRetryConnection, finalized, closed, saving,
  awaitingAnswerConfirmation = false, saveStatus, backLabel, leaveBlocked, switchBlocked,
  onBack, onSelectStudent, onAnswer, onConfirm, canFinalize, finalizationHint, children, notesEditor, syncWarning,
}: {
  assessment: Assessment
  summary: ReturnType<typeof evaluationSummary>
  busy: boolean
  locked: boolean
  connected: boolean
  connectionState?: ConnectionState
  onRetryConnection?: () => void
  finalized: boolean
  closed: boolean
  saving: boolean
  awaitingAnswerConfirmation?: boolean
  saveStatus?: string
  backLabel: string
  leaveBlocked: boolean
  switchBlocked: boolean

  onBack: () => void
  onSelectStudent: () => void
  onAnswer: (position: number, optionId: number) => void
  onConfirm: () => void
  canFinalize: boolean
  finalizationHint?: string
  children?: ReactNode
  notesEditor?: ReactNode
  syncWarning?: ReactNode
}) {
  const [showSaving, setShowSaving] = useState(false)
  const savingShownAt = useRef(0)
  useEffect(() => {
    if (saveStatus) {
      setShowSaving(false)
      return
    }
    if (awaitingAnswerConfirmation === showSaving) return
    const delay = awaitingAnswerConfirmation ? 600 : Math.max(0, 400 - (performance.now() - savingShownAt.current))
    const timer = window.setTimeout(() => {
      if (awaitingAnswerConfirmation) savingShownAt.current = performance.now()
      setShowSaving(awaitingAnswerConfirmation)
    }, delay)
    return () => window.clearTimeout(timer)
  }, [awaitingAnswerConfirmation, saveStatus, showSaving])

  const { answered, score } = summary
  const total = assessment.criteria.length
  const readOnly = finalized || closed
  const hasDisplayedScore = finalized || answered > 0
  const displayedScore = hasDisplayedScore ? (assessment.score ?? score) : null
  const scoreLabel = finalized ? 'Nota final' : answered === 0 ? 'Sem respostas' : 'Nota parcial'
  const resolvedConnectionState = connectionState ?? resolveConnectionState({
    online: connected,
    syncing: saving && !busy,
  })
  const student = (
    <span className="min-w-0 text-left">
      <span className="block font-semibold wrap-anywhere">{assessment.student.name}</span>
      <span className="block text-xs text-white/75">
        {assessment.student.registration} · {finalized ? 'Avaliação finalizada' : closed ? 'Prova encerrada' : `${answered}/${total} respondidos`}
      </span>
    </span>
  )

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      <header className="shrink-0 bg-primary text-white [--ring:#fff]">
        <div className="mx-auto grid max-w-5xl grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-6 md:grid-cols-[auto_auto_minmax(0,1fr)_auto_auto]">
          <Button variant="outline" aria-label={backLabel} title={backLabel} onClick={onBack} disabled={leaveBlocked} className="min-h-12 min-w-12 rounded-lg border-white/20 bg-white/8 p-0 text-white hover:border-white/30 hover:bg-white/15 active:bg-white/20">
            <ArrowLeft />
          </Button>
          <img src={darkLogo} width={340} height={112} className="h-auto w-20 sm:w-24" alt="yosce" />
          <div className="col-span-3 col-start-1 row-start-2 min-w-0 md:col-span-1 md:col-start-3 md:row-start-1 md:border-l md:border-white/20 md:pl-3">
            <h1 className="text-base leading-snug font-semibold tracking-tight wrap-anywhere md:text-lg">{assessment.station.title}</h1>
            <p className="text-xs text-white/75">Checklist v{assessment.station.version}</p>
          </div>
          <button
            type="button"
            aria-label={`Selecionar estudante. Atual: ${assessment.student.name}, ${assessment.student.registration}`}
            aria-haspopup="dialog"
            onClick={onSelectStudent}
            disabled={switchBlocked}
            className="col-span-3 flex min-h-12 min-w-0 items-center justify-between gap-3 rounded-lg border border-white/20 bg-white/6 px-3 py-1.5 text-sm hover:bg-white/12 disabled:opacity-85 md:col-span-1 md:max-w-64"
          >
            {student}
            <ChevronDown aria-hidden className="size-4 shrink-0 text-white/80" />
          </button>
          <ConnectionStatus
            state={resolvedConnectionState}
            onRetry={onRetryConnection}
            retrying={busy || saving}
            showBadge={false}
            className="col-start-3 row-start-1 md:col-start-5"
          />
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl space-y-4 px-4 py-5 sm:px-6 sm:py-7">
          {children}
          {finalized && (
            <Alert className="bg-muted/60 text-foreground">
              <Lock aria-hidden />
              <AlertDescription>
                Avaliação finalizada — registro disponível apenas para consulta.
              </AlertDescription>
            </Alert>
          )}
          {assessment.criteria.map(criterion => {
            const maximum = Math.max(0, ...criterion.options.map(option => option.points))
            const selected = criterion.options.find(option => option.id === assessment.answers[criterion.position])
            const answeredStyle = selected && outcomes[outcome(selected.points, maximum)]
            return (
              <fieldset key={criterion.position} disabled={locked} className={cn('min-w-0 rounded-xl border bg-card p-4 sm:p-5', answeredStyle?.card)}>
                <legend className="sr-only">{criterion.position}. {criterion.label}</legend>
                <div className="mb-4 grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2.5">
                  <span aria-hidden className="rounded-md border bg-muted px-1.5 py-0.5 text-xs font-semibold text-muted-foreground">
                    {String(criterion.position).padStart(2, '0')}
                  </span>
                  <p aria-hidden className="min-w-0 text-sm leading-snug font-semibold wrap-anywhere sm:text-base">{criterion.label}</p>
                  <Badge variant="secondary" aria-label={`Máximo de ${number.format(maximum)} ${maximum === 1 ? 'ponto' : 'pontos'}`} className="px-2">{formatPoints(maximum, number)}</Badge>
                </div>

                <div className="grid gap-2 sm:grid-cols-3">
                  {[...criterion.options].sort((left, right) => right.points - left.points).map(option => {
                    const state = outcomes[outcome(option.points, maximum)]
                    const Icon = state.icon
                    const checked = selected?.id === option.id
                    return (
                      <label key={option.id} className={cn(
                        'relative flex min-h-14 min-w-0 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors duration-150 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring',
                        checked
                          ? state.button
                          : readOnly
                            ? 'cursor-default border-border/60 bg-muted/50 text-muted-foreground'
                            : 'border-input bg-card text-foreground',
                        !locked && 'cursor-pointer',
                        !locked && !checked && 'hover:border-primary hover:bg-muted',
                      )}>
                        <input type="radio" name={`criterion-${criterion.position}`} checked={checked} onChange={() => onAnswer(criterion.position, option.id)} className="sr-only" />
                        <Icon aria-hidden className="size-4 shrink-0" />
                        <span className="min-w-0 wrap-anywhere">{option.label}</span>
                        <span className={cn('shrink-0 text-xs', checked ? 'text-white' : 'text-muted-foreground')}>{formatPoints(option.points, number)}</span>
                      </label>
                    )
                  })}
                </div>
              </fieldset>
            )
          })}
          {notesEditor}
        </div>
      </main>

      <footer className="shrink-0 border-t bg-card pb-[env(safe-area-inset-bottom)]">
        {syncWarning && <div className="mx-auto max-w-5xl px-4 pt-2 sm:px-6">{syncWarning}</div>}
        <div className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-x-6 sm:px-6">
          <div className="min-w-0 space-y-1.5">
            <p className="text-xs font-semibold sm:text-sm">{answered} de {total} critérios respondidos</p>
            <Progress value={total ? (answered / total) * 100 : 0} aria-label="Critérios respondidos" className="h-1.5 max-w-64 [&>div]:bg-station-action" />
            <p role="status" className="min-h-5 text-xs leading-5 text-muted-foreground sm:text-sm">
              {saveStatus ?? (showSaving ? 'Salvando respostas…' : 'Salvamento automático')}
            </p>
          </div>
          <div className="border-l pl-3 sm:pl-5">
            <p className="text-xs font-medium text-muted-foreground">{scoreLabel}</p>
            <p className="text-lg font-semibold text-primary sm:text-xl">{displayedScore === null ? '—' : number.format(displayedScore)} <span className="text-xs font-medium text-muted-foreground">/ 10</span></p>
          </div>
          {!finalized && !closed && (
            <div className="col-span-2 flex flex-col items-stretch gap-1 sm:col-span-1 sm:max-w-72">
              <Button disabled={busy || !canFinalize} onClick={onConfirm} aria-describedby={finalizationHint ? 'assessment-finish-hint' : undefined} className="min-h-12">
                Finalizar avaliação <ClipboardCheck />
              </Button>
              {finalizationHint && <p id="assessment-finish-hint" className="text-xs text-muted-foreground sm:text-sm">{finalizationHint}</p>}
            </div>
          )}
        </div>
      </footer>
    </div>
  )
}

export function EvaluationReview({ assessment, summary, notes, busy, blocked, offline = false, onCancel, onSubmit, error }: {
  assessment: Assessment
  summary: ReturnType<typeof evaluationSummary>
  notes: string
  busy: boolean
  blocked: boolean
  offline?: boolean
  onCancel: () => void
  onSubmit: () => void
  error: string
}) {
  return (
    <ConfirmDialog title="Resumo da avaliação" dismissible={!busy} onClose={() => { if (!busy) onCancel() }} actions={<>
      <Button autoFocus variant="outline" onClick={onCancel} disabled={busy}>Voltar e revisar</Button>
      <Button disabled={busy || blocked} onClick={onSubmit}>{busy && <Loader2 className="animate-spin" />} Confirmar finalização</Button>
    </>}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <img src={lightLogo} width={340} height={106} className="h-auto w-20" alt="yosce" />
        <span className="text-sm text-muted-foreground wrap-anywhere">{assessment.station.title}</span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold wrap-anywhere">{assessment.student.name}</p>
          <p className="text-xs text-muted-foreground">{assessment.student.registration}</p>
        </div>
        <div className="rounded-lg border bg-muted px-4 py-2">
          <p className="text-xs font-medium text-muted-foreground">Nota prevista</p>
          <p className="text-xl font-semibold text-primary">{summary.score === null ? '—' : number.format(summary.score)} <span className="text-sm font-medium text-muted-foreground">/ 10</span></p>
        </div>
      </div>
      <dl className="grid gap-2 sm:grid-cols-3" aria-label="Pontuação por categoria">
        {(Object.keys(outcomes) as (keyof typeof outcomes)[]).map(kind => {
          const { label, icon: Icon, summary: tone } = outcomes[kind]
          const { count, cents } = summary.groups[kind]
          return (
            <div key={kind} className={cn('rounded-lg border p-3', tone)}>
              <dt className="flex items-center gap-1.5 text-xs font-medium"><Icon aria-hidden className="size-4 shrink-0" /> {label}</dt>
              <dd className="mt-1 text-sm font-semibold">{count} {count === 1 ? 'critério' : 'critérios'}</dd>
              <dd className="text-xs">{formatPoints(cents / 100, number)} do checklist</dd>
            </div>
          )
        })}
      </dl>
      {notes.trim() && (
        <div className="space-y-1">
          <h3 className="text-sm font-medium">Observação adicional</h3>
          <p className="rounded-lg bg-muted px-3 py-2 text-sm whitespace-pre-wrap wrap-anywhere">{notes.trim()}</p>
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        {offline
          ? 'Sem conexão: a avaliação será salva neste dispositivo como pendente de envio, ficará somente leitura e será enviada automaticamente ao reconectar.'
          : 'Após a confirmação, a avaliação ficará disponível apenas para consulta.'}
      </p>
      {error && <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{error}</p>}
    </ConfirmDialog>
  )
}

export type PickerStudentStatus =
  | 'current'
  | 'available'
  | 'editing'
  | 'pending'
  | 'confirmed'
  | 'conflict'
  | 'other_examiner'
  | 'occurrence'

export type PickerStudent = DashboardStudent & {
  pickerStatus?: PickerStudentStatus
  occurrenceKind?: 'ABSENT' | 'CANCELLED' | null
}

function pickerBadge(item: PickerStudent, isCurrent: boolean): { label: string; variant: 'default' | 'secondary' | 'success' | 'warning' | 'destructive' | 'outline'; blocked: boolean } {
  if (isCurrent) return { label: 'Atual', variant: 'secondary', blocked: true }
  switch (item.pickerStatus) {
    case 'pending':
      return { label: 'Pendente de envio', variant: 'warning', blocked: false }
    case 'conflict':
      return { label: 'Conflito', variant: 'destructive', blocked: false }
    case 'confirmed':
      return { label: 'Confirmada', variant: 'success', blocked: false }
    case 'editing':
      return { label: 'Em edição', variant: 'warning', blocked: false }
    case 'other_examiner':
      return { label: 'Outro avaliador', variant: 'outline', blocked: true }
    case 'occurrence':
      return { label: item.occurrenceKind === 'CANCELLED' ? 'Cancelado' : 'Ausente', variant: 'outline', blocked: true }
    case 'available':
      return { label: 'Disponível', variant: 'secondary', blocked: false }
    default:
      if (item.finalizedAt) return { label: 'Finalizada', variant: 'success', blocked: false }
      if (item.ownDraft) return { label: 'Em andamento', variant: 'warning', blocked: false }
      return { label: 'Pendente', variant: 'secondary', blocked: false }
  }
}

export function EvaluationStudentPicker({ current, roster, notice, loading, canOpen, closed, connected = true, error, onClose, onRetry, onOpen }: {
  current: number
  roster?: PickerStudent[]
  notice?: string
  loading: boolean
  canOpen: boolean
  closed: boolean
  connected?: boolean
  error: string
  onClose: () => void
  onRetry: () => void
  onOpen: (item: PickerStudent) => void
}) {
  const [target, setTarget] = useState<PickerStudent>()
  const targetIsReadOnly = Boolean(
    target && (target.finalizedAt || target.pickerStatus === 'confirmed' || target.pickerStatus === 'pending' || target.pickerStatus === 'conflict'),
  )
  return (
    <ConfirmDialog title="Selecionar estudante" onClose={onClose} actions={<>
      <Button autoFocus variant="outline" onClick={onClose}>Voltar ao checklist</Button>
      {target && <Button disabled={loading || !canOpen} onClick={() => onOpen(target)}>{targetIsReadOnly ? 'Revisar avaliação' : 'Abrir avaliação'}</Button>}
    </>}>
      {notice && <p role="status" className="rounded-lg bg-success-soft p-3 text-sm text-success">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{error}</p>}
      {loading && !roster && <p role="status" className="text-sm text-muted-foreground">Carregando estudantes…</p>}
      {!roster && error && <Button variant="outline" disabled={loading || !canOpen} onClick={onRetry}>Tentar novamente</Button>}
      {roster && !roster.length && <p className="text-sm text-muted-foreground">Nenhum estudante disponível para esta estação.</p>}
      {Boolean(roster?.length) && (
        <ul aria-label="Estudantes da estação" className="divide-y rounded-lg border">
          {roster?.map(item => {
            const isCurrent = item.student.id === current
            const meta = pickerBadge(item, isCurrent)
            const confirmedOffline = !connected && (item.pickerStatus === 'confirmed' || Boolean(item.finalizedAt))
            const disabled = isCurrent || meta.blocked || confirmedOffline || (closed && !item.finalizedAt && item.pickerStatus !== 'confirmed' && item.pickerStatus !== 'conflict' && item.pickerStatus !== 'pending') || loading
            return (
              <li key={item.student.id}>
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={target?.student.id === item.student.id}
                  onClick={() => setTarget(item)}
                  className="flex min-h-12 w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left hover:bg-muted focus-visible:-outline-offset-2 aria-pressed:bg-accent disabled:text-muted-foreground"
                >
                  <span className="min-w-0 text-sm font-medium wrap-anywhere">{item.student.name} <span className="block text-xs text-muted-foreground">{item.student.registration}</span></span>
                  <Badge variant={meta.variant}>{meta.label}</Badge>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </ConfirmDialog>
  )
}
