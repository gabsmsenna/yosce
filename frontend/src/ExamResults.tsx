import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  FileDown,
  History,
  Lock,
  Pencil,
  RefreshCw,
  Send,
  UserX,
} from 'lucide-react'
import { HttpError, signedBlob, signedRequest, signedText } from './session'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { pluralize } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'

type ExamStatus = 'PREPARATION' | 'OPEN' | 'CLOSED' | 'PUBLISHED'
type Exam = { id: number; title: string; status: ExamStatus }
type StationSummary = { id: number; title: string; weight: number; checklistId: number; checklistVersion: number }
type OccurrenceInfo = { kind: 'ABSENT' | 'CANCELLED'; reason: string; recordedBy: string; recordedAt: string }
type StationCell = {
  stationId: number
  stationTitle: string
  weight: number
  status: 'FINALIZED' | 'DRAFT' | 'PENDING' | 'ABSENT' | 'CANCELLED'
  score: number | null
  finalizedAt: string | null
  examinerId: number | null
  examinerName: string | null
  rectificationCount: number
  occurrence: OccurrenceInfo | null
}
type StudentResult = {
  studentId: number
  name: string
  registration: string
  code: string
  status: 'COMPLETE' | 'INCOMPLETE' | 'ABSENT'
  finalScore: number | null
  stations: StationCell[]
}
type ReconciliationCounts = {
  expected: number
  finalized: number
  drafts: number
  pending: number
  absent: number
  cancelled: number
}
type PublicationRecord = {
  version: number
  publishedBy: string
  publishedAt: string
  revokedAt: string | null
}
type ExamResultsView = {
  exam: Exam
  counts: ReconciliationCounts
  stations: StationSummary[]
  students: StudentResult[]
  publications: PublicationRecord[]
  needsRepublication: boolean
}
type CriterionOptionView = { id: number; label: string; points: number }
type CriterionView = { position: number; label: string; options: CriterionOptionView[] }
type RectificationRecord = {
  id: number
  previousScore: number
  newScore: number
  previousAnswers: Record<string, number>
  newAnswers: Record<string, number>
  reason: string
  rectifiedBy: string
  rectifiedAt: string
}
type AssessmentDetail = {
  examId: number
  examStatus: ExamStatus
  stationId: number
  stationTitle: string
  studentId: number
  studentName: string
  studentRegistration: string
  checklistId: number
  checklistVersion: number
  score: number
  finalizedAt: string
  examinerName: string
  criteria: CriterionView[]
  answers: Record<string, number>
  rectifications: RectificationRecord[]
}
type AuditEvent = {
  id: number
  eventType: string
  actorAccountId: string
  actorEmail: string
  examId: number | null
  stationId: number | null
  studentId: number | null
  details: Record<string, unknown>
  occurredAt: string
}
type DistributionBucket = { label: string; count: number }
type CriterionPerformance = {
  position: number
  label: string
  denominator: number
  averagePoints: number | null
  maxPoints: number
  averagePercent: number | null
}
type StationPerformance = {
  stationId: number
  title: string
  weight: number
  expectedCount: number
  finalizedCount: number
  averageScore: number | null
  minScore: number | null
  maxScore: number | null
  criteria: CriterionPerformance[]
}
type CollectiveReport = {
  examId: number
  examTitle: string
  examStatus: ExamStatus
  eligibleStudents: number
  completeStudents: number
  incompleteStudents: number
  absentStudents: number
  completionRatePercent: number
  averageFinalScore: number | null
  minFinalScore: number | null
  maxFinalScore: number | null
  distribution: DistributionBucket[]
  stations: StationPerformance[]
}

const formatScore = (value: number | null) =>
  value === null ? '—' : value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

const studentStatusLabel: Record<StudentResult['status'], string> = {
  COMPLETE: 'Completa',
  INCOMPLETE: 'Incompleta',
  ABSENT: 'Ausente',
}

const studentStatusVariant: Record<StudentResult['status'], 'success' | 'warning' | 'secondary'> = {
  COMPLETE: 'success',
  INCOMPLETE: 'warning',
  ABSENT: 'secondary',
}

const cellStatusLabel: Record<StationCell['status'], string> = {
  FINALIZED: 'Finalizada',
  DRAFT: 'Rascunho',
  PENDING: 'Pendente',
  ABSENT: 'Ausente',
  CANCELLED: 'Cancelada',
}

const auditLabel: Record<string, string> = {
  EXAM_OPENED: 'Prova aberta',
  EXAM_CLOSED: 'Prova encerrada',
  OCCURRENCE_RECORDED: 'Ocorrência registrada',
  ASSESSMENT_RECTIFIED: 'Avaliação retificada',
  EXAM_PUBLISHED: 'Resultados publicados',
  RESULTS_EXPORTED_CSV: 'CSV exportado',
  REPORT_POLICY_UPDATED: 'Política de relatórios atualizada',
  INDIVIDUAL_REPORT_PDF_EXPORTED: 'PDF individual emitido',
}

export default function ExamResults({
  tenant,
  exam,
  onExamUpdated,
  onSessionEnded,
}: {
  tenant: number
  exam: Exam
  onExamUpdated: (exam: Exam) => void
  onSessionEnded: (message: string) => void
}) {
  const base = `/institutions/${tenant}/management`
  const [view, setView] = useState<ExamResultsView>()
  const [collective, setCollective] = useState<CollectiveReport>()
  const [audit, setAudit] = useState<AuditEvent[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmClose, setConfirmClose] = useState(false)

  const [occurrenceTarget, setOccurrenceTarget] = useState<{
    stationId: number
    stationTitle: string
    studentId: number
    studentName: string
  }>()
  const [occurrenceKind, setOccurrenceKind] = useState<'ABSENT' | 'CANCELLED'>('ABSENT')
  const [occurrenceReason, setOccurrenceReason] = useState('')

  const [detail, setDetail] = useState<AssessmentDetail>()
  const [rectifyAnswers, setRectifyAnswers] = useState<Record<number, number>>({})
  const [rectifyReason, setRectifyReason] = useState('')

  function handleError(failure: unknown) {
    const message = failure instanceof Error ? failure.message : 'Não foi possível concluir a operação.'
    setError(message)
    if (failure instanceof HttpError && failure.status === 401) onSessionEnded(message)
  }

  async function refreshAll() {
    setBusy(true)
    setError('')
    try {
      const [resultsData, collectiveData, auditData] = await Promise.all([
        signedRequest<ExamResultsView>(`${base}/exams/${exam.id}/results`),
        signedRequest<CollectiveReport>(`${base}/exams/${exam.id}/collective-report`),
        signedRequest<AuditEvent[]>(`${base}/audit-log?examId=${exam.id}`),
      ])
      setView(resultsData)
      setCollective(collectiveData)
      setAudit(auditData)
      onExamUpdated(resultsData.exam)
    } catch (failure) {
      handleError(failure)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    setConfirmClose(false)
    setOccurrenceTarget(undefined)
    setDetail(undefined)
    setNotice('')
    void refreshAll()
  }, [tenant, exam.id])

  async function handleCloseExam() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await signedRequest(`${base}/exams/${exam.id}/closing`, 'PUT')
      setConfirmClose(false)
      setNotice('Prova encerrada. Rascunhos existentes foram preservados para reconciliação.')
      await refreshAll()
    } catch (failure) {
      handleError(failure)
      setBusy(false)
    }
  }

  async function handlePublish() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const published = await signedRequest<ExamResultsView>(`${base}/exams/${exam.id}/publications`, 'POST')
      setView(published)
      onExamUpdated(published.exam)
      const latest = published.publications[0]?.version
      setNotice(`Resultados publicados (versão ${latest ?? 1}).`)
      const auditData = await signedRequest<AuditEvent[]>(`${base}/audit-log?examId=${exam.id}`)
      setAudit(auditData)
    } catch (failure) {
      handleError(failure)
    } finally {
      setBusy(false)
    }
  }

  async function handleExportPdf(studentId: number) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const blob = await signedBlob(`${base}/exams/${exam.id}/students/${studentId}/report.pdf`)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `relatorio-prova-${exam.id}-estudante-${studentId}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      setNotice('Relatório individual em PDF emitido.')
      const auditData = await signedRequest<AuditEvent[]>(`${base}/audit-log?examId=${exam.id}`)
      setAudit(auditData)
    } catch (failure) {
      handleError(failure)
    } finally {
      setBusy(false)
    }
  }

  async function handleExportCsv() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const csv = await signedText(`${base}/exams/${exam.id}/results.csv`)
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `prova-${exam.id}-resultados.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      setNotice('Arquivo CSV exportado.')
      const auditData = await signedRequest<AuditEvent[]>(`${base}/audit-log?examId=${exam.id}`)
      setAudit(auditData)
    } catch (failure) {
      handleError(failure)
    } finally {
      setBusy(false)
    }
  }

  async function handleRecordOccurrence(event: FormEvent) {
    event.preventDefault()
    if (!occurrenceTarget) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const updated = await signedRequest<ExamResultsView>(
        `${base}/exams/${exam.id}/stations/${occurrenceTarget.stationId}/students/${occurrenceTarget.studentId}/occurrence`,
        'PUT',
        { kind: occurrenceKind, reason: occurrenceReason },
      )
      setView(updated)
      setOccurrenceTarget(undefined)
      setOccurrenceReason('')
      setNotice('Ocorrência registrada sem converter em nota zero.')
      const auditData = await signedRequest<AuditEvent[]>(`${base}/audit-log?examId=${exam.id}`)
      setAudit(auditData)
    } catch (failure) {
      handleError(failure)
    } finally {
      setBusy(false)
    }
  }

  async function openRectification(stationId: number, studentId: number) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const loaded = await signedRequest<AssessmentDetail>(
        `${base}/exams/${exam.id}/stations/${stationId}/students/${studentId}/assessment`,
      )
      setDetail(loaded)
      const initial: Record<number, number> = {}
      Object.entries(loaded.answers).forEach(([position, optionId]) => {
        initial[Number(position)] = optionId
      })
      setRectifyAnswers(initial)
      setRectifyReason('')
    } catch (failure) {
      handleError(failure)
    } finally {
      setBusy(false)
    }
  }

  async function submitRectification(event: FormEvent) {
    event.preventDefault()
    if (!detail) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const updated = await signedRequest<AssessmentDetail>(
        `${base}/exams/${exam.id}/stations/${detail.stationId}/students/${detail.studentId}/rectifications`,
        'POST',
        { answers: rectifyAnswers, reason: rectifyReason },
      )
      setDetail(updated)
      setRectifyReason('')
      setNotice('Avaliação retificada e histórico preservado.')
      await refreshAll()
    } catch (failure) {
      handleError(failure)
      setBusy(false)
    }
  }

  if (!view) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">
          {error ? error : 'Carregando reconciliação e resultados…'}
        </CardContent>
      </Card>
    )
  }

  const activePublication = view.publications.find(pub => pub.revokedAt === null)
  const pendingCount = view.counts.drafts + view.counts.pending

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <CardTitle>Reconciliação e resultados</CardTitle>
            <CardDescription>
              Acompanhe avaliações esperadas, encerre a prova, consolide notas ponderadas e publique resultados.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void refreshAll()}>
              <RefreshCw />
              Atualizar
            </Button>
            {view.exam.status === 'OPEN' && (
              <Button variant="destructive" size="sm" disabled={busy} onClick={() => setConfirmClose(true)}>
                <Lock />
                Encerrar prova
              </Button>
            )}
            {view.exam.status === 'CLOSED' && (
              <Button size="sm" disabled={busy} onClick={() => void handlePublish()}>
                <Send />
                {view.needsRepublication ? 'Publicar nova versão' : 'Publicar resultados'}
              </Button>
            )}
            {(view.exam.status === 'CLOSED' || view.exam.status === 'PUBLISHED') && (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void handleExportCsv()}>
                <Download />
                Exportar CSV
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          {error && (
            <Alert variant="destructive" role="alert">
              <AlertCircle />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {notice && (
            <Alert variant="success" role="status">
              <CheckCircle2 />
              <AlertDescription>{notice}</AlertDescription>
            </Alert>
          )}

          {view.needsRepublication && (
            <Alert variant="warning">
              <AlertTriangle />
              <AlertDescription>
                Houve retificação após a publicação anterior. Revise as notas consolidadas e publique uma nova versão.
              </AlertDescription>
            </Alert>
          )}

          {activePublication && (
            <Alert variant="success">
              <CheckCircle2 />
              <AlertDescription>
                Versão publicada v{activePublication.version} em {formatDateTime(activePublication.publishedAt)}.
              </AlertDescription>
            </Alert>
          )}

          {confirmClose && view.exam.status === 'OPEN' && (
            <Alert variant="warning">
              <AlertTriangle />
              <AlertDescription className="space-y-3">
                <p>
                  Confirmar encerramento da prova?{' '}
                  {pendingCount > 0
                    ? `Ainda há ${pluralize(view.counts.drafts, 'rascunho', 'rascunhos')} e ${pluralize(view.counts.pending, 'avaliação pendente', 'avaliações pendentes')}. Nenhum rascunho será descartado, mas novos envios serão bloqueados.`
                    : 'Todas as avaliações esperadas estão concluídas ou com ocorrência registrada.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="destructive" disabled={busy} onClick={() => void handleCloseExam()}>
                    Confirmar encerramento
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmClose(false)}>
                    Cancelar
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">Esperadas: {view.counts.expected}</Badge>
            <Badge variant="success">Finalizadas: {view.counts.finalized}</Badge>
            <Badge variant="warning">Rascunhos: {view.counts.drafts}</Badge>
            <Badge variant="secondary">Pendentes: {view.counts.pending}</Badge>
            <Badge variant="secondary">Ausentes: {view.counts.absent}</Badge>
            <Badge variant="secondary">Canceladas: {view.counts.cancelled}</Badge>
          </div>

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-zinc-50 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Estudante</th>
                  <th className="px-4 py-3 font-medium">Situação</th>
                  <th className="px-4 py-3 font-medium">Nota final</th>
                  {view.stations.map(station => (
                    <th key={station.id} className="px-4 py-3 font-medium">
                      {station.title} <span className="normal-case">(peso {station.weight})</span>
                    </th>
                  ))}
                  {(view.exam.status === 'CLOSED' || view.exam.status === 'PUBLISHED') && (
                    <th className="px-4 py-3 font-medium">Relatório</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-card">
                {view.students.map(student => {
                  const byStation = new Map(student.stations.map(cell => [cell.stationId, cell]))
                  return (
                    <tr key={student.studentId}>
                      <td className="px-4 py-3 align-top">
                        <div className="font-medium text-foreground">{student.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">{student.registration}</div>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <Badge variant={studentStatusVariant[student.status]}>
                          {studentStatusLabel[student.status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 align-top font-mono font-semibold text-foreground">
                        {formatScore(student.finalScore)}
                      </td>
                      {view.stations.map(station => {
                        const cell = byStation.get(station.id)
                        if (!cell) {
                          return (
                            <td key={station.id} className="px-4 py-3 align-top text-xs text-muted-foreground">
                              Não elegível
                            </td>
                          )
                        }
                        return (
                          <td key={station.id} className="px-4 py-3 align-top">
                            <div className="space-y-1.5">
                              {cell.status === 'FINALIZED' ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono font-medium text-foreground">
                                    {formatScore(cell.score)}
                                  </span>
                                  {cell.rectificationCount > 0 && (
                                    <Badge variant="warning">Retificada ({cell.rectificationCount})</Badge>
                                  )}
                                </div>
                              ) : (
                                <Badge variant={cell.status === 'DRAFT' ? 'warning' : 'secondary'}>
                                  {cellStatusLabel[cell.status]}
                                </Badge>
                              )}
                              {cell.occurrence && (
                                <div className="text-xs text-muted-foreground">{cell.occurrence.reason}</div>
                              )}
                              {cell.status === 'FINALIZED' &&
                                (view.exam.status === 'CLOSED' || view.exam.status === 'PUBLISHED') && (
                                  <div>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 px-2 text-xs"
                                      disabled={busy}
                                      onClick={() => void openRectification(station.id, student.studentId)}
                                    >
                                      <Pencil className="size-3" />
                                      Retificar
                                    </Button>
                                  </div>
                                )}
                              {cell.status !== 'FINALIZED' &&
                                (view.exam.status === 'OPEN' || view.exam.status === 'CLOSED') && (
                                  <div>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 px-2 text-xs"
                                      disabled={busy}
                                      onClick={() => {
                                        setOccurrenceTarget({
                                          stationId: station.id,
                                          stationTitle: station.title,
                                          studentId: student.studentId,
                                          studentName: student.name,
                                        })
                                        setOccurrenceKind(cell.occurrence?.kind ?? 'ABSENT')
                                        setOccurrenceReason(cell.occurrence?.reason ?? '')
                                      }}
                                    >
                                      <UserX className="size-3" />
                                      Ocorrência
                                    </Button>
                                  </div>
                                )}
                            </div>
                          </td>
                        )
                      })}
                      {(view.exam.status === 'CLOSED' || view.exam.status === 'PUBLISHED') && (
                        <td className="px-4 py-3 align-top">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 px-2.5 text-xs"
                            disabled={busy}
                            onClick={() => void handleExportPdf(student.studentId)}
                          >
                            <FileDown className="size-3.5" />
                            PDF
                          </Button>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {occurrenceTarget && (
            <>
              <Separator />
              <form onSubmit={handleRecordOccurrence} className="space-y-4 rounded-xl border border-border bg-zinc-50/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-foreground">
                    Registrar ocorrência — {occurrenceTarget.studentName} ({occurrenceTarget.stationTitle})
                  </h3>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setOccurrenceTarget(undefined)}>
                    Fechar
                  </Button>
                </div>
                <fieldset disabled={busy} className="grid grid-cols-1 gap-4 sm:grid-cols-[200px_1fr_auto] sm:items-end">
                  <div className="space-y-1.5">
                    <Label htmlFor="occ-kind">Tipo</Label>
                    <select
                      id="occ-kind"
                      value={occurrenceKind}
                      onChange={e => setOccurrenceKind(e.target.value as 'ABSENT' | 'CANCELLED')}
                      className="flex h-11 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                    >
                      <option value="ABSENT">Ausente</option>
                      <option value="CANCELLED">Cancelada</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="occ-reason">Motivo</Label>
                    <Input
                      id="occ-reason"
                      required
                      maxLength={500}
                      value={occurrenceReason}
                      placeholder="Descreva a justificativa da ocorrência"
                      onChange={e => setOccurrenceReason(e.target.value)}
                    />
                  </div>
                  <Button type="submit">Salvar ocorrência</Button>
                </fieldset>
              </form>
            </>
          )}

          {detail && (
            <>
              <Separator />
              <div className="space-y-4 rounded-xl border border-border bg-zinc-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">
                      Retificar avaliação — {detail.studentName} ({detail.studentRegistration})
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {detail.stationTitle} · Nota atual {formatScore(detail.score)} · Examinador {detail.examinerName}
                    </p>
                  </div>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setDetail(undefined)}>
                    Fechar
                  </Button>
                </div>

                <form onSubmit={submitRectification} className="space-y-4">
                  <fieldset disabled={busy} className="space-y-3">
                    {detail.criteria.map(criterion => (
                      <div key={criterion.position} className="space-y-1.5 rounded-lg border border-border bg-card p-3">
                        <div className="text-sm font-medium text-foreground">
                          {criterion.position}. {criterion.label}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {criterion.options.map(option => {
                            const selected = rectifyAnswers[criterion.position] === option.id
                            return (
                              <Button
                                key={option.id}
                                type="button"
                                size="sm"
                                variant={selected ? 'default' : 'outline'}
                                onClick={() =>
                                  setRectifyAnswers(prev => ({ ...prev, [criterion.position]: option.id }))
                                }
                              >
                                {option.label} ({option.points} pt)
                              </Button>
                            )
                          })}
                        </div>
                      </div>
                    ))}

                    <div className="space-y-1.5">
                      <Label htmlFor="rectify-reason">Motivo da retificação</Label>
                      <Input
                        id="rectify-reason"
                        required
                        maxLength={500}
                        value={rectifyReason}
                        placeholder="Informe a justificativa institucional para a retificação"
                        onChange={e => setRectifyReason(e.target.value)}
                      />
                    </div>

                    <div className="flex justify-end">
                      <Button type="submit">Confirmar retificação</Button>
                    </div>
                  </fieldset>
                </form>

                {detail.rectifications.length > 0 && (
                  <div className="space-y-2 pt-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Histórico de retificações
                    </h4>
                    <ul className="divide-y divide-border rounded-lg border border-border bg-card text-xs">
                      {detail.rectifications.map(item => (
                        <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                          <div>
                            <span className="font-mono font-medium">
                              {formatScore(item.previousScore)} → {formatScore(item.newScore)}
                            </span>
                            <span className="mx-1.5 text-muted-foreground">·</span>
                            <span>{item.reason}</span>
                          </div>
                          <span className="text-muted-foreground">{formatDateTime(item.rectifiedAt)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {collective && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BarChart3 className="size-4" />
              Relatório coletivo da prova
            </CardTitle>
            <CardDescription>
              Indicadores agregados calculados exclusivamente sobre avaliações finalizadas (rascunhos e ausências não entram nas médias).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-border bg-zinc-50/70 p-3">
                <div className="text-xs text-muted-foreground">Conclusão</div>
                <div className="mt-1 font-mono text-lg font-semibold text-foreground">
                  {formatScore(collective.completionRatePercent)}%
                </div>
                <div className="text-xs text-muted-foreground">
                  {collective.completeStudents} de {pluralize(collective.eligibleStudents, 'estudante', 'estudantes')}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-zinc-50/70 p-3">
                <div className="text-xs text-muted-foreground">Média final</div>
                <div className="mt-1 font-mono text-lg font-semibold text-foreground">
                  {formatScore(collective.averageFinalScore)}
                </div>
                <div className="text-xs text-muted-foreground">n = {collective.completeStudents}</div>
              </div>
              <div className="rounded-lg border border-border bg-zinc-50/70 p-3">
                <div className="text-xs text-muted-foreground">Menor nota</div>
                <div className="mt-1 font-mono text-lg font-semibold text-foreground">
                  {formatScore(collective.minFinalScore)}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-zinc-50/70 p-3">
                <div className="text-xs text-muted-foreground">Maior nota</div>
                <div className="mt-1 font-mono text-lg font-semibold text-foreground">
                  {formatScore(collective.maxFinalScore)}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Distribuição de notas finais (n = {collective.completeStudents})
              </h3>
              <div className="flex flex-wrap gap-2">
                {collective.distribution.map(bucket => (
                  <Badge key={bucket.label} variant="outline" className="font-mono text-xs">
                    {bucket.label}: {bucket.count}
                  </Badge>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Desempenho por estação e critério
              </h3>
              {collective.stations.map(st => (
                <div key={st.stationId} className="space-y-2 rounded-lg border border-border p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">
                      {st.title} <span className="text-xs text-muted-foreground">(peso {st.weight})</span>
                    </span>
                    <div className="flex flex-wrap gap-2 text-xs">
                      <Badge variant="secondary">
                        Finalizadas: {st.finalizedCount} / {st.expectedCount}
                      </Badge>
                      <Badge variant="outline" className="font-mono">
                        Média: {formatScore(st.averageScore)}
                      </Badge>
                    </div>
                  </div>
                  {st.criteria.length > 0 && (
                    <ul className="divide-y divide-border rounded border border-border bg-zinc-50/50 text-xs">
                      {st.criteria.map(c => (
                        <li key={c.position} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                          <span className="text-foreground">
                            {c.position}. {c.label}
                          </span>
                          <span className="font-mono text-muted-foreground">
                            {c.denominator > 0
                              ? `${formatScore(c.averagePoints)} / ${formatScore(c.maxPoints)} pt (${formatScore(c.averagePercent)}% · n=${c.denominator})`
                              : 'Sem finalizações (n=0)'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="size-4" />
            Publicações e trilha de auditoria
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {view.publications.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Versões publicadas
              </h3>
              <ul className="divide-y divide-border rounded-lg border border-border text-xs">
                {view.publications.map(pub => (
                  <li key={pub.version} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                    <span className="font-medium">
                      Versão {pub.version} · {formatDateTime(pub.publishedAt)}
                    </span>
                    <Badge variant={pub.revokedAt ? 'secondary' : 'success'}>
                      {pub.revokedAt ? `Revogada em ${formatDateTime(pub.revokedAt)}` : 'Ativa'}
                    </Badge>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Eventos auditados ({audit.length})
            </h3>
            {audit.length > 0 ? (
              <ul className="divide-y divide-border rounded-lg border border-border text-xs">
                {audit.map(event => (
                  <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                    <div>
                      <span className="font-medium text-foreground">
                        {auditLabel[event.eventType] ?? event.eventType}
                      </span>
                      <span className="mx-1.5 text-muted-foreground">·</span>
                      <span className="text-muted-foreground">{event.actorEmail}</span>
                    </div>
                    <span className="text-muted-foreground">{formatDateTime(event.occurredAt)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">Nenhum evento registrado para esta prova.</p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
