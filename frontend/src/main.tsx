import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { assessmentPath, request } from './api'
import type { Assessment, Station, Student } from './api'
import './style.css'

const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })
const scoreFormat = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function App() {
  const [stations, setStations] = useState<Station[]>([])
  const [station, setStation] = useState<Station>()
  const [student, setStudent] = useState<Student>()
  const [registration, setRegistration] = useState('')
  const [assessment, setAssessment] = useState<Assessment>()
  const [pending, setPending] = useState('Carregando…')
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)

  async function run(label: string, work: () => Promise<void>, onFailure?: () => void) {
    setPending(label)
    setError('')
    try {
      await work()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Ocorreu um erro. Tente novamente.')
      onFailure?.()
    } finally {
      setPending('')
    }
  }

  useEffect(() => {
    void run('Carregando…', async () => {
      setStations(await request<Station[]>(''))
      const params = new URLSearchParams(location.search)
      const stationId = Number(params.get('estacao'))
      const studentId = Number(params.get('estudante'))
      if (Number.isSafeInteger(stationId) && stationId > 0 && Number.isSafeInteger(studentId) && studentId > 0) {
        setAssessment(await request<Assessment>(assessmentPath(stationId, studentId)))
      }
    })
  }, [])

  function search(event: FormEvent) {
    event.preventDefault()
    if (!station || !registration.trim() || pending) return
    setStudent(undefined)
    void run('Buscando…', async () => {
      setStudent(await request<Student>('/' + station.id + '/eligible-student?registration=' +
        encodeURIComponent(registration.trim())))
    })
  }

  function start() {
    if (!station || !student || pending) return
    void run('Abrindo avaliação…', async () => {
      setAssessment(await request<Assessment>(assessmentPath(station.id, student.id), 'PUT'))
      history.replaceState(null, '', '?estacao=' + station.id + '&estudante=' + student.id)
    })
  }

  function save(position: number, optionId: number) {
    if (!assessment || pending) return
    const path = assessmentPath(assessment.station.id, assessment.student.id)
    void run('Salvando resposta…', async () => {
      setAssessment(await request<Assessment>(path + '/answers/' + position, 'PUT', { optionId }))
      setSaveFailed(false)
    }, () => setSaveFailed(true))
  }

  function finalize() {
    if (!assessment || pending || saveFailed) return
    const path = assessmentPath(assessment.station.id, assessment.student.id)
    void run('Finalizando…', async () => {
      setAssessment(await request<Assessment>(path + '/finalization', 'PUT'))
      setConfirming(false)
    })
  }

  const count = assessment ? Object.keys(assessment.answers).length : 0
  const total = assessment?.criteria.length ?? 0
  const finalized = Boolean(assessment?.finalizedAt)
  const closed = assessment?.station.status !== 'OPEN'
  const busy = Boolean(pending)

  return <>
    <header className="top"><div className="frame top-inner">
      <a className="brand" href="/">easy<span>osce</span></a>
      <span className="environment">Demonstração · Dados fictícios</span>
    </div></header>
    {assessment && <div className="identity">
      <div className="frame identity-inner">
        <div><strong>{assessment.student.name}</strong><span>{assessment.student.registration}</span></div>
        <div className="station-context">{assessment.station.title}</div>
      </div>
    </div>}
    <main className="frame">
      {error && <p className="error" role="alert">{error}</p>}
      {!assessment && <>
        <h1>Avaliação prática</h1>
        {!station && <>
          <p className="muted" role="status">{pending || (stations.length ? 'Selecione a estação que você vai avaliar.' : 'Nenhuma estação disponível.')}</p>
          {stations.map(item => <button className="station-row" key={item.id} disabled={item.status !== 'OPEN' || busy}
            onClick={() => { setStation(item); setError('') }}>
            <span><strong>{item.title}</strong><small>{item.examTitle}</small></span>
            <span>{item.status === 'OPEN' ? 'Selecionar' : 'Indisponível'}</span>
          </button>)}
          {!stations.length && error && <a href="/">Tentar novamente</a>}
        </>}
        {station && <>
          <p className="muted">{station.title}</p>
          <section className="panel" aria-labelledby="identify">
            <h2 id="identify">Identificar estudante</h2>
            <form className="search" onSubmit={search}>
              <label>Matrícula
                <input required value={registration} placeholder="DEMO-001" autoComplete="off" disabled={busy}
                  onChange={event => { setRegistration(event.target.value); setStudent(undefined); setError('') }} />
              </label>
              <button className="primary" disabled={busy || !registration.trim()}>Buscar</button>
            </form>
            {student && <div className="confirmation">
              <p><strong>{student.name}</strong><br />{student.registration}</p>
              <button className="primary" onClick={start} disabled={busy}>Confirmar estudante</button>
            </div>}
            <p role="status">{pending}</p>
          </section>
          <button className="secondary" disabled={busy} onClick={() => {
            setStation(undefined); setStudent(undefined); setRegistration(''); setError('')
          }}>Voltar às estações</button>
        </>}
      </>}
      {assessment && <>
        <h1>{finalized ? 'Avaliação finalizada' : 'Checklist da estação'}</h1>
        <div className="summary">
          <span>{count} de {total} critérios respondidos</span>
          <span role="status">{pending || (finalized ? 'Finalização confirmada pelo servidor' :
            saveFailed ? 'Salvamento sem confirmação' : 'Rascunho salvo no servidor')}</span>
        </div>
        <progress value={count} max={total || 1} aria-label="Critérios respondidos" />
        {assessment.score !== null && <section className="panel result" aria-label="Resultado interno">
          <div><h2>Pontuação da estação</h2><p>Conferência interna · Checklist versão {assessment.station.version}</p></div>
          <strong>{scoreFormat.format(assessment.score)} <small>/ 10</small></strong>
        </section>}
        {closed && !finalized && <p role="status">A prova está fechada. O rascunho está disponível para consulta.</p>}
        <div className="checklist">
          {assessment.criteria.map(criterion => <fieldset key={criterion.position}
            disabled={busy || finalized || confirming || closed}>
            <legend>{criterion.label}</legend>
            <div className="options">{criterion.options.map(option => (
              <label key={option.id} className="option">
                <input type="radio" name={'criterion-' + criterion.position}
                  checked={assessment.answers[criterion.position] === option.id}
                  onChange={() => save(criterion.position, option.id)} />
                <span>{option.label}<small>{decimal.format(option.points)} {option.points === 1 ? 'ponto' : 'pontos'}</small></span>
              </label>
            ))}</div>
          </fieldset>)}
        </div>
        {!finalized && !closed && <div className="actions">
          {confirming ? <>
            <p>Confirma o envio? As respostas ficarão disponíveis apenas para consulta.</p>
            <button className="secondary" disabled={busy} onClick={() => setConfirming(false)}>Voltar ao checklist</button>
            <button className="primary" disabled={busy} onClick={finalize}>Confirmar finalização</button>
          </> : <>
            <p>{saveFailed ? 'Recarregue a avaliação para conferir as respostas salvas.' :
              count < total ? 'Responda aos critérios pendentes para finalizar.' : ''}</p>
            {saveFailed && <button className="secondary" onClick={() => location.reload()}>Recarregar avaliação</button>}
            <button className="primary" disabled={busy || count !== total || saveFailed} onClick={() => setConfirming(true)}>
              Finalizar avaliação
            </button>
          </>}
        </div>}
      </>}
    </main>
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
