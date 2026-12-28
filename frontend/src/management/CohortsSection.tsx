import { useState } from 'react'
import { Pencil, Plus, Search, Trash2, Users, X } from 'lucide-react'
import { ActionMenu } from '@/components/ActionMenu'
import { PageHeader } from '@/components/PageHeader'
import { SearchField } from '@/components/SearchField'
import { StatePanel } from '@/components/StatePanel'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { normalizeSearch, pluralize } from '@/lib/format'
import { cn } from '@/lib/utils'
import { CohortFormDialog } from './CohortFormDialog'
import { AddStudentsDialog, DialogError, NewStudentDialog, type StudentRegistration } from './StudentDialogs'
import { DataRow, DataTable, Grade, LatestExamCells, LatestExamsNotice, RowChevron, RowTitle } from './StudentRows'
import { RegistrationNotice } from './StudentsSection'
import { cohortsOf, courseCycle, matchesStudent, type Actions, type LatestExams, type ManagedCohort, type Student } from './shared'

const cohortGrid = 'md:grid-cols-[minmax(0,1.3fr)_minmax(0,0.6fr)_minmax(0,0.95fr)_minmax(0,1.15fr)_44px_20px] xl:grid-cols-[minmax(0,300fr)_minmax(0,140fr)_minmax(0,250fr)_minmax(0,300fr)_44px_20px]'
const memberGrid = 'md:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_minmax(0,0.6fr)_160px] xl:grid-cols-[minmax(0,340fr)_minmax(0,330fr)_minmax(0,180fr)_160px]'

function studentCount(count: number) {
  return count ? pluralize(count, 'estudante', 'estudantes') : 'Sem estudantes'
}

function deletionEffect(cohort: ManagedCohort, cohorts: ManagedCohort[]) {
  const total = cohort.studentIds.length
  const orphans = cohort.studentIds.filter(id => cohortsOf(cohorts, id).length === 1).length
  const warning = 'Não é possível desfazer a exclusão.'
  if (!total) return `Nenhum estudante será afetado. ${warning}`
  const kept = total === 1 ? 'O estudante continua cadastrado' : `Os ${total} estudantes continuam cadastrados`
  if (!orphans) return `${kept} e ${total === 1 ? 'permanece' : 'permanecem'} nas outras turmas. ${warning}`
  if (orphans === total) return `${kept}, mas ${total === 1 ? 'fica' : 'ficam'} sem turma. ${warning}`
  return `${kept}, e ${orphans} ${orphans === 1 ? 'fica' : 'ficam'} sem turma. ${warning}`
}

export function CohortsSection({
  cohorts, students, selectedId, onSelect, latestExams, onReloadExams, onOpenStudent, onAssign, onCreated, onUpdated, onRemoved, ...actions
}: Actions & {
  cohorts: ManagedCohort[]
  students: Student[]
  selectedId?: number
  onSelect: (id: number | undefined) => void
  latestExams: LatestExams
  onReloadExams: () => void
  onOpenStudent: (id: number) => void
  onAssign: (student: Student) => void
  onCreated: (student: Student) => void
  onUpdated: (cohort: ManagedCohort) => void
  onRemoved: (id: number) => void
}) {
  const { pending, error, save, perform } = actions
  const [query, setQuery] = useState('')
  const [term, setTerm] = useState('ALL')
  const [cycle, setCycle] = useState('ALL')
  const [occupancy, setOccupancy] = useState('ALL')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [memberQuery, setMemberQuery] = useState('')
  const [form, setForm] = useState<{ cohort?: ManagedCohort }>()
  const [deletingId, setDeletingId] = useState<number>()
  const [addingId, setAddingId] = useState<number>()
  const [newStudentIn, setNewStudentIn] = useState<number>()
  const [removing, setRemoving] = useState<Student>()
  const [registration, setRegistration] = useState<StudentRegistration>()

  const selected = cohorts.find(group => group.id === selectedId)
  const deleting = cohorts.find(group => group.id === deletingId)
  const adding = cohorts.find(group => group.id === addingId)
  const empty = cohorts.filter(group => group.studentIds.length === 0).length
  const terms = [...new Set(cohorts.map(group => group.academicTerm))].sort((a, b) => b.localeCompare(a))
  const search = normalizeSearch(query.trim())
  const filterCount = [term, cycle, occupancy].filter(value => value !== 'ALL').length
  const visible = cohorts.filter(group => {
    if (term !== 'ALL' && group.academicTerm !== term) return false
    if (cycle !== 'ALL' && courseCycle(group.coursePeriod) !== cycle) return false
    if (occupancy === 'WITH_STUDENTS' && !group.studentIds.length) return false
    if (occupancy === 'EMPTY' && group.studentIds.length) return false
    return !search || normalizeSearch(
      [group.name, group.code, group.academicTerm, `${group.coursePeriod}º`, group.clinicalArea, group.subgroup].filter(Boolean).join(' '),
    ).includes(search)
  })
  const members = selected
    ? students.filter(student => selected.studentIds.includes(student.id)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.id - b.id)
    : []
  const visibleMembers = members.filter(student => matchesStudent(student, memberQuery))

  function clearFilters() {
    setQuery('')
    setTerm('ALL')
    setCycle('ALL')
    setOccupancy('ALL')
  }

  function openCohort(id: number | undefined) {
    setMemberQuery('')
    setRegistration(undefined)
    onSelect(id)
    window.scrollTo(0, 0)
  }

  function removeCohort(group: ManagedCohort) {
    void perform(
      () => save<void>(`/cohorts/${group.id}`, 'DELETE'),
      () => {
        onRemoved(group.id)
        setDeletingId(undefined)
        if (selectedId === group.id) openCohort(undefined)
      },
      `Turma "${group.name}" excluída.`,
    )
  }

  function removeMember(group: ManagedCohort, student: Student) {
    void perform(
      () => save<ManagedCohort>(`/cohorts/${group.id}/students/${student.id}`, 'DELETE'),
      updated => { onUpdated(updated); setRemoving(undefined) },
      `${student.name} saiu da turma ${group.name}.`,
    )
  }

  const menuFor = (group: ManagedCohort, withEdit: boolean) => (
    <ActionMenu
      label={`Ações da turma ${group.name}`}
      disabled={pending}
      className="relative z-10"
      actions={[
        ...(withEdit ? [{ label: 'Editar turma', icon: Pencil, onSelect: () => setForm({ cohort: group }) }] : []),
        { label: 'Excluir turma', icon: Trash2, destructive: true, onSelect: () => setDeletingId(group.id) },
      ]}
    />
  )

  return (
    <>
      {selected ? (
        <>
          <PageHeader
            back={{ label: 'Turmas', accessibleName: 'Voltar para turmas', disabled: pending, onClick: () => openCohort(undefined) }}
            title={selected.name}
            description={<>
              {[
                selected.code,
                `Semestre ${selected.academicTerm}`,
                `${selected.coursePeriod}º período, ${courseCycle(selected.coursePeriod)}`,
                selected.clinicalArea,
                selected.subgroup,
              ].filter(Boolean).join(' · ')}
              {selected.notes && <p className="mt-1 max-w-[70ch] text-[15px] wrap-anywhere">{selected.notes}</p>}
            </>}
            actions={<>
              <Button variant="outline" disabled={pending} onClick={() => setForm({ cohort: selected })}>Editar turma</Button>
              <div className="rounded-[10px] border border-control bg-card max-md:!flex-none">{menuFor(selected, false)}</div>
            </>}
          />
          {registration && (
            <RegistrationNotice
              registration={registration}
              onOpenStudent={onOpenStudent}
              onAssign={student => { setRegistration(undefined); onAssign(student) }}
              onDismiss={() => setRegistration(undefined)}
            />
          )}
          {members.length ? (
            <>
              <div className="mb-7 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-semibold tracking-tight">{studentCount(members.length)}</h2>
                <Button disabled={pending} onClick={() => setAddingId(selected.id)} className="max-md:w-full"><Plus aria-hidden />Adicionar estudantes</Button>
              </div>
              {members.length > 8 && (
                <SearchField label="Buscar estudante nesta turma" value={memberQuery} onChange={setMemberQuery} className="mb-4 md:max-w-[420px]" />
              )}
              <LatestExamsNotice exams={latestExams} onRetry={onReloadExams} />
              {visibleMembers.length ? (
                <DataTable label={`Estudantes da turma ${selected.name}`} columns={['Estudante', 'Última prova', 'Nota']} grid={memberGrid}>
                  {visibleMembers.map(student => {
                    const latest = latestExams?.get(student.id)
                    return (
                      <DataRow key={student.id} grid={memberGrid}>
                        <RowTitle
                          title={student.name}
                          detail={student.registration}
                          mobile={latest && <>{latest.examTitle}: <Grade latest={latest} /></>}
                          onOpen={() => onOpenStudent(student.id)}
                        />
                        <LatestExamCells exams={latestExams} studentId={student.id} />
                        <div role="cell" className="text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={pending}
                            aria-label={`Remover ${student.name} da turma`}
                            onClick={() => setRemoving(student)}
                            className="relative z-10"
                          >
                            <span>Remover<span className="max-md:hidden"> da turma</span></span>
                          </Button>
                        </div>
                      </DataRow>
                    )
                  })}
                </DataTable>
              ) : <p role="status" className="text-[15px] text-muted-foreground">Nenhum estudante desta turma corresponde à busca.</p>}
            </>
          ) : (
            <StatePanel
              icon={Users}
              title={`${selected.name} está vazia`}
              action={<Button disabled={pending} onClick={() => setAddingId(selected.id)}><Plus aria-hidden />Adicionar estudantes</Button>}
            >
              Escolha estudantes já cadastrados ou cadastre um novo direto nesta turma.
            </StatePanel>
          )}
        </>
      ) : (
        <>
          <PageHeader
            title="Turmas"
            description={`${pluralize(cohorts.length, 'turma', 'turmas')}${empty ? `, ${empty} ainda sem estudantes` : ''}.`}
            actions={cohorts.length > 0 && <Button disabled={pending} onClick={() => setForm({})}><Plus aria-hidden />Nova turma</Button>}
          />
          {registration && (
            <RegistrationNotice
              registration={registration}
              onOpenStudent={onOpenStudent}
              onAssign={student => { setRegistration(undefined); onAssign(student) }}
              onDismiss={() => setRegistration(undefined)}
            />
          )}
          {cohorts.length === 0 ? (
            <StatePanel
              icon={Users}
              title="Crie a primeira turma"
              action={<Button disabled={pending} onClick={() => setForm({})}><Plus aria-hidden />Nova turma</Button>}
            >
              A turma reúne os estudantes que fazem a mesma prova.
            </StatePanel>
          ) : (
            <>
              <div className="mb-7 grid grid-cols-[minmax(0,1fr)_auto] gap-3 md:grid-cols-3 min-[72rem]:grid-cols-[minmax(0,1fr)_200px_168px_224px] xl:grid-cols-[minmax(0,420px)_200px_180px_224px]">
                <SearchField label="Buscar por nome, código ou área" shortPlaceholder="Nome, código ou área" value={query} onChange={setQuery} className="md:col-span-3 min-[72rem]:col-span-1" />
                <Button
                  variant="outline"
                  aria-expanded={filtersOpen}
                  onClick={() => setFiltersOpen(open => !open)}
                  className="border-input md:hidden"
                >
                  Filtrar{filterCount > 0 && ` (${filterCount})`}
                </Button>
                <div className={cn('col-span-2 grid gap-3 md:contents', !filtersOpen && 'max-md:hidden')}>
                  <Select value={term} onValueChange={setTerm}>
                    <SelectTrigger aria-label="Filtrar por semestre letivo"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">Todos os semestres</SelectItem>
                      {terms.map(item => <SelectItem key={item} value={item}>{item}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Select value={cycle} onValueChange={setCycle}>
                    <SelectTrigger aria-label="Filtrar por ciclo de formação"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">Todos os ciclos</SelectItem>
                      <SelectItem value="Ciclo Básico">Ciclo Básico (1º–4º)</SelectItem>
                      <SelectItem value="Ciclo Clínico">Ciclo Clínico (5º–8º)</SelectItem>
                      <SelectItem value="Internato">Internato (9º–12º)</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={occupancy} onValueChange={setOccupancy}>
                    <SelectTrigger aria-label="Filtrar por ocupação"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">Com e sem estudantes</SelectItem>
                      <SelectItem value="WITH_STUDENTS">Com estudantes</SelectItem>
                      <SelectItem value="EMPTY">Sem estudantes</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {filterCount > 0 && visible.length > 0 && (
                <Button variant="ghost" size="sm" onClick={clearFilters} className="-mt-4 mb-3"><X />Limpar filtros</Button>
              )}
              {visible.length ? (
                <DataTable label="Turmas" columns={['Turma', 'Semestre', 'Período', 'Estudantes']} grid={cn(cohortGrid, '[&>:last-child]:col-span-2')}>
                  {visible.map(group => (
                    <DataRow key={group.id} grid={cohortGrid}>
                      <RowTitle
                        title={group.name}
                        disabled={pending}
                        detail={<>
                          <span className="max-md:hidden">{group.code ?? group.clinicalArea}</span>
                          <span className="md:hidden">{[group.code, `${group.coursePeriod}º período, ${courseCycle(group.coursePeriod)}`].filter(Boolean).join(' · ')}</span>
                        </>}
                        mobile={<span className={cn('font-semibold', !group.studentIds.length && 'text-warning')}>{studentCount(group.studentIds.length)}</span>}
                        onOpen={() => openCohort(group.id)}
                      />
                      <div role="cell" className="max-md:hidden">{group.academicTerm}</div>
                      <div role="cell" className="max-md:hidden">
                        {group.coursePeriod}º período
                        <span className="block text-sm text-muted-foreground">{courseCycle(group.coursePeriod)}</span>
                      </div>
                      <div role="cell" className="font-semibold max-md:hidden">
                        {group.studentIds.length || (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={pending}
                            aria-label={`Adicionar estudantes a ${group.name}`}
                            onClick={() => setAddingId(group.id)}
                            className="relative z-10"
                          >
                            Adicionar estudantes
                          </Button>
                        )}
                      </div>
                      <div role="cell" className="max-md:hidden">{menuFor(group, true)}</div>
                      <div role="cell"><RowChevron /></div>
                    </DataRow>
                  ))}
                </DataTable>
              ) : (
                <StatePanel
                  role="status"
                  icon={Search}
                  title={search ? `Nenhum resultado para “${query.trim()}”` : 'Nenhuma turma nestes filtros'}
                  action={
                    <Button variant="outline" onClick={clearFilters}>
                      {search && filterCount ? 'Limpar busca e filtros' : search ? 'Limpar busca' : 'Limpar filtros'}
                    </Button>
                  }
                >
                  {search ? `Confira o nome, o código ou a área.${filterCount ? ' Também há filtros ativos.' : ''}` : 'Mude os filtros para ver outras turmas.'}
                </StatePanel>
              )}
            </>
          )}
        </>
      )}

      {form && (
        <CohortFormDialog
          {...actions}
          cohort={form.cohort}
          onClose={() => setForm(undefined)}
          onSaved={saved => { onUpdated(saved); openCohort(saved.id) }}
        />
      )}
      {adding && newStudentIn === undefined && (
        <AddStudentsDialog
          {...actions}
          cohort={adding}
          cohorts={cohorts}
          students={students}
          onClose={() => setAddingId(undefined)}
          onLinked={onUpdated}
          onNewStudent={() => { setNewStudentIn(adding.id); setAddingId(undefined) }}
        />
      )}
      {newStudentIn !== undefined && (
        <NewStudentDialog
          {...actions}
          cohorts={cohorts}
          initialCohortId={newStudentIn}
          onClose={() => setNewStudentIn(undefined)}
          onCreated={result => { onCreated(result.student); setRegistration(result) }}
          onLinked={onUpdated}
        />
      )}
      {deleting && (
        <Dialog open onOpenChange={open => { if (!open && !pending) setDeletingId(undefined) }}>
          <DialogContent showCloseButton={false} className="max-w-[520px]">
            <DialogHeader className="pr-0">
              <DialogTitle className="wrap-anywhere">Excluir a turma {deleting.name}?</DialogTitle>
              <DialogDescription>{deletionEffect(deleting, cohorts)}</DialogDescription>
            </DialogHeader>
            <DialogError message={error} />
            <DialogFooter>
              <Button variant="outline" disabled={pending} onClick={() => setDeletingId(undefined)}>Manter turma</Button>
              <Button variant="destructive" disabled={pending} onClick={() => removeCohort(deleting)}>Excluir turma</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {removing && selected && (
        <Dialog open onOpenChange={open => { if (!open && !pending) setRemoving(undefined) }}>
          <DialogContent showCloseButton={false} className="max-w-[520px]">
            <DialogHeader className="pr-0">
              <DialogTitle className="wrap-anywhere">Remover {removing.name} da turma?</DialogTitle>
              <DialogDescription>
                O estudante continua cadastrado. Provas já abertas ou encerradas preservam o histórico existente.
              </DialogDescription>
            </DialogHeader>
            <DialogError message={error} />
            <DialogFooter>
              <Button variant="outline" disabled={pending} onClick={() => setRemoving(undefined)}>Manter na turma</Button>
              <Button variant="destructive" disabled={pending} onClick={() => removeMember(selected, removing)}>Remover da turma</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
