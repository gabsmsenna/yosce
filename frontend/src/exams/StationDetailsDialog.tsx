import { useEffect, useEffectEvent, useState } from 'react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { pluralize } from '@/lib/format'
import type { ChecklistVersion } from '../ChecklistEditor'
import { HttpError, signedRequest } from '../session'

type StationDetails = {
  id: number
  title: string
  weight: number
  studentCount: number
  checklist: ChecklistVersion & { criteria: { label: string; options: { label: string; points: number }[] }[] }
  examiners: { id: number; name: string }[]
}

type DetailsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; station: StationDetails }

const numberFormatter = new Intl.NumberFormat('pt-BR')

export function StationDetailsDialog({
  tenant,
  examId,
  stationId,
  title,
  onSessionEnded,
}: {
  tenant: number
  examId: number
  stationId: number
  title: string
  onSessionEnded: (message: string) => void
}) {
  const path = `/institutions/${tenant}/management/exams/${examId}/stations/${stationId}`
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" aria-label={`Ver detalhes de ${title}`}>
          Ver detalhes
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="break-words">{title}</DialogTitle>
          <DialogDescription>Configuração da estação nesta prova</DialogDescription>
        </DialogHeader>
        <StationDetailsContent key={path} path={path} onSessionEnded={onSessionEnded} />
      </DialogContent>
    </Dialog>
  )
}

function StationDetailsContent({ path, onSessionEnded }: { path: string; onSessionEnded: (message: string) => void }) {
  const [state, setState] = useState<DetailsState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const endSession = useEffectEvent(onSessionEnded)

  useEffect(() => {
    let active = true
    void signedRequest<StationDetails>(path)
      .then(station => {
        if (active) setState({ status: 'ready', station })
      })
      .catch((failure: unknown) => {
        if (!active) return
        if (failure instanceof HttpError && failure.status === 401) endSession(failure.message)
        const message = failure instanceof Error ? failure.message : 'Não foi possível carregar os detalhes da estação.'
        setState({ status: 'error', message })
      })
    return () => { active = false }
  }, [path, attempt])

  if (state.status === 'loading') {
    return <p role="status" className="text-sm text-muted-foreground">Carregando detalhes da estação…</p>
  }

  if (state.status === 'error') {
    return (
      <div className="space-y-3">
        <Alert variant="destructive" role="alert">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
        <Button type="button" variant="outline" onClick={() => {
          setState({ status: 'loading' })
          setAttempt(current => current + 1)
        }}>
          Tentar novamente
        </Button>
      </div>
    )
  }

  const { weight, studentCount, checklist, examiners } = state.station
  return (
    <div className="min-w-0 space-y-4 break-words text-sm">
      <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/50 p-3">
        <div>
          <dt className="font-medium">Peso</dt>
          <dd>{numberFormatter.format(weight)}</dd>
        </div>
        <div>
          <dt className="font-medium">Estudantes elegíveis</dt>
          <dd>{pluralize(studentCount, 'estudante', 'estudantes')}</dd>
        </div>
      </dl>
      <div className="space-y-1">
        <h3 className="font-semibold">Avaliadores vinculados</h3>
        {examiners.length > 0 ? (
          <ul className="list-disc space-y-0.5 pl-5">
            {examiners.map(examiner => <li key={examiner.id}>{examiner.name}</li>)}
          </ul>
        ) : <p className="text-muted-foreground">Nenhum avaliador vinculado.</p>}
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold">Checklist publicado</h3>
        <p>{checklist.title} · versão {checklist.version}</p>
        <ol className="list-decimal divide-y rounded-lg border pl-8">
          {checklist.criteria.map((criterion, index) => (
            <li key={index} className="space-y-2 py-3 pl-1 pr-3">
              <p className="font-medium">{criterion.label}</p>
              <ul className="space-y-1 text-muted-foreground">
                {criterion.options.map((option, optionIndex) => (
                  <li key={optionIndex} className="flex justify-between gap-3">
                    <span className="min-w-0">{option.label}</span>
                    <span className="shrink-0">{numberFormatter.format(option.points)} {option.points === 1 ? 'ponto' : 'pontos'}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}
