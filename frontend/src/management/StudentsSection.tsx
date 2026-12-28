import { useState } from 'react'
import { AlertTriangle, CheckCircle2, GraduationCap, Plus, Search, X } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { SearchField } from '@/components/SearchField'
import { StatePanel } from '@/components/StatePanel'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { pluralize } from '@/lib/format'
import { NewStudentDialog, type StudentRegistration } from './StudentDialogs'
import { DataRow, DataTable, Grade, LatestExamCells, LatestExamsNotice, RowChevron, RowTitle } from './StudentRows'
import { cohortsOf, matchesStudent, type Actions, type LatestExams, type ManagedCohort, type Student } from './shared'

const grid = 'md:grid-cols-[minmax(0,186fr)_minmax(0,152fr)_minmax(0,204fr)_minmax(0,100fr)_20px] xl:grid-cols-[minmax(0,1.36fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,0.6fr)_20px]'

export function RegistrationNotice({ registration, onOpenStudent, onAssign, onDismiss }: {
  registration: StudentRegistration
  onOpenStudent: (id: number) => void
  onAssign: (student: Student) => void
  onDismiss: () => void
}) {
  const { student, cohort, linkFailed } = registration
  return (
    <div className="relative mb-6">
      <StatePanel
        role="status"
        icon={linkFailed ? AlertTriangle : CheckCircle2}
        tone={linkFailed ? 'warning' : 'success'}
        title={linkFailed ? `${student.name} foi cadastrado, mas ficou sem turma` : `${student.name} foi cadastrado`}
        action={<>
          {linkFailed && <Button onClick={() => onAssign(student)}>Colocar em turma</Button>}
          <Button variant="outline" onClick={() => onOpenStudent(student.id)}>Ver ficha do estudante</Button>
        </>}
      >
        {linkFailed
          ? `Não foi possível adicionar o estudante à turma ${cohort?.name}. Tente de novo.`
          : cohort
            ? `O estudante já está na turma ${cohort.name}.`
            : 'O estudante ainda não está em nenhuma turma.'}
      </StatePanel>
      <Button variant="ghost" size="icon" aria-label="Fechar aviso" onClick={onDismiss} className="absolute top-3 right-3"><X /></Button>
    </div>
  )
}

export function StudentsSection({
  students, cohorts, latestExams, onReloadExams, onOpenStudent, onAssign, onCreated, onLinked, ...actions
}: Actions & {
  students: Student[]
  cohorts: ManagedCohort[]
  latestExams: LatestExams
  onReloadExams: () => void
  onOpenStudent: (id: number) => void
  onAssign: (student: Student) => void
  onCreated: (student: Student) => void
  onLinked: (cohort: ManagedCohort) => void
}) {
  const [query, setQuery] = useState('')
  const [cohortFilter, setCohortFilter] = useState('ALL')
  const [creating, setCreating] = useState(false)
  const [registration, setRegistration] = useState<StudentRegistration>()

  const withoutCohort = students.filter(student => cohortsOf(cohorts, student.id).length === 0).length
  const activeCohort = cohorts.find(group => String(group.id) === cohortFilter)
  const activeFilterName = activeCohort?.name ?? (cohortFilter === 'NONE' ? 'Sem turma' : undefined)
  const visible = students.filter(student => {
    if (activeCohort && !activeCohort.studentIds.includes(student.id)) return false
    if (cohortFilter === 'NONE' && cohortsOf(cohorts, student.id).length > 0) return false
    return matchesStudent(student, query)
  })
  const search = query.trim()

  return (
    <>
      <PageHeader
        title="Estudantes"
        description={`${pluralize(students.length, 'estudante', 'estudantes')} na instituição${withoutCohort ? `, ${withoutCohort} ainda sem turma` : ''}.`}
        actions={students.length > 0 && (
          <Button disabled={actions.pending} onClick={() => setCreating(true)}><Plus aria-hidden />Cadastrar estudante</Button>
        )}
      />

      {registration && (
        <RegistrationNotice
          registration={registration}
          onOpenStudent={onOpenStudent}
          onAssign={student => { setRegistration(undefined); onAssign(student) }}
          onDismiss={() => setRegistration(undefined)}
        />
      )}

      {students.length === 0 ? (
        <StatePanel
          icon={GraduationCap}
          title="Cadastre o primeiro estudante"
          action={<Button disabled={actions.pending} onClick={() => setCreating(true)}><Plus aria-hidden />Cadastrar estudante</Button>}
        >
          Depois do cadastro, você pode colocar o estudante em uma turma e em uma prova.
        </StatePanel>
      ) : (
        <>
          <div className="mb-7 flex flex-col gap-3 md:flex-row">
            <SearchField label="Buscar por nome ou matrícula" value={query} onChange={setQuery} className="md:flex-1 xl:max-w-[420px]" />
            <Select value={cohortFilter} onValueChange={setCohortFilter}>
              <SelectTrigger aria-label="Filtrar por turma" className="md:w-[200px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Todas as turmas</SelectItem>
                {withoutCohort > 0 && <SelectItem value="NONE">Sem turma</SelectItem>}
                {cohorts.map(group => <SelectItem key={group.id} value={String(group.id)}>{group.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <LatestExamsNotice exams={latestExams} onRetry={onReloadExams} />
          {visible.length ? (
            <DataTable label="Estudantes" columns={['Estudante', 'Turma', 'Última prova', 'Nota']} grid={grid}>
              {visible.map(student => {
                const groups = cohortsOf(cohorts, student.id).map(group => group.name).join(', ')
                const latest = latestExams?.get(student.id)
                return (
                  <DataRow key={student.id} grid={grid}>
                    <RowTitle
                      title={student.name}
                      detail={student.registration}
                      mobile={<>
                        {groups || <span className="font-semibold text-warning">Sem turma</span>}
                        {latest && <span className="block">{latest.examTitle}: <Grade latest={latest} /></span>}
                      </>}
                      onOpen={() => onOpenStudent(student.id)}
                    />
                    <div role="cell" className="min-w-0 pr-4 wrap-anywhere max-md:hidden">
                      {groups || (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={actions.pending}
                          aria-label={`Colocar ${student.name} em turma`}
                          onClick={() => onAssign(student)}
                          className="relative z-10"
                        >
                          Colocar em turma
                        </Button>
                      )}
                    </div>
                    <LatestExamCells exams={latestExams} studentId={student.id} />
                    <div role="cell"><RowChevron /></div>
                  </DataRow>
                )
              })}
            </DataTable>
          ) : (
            <StatePanel
              role="status"
              icon={Search}
              title={search ? `Nenhum resultado para “${search}”` : 'Nenhum estudante neste filtro'}
              action={
                <Button variant="outline" onClick={() => { setQuery(''); setCohortFilter('ALL') }}>
                  {search && activeFilterName ? 'Limpar busca e filtro' : search ? 'Limpar busca' : 'Limpar filtro'}
                </Button>
              }
            >
              {search
                ? `Confira o nome ou a matrícula.${activeFilterName ? ` O filtro ${activeFilterName} também está ativo.` : ''}`
                : `O filtro ${activeFilterName} não tem estudantes.`}
            </StatePanel>
          )}
        </>
      )}

      {creating && (
        <NewStudentDialog
          {...actions}
          cohorts={cohorts}
          initialCohortId={activeCohort?.id}
          onClose={() => setCreating(false)}
          onCreated={result => { onCreated(result.student); setRegistration(result) }}
          onLinked={onLinked}
        />
      )}
    </>
  )
}
