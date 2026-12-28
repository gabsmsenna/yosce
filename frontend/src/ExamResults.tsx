import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, CircleAlert, Download, FileDown, Lock, RefreshCw, Send } from 'lucide-react'
import { HttpError, signedBlob, signedRequest, signedText } from './session'
import { CollectiveReportDashboard, type CollectiveReport } from '@/components/CollectiveReportDashboard'
import { PageHeader } from '@/components/PageHeader'
import { ListSkeleton, StatePanel } from '@/components/StatePanel'
import { UpdatedAgo } from '@/components/UpdatedAgo'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ExamStatusBadge } from '@/exams/examStatus'
import { formatScore, pluralize } from '@/lib/format'
import { cn } from '@/lib/utils'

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

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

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

const cellStatusVariant: Record<StationCell['status'], 'success' | 'warning' | 'secondary'> = {
  FINALIZED: 'success',
  DRAFT: 'warning',
  PENDING: 'secondary',
  ABSENT: 'secondary',
  CANCELLED: 'secondary',
}

export type AssessmentFilter = 'ALL' | StationCell['status']
export type ExamDetailTab = 'assessments' | 'stations' | 'report'

const weightFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })
const isOpen = (cell: StationCell) => cell.status === 'DRAFT' || cell.status === 'PENDING'
const attentionOrder: Record<StationCell['status'], number> = { DRAFT: 0, PENDING: 1, FINALIZED: 2, ABSENT: 3, CANCELLED: 3 }

function byAttention(a: StudentResult, b: StudentResult) {
  const rank = (student: StudentResult) => Math.min(...student.stations.map(cell => attentionOrder[cell.status]), 4)
  return rank(a) - rank(b)
}

export default function ExamResults({
  tenant,
  exam,
  description,
  stations,
  initialFilter = 'ALL',
  initialTab = 'assessments',
  onBack,
  onExamUpdated,
  onSessionEnded,
}: {
  tenant: number
  exam: Exam
  description?: ReactNode
  stations?: ReactNode
  initialFilter?: AssessmentFilter
  initialTab?: ExamDetailTab
  onBack: () => void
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
  const [justClosed, setJustClosed] = useState(false)
  const [updatedAt, setUpdatedAt] = useState(0)
  const [filter, setFilter] = useState<AssessmentFilter>(initialFilter)
  const [tab, setTab] = useState<ExamDetailTab>(initialTab)

  const [occurrenceTarget, setOccurrenceTarget] = useState<{
    stationId: number
    stationTitle: string
    studentId: number
    studentName: string
  }>()
  const [occurrenceKind, setOccurrenceKind] = useState<'ABSENT' | 'CANCELLED'>('ABSENT')
  const [occurrenceReason, setOccurrenceReason] = useState('')

  const [detail, setDetail] = useState<AssessmentDetail>()
  const [rectifying, setRectifying] = useState(false)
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
      setUpdatedAt(Date.now())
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
    setJustClosed(false)
    void refreshAll()
  }, [tenant, exam.id])

  async function handleCloseExam() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await signedRequest(`${base}/exams/${exam.id}/closing`, 'PUT')
      setConfirmClose(false)
      setJustClosed(true)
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
    setJustClosed(false)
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

  async function openAssessment(stationId: number, studentId: number) {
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
      setRectifying(false)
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
      setRectifying(false)
      setNotice('Avaliação retificada e histórico preservado.')
      await refreshAll()
    } catch (failure) {
      handleError(failure)
      setBusy(false)
    }
  }

  const status = view?.exam.status ?? exam.status
  const settled = status === 'CLOSED' || status === 'PUBLISHED'
  const dialogOpen = confirmClose || Boolean(occurrenceTarget) || Boolean(detail)
  const pageHeader = (
    <PageHeader
      back={{ label: 'Provas', accessibleName: 'Voltar para provas', onClick: onBack }}
      title={exam.title}
      badge={<ExamStatusBadge status={status} />}
      description={description}
      actions={view && <>
        {settled && (
          <Button variant="outline" disabled={busy} onClick={() => void handleExportCsv()}><Download />Exportar CSV</Button>
        )}
        {status === 'OPEN' && (
          <Button variant="outline-destructive" disabled={busy} onClick={() => { setError(''); setConfirmClose(true) }}><Lock />Encerrar prova</Button>
        )}
        {status === 'CLOSED' && (
          <Button disabled={busy} onClick={() => void handlePublish()}>
            <Send />{view.needsRepublication ? 'Publicar nova versão' : 'Publicar resultados'}
          </Button>
        )}
      </>}
    />
  )
  const errorAlert = error && (
    <Alert variant="destructive" role="alert">
      <AlertCircle />
      <AlertDescription>{error}</AlertDescription>
    </Alert>
  )

  if (!view) {
    return (
      <>
        {pageHeader}
        {error ? (
          <StatePanel
            role="alert"
            icon={CircleAlert}
            tone="destructive"
            title="Não foi possível carregar as avaliações"
            action={<Button variant="outline" disabled={busy} onClick={() => void refreshAll()}><RefreshCw />Tentar de novo</Button>}
          >
            <p>{error}</p>
            <p>Verifique sua conexão e tente de novo. Se o problema continuar, fale com o suporte.</p>
          </StatePanel>
        ) : <ListSkeleton label="Carregando avaliações" />}
      </>
    )
  }

  const { counts } = view
  const activePublication = view.publications.find(publication => publication.revokedAt === null)
  const openAssessments = view.students.flatMap(student => student.stations.filter(isOpen).map(cell => ({ student, cell })))
  const students = view.students
    .filter(student => filter === 'ALL' || student.stations.some(cell => cell.status === filter))
    .sort(byAttention)
  const singleStation = view.stations.length === 1
  const filters: { value: AssessmentFilter; label: string; count: number }[] = [
    { value: 'ALL', label: 'Todas', count: counts.expected },
    { value: 'DRAFT', label: 'Rascunhos', count: counts.drafts },
    { value: 'PENDING', label: 'Pendentes', count: counts.pending },
    { value: 'FINALIZED', label: 'Finalizadas', count: counts.finalized },
    { value: 'ABSENT', label: 'Ausentes', count: counts.absent },
    ...(counts.cancelled || filter === 'CANCELLED'
      ? [{ value: 'CANCELLED' as const, label: 'Canceladas', count: counts.cancelled }]
      : []),
  ]

  function cellAction(student: StudentResult, cell: StationCell, stationTitle: string) {
    if (cell.status === 'FINALIZED') {
      return (
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          aria-label={`Ver avaliação de ${student.name} em ${stationTitle}`}
          onClick={() => void openAssessment(cell.stationId, student.studentId)}
        >
          Ver avaliação
        </Button>
      )
    }
    if (status !== 'OPEN' && status !== 'CLOSED') return null
    const label = cell.occurrence ? 'Editar ocorrência' : 'Registrar ocorrência'
    return (
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        aria-label={`${label} para ${student.name} em ${stationTitle}`}
        onClick={() => {
          setError('')
          setOccurrenceTarget({ stationId: cell.stationId, stationTitle, studentId: student.studentId, studentName: student.name })
          setOccurrenceKind(cell.occurrence?.kind ?? 'ABSENT')
          setOccurrenceReason(cell.occurrence?.reason ?? '')
        }}
      >
        {label}
      </Button>
    )
  }

  return (
    <>
      {pageHeader}
      <Tabs value={tab} onValueChange={value => setTab(value as ExamDetailTab)}>
        <TabsList aria-label="Detalhe da prova">
          <TabsTrigger value="assessments">Avaliações</TabsTrigger>
          {stations && <TabsTrigger value="stations">Estações</TabsTrigger>}
          <TabsTrigger value="report">Relatório</TabsTrigger>
        </TabsList>

        <div className="mt-6 space-y-3 empty:hidden">
          {!dialogOpen && errorAlert}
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
                Houve retificação após a publicação anterior. Revise as notas e publique uma nova versão.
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
          {justClosed && status === 'CLOSED' && (
            <StatePanel
              role="status"
              icon={openAssessments.length ? AlertTriangle : CheckCircle2}
              tone={openAssessments.length ? 'warning' : 'success'}
              title="Prova encerrada"
              action={tab !== 'report' && <Button variant="outline" onClick={() => setTab('report')}>Ver relatório</Button>}
            >
              {openAssessments.length
                ? `${openAssessments.length === 1 ? 'Uma avaliação ficou' : `${openAssessments.length} avaliações ficaram`} sem nota. Os rascunhos foram preservados e novos envios estão bloqueados.`
                : `${counts.finalized === 1 ? 'A avaliação foi finalizada' : `As ${counts.finalized} avaliações foram finalizadas`}. O relatório da turma está pronto para consulta.`}
            </StatePanel>
          )}
        </div>

        <TabsContent value="assessments">
          <div className="mb-7 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div role="group" aria-label="Filtrar avaliações por situação" className="flex flex-wrap gap-2">
              {filters.map(option => (
                <Button
                  key={option.value}
                  size="sm"
                  variant={filter === option.value ? 'default' : 'outline'}
                  aria-pressed={filter === option.value}
                  onClick={() => setFilter(option.value)}
                >
                  {option.label} {option.count}
                </Button>
              ))}
            </div>
            <div className="flex items-center gap-1 text-[15px] text-muted-foreground">
              <UpdatedAgo at={updatedAt} />
              <Button variant="ghost" size="icon" aria-label="Atualizar" title="Atualizar" disabled={busy} onClick={() => void refreshAll()}>
                <RefreshCw className={cn(busy && 'animate-spin')} />
              </Button>
            </div>
          </div>

          {students.length === 0 ? (
            <p role="status" className="text-[15px] text-muted-foreground">
              {filter === 'ALL' ? 'Nenhum estudante elegível nesta prova.' : 'Nenhuma avaliação nesta situação.'}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border bg-card">
              <table role="table" className="w-full text-left text-[15px] max-md:block">
                <thead role="rowgroup" className="border-b border-border text-muted-foreground max-md:sr-only">
                  <tr role="row" className="h-12">
                    <th role="columnheader" className="px-6 font-medium">Estudante</th>
                    {view.stations.map(station => (
                      <th role="columnheader" key={station.id} className="px-4 font-medium">{station.title}, peso {weightFormat.format(station.weight)}</th>
                    ))}
                    <th role="columnheader" className="px-4 font-medium whitespace-nowrap">Nota final</th>
                    {(singleStation || settled) && <th role="columnheader" className="px-6"><span className="sr-only">Ações</span></th>}
                  </tr>
                </thead>
                <tbody role="rowgroup" className="divide-y divide-border max-md:block">
                  {students.map(student => {
                    const cells = new Map(student.stations.map(cell => [cell.stationId, cell]))
                    const only = singleStation ? cells.get(view.stations[0].id) : undefined
                    return (
                      <tr role="row" key={student.studentId} className="max-md:grid max-md:gap-3 max-md:p-4 md:h-[76px]">
                        <td role="cell" className="min-w-0 md:px-6 md:py-3">
                          <div className="leading-6 font-semibold wrap-anywhere">{student.name}</div>
                          <div className="text-sm text-muted-foreground wrap-anywhere">{student.registration}</div>
                        </td>
                        {view.stations.map(station => {
                          const cell = cells.get(station.id)
                          return (
                            <td role="cell" key={station.id} className="md:px-4 md:py-3">
                              <span className="mb-1 block text-sm text-muted-foreground md:hidden">{station.title}, peso {weightFormat.format(station.weight)}</span>
                              {cell ? (
                                <div className="flex flex-col items-start gap-1.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Badge variant={cellStatusVariant[cell.status]}>{cellStatusLabel[cell.status]}</Badge>
                                    {!singleStation && cell.score !== null && <span className="font-semibold">{formatScore(cell.score)}</span>}
                                  </div>
                                  {cell.rectificationCount > 0 && (
                                    <span className="text-sm text-warning">Retificada {pluralize(cell.rectificationCount, 'vez', 'vezes')}</span>
                                  )}
                                  {cell.occurrence && <span className="max-w-[32ch] text-sm text-muted-foreground wrap-anywhere">{cell.occurrence.reason}</span>}
                                  {!singleStation && cellAction(student, cell, station.title)}
                                </div>
                              ) : <span className="text-muted-foreground">Não elegível</span>}
                            </td>
                          )
                        })}
                        <td role="cell" className="whitespace-nowrap md:px-4 md:py-3">
                          <span className="text-sm text-muted-foreground md:hidden">Nota final: </span>
                          {student.finalScore !== null
                            ? <span className="font-semibold">{formatScore(student.finalScore)}</span>
                            : <span className="text-muted-foreground">Sem nota</span>}
                        </td>
                        {(singleStation || settled) && (
                          <td role="cell" className="md:px-6 md:py-3">
                            <div className="flex flex-wrap gap-2 md:justify-end">
                              {only && cellAction(student, only, view.stations[0].title)}
                              {settled && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={busy}
                                  aria-label={`Baixar relatório em PDF de ${student.name}`}
                                  onClick={() => void handleExportPdf(student.studentId)}
                                >
                                  <FileDown />PDF
                                </Button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>

        {stations && <TabsContent value="stations">{stations}</TabsContent>}

        <TabsContent value="report" className="space-y-6">
          {collective && <CollectiveReportDashboard report={collective} students={view.students} counts={counts} />}
          <Card>
            <CardHeader><CardTitle>Publicações e auditoria</CardTitle></CardHeader>
            <CardContent className="space-y-6">
              {view.publications.length > 0 && (
                <section>
                  <h3 className="mb-2 text-[15px] font-semibold">Versões publicadas</h3>
                  <ul className="divide-y divide-border border-y border-border text-[15px]">
                    {view.publications.map(publication => (
                      <li key={publication.version} className="flex flex-wrap items-center justify-between gap-2 py-3">
                        <span>Versão {publication.version}, {formatDateTime(publication.publishedAt)}</span>
                        <Badge variant={publication.revokedAt ? 'secondary' : 'success'}>
                          {publication.revokedAt ? `Revogada em ${formatDateTime(publication.revokedAt)}` : 'Ativa'}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <section>
                <h3 className="mb-2 text-[15px] font-semibold">Eventos registrados ({audit.length})</h3>
                {audit.length > 0 ? (
                  <ul className="divide-y divide-border border-y border-border text-[15px]">
                    {audit.map(event => (
                      <li key={event.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                        <span className="min-w-0 wrap-anywhere">
                          <span className="font-medium">{auditLabel[event.eventType] ?? event.eventType}</span>
                          <span className="text-muted-foreground"> por {event.actorEmail}</span>
                        </span>
                        <span className="text-sm text-muted-foreground">{formatDateTime(event.occurredAt)}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-[15px] text-muted-foreground">Nenhum evento registrado para esta prova.</p>}
              </section>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {confirmClose && status === 'OPEN' && (
        <Dialog open onOpenChange={open => { if (!open && !busy) setConfirmClose(false) }}>
          <DialogContent showCloseButton={false} className="max-w-[560px]">
            <DialogHeader className="pr-0">
              <DialogTitle>
                {openAssessments.length
                  ? `Encerrar com ${pluralize(openAssessments.length, 'avaliação', 'avaliações')} em aberto?`
                  : 'Encerrar a prova?'}
              </DialogTitle>
              <DialogDescription>
                {openAssessments.length
                  ? `${exam.title} tem ${counts.finalized} de ${pluralize(counts.expected, 'avaliação finalizada', 'avaliações finalizadas')}. Os rascunhos serão preservados, mas novos envios ficam bloqueados. ${openAssessments.length === 1 ? 'Esta ainda não tem' : 'Estas ainda não têm'} nota:`
                  : 'Todas as avaliações estão finalizadas ou têm ocorrência registrada. Depois de encerrar, novos envios ficam bloqueados.'}
              </DialogDescription>
            </DialogHeader>
            {errorAlert}
            {openAssessments.length > 0 && (
              <ul className="max-h-[40dvh] divide-y divide-border overflow-y-auto border-y border-border">
                {openAssessments.map(({ student, cell }) => (
                  <li key={`${student.studentId}:${cell.stationId}`} className="flex items-center justify-between gap-4 py-2.5 text-[15px]">
                    <span className="min-w-0 wrap-anywhere">
                      <span className="block font-semibold">{student.name}</span>
                      <span className="block text-sm text-muted-foreground">
                        {view.stations.find(station => station.id === cell.stationId)?.title}
                      </span>
                    </span>
                    <Badge variant={cellStatusVariant[cell.status]}>{cellStatusLabel[cell.status]}</Badge>
                  </li>
                ))}
              </ul>
            )}
            <DialogFooter className="pt-0">
              <Button variant="outline-destructive" disabled={busy} onClick={() => void handleCloseExam()}>
                {openAssessments.length ? 'Encerrar mesmo assim' : 'Encerrar prova'}
              </Button>
              <Button autoFocus disabled={busy} onClick={() => setConfirmClose(false)}>Voltar às avaliações</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {occurrenceTarget && (
        <Dialog open onOpenChange={open => { if (!open && !busy) setOccurrenceTarget(undefined) }}>
          <DialogContent showCloseButton={false} disableClose={busy} className="max-w-[520px]">
            <DialogHeader>
              <DialogTitle>Registrar ocorrência</DialogTitle>
              <DialogDescription>{occurrenceTarget.studentName}, {occurrenceTarget.stationTitle}. A ocorrência não vira nota zero.</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleRecordOccurrence}>
              <fieldset disabled={busy} className="space-y-5">
                {errorAlert}
                <div className="space-y-2">
                  <Label htmlFor="occ-kind">Tipo</Label>
                  <select
                    id="occ-kind"
                    value={occurrenceKind}
                    onChange={event => setOccurrenceKind(event.target.value as 'ABSENT' | 'CANCELLED')}
                    className="flex h-11 w-full rounded-[10px] border border-input bg-card px-3 text-[15px]"
                  >
                    <option value="ABSENT">Ausente</option>
                    <option value="CANCELLED">Cancelada</option>
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="occ-reason">Motivo</Label>
                  <Input id="occ-reason" required maxLength={500} value={occurrenceReason} onChange={event => setOccurrenceReason(event.target.value)} />
                </div>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setOccurrenceTarget(undefined)}>Cancelar</Button>
                  <Button type="submit">Salvar ocorrência</Button>
                </DialogFooter>
              </fieldset>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {detail && (
        <Dialog open onOpenChange={open => { if (!open && !busy) setDetail(undefined) }}>
          <DialogContent disableClose={busy} className="max-w-[640px]">
            <DialogHeader>
              <DialogTitle className="wrap-anywhere">{rectifying ? 'Retificar avaliação' : 'Avaliação'} de {detail.studentName}</DialogTitle>
              <DialogDescription>{detail.stationTitle}. Nota {formatScore(detail.score)}, avaliada por {detail.examinerName}.</DialogDescription>
            </DialogHeader>
            {errorAlert}
            <form onSubmit={submitRectification}>
              <fieldset disabled={busy} className="space-y-5">
                <ol className="divide-y divide-border border-y border-border">
                  {detail.criteria.map(criterion => {
                    const answer = criterion.options.find(option => option.id === detail.answers[criterion.position])
                    return (
                      <li key={criterion.position} className={cn('py-3 text-[15px]', !rectifying && 'flex items-start justify-between gap-4')}>
                        <span id={`criterion-${criterion.position}`} className="font-medium wrap-anywhere">{criterion.label}</span>
                        {rectifying ? (
                          <div role="group" aria-labelledby={`criterion-${criterion.position}`} className="mt-2.5 flex flex-wrap gap-2">
                            {criterion.options.map(option => {
                              const chosen = rectifyAnswers[criterion.position] === option.id
                              return (
                                <Button
                                  key={option.id}
                                  type="button"
                                  size="sm"
                                  variant={chosen ? 'default' : 'outline'}
                                  aria-pressed={chosen}
                                  onClick={() => setRectifyAnswers(previous => ({ ...previous, [criterion.position]: option.id }))}
                                  className="h-auto min-h-10 py-2 text-left whitespace-normal"
                                >
                                  {option.label} ({weightFormat.format(option.points)} pt)
                                </Button>
                              )
                            })}
                          </div>
                        ) : (
                          <span className="shrink-0 text-right text-muted-foreground max-sm:max-w-[45%]">
                            {answer ? `${answer.label}, ${weightFormat.format(answer.points)} pt` : 'Sem resposta'}
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ol>
                {rectifying && (
                  <div className="space-y-2">
                    <Label htmlFor="rectify-reason">Motivo da retificação</Label>
                    <Input id="rectify-reason" required maxLength={500} value={rectifyReason} onChange={event => setRectifyReason(event.target.value)} />
                  </div>
                )}
                {detail.rectifications.length > 0 && (
                  <section>
                    <h3 className="mb-2 text-[15px] font-semibold">Histórico de retificações</h3>
                    <ul className="divide-y divide-border border-y border-border text-sm">
                      {detail.rectifications.map(item => (
                        <li key={item.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2.5">
                          <span className="font-semibold">{formatScore(item.previousScore)} → {formatScore(item.newScore)}</span>
                          <span className="text-muted-foreground">{formatDateTime(item.rectifiedAt)}</span>
                          <span className="w-full wrap-anywhere">{item.reason}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {settled && (
                  <DialogFooter>
                    {rectifying ? <>
                      <Button key="cancel" type="button" variant="outline" onClick={() => setRectifying(false)}>Cancelar</Button>
                      <Button key="confirm" type="submit">Confirmar retificação</Button>
                    </> : (
                      <Button key="start" type="button" variant="outline" onClick={() => {
                        setRectifyAnswers(Object.fromEntries(Object.entries(detail.answers).map(([position, id]) => [Number(position), id])))
                        setRectifying(true)
                      }}>
                        Retificar avaliação
                      </Button>
                    )}
                  </DialogFooter>
                )}
              </fieldset>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
