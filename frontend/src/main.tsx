import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { assessmentPath, demoRequest, institutionRequest } from './api'
import type { ApiRequest, Assessment, Station, Student } from './api'
import { HttpError, login, logout, refresh, signedRequest } from './session'
import Management from './Management'
import './style.css'

const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })
const scoreFormat = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

type FinalizedAssessment = {
  stationId: number; studentId: number; stationTitle: string; examTitle: string; finalizedAt: string
}
const finalizedDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

function searchable(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR')
}

function Header({ institution, onSwitch, onLogout, busy, home, roleAction, onRole }: {
  institution?: string; onSwitch?: () => void; onLogout?: () => void; busy?: boolean; home?: boolean; roleAction?: string; onRole?: () => void
}) {
  return <header className="top"><div className="frame top-inner">
    <span className="brand">{home ? <a href="/">easy<span>osce</span></a> : <>easy<span>osce</span></>}</span>
    <div className="top-actions">
      <span className="environment">{institution || 'Demonstração · Dados fictícios'}</span>
      {onRole && <button className="top-button" onClick={onRole} disabled={busy}>{roleAction}</button>}
      {onSwitch && <button className="top-button" onClick={onSwitch} disabled={busy}>Trocar instituição</button>}
      {onLogout && <button className="top-button" onClick={onLogout} disabled={busy}>Sair</button>}
    </div>
  </div></header>
}

function AssessmentApp({ request, tenant, header, onSessionEnded }: {
  request: ApiRequest; tenant?: number; header: (busy: boolean) => React.ReactNode; onSessionEnded?: (message: string) => void
}) {
  const [stations, setStations] = useState<Station[]>([])
  const [station, setStation] = useState<Station>()
  const [selection, setSelection] = useState<{ student: Student; code?: string }>()
  const [eligible, setEligible] = useState<Student[]>()
  const [studentFilter, setStudentFilter] = useState('')
  const [registration, setRegistration] = useState('')
  const [assessment, setAssessment] = useState<Assessment>()
  const [pending, setPending] = useState('Carregando…')
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [consultationCode, setConsultationCode] = useState('')
  const [consultationResults, setConsultationResults] = useState<FinalizedAssessment[]>()

  async function run(label: string, work: () => Promise<void>, onFailure?: () => void) {
    setPending(label)
    setError('')
    try {
      await work()
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Ocorreu um erro. Tente novamente.'
      setError(message)
      if (failure instanceof HttpError && failure.status === 401) onSessionEnded?.(message)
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
    setSelection(undefined)
    void run('Buscando…', async () => {
      const path = '/' + station.id + '/eligible-student'
      const code = tenant ? registration.trim() : undefined
      const student = code
        ? await request<Student>(path, 'POST', { code })
        : await request<Student>(path + '?registration=' + encodeURIComponent(registration.trim()))
      setSelection({ student, code })
    })
  }

  function loadEligible(item: Station) {
    setStation(item)
    setEligible(undefined)
    setStudentFilter('')
    setSelection(undefined)
    void run('Carregando estudantes…', async () => {
      setEligible(await request<Student[]>('/' + item.id + '/eligible-students'))
    })
  }

  function start() {
    if (!station || !selection || pending) return
    void run('Abrindo avaliação…', async () => {
      showAssessment(await request<Assessment>(assessmentPath(station.id, selection.student.id), 'PUT',
        selection.code ? { code: selection.code } : undefined))
    })
  }

  function showAssessment(view: Assessment) {
    setAssessment(view)
    const query = new URLSearchParams({ estacao: String(view.station.id), estudante: String(view.student.id) })
    if (tenant) query.set('instituicao', String(tenant))
    history.replaceState(null, '', '?' + query)
  }

  function searchFinalized(event: FormEvent) {
    event.preventDefault()
    if (!tenant || !consultationCode.trim() || pending) return
    setConsultationResults(undefined)
    void run('Buscando avaliações…', async () => {
      setConsultationResults(await signedRequest<FinalizedAssessment[]>(
        '/institutions/' + tenant + '/finalized-assessments/search', 'POST', { code: consultationCode.trim() }))
    })
  }

  function backToStations() {
    history.replaceState(null, '', tenant ? '?instituicao=' + tenant : '/')
    setAssessment(undefined)
    setStation(undefined)
    setSelection(undefined)
    setEligible(undefined)
    setStudentFilter('')
    setRegistration('')
    setError('')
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
  const filter = searchable(studentFilter.trim())
  const filteredStudents = eligible?.filter(student =>
    searchable(student.name).includes(filter) || searchable(student.registration).includes(filter))

  return <>
    {header(busy)}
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
            onClick={() => loadEligible(item)}>
            <span><strong>{item.title}</strong><small>{item.examTitle}</small></span>
            <span>{item.status === 'OPEN' ? 'Selecionar' : 'Indisponível'}</span>
          </button>)}
          {error && !pending && stations.length === 0 &&
            <button className="secondary" onClick={() => location.reload()}>Recarregar estações</button>}
          {tenant && <section className="panel" aria-labelledby="finalized-search">
            <h2 id="finalized-search">Consultar avaliações finalizadas</h2>
            <form className="search" onSubmit={searchFinalized}>
              <label>Código do estudante
                <input required value={consultationCode} maxLength={64} autoComplete="off" disabled={busy}
                  onChange={event => { setConsultationCode(event.target.value); setConsultationResults(undefined) }} />
              </label>
              <button className="primary" disabled={busy || !consultationCode.trim()}>Consultar</button>
            </form>
            {consultationResults?.length === 0 &&
              <p role="status">Nenhuma avaliação finalizada para esse código nesta instituição.</p>}
            {consultationResults?.map(item => <button className="station-row" key={item.stationId} disabled={busy}
              onClick={() => void run('Abrindo avaliação…', async () => {
                showAssessment(await request<Assessment>(assessmentPath(item.stationId, item.studentId)))
              })}>
              <span><strong>{item.stationTitle}</strong><small>{item.examTitle}</small>
                <small>{finalizedDate.format(new Date(item.finalizedAt))}</small></span>
              <span>Visualizar</span>
            </button>)}
          </section>}
        </>}
        {station && <>
          <p className="muted">{station.title}</p>
          <section className="panel" aria-labelledby="identify">
            <h2 id="identify">Identificar estudante</h2>
            {eligible && eligible.length > 0 && <>
              <div className="search">
                <label>Filtrar por nome ou matrícula
                  <input type="search" value={studentFilter} autoComplete="off" disabled={busy}
                    onChange={event => { setStudentFilter(event.target.value); setSelection(undefined); setError('') }} />
                </label>
              </div>
              <ul className="student-roster" aria-label="Estudantes elegíveis">
                {filteredStudents?.map(item => <li key={item.id}>
                  <button className="station-row" disabled={busy} aria-pressed={selection?.student.id === item.id}
                    onClick={() => { setSelection({ student: item }); setError('') }}>
                    <span><strong>{item.name}</strong><small>Matrícula {item.registration}</small></span>
                    <span>{selection?.student.id === item.id ? 'Selecionado' : 'Selecionar'}</span>
                  </button>
                </li>)}
              </ul>
              {filteredStudents?.length === 0 && <p role="status">Nenhum estudante corresponde ao filtro.</p>}
            </>}
            {eligible?.length === 0 && <p role="status">Nenhum estudante elegível nesta estação.</p>}
            {!eligible && !busy && <button className="secondary" onClick={() => loadEligible(station)}>Tentar carregar a lista</button>}
            {selection && <div className="confirmation">
              <p><strong>{selection.student.name}</strong><br />Matrícula {selection.student.registration}</p>
              <button className="primary" onClick={start} disabled={busy}>Confirmar estudante</button>
            </div>}
            <details className="student-code-search">
              <summary>{tenant ? 'Buscar pelo código do estudante' : 'Buscar pela matrícula'}</summary>
              <form className="search" onSubmit={search}>
                <label>{tenant ? 'Código do estudante' : 'Matrícula'}
                  <input required value={registration} autoComplete="off" maxLength={64} disabled={busy}
                    onChange={event => { setRegistration(event.target.value); setSelection(undefined); setError('') }} />
                </label>
                <button className="primary" disabled={busy || !registration.trim()}>Buscar</button>
              </form>
            </details>
            {pending && <p role="status">{pending}</p>}
          </section>
          <button className="secondary" disabled={busy} onClick={backToStations}>Voltar às estações</button>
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
        {finalized && <div className="actions">
          <button className="secondary" onClick={backToStations}>Voltar às estações</button>
        </div>}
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

type Institution = { id: number; name: string; canEvaluate: boolean; canCoordinate: boolean }

function AuthenticatedApp() {
  const [institutions, setInstitutions] = useState<Institution[] | null>(null)
  const [institution, setInstitution] = useState<Institution>()
  const [pending, setPending] = useState(true)
  const [coordinate, setCoordinate] = useState(false)
  const [error, setError] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  async function loadInstitutions() {
    const available = await signedRequest<Institution[]>('/institutions')
    const previous = Number(new URLSearchParams(location.search).get('instituicao'))
    const restored = available.find(item => item.id === previous)
    setInstitutions(available)
    if (restored) {
      setInstitution(restored)
      const assessmentInUrl = new URLSearchParams(location.search).has('estacao')
      setCoordinate(restored.canCoordinate && (!restored.canEvaluate || !assessmentInUrl))
    }
    else if (available.length === 1) choose(available[0])
  }

  function choose(item: Institution) {
    history.replaceState(null, '', '?instituicao=' + item.id)
    setInstitution(item)
    setCoordinate(item.canCoordinate)
  }

  useEffect(() => {
    async function restore() {
      try {
        await refresh()
        await loadInstitutions()
      } catch (failure) {
        if (!(failure instanceof HttpError && failure.status === 401)) {
          setError(failure instanceof Error ? failure.message : 'Não foi possível restaurar a sessão.')
        }
      } finally {
        setPending(false)
      }
    }
    void restore()
  }, [])

  async function enter(event: FormEvent) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setError('')
    try {
      await login(email, password)
      setPassword('')
      await loadInstitutions()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível entrar.')
    } finally {
      setPending(false)
    }
  }

  function closeSession(message = '', clearLocation = false) {
    if (clearLocation) history.replaceState(null, '', '/')
    setInstitutions(null)
    setInstitution(undefined)
    setError(message)
  }

  async function exit() {
    if (pending) return
    setPending(true)
    setError('')
    try {
      await logout()
      closeSession('', true)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível sair. Tente novamente.')
    } finally {
      setPending(false)
    }
  }

  const switchInstitution = institutions && institutions.length > 1 ? () => {
    history.replaceState(null, '', '/')
    setInstitution(undefined)
    setError('')
  } : undefined
  const changeRole = institution?.canCoordinate && institution.canEvaluate ? () => {
    history.replaceState(null, '', '?instituicao=' + institution.id)
    setCoordinate(!coordinate)
  } : undefined
  const header = (assessmentBusy = false) => <Header institution={institution?.name} onSwitch={switchInstitution}
    roleAction={coordinate ? 'Avaliar' : 'Preparar prova'} onRole={changeRole}
    onLogout={institutions ? () => void exit() : undefined} busy={pending || assessmentBusy} />

  if (institution) return <>
    {error && <div className="frame"><p className="error" role="alert">{error}</p></div>}
    {coordinate
      ? <Management key={institution.id} tenant={institution.id} header={header} onSessionEnded={closeSession} />
      : <AssessmentApp key={institution.id} tenant={institution.id} request={institutionRequest(institution.id)}
          header={header} onSessionEnded={closeSession} />}
  </>

  return <>
    {header()}
    <main className="frame">
      {error && <p className="error" role="alert">{error}</p>}
      {institutions ? <>
        <h1>Selecionar instituição</h1>
        {institutions.length === 0 && <p>Você não tem vínculos ativos.</p>}
        {institutions.map(item => <button className="station-row" key={item.id} disabled={pending}
          onClick={() => choose(item)}><strong>{item.name}</strong><span>Selecionar</span></button>)}
      </> : <>
        <h1>Acesso do avaliador</h1>
        <form className="panel login" onSubmit={enter}>
          <label>E-mail<input type="email" autoComplete="username" value={email} required maxLength={320}
            disabled={pending} onChange={event => setEmail(event.target.value)} /></label>
          <label>Senha<input type="password" autoComplete="current-password" value={password} required maxLength={256}
            disabled={pending} onChange={event => setPassword(event.target.value)} /></label>
          <button className="primary" disabled={pending}>{pending ? 'Aguarde…' : 'Entrar'}</button>
        </form>
      </>}
    </main>
  </>
}

const authenticated = import.meta.env.MODE === 'authenticated'
createRoot(document.getElementById('root')!).render(authenticated
  ? <AuthenticatedApp />
  : <AssessmentApp request={demoRequest}
      header={() => <Header home />} />)
