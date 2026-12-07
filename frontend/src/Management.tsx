import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { HttpError, signedRequest } from './session'

type Student = { id: number; name: string; registration: string; code: string }
type Examiner = { id: number; name: string }
type Option = { label: string; points: number | '' }
type Criterion = { label: string; options: Option[] }
type Draft = { id: number; title: string; criteria: Criterion[]; publishedVersionId: number | null }
type Version = { id: number; title: string; version: number }
type Exam = { id: number; title: string; status: 'PREPARATION' | 'OPEN' | 'CLOSED' }
type Station = { id: number; examId: number; title: string; checklistId: number; weight: number; examinerCount: number; studentCount: number }
type Overview = { students: Student[]; examiners: Examiner[]; drafts: Draft[]; versions: Version[]; exams: Exam[]; stations: Station[] }
type Tab = 'Estudantes' | 'Checklists' | 'Provas'
type Save = <T>(path: string, method: 'POST' | 'PUT', body?: object) => Promise<T>

const tabs: Tab[] = ['Estudantes', 'Checklists', 'Provas']
const examStatus = { PREPARATION: 'Em preparação', OPEN: 'Aberta', CLOSED: 'Encerrada' }
const blankCriterion = (): Criterion => ({
  label: '', options: [{ label: 'Não realizou', points: 0 }, { label: 'Realizou', points: 1 }],
})

export default function Management({ tenant, header, onSessionEnded }: {
  tenant: number; header: (busy: boolean) => ReactNode; onSessionEnded: (message: string) => void
}) {
  const base = '/institutions/' + tenant + '/management'
  const [tab, setTab] = useState<Tab>('Estudantes')
  const [data, setData] = useState<Overview>()
  const [pending, setPending] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  function showError(failure: unknown) {
    const detail = failure instanceof Error ? failure.message : 'Não foi possível concluir a operação.'
    setError(detail)
    if (failure instanceof HttpError && failure.status === 401) onSessionEnded(detail)
  }

  async function load() {
    setPending(true)
    setError('')
    try {
      setData(await signedRequest<Overview>(base))
    } catch (failure) {
      showError(failure)
    } finally {
      setPending(false)
    }
  }

  useEffect(() => { void load() }, [tenant])

  async function save<T>(path: string, method: 'POST' | 'PUT', body?: object) {
    return signedRequest<T>(base + path, method, body)
  }

  async function perform<T>(work: () => Promise<T>, apply: (result: T) => void, success: string) {
    if (pending) return
    setPending(true)
    setError('')
    setMessage('')
    try {
      apply(await work())
      setMessage(success)
    } catch (failure) {
      showError(failure)
    } finally {
      setPending(false)
    }
  }

  return <>
    {header(pending)}
    <main className="frame management">
      <h1>Preparar avaliação</h1>
      <nav className="management-nav" aria-label="Preparação da prova">
        {tabs.map(item => <button type="button" key={item} aria-pressed={tab === item} disabled={pending}
          onClick={() => { setTab(item); setError(''); setMessage('') }}>{item}</button>)}
      </nav>
      {error && <p className="error" role="alert">{error}</p>}
      <p className="management-status" role="status">{pending ? 'Aguarde…' : message}</p>
      {!data && !pending && <button className="secondary" onClick={() => void load()}>Tentar novamente</button>}
      {data && tab === 'Estudantes' && <Students data={data.students} pending={pending} save={save} perform={perform}
        update={student => setData(current => current && { ...current, students: [...current.students, student] })} />}
      {data && tab === 'Checklists' && <Checklists data={data} pending={pending} save={save} perform={perform}
        update={draft => setData(current => {
          if (!current) return current
          const versions = draft.publishedVersionId !== null &&
            !current.versions.some(version => version.id === draft.publishedVersionId)
            ? [{ id: draft.publishedVersionId, title: draft.title, version: 1 }, ...current.versions]
            : current.versions
          return { ...current, drafts: [draft, ...current.drafts.filter(item => item.id !== draft.id)], versions }
        })} />}
      {data && tab === 'Provas' && <Exams data={data} pending={pending} save={save} perform={perform}
        updateExam={exam => setData(current => current && { ...current, exams: [
          exam, ...current.exams.filter(item => item.id !== exam.id),
        ] })}
        addStation={station => setData(current => current && { ...current, stations: [...current.stations, station] })} />}
    </main>
  </>
}

type Actions = {
  pending: boolean
  save: Save
  perform: <T>(work: () => Promise<T>, apply: (result: T) => void, success: string) => Promise<void>
}

function Students({ data, pending, save, perform, update }: Actions & { data: Student[]; update: (value: Student) => void }) {
  const [name, setName] = useState('')
  const [registration, setRegistration] = useState('')
  const [created, setCreated] = useState<Student>()

  function submit(event: FormEvent) {
    event.preventDefault()
    void perform(() => save<Student>('/students', 'POST', { name, registration }), student => {
      update(student)
      setCreated(student)
      setName('')
      setRegistration('')
    }, 'Estudante cadastrado.')
  }

  return <>
    <section className="panel">
      <h2>Cadastrar estudante</h2>
      <form className="management-form" onSubmit={submit}>
        <fieldset disabled={pending}>
          <label>Nome<input required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></label>
          <label>Matrícula<input required maxLength={64} value={registration} onChange={e => setRegistration(e.target.value)} /></label>
          <button className="primary">Cadastrar estudante</button>
        </fieldset>
      </form>
      {created && <p className="management-callout">Código de {created.name} <strong>{created.code}</strong></p>}
    </section>
    <h2>Estudantes da instituição</h2>
    {data.length ? <ul className="management-list">{data.map(student => <li key={student.id}>
      <span><strong>{student.name}</strong><small>Matrícula {student.registration}</small></span>
      <code>{student.code}</code>
    </li>)}</ul> : <p className="muted">Nenhum estudante cadastrado.</p>}
  </>
}

function Checklists({ data, pending, save, perform, update }: Actions & { data: Overview; update: (draft: Draft) => void }) {
  const [draftId, setDraftId] = useState<number>()
  const [title, setTitle] = useState('')
  const [criteria, setCriteria] = useState<Criterion[]>([])
  const [dirty, setDirty] = useState(false)
  const draft = data.drafts.find(item => item.id === draftId)

  function edit(value?: Draft) {
    setDraftId(value?.id)
    setTitle(value?.title ?? '')
    setCriteria(value?.criteria ?? [])
    setDirty(false)
  }

  function updateCriteria(value: Criterion[]) {
    setCriteria(value)
    setDirty(true)
  }

  function setCriterion(index: number, value: Criterion) {
    updateCriteria(criteria.map((criterion, position) => position === index ? value : criterion))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const path = draftId ? '/checklists/' + draftId : '/checklists'
    void perform(() => save<Draft>(path, draftId ? 'PUT' : 'POST', { title, criteria }), saved => {
      update(saved)
      edit(saved)
    }, 'Rascunho salvo.')
  }

  return <>
    <section className="panel">
      <h2>{draftId ? 'Editar checklist' : 'Criar checklist'}</h2>
      <form className="management-form" onSubmit={submit}>
        <fieldset disabled={pending || Boolean(draft?.publishedVersionId)}>
          <label>Título do checklist<input required maxLength={150} value={title}
            onChange={e => { setTitle(e.target.value); setDirty(true) }} /></label>
          {criteria.map((criterion, index) => <fieldset key={index} className="criterion-editor">
            <legend>Critério {index + 1}</legend>
            <label>Descrição<input required maxLength={240} value={criterion.label}
              onChange={e => setCriterion(index, { ...criterion, label: e.target.value })} /></label>
            {criterion.options.map((option, number) => <div className="management-option" key={number}>
              <label>Opção {number + 1}<input required maxLength={120} value={option.label}
                onChange={e => setCriterion(index, { ...criterion, options: criterion.options.map(
                  (value, i) => i === number ? { ...value, label: e.target.value } : value,
                ) })} /></label>
              <label>Pontos<input required type="number" min="0" max="999999.99" step="0.01" value={option.points}
                onChange={e => setCriterion(index, { ...criterion, options: criterion.options.map(
                  (value, i) => i === number ? { ...value, points: e.target.value === '' ? '' : Number(e.target.value) } : value,
                ) })} /></label>
              <button type="button" className="secondary" aria-label={`Remover opção ${number + 1} do critério ${index + 1}`}
                onClick={() => setCriterion(index, { ...criterion, options: criterion.options.filter((_, i) => i !== number) })}>
                Remover
              </button>
            </div>)}
            <div className="management-actions">
              <button type="button" className="secondary" disabled={criterion.options.length >= 8}
                onClick={() => setCriterion(index, { ...criterion, options: [...criterion.options, { label: '', points: 0 }] })}>
                Adicionar opção
              </button>
              <button type="button" className="secondary" onClick={() => updateCriteria(criteria.filter((_, i) => i !== index))}>
                Remover critério
              </button>
            </div>
          </fieldset>)}
          <div className="management-actions">
            <button type="button" className="secondary" disabled={criteria.length >= 30}
              onClick={() => updateCriteria([...criteria, blankCriterion()])}>Adicionar critério</button>
            <button className="primary">Salvar rascunho</button>
          </div>
        </fieldset>
      </form>
      {draft && <div className="management-actions">
        {draft.publishedVersionId === null && <button className="secondary" disabled={pending || dirty}
          onClick={() => void perform(() => save<Draft>(`/checklists/${draft.id}/publication`, 'PUT'), published => {
            update(published)
            edit()
          }, 'Checklist publicado.')}>Publicar checklist</button>}
        <button className="secondary" disabled={pending} onClick={() => edit()}>Novo checklist</button>
      </div>}
    </section>
    <h2>Rascunhos</h2>
    {data.drafts.some(item => item.publishedVersionId === null)
      ? <ul className="management-list">{data.drafts.filter(item => item.publishedVersionId === null).map(item => <li key={item.id}>
        <span><strong>{item.title}</strong><small>{item.criteria.length} critério(s)</small></span>
        <button className="secondary" disabled={pending} onClick={() => edit(item)}>Editar rascunho</button>
      </li>)}</ul> : <p className="muted">Nenhum rascunho salvo.</p>}
    <h2>Versões publicadas</h2>
    {data.versions.length ? <ul className="management-list">{data.versions.map(item => <li key={item.id}>
      <strong>{item.title}</strong><span>Versão {item.version}</span>
    </li>)}</ul> : <p className="muted">Nenhuma versão publicada.</p>}
  </>
}

function Exams({ data, pending, save, perform, updateExam, addStation }: Actions & {
  data: Overview; updateExam: (exam: Exam) => void; addStation: (station: Station) => void
}) {
  const [title, setTitle] = useState('')
  const [examId, setExamId] = useState<number>()
  const [stationTitle, setStationTitle] = useState('')
  const [version, setVersion] = useState('')
  const [weight, setWeight] = useState('1')
  const [examinerIds, setExaminerIds] = useState<number[]>([])
  const [studentIds, setStudentIds] = useState<number[]>([])
  const exam = data.exams.find(item => item.id === examId)
  const stations = data.stations.filter(item => item.examId === examId)

  function createExam(event: FormEvent) {
    event.preventDefault()
    void perform(() => save<Exam>('/exams', 'POST', { title }), created => {
      updateExam(created)
      selectExam(created.id)
      setTitle('')
    }, 'Prova criada em preparação.')
  }

  function selectExam(id: number) {
    setExamId(id)
    setStationTitle('')
    setVersion('')
    setWeight('1')
    setExaminerIds([])
    setStudentIds([])
  }

  function createStation(event: FormEvent) {
    event.preventDefault()
    void perform(() => save<Station>(`/exams/${examId}/stations`, 'POST', {
      title: stationTitle, checklistId: Number(version), weight: Number(weight), examinerIds, studentIds,
    }), created => {
      addStation(created)
      selectExam(created.examId)
    }, 'Estação adicionada.')
  }

  return <>
    <section className="panel">
      <h2>Criar prova</h2>
      <form className="management-form" onSubmit={createExam}>
        <fieldset disabled={pending}>
          <label>Título da prova<input required maxLength={150} value={title} onChange={e => setTitle(e.target.value)} /></label>
          <button className="primary">Criar prova</button>
        </fieldset>
      </form>
    </section>
    <h2>Provas da instituição</h2>
    {data.exams.length ? <ul className="management-list">{data.exams.map(item => <li key={item.id}>
      <span><strong>{item.title}</strong><small>{examStatus[item.status]}</small></span>
      <button className="secondary" disabled={pending} aria-pressed={item.id === examId} onClick={() => selectExam(item.id)}>
        Ver prova
      </button>
    </li>)}</ul> : <p className="muted">Nenhuma prova cadastrada.</p>}
    {exam && <section className="panel">
      <h2>{exam.title}</h2>
      <p className="muted">{examStatus[exam.status]}</p>
      {stations.length ? <ul className="management-list">{stations.map(item => <li key={item.id}>
        <span><strong>{item.title}</strong><small>{data.versions.find(version => version.id === item.checklistId)?.title}</small></span>
        <small>{item.examinerCount} avaliador(es) · {item.studentCount} estudante(s) · Peso {item.weight}</small>
      </li>)}</ul> : <p className="muted">Nenhuma estação adicionada.</p>}
      {exam.status === 'PREPARATION' && <>
        <h3>Adicionar estação</h3>
        <form className="management-form" onSubmit={createStation}>
          <fieldset disabled={pending}>
            <label>Nome da estação<input required maxLength={150} value={stationTitle}
              onChange={e => setStationTitle(e.target.value)} /></label>
            <label>Checklist publicado<select required value={version} onChange={e => setVersion(e.target.value)}>
              <option value="">Selecione uma versão</option>
              {data.versions.map(item => <option key={item.id} value={item.id}>{item.title} · versão {item.version}</option>)}
            </select></label>
            <label>Peso da estação<input required type="number" min="0.01" max="9999.99" step="0.01" value={weight}
              onChange={e => setWeight(e.target.value)} /></label>
            <Assignments title="Avaliadores" items={data.examiners} selected={examinerIds} setSelected={setExaminerIds} />
            <Assignments title="Estudantes elegíveis" items={data.students} selected={studentIds} setSelected={setStudentIds} />
            <button className="primary" disabled={!examinerIds.length || !studentIds.length}>Adicionar estação</button>
          </fieldset>
        </form>
        {stations.length > 0 && <div className="management-actions">
          <button className="primary" disabled={pending} onClick={() => void perform(
            () => save<Exam>(`/exams/${exam.id}/opening`, 'PUT'), updateExam, 'Prova aberta para os avaliadores atribuídos.',
          )}>Abrir prova</button>
        </div>}
      </>}
    </section>}
  </>
}

function Assignments({ title, items, selected, setSelected }: {
  title: string; items: { id: number; name: string; registration?: string }[]
  selected: number[]; setSelected: (ids: number[]) => void
}) {
  return <fieldset className="assignments">
    <legend>{title}</legend>
    {items.map(item => <label key={item.id}>
      <input type="checkbox" checked={selected.includes(item.id)} onChange={event =>
        setSelected(event.target.checked ? [...selected, item.id] : selected.filter(id => id !== item.id))} />
      {item.name}{item.registration && <small>{item.registration}</small>}
    </label>)}
    {items.length === 0 && <p className="muted">Nenhum vínculo disponível para seleção.</p>}
  </fieldset>
}
