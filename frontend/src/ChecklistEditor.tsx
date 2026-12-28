import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  Eye,
  FileText,
  Pencil,
  Plus,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from './ConfirmDialog'
import type { PerformManagementAction } from './Management'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

export type ChecklistOption = { label: string; points: number | '' }
export type ChecklistCriterion = { label: string; options: ChecklistOption[] }
export type ChecklistDraft = {
  id: number
  title: string
  criteria: ChecklistCriterion[]
  publishedVersionId: number | null
}
export type ChecklistVersion = { id: number; title: string; version: number }

type EditableCriterion = ChecklistCriterion & { uid: string }
type OptionPresetKey = 'yes_no' | 'realized_partial_not'
type StatusFilter = 'ALL' | 'DRAFT' | 'PUBLISHED'
type ViewMode = 'list' | 'editor'

type ChecklistListItem = {
  key: string
  status: 'DRAFT' | 'PUBLISHED'
  title: string
  version?: number
  criteriaCount?: number
  maxPoints?: number
  draft?: ChecklistDraft
  searchText: string
}

type OptionPreset = {
  key: OptionPresetKey
  label: string
  shortLabel: string
  summary: string
  createOptions: () => ChecklistOption[]
}

const OPTION_PRESETS: readonly OptionPreset[] = [
  {
    key: 'yes_no',
    label: 'Sim ou Não',
    shortLabel: 'Sim / Não',
    summary: 'Sim (1 pt) · Não (0 pt)',
    createOptions: () => [
      { label: 'Sim', points: 1 },
      { label: 'Não', points: 0 },
    ],
  },
  {
    key: 'realized_partial_not',
    label: 'Realizado, Parcial e Não Realizado',
    shortLabel: 'Realizado / Parcial / Não Realizado',
    summary: 'Realizado (1 pt) · Parcial (0,5 pt) · Não Realizado (0 pt)',
    createOptions: () => [
      { label: 'Realizado', points: 1 },
      { label: 'Parcial', points: 0.5 },
      { label: 'Não Realizado', points: 0 },
    ],
  },
] as const

const scoreFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})

let uidCounter = 0
function nextUid() {
  uidCounter += 1
  return `criterion-${uidCounter}`
}

function toEditable(criteria: ChecklistCriterion[]): EditableCriterion[] {
  return criteria.map(criterion => ({
    uid: nextUid(),
    label: criterion.label,
    options: criterion.options.map(option => ({ ...option })),
  }))
}

function toPayloadCriteria(criteria: EditableCriterion[]): ChecklistCriterion[] {
  return criteria.map(({ label, options }) => ({
    label,
    options: options.map(({ label: optLabel, points }) => ({ label: optLabel, points })),
  }))
}

function createCriterionFromPreset(presetKey: OptionPresetKey): EditableCriterion {
  const preset = OPTION_PRESETS.find(item => item.key === presetKey) ?? OPTION_PRESETS[0]
  return {
    uid: nextUid(),
    label: '',
    options: preset.createOptions(),
  }
}

function criterionMaxPoints(criterion: ChecklistCriterion): number {
  let max = 0
  for (const option of criterion.options) {
    if (typeof option.points === 'number' && Number.isFinite(option.points) && option.points > max) {
      max = option.points
    }
  }
  return max
}

function checklistMaxPoints(criteria: ChecklistCriterion[]): number {
  const cents = criteria.reduce((sum, criterion) => sum + Math.round(criterionMaxPoints(criterion) * 100), 0)
  return cents / 100
}

function formatPoints(value: number) {
  return `${scoreFormat.format(value)} ${value === 1 ? 'pt' : 'pts'}`
}

const listFormat = new Intl.ListFormat('pt-BR', { type: 'conjunction' })

function toCents(points: number | '') {
  return typeof points === 'number' && Number.isFinite(points) ? Math.round(points * 100) : null
}

export type DuplicatePointIssue = { criterion: number; options: number[]; message: string }

export function duplicatePointIssues(criteria: ChecklistCriterion[]): DuplicatePointIssue[] {
  return criteria.flatMap((criterion, index) => {
    const optionsByCents = new Map<number, number[]>()
    criterion.options.forEach((option, number) => {
      const cents = toCents(option.points)
      if (cents !== null) optionsByCents.set(cents, [...(optionsByCents.get(cents) ?? []), number])
    })
    const repeated = [...optionsByCents].filter(([, options]) => options.length > 1)
    if (repeated.length === 0) return []
    const values = repeated.map(
      ([cents]) => `${scoreFormat.format(cents / 100)} ${cents === 100 ? 'ponto' : 'pontos'}`,
    )
    return {
      criterion: index,
      options: repeated.flatMap(([, options]) => options).sort((a, b) => a - b),
      message: `O critério ${index + 1} tem mais de uma opção com ${listFormat.format(values)}.`,
    }
  })
}

function nextUnusedPoints(options: ChecklistOption[]): number {
  const used = new Set(options.map(option => toCents(option.points)))
  let points = 0
  while (used.has(points * 100)) points += 1
  return points
}

function normalizeSearch(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .trim()
}

export function ChecklistEditor({
  drafts,
  versions,
  pending,
  save,
  perform,
  update,
}: {
  drafts: ChecklistDraft[]
  versions: ChecklistVersion[]
  pending: boolean
  save: <T>(path: string, method: 'POST' | 'PUT', body?: object) => Promise<T>
  perform: PerformManagementAction
  update: (draft: ChecklistDraft) => void
}) {
  const [view, setView] = useState<ViewMode>('list')
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL')

  const [draftId, setDraftId] = useState<number>()
  const [title, setTitle] = useState('')
  const [criteria, setCriteria] = useState<EditableCriterion[]>([])
  const [defaultPreset, setDefaultPreset] = useState<OptionPresetKey>('realized_partial_not')
  const [dirty, setDirty] = useState(false)
  const [validationError, setValidationError] = useState('')
  const [confirmingPublish, setConfirmingPublish] = useState(false)
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  const [focusUid, setFocusUid] = useState<string | null>(null)

  const formRef = useRef<HTMLFormElement>(null)
  const criterionInputRefs = useRef<Record<string, HTMLInputElement | null>>({})

  const draft = drafts.find(item => item.id === draftId)
  const isPublished = Boolean(draft?.publishedVersionId)
  const totalMaxPoints = checklistMaxPoints(criteria)
  const pointIssues = useMemo(() => (isPublished ? [] : duplicatePointIssues(criteria)), [criteria, isPublished])

  const allItems = useMemo<ChecklistListItem[]>(() => {
    const draftByVersionId = new Map<number, ChecklistDraft>()
    const unpublished: ChecklistListItem[] = []

    for (const item of drafts) {
      if (item.publishedVersionId !== null) {
        draftByVersionId.set(item.publishedVersionId, item)
      } else {
        const criteriaText = item.criteria.map(criterion => criterion.label).join(' ')
        unpublished.push({
          key: `draft-${item.id}`,
          status: 'DRAFT',
          title: item.title,
          criteriaCount: item.criteria.length,
          maxPoints: checklistMaxPoints(item.criteria),
          draft: item,
          searchText: normalizeSearch(`${item.title} ${criteriaText} rascunho`),
        })
      }
    }

    const published: ChecklistListItem[] = versions.map(version => {
      const linkedDraft = draftByVersionId.get(version.id)
      const criteriaText = linkedDraft ? linkedDraft.criteria.map(criterion => criterion.label).join(' ') : ''
      return {
        key: `version-${version.id}`,
        status: 'PUBLISHED',
        title: version.title,
        version: version.version,
        criteriaCount: linkedDraft?.criteria.length,
        maxPoints: linkedDraft ? checklistMaxPoints(linkedDraft.criteria) : undefined,
        draft: linkedDraft,
        searchText: normalizeSearch(`${version.title} v${version.version} versao ${version.version} ${criteriaText} publicado`),
      }
    })

    return [...unpublished, ...published]
  }, [drafts, versions])

  const counts = useMemo(() => {
    let draftCount = 0
    let publishedCount = 0
    for (const item of allItems) {
      if (item.status === 'DRAFT') draftCount += 1
      else publishedCount += 1
    }
    return { all: allItems.length, draft: draftCount, published: publishedCount }
  }, [allItems])

  const filteredItems = useMemo(() => {
    const normalizedQuery = normalizeSearch(searchQuery)
    return allItems.filter(item => {
      if (statusFilter === 'DRAFT' && item.status !== 'DRAFT') return false
      if (statusFilter === 'PUBLISHED' && item.status !== 'PUBLISHED') return false
      if (normalizedQuery && !item.searchText.includes(normalizedQuery)) return false
      return true
    })
  }, [allItems, searchQuery, statusFilter])

  useEffect(() => {
    if (!focusUid) return
    const target = criterionInputRefs.current[focusUid]
    if (target) {
      target.focus()
      target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    setFocusUid(null)
  }, [focusUid, criteria])

  function openEditor(value?: ChecklistDraft) {
    setDraftId(value?.id)
    setTitle(value?.title ?? '')
    setCriteria(value ? toEditable(value.criteria) : [])
    setDirty(false)
    setValidationError('')
    setConfirmingPublish(false)
    setConfirmingDiscard(false)
    setView('editor')
  }

  function resetToList() {
    setDraftId(undefined)
    setTitle('')
    setCriteria([])
    setDirty(false)
    setValidationError('')
    setConfirmingPublish(false)
    setConfirmingDiscard(false)
    setView('list')
  }

  function requestBackToList() {
    if (dirty && !isPublished) {
      setConfirmingDiscard(true)
      return
    }
    resetToList()
  }

  function updateCriteria(next: EditableCriterion[]) {
    setCriteria(next)
    setDirty(true)
    setValidationError('')
  }

  function setCriterion(index: number, next: EditableCriterion) {
    updateCriteria(criteria.map((criterion, position) => (position === index ? next : criterion)))
  }

  function addCriterion(presetKey: OptionPresetKey = defaultPreset) {
    if (criteria.length >= 30) return
    const created = createCriterionFromPreset(presetKey)
    updateCriteria([...criteria, created])
    setFocusUid(created.uid)
  }

  function duplicateCriterion(index: number) {
    if (criteria.length >= 30) return
    const source = criteria[index]
    const copy: EditableCriterion = {
      uid: nextUid(),
      label: source.label,
      options: source.options.map(option => ({ ...option })),
    }
    const next = [...criteria]
    next.splice(index + 1, 0, copy)
    updateCriteria(next)
    setFocusUid(copy.uid)
  }

  function moveCriterion(index: number, delta: -1 | 1) {
    const target = index + delta
    if (target < 0 || target >= criteria.length) return
    const next = [...criteria]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    updateCriteria(next)
  }

  function submitDraft(event: FormEvent) {
    event.preventDefault()
    setValidationError('')
    if (rejectDuplicatePoints()) return
    const path = draftId ? '/checklists/' + draftId : '/checklists'
    const payload = { title, criteria: toPayloadCriteria(criteria) }
    void perform(
      () => save<ChecklistDraft>(path, draftId ? 'PUT' : 'POST', payload),
      saved => {
        update(saved)
        openEditor(saved)
      },
      'Rascunho salvo com sucesso.',
      {
        description:
          'Quando concluir a edição, clique em "Publicar checklist" para liberá-lo para uso nas estações de prova.',
        duration: 6000,
      },
      setValidationError,
    )
  }

  function failValidation(message: string) {
    setValidationError(message)
    toast.error(message)
  }

  function rejectDuplicatePoints() {
    if (pointIssues.length === 0) return false
    const [{ criterion, options, message }] = pointIssues
    failValidation(message)
    const target = document.getElementById(`opt-pts-${criteria[criterion].uid}-${options[0]}`)
    target?.focus()
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    return true
  }

  function requestPublish() {
    setValidationError('')
    if (formRef.current && !formRef.current.reportValidity()) {
      return
    }
    if (!title.trim()) {
      failValidation('Informe o título do checklist antes de publicar.')
      return
    }
    if (criteria.length === 0) {
      failValidation('Adicione pelo menos um critério antes de publicar o checklist.')
      return
    }
    const invalidOptionCount = criteria.findIndex(criterion => criterion.options.length < 2)
    if (invalidOptionCount !== -1) {
      failValidation(
        `O critério ${invalidOptionCount + 1} precisa ter pelo menos duas opções de resposta para publicação.`,
      )
      return
    }
    if (rejectDuplicatePoints()) return
    if (totalMaxPoints <= 0) {
      failValidation('A pontuação máxima do checklist deve ser maior que zero para publicação.')
      return
    }
    setConfirmingPublish(true)
  }

  function confirmPublish() {
    setConfirmingPublish(false)
    const needsSave = !draftId || dirty
    const payload = { title, criteria: toPayloadCriteria(criteria) }

    void perform(
      async () => {
        let targetId = draftId
        if (needsSave) {
          const saved = await save<ChecklistDraft>(
            draftId ? '/checklists/' + draftId : '/checklists',
            draftId ? 'PUT' : 'POST',
            payload,
          )
          update(saved)
          targetId = saved.id
        }
        return save<ChecklistDraft>(`/checklists/${targetId}/publication`, 'PUT')
      },
      published => {
        update(published)
        resetToList()
      },
      'Checklist publicado.',
      {
        description: 'A versão imutável já está disponível para vinculação nas estações de prova.',
        duration: 5000,
      },
      setValidationError,
    )
  }

  if (view === 'list') {
    const hasActiveFilters = statusFilter !== 'ALL' || searchQuery.trim().length > 0

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-semibold text-foreground">Checklists da instituição</h2>
            <Badge variant="secondary">{allItems.length}</Badge>
          </div>
          <Button type="button" disabled={pending} onClick={() => openEditor()}>
            <Plus />
            Novo checklist
          </Button>
        </div>

        <Card className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Label htmlFor="checklist-search" className="sr-only">
                Buscar checklist por título, critério ou versão
              </Label>
              <Input
                id="checklist-search"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Buscar por título ou critério…"
                className="pl-10 pr-10"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Limpar busca"
                  onClick={() => setSearchQuery('')}
                  className="absolute top-1/2 right-2.5 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>

            <div
              role="group"
              aria-label="Filtrar checklists por estado"
              className="flex shrink-0 flex-wrap items-center gap-1 rounded-lg bg-muted p-1"
            >
              {(
                [
                  { key: 'ALL', label: 'Todos', count: counts.all },
                  { key: 'DRAFT', label: 'Rascunhos', count: counts.draft },
                  { key: 'PUBLISHED', label: 'Publicados', count: counts.published },
                ] as const
              ).map(option => {
                const active = statusFilter === option.key
                return (
                  <button
                    key={option.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(option.key)}
                    className={cn(
                      'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring',
                      active
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span>{option.label}</span>
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 text-xs font-semibold',
                        active ? 'bg-accent text-accent-foreground' : 'bg-background/70 text-muted-foreground',
                      )}
                    >
                      {option.count}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {allItems.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <div className="mx-auto flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
                <FileText className="size-5" aria-hidden="true" />
              </div>
              <p className="mt-3 text-sm font-semibold text-foreground">Nenhum checklist criado ainda</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Crie seu primeiro checklist em rascunho e publique quando estiver pronto para vincular às estações.
              </p>
              <div className="mt-4">
                <Button type="button" disabled={pending} onClick={() => openEditor()}>
                  <Plus />
                  Criar primeiro checklist
                </Button>
              </div>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="px-6 py-9 text-center">
              <p className="text-sm font-medium text-foreground">
                Nenhum checklist encontrado para os filtros aplicados.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Tente outro termo de busca ou altere o filtro de estado.
              </p>
              {hasActiveFilters && (
                <div className="mt-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearchQuery('')
                      setStatusFilter('ALL')
                    }}
                  >
                    Limpar filtros
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {filteredItems.map(item => (
                <li
                  key={item.key}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-colors duration-150 hover:bg-muted/25 sm:px-5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium text-foreground">{item.title}</span>
                      {item.status === 'DRAFT' ? (
                        <Badge variant="warning">Rascunho</Badge>
                      ) : (
                        <>
                          <Badge variant="success">Publicado</Badge>
                          {item.version !== undefined && (
                            <Badge variant="outline">v{item.version}</Badge>
                          )}
                        </>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {item.criteriaCount !== undefined ? (
                        <>
                          {item.criteriaCount} {item.criteriaCount === 1 ? 'critério' : 'critérios'}
                          {item.criteriaCount > 0 && item.maxPoints !== undefined
                            ? ` · máx. ${formatPoints(item.maxPoints)}`
                            : ''}
                        </>
                      ) : (
                        'Versão publicada · disponível para vinculação em estações'
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {item.status === 'DRAFT' && item.draft ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={pending}
                        className="min-h-10 max-sm:min-h-11 [@media(pointer:coarse)]:min-h-11"
                        onClick={() => openEditor(item.draft)}
                      >
                        <Pencil className="size-3.5" />
                        Editar rascunho
                      </Button>
                    ) : item.draft ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={pending}
                        className="min-h-10 max-sm:min-h-11 [@media(pointer:coarse)]:min-h-11"
                        onClick={() => openEditor(item.draft)}
                      >
                        <Eye className="size-3.5" />
                        Visualizar
                      </Button>
                    ) : (
                      <Badge variant="secondary">Somente vínculo</Badge>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={requestBackToList}
          className="-ml-2"
        >
          <ArrowLeft className="size-4" />
          Voltar para checklists
        </Button>
      </div>

      <form ref={formRef} onSubmit={submitDraft} className="space-y-4">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <CardTitle>
                {isPublished ? 'Visualizar checklist publicado' : draftId ? 'Editar checklist' : 'Criar checklist'}
              </CardTitle>
              <CardDescription>
                {isPublished
                  ? 'Versões publicadas são imutáveis para garantir a integridade das avaliações.'
                  : 'Defina os critérios e opções pontuadas. Você pode salvar como rascunho ou publicar diretamente quando terminar.'}
              </CardDescription>
            </div>
          </CardHeader>

          <CardContent>
            <fieldset disabled={pending || isPublished} className="space-y-6">
              {validationError && (
                <Alert variant="destructive" role="alert">
                  <AlertCircle />
                  <AlertDescription>{validationError}</AlertDescription>
                </Alert>
              )}

              <div className="space-y-2">
                <Label htmlFor="checklist-title">Título do checklist</Label>
                <Input
                  id="checklist-title"
                  required
                  maxLength={150}
                  value={title}
                  placeholder="Ex.: Acolhimento e anamnese inicial"
                  onChange={e => {
                    setTitle(e.target.value)
                    setDirty(true)
                    setValidationError('')
                  }}
                />
              </div>

              {!isPublished && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">
                      Opções padrão para novos critérios
                    </span>
                    <span className="text-xs text-muted-foreground">
                      Editável livremente em cada critério
                    </span>
                  </div>
                  <div
                    role="radiogroup"
                    aria-label="Opções padrão para novos critérios"
                    className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                  >
                    {OPTION_PRESETS.map(preset => {
                      const selected = defaultPreset === preset.key
                      return (
                        <button
                          key={preset.key}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => setDefaultPreset(preset.key)}
                          className={cn(
                            'flex cursor-pointer items-start gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50',
                            selected
                              ? 'border-primary bg-accent text-accent-foreground'
                              : 'border-border bg-card text-foreground hover:bg-muted/50',
                          )}
                        >
                          <span
                            className={cn(
                              'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors duration-150',
                              selected ? 'border-primary bg-primary text-white' : 'border-input bg-card',
                            )}
                            aria-hidden="true"
                          >
                            {selected && <Check className="size-2.5 stroke-[3]" />}
                          </span>
                          <span className="min-w-0 space-y-0.5">
                            <span className="block text-sm font-medium leading-snug">{preset.label}</span>
                            <span className="block text-xs text-muted-foreground">{preset.summary}</span>
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-foreground">Critérios de avaliação</h3>
                    <Badge variant="secondary">{criteria.length} / 30</Badge>
                  </div>
                  {criteria.length > 0 && (
                    <span className="text-xs text-muted-foreground">
                      Pontuação máxima total:{' '}
                      <strong className="font-semibold text-foreground">{formatPoints(totalMaxPoints)}</strong>
                    </span>
                  )}
                </div>

                {criteria.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-accent-border bg-muted/35 px-5 py-7 text-center">
                    <p className="text-sm font-medium text-foreground">Nenhum critério adicionado ainda</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Adicione o primeiro critério usando uma das escalas padrão acima. Você poderá ajustar textos e pontos depois.
                    </p>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                      {OPTION_PRESETS.map(preset => (
                        <Button
                          key={preset.key}
                          type="button"
                          variant={defaultPreset === preset.key ? 'default' : 'outline'}
                          size="sm"
                          onClick={() => {
                            setDefaultPreset(preset.key)
                            addCriterion(preset.key)
                          }}
                        >
                          <Plus className="size-3.5" />
                          {preset.shortLabel}
                        </Button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {criteria.map((criterion, index) => {
                      const maxPts = criterionMaxPoints(criterion)
                      const hasFewOptions = criterion.options.length < 2
                      const pointIssue = pointIssues.find(issue => issue.criterion === index)
                      const pointIssueId = `opt-pts-error-${criterion.uid}`

                      return (
                        <fieldset
                          key={criterion.uid}
                          className="space-y-4 rounded-xl border border-border bg-muted/30 p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <legend className="text-sm font-semibold text-foreground">
                                Critério {index + 1}
                              </legend>
                              <Badge variant="outline" className="font-normal">
                                Máx. {formatPoints(maxPts)}
                              </Badge>
                              {hasFewOptions && <Badge variant="warning">Mín. 2 opções</Badge>}
                            </div>

                            {!isPublished && (
                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  disabled={index === 0}
                                  aria-label={`Mover critério ${index + 1} para cima`}
                                  title="Mover para cima"
                                  className="h-9 w-9"
                                  onClick={() => moveCriterion(index, -1)}
                                >
                                  <ArrowUp className="size-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  disabled={index === criteria.length - 1}
                                  aria-label={`Mover critério ${index + 1} para baixo`}
                                  title="Mover para baixo"
                                  className="h-9 w-9"
                                  onClick={() => moveCriterion(index, 1)}
                                >
                                  <ArrowDown className="size-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  disabled={criteria.length >= 30}
                                  aria-label={`Duplicar critério ${index + 1}`}
                                  title="Duplicar critério"
                                  className="h-9 w-9"
                                  onClick={() => duplicateCriterion(index)}
                                >
                                  <Copy className="size-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Remover critério ${index + 1}`}
                                  title="Remover critério"
                                  className="h-9 w-9 text-muted-foreground hover:bg-red-50 hover:text-destructive"
                                  onClick={() => updateCriteria(criteria.filter((_, i) => i !== index))}
                                >
                                  <Trash2 className="size-4" />
                                </Button>
                              </div>
                            )}
                          </div>

                          <div className="space-y-1.5">
                            <Label htmlFor={`criterion-desc-${criterion.uid}`}>Descrição</Label>
                            <Input
                              ref={element => {
                                criterionInputRefs.current[criterion.uid] = element
                              }}
                              id={`criterion-desc-${criterion.uid}`}
                              required
                              maxLength={240}
                              value={criterion.label}
                              placeholder="Descreva o comportamento esperado do estudante"
                              onChange={e => setCriterion(index, { ...criterion, label: e.target.value })}
                            />
                          </div>

                          <div className="space-y-2.5">
                            {criterion.options.length > 0 && (
                              <div className="grid grid-cols-[1fr_92px_44px] gap-2 px-0.5 text-xs font-medium text-muted-foreground sm:grid-cols-[1fr_120px_44px]">
                                <span>Texto da opção</span>
                                <span>Pontos</span>
                                <span className="sr-only">Remover</span>
                              </div>
                            )}

                            <div className="space-y-2">
                              {criterion.options.map((option, number) => (
                                <div
                                  key={number}
                                  className="grid grid-cols-[1fr_92px_44px] items-center gap-2 sm:grid-cols-[1fr_120px_44px]"
                                >
                                  <div>
                                    <Label htmlFor={`opt-label-${criterion.uid}-${number}`} className="sr-only">
                                      Opção {number + 1} do critério {index + 1}
                                    </Label>
                                    <Input
                                      id={`opt-label-${criterion.uid}-${number}`}
                                      required
                                      maxLength={120}
                                      value={option.label}
                                      placeholder={`Opção ${number + 1}`}
                                      onChange={e =>
                                        setCriterion(index, {
                                          ...criterion,
                                          options: criterion.options.map((value, i) =>
                                            i === number ? { ...value, label: e.target.value } : value,
                                          ),
                                        })
                                      }
                                    />
                                  </div>

                                  <div>
                                    <Label htmlFor={`opt-pts-${criterion.uid}-${number}`} className="sr-only">
                                      Pontos da opção {number + 1} do critério {index + 1}
                                    </Label>
                                    <Input
                                      id={`opt-pts-${criterion.uid}-${number}`}
                                      required
                                      type="number"
                                      min="0"
                                      max="999999.99"
                                      step="0.01"
                                      value={option.points}
                                      aria-invalid={pointIssue?.options.includes(number) || undefined}
                                      aria-describedby={pointIssue?.options.includes(number) ? pointIssueId : undefined}
                                      className="aria-invalid:border-destructive aria-invalid:focus-visible:border-destructive aria-invalid:focus-visible:outline-destructive"
                                      onChange={e =>
                                        setCriterion(index, {
                                          ...criterion,
                                          options: criterion.options.map((value, i) =>
                                            i === number
                                              ? { ...value, points: e.target.value === '' ? '' : Number(e.target.value) }
                                              : value,
                                          ),
                                        })
                                      }
                                    />
                                  </div>

                                  {!isPublished ? (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      aria-label={`Remover opção ${number + 1} do critério ${index + 1}`}
                                      title="Remover opção"
                                      className="h-11 w-11 text-muted-foreground hover:bg-red-50 hover:text-destructive"
                                      onClick={() =>
                                        setCriterion(index, {
                                          ...criterion,
                                          options: criterion.options.filter((_, i) => i !== number),
                                        })
                                      }
                                    >
                                      <Trash2 className="size-4" />
                                    </Button>
                                  ) : (
                                    <span />
                                  )}
                                </div>
                              ))}
                              <div aria-live="polite">
                                {pointIssue && (
                                  <p id={pointIssueId} className="text-sm text-destructive">
                                    {pointIssue.message}
                                  </p>
                                )}
                              </div>
                            </div>

                            {!isPublished && (
                              <div className="pt-0.5">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={criterion.options.length >= 8}
                                  onClick={() =>
                                    setCriterion(index, {
                                      ...criterion,
                                      options: [
                                        ...criterion.options,
                                        { label: '', points: nextUnusedPoints(criterion.options) },
                                      ],
                                    })
                                  }
                                >
                                  <Plus className="size-3.5" />
                                  Adicionar opção
                                </Button>
                              </div>
                            )}
                          </div>
                        </fieldset>
                      )
                    })}

                    {!isPublished && (
                      <div className="pt-1 pb-2">
                        <Button
                          type="button"
                          variant="outline"
                          disabled={criteria.length >= 30}
                          onClick={() => addCriterion()}
                        >
                          <Plus />
                          Adicionar critério ({OPTION_PRESETS.find(p => p.key === defaultPreset)?.shortLabel})
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </fieldset>
          </CardContent>
        </Card>

        {!isPublished && (
          <div
            data-checklist-sticky-bar=""
            className="sticky bottom-[var(--dashboard-navigation-clearance)] z-10 mt-6 rounded-xl border border-accent-border bg-card/95 px-4 py-3 shadow-md backdrop-blur-xs sm:bottom-4 sm:px-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="font-medium text-foreground">
                  {criteria.length} {criteria.length === 1 ? 'critério' : 'critérios'}
                </span>
                <span className="text-muted-foreground" aria-hidden="true">·</span>
                <span className="text-muted-foreground">
                  Máx. <strong className="font-semibold text-foreground">{formatPoints(totalMaxPoints)}</strong>
                </span>
                {dirty && (
                  <>
                    <span className="hidden text-muted-foreground sm:inline" aria-hidden="true">·</span>
                    <span className="hidden text-xs text-amber-800 sm:inline">Alterações não salvas</span>
                  </>
                )}
              </div>

              <div className="flex flex-1 flex-wrap items-center justify-end gap-2 sm:flex-initial">
                <Button type="submit" variant="outline" disabled={pending}>
                  Salvar rascunho
                </Button>
                <Button
                  type="button"
                  disabled={pending}
                  onClick={requestPublish}
                >
                  <Send />
                  Publicar checklist
                </Button>
              </div>
            </div>
          </div>
        )}
      </form>

      {confirmingPublish && (
        <ConfirmDialog
          title="Publicar checklist"
          dismissible={!pending}
          onClose={() => {
            if (!pending) setConfirmingPublish(false)
          }}
          actions={
            <>
              <Button variant="outline" disabled={pending} onClick={() => setConfirmingPublish(false)}>
                Cancelar
              </Button>
              <Button
                disabled={pending}
                onClick={confirmPublish}
              >
                <Send />
                Confirmar publicação
              </Button>
            </>
          }
        >
          <p className="text-sm text-muted-foreground">
            Ao publicar <strong className="font-semibold text-foreground">{title.trim()}</strong>, uma versão imutável será criada para uso nas estações de prova. Não será possível alterar critérios ou pontuações depois.
          </p>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/50 px-3.5 py-2.5 text-sm">
            <span>
              <strong className="font-semibold text-foreground">{criteria.length}</strong>{' '}
              {criteria.length === 1 ? 'critério' : 'critérios'}
            </span>
            <span className="text-muted-foreground" aria-hidden="true">·</span>
            <span>
              Pontuação máxima: <strong className="font-semibold text-foreground">{formatPoints(totalMaxPoints)}</strong>
            </span>
          </div>
          {(!draftId || dirty) && (
            <p className="text-xs text-muted-foreground">
              As alterações pendentes serão salvas automaticamente antes da publicação.
            </p>
          )}
        </ConfirmDialog>
      )}

      {confirmingDiscard && (
        <ConfirmDialog
          title="Descartar alterações não salvas?"
          onClose={() => setConfirmingDiscard(false)}
          actions={
            <>
              <Button variant="outline" onClick={() => setConfirmingDiscard(false)}>
                Continuar editando
              </Button>
              <Button variant="destructive" onClick={resetToList}>
                Sair sem salvar
              </Button>
            </>
          }
        >
          <p className="text-sm text-muted-foreground">
            Você fez alterações neste checklist que ainda não foram salvas. Se voltar agora para a lista, essas alterações serão perdidas.
          </p>
        </ConfirmDialog>
      )}
    </div>
  )
}
