import { describe, expect, it } from 'vitest'
import type { ConfiguredExam } from '@/api'
import {
  countExamsByStatus,
  deriveExamRow,
  filterAndSortExams,
  type ExamRowCohort,
} from './examRow'

function makeExam(overrides: Partial<ConfiguredExam> = {}): ConfiguredExam {
  return {
    id: 1,
    title: 'OSCE Clínica Médica',
    status: 'PREPARATION',
    cohortIds: [10],
    studentCount: 12,
    stationCount: 0,
    assessments: { expected: 0, finalized: 0, absent: 0, cancelled: 0 },
    latestPublication: null,
    ...overrides,
  }
}

const cohorts: ExamRowCohort[] = [
  { id: 10, name: 'Turma Clínica A', code: 'MED-6A' },
  { id: 20, name: 'Turma Pediatria B', code: 'PED-8B' },
]

describe('deriveExamRow', () => {
  it('deriva andamento em duas linhas e proximo passo para Em preparacao sem estacoes', () => {
    const row = deriveExamRow(makeExam({ status: 'PREPARATION', stationCount: 0, studentCount: 5 }), cohorts)
    expect(row.statusLabel).toBe('Em preparação')
    expect(row.progressPrimary).toBe('Falta configurar')
    expect(row.progressSecondary).toBe('0 estações')
    expect(row.progressText).toBe('Falta configurar · 0 estações')
    expect(row.progressTone).toBe('warning')
    expect(row.nextStep).toBe('Adicionar estação')
    expect(row.cohortsText).toBe('Turma Clínica A')
    expect(row.stationsText).toBe('0 estações')
    expect(row.metadataText).toBe('Turma Clínica A · 0 estações')
    expect(row.accessibleName).toBe('OSCE Clínica Médica — Em preparação — Adicionar estação')
  })

  it('trata singular e plural em Em preparacao com estacoes configuradas', () => {
    const single = deriveExamRow(makeExam({ status: 'PREPARATION', stationCount: 1, studentCount: 1 }), cohorts)
    expect(single.progressPrimary).toBe('Pronta para abrir')
    expect(single.progressSecondary).toBe('1 estudante elegível')
    expect(single.progressText).toBe('Pronta para abrir · 1 estudante elegível')
    expect(single.nextStep).toBe('Abrir prova')
    expect(single.cohortsText).toBe('Turma Clínica A')
    expect(single.stationsText).toBe('1 estação')
    expect(single.metadataText).toBe('Turma Clínica A · 1 estação')

    const plural = deriveExamRow(makeExam({ status: 'PREPARATION', stationCount: 3, studentCount: 14, cohortIds: [10, 20] }), cohorts)
    expect(plural.progressPrimary).toBe('Pronta para abrir')
    expect(plural.progressSecondary).toBe('14 estudantes elegíveis')
    expect(plural.progressText).toBe('Pronta para abrir · 14 estudantes elegíveis')
    expect(plural.nextStep).toBe('Abrir prova')
    expect(plural.cohortsText).toBe('Turma Clínica A, Turma Pediatria B')
    expect(plural.stationsText).toBe('3 estações')
    expect(plural.metadataText).toBe('Turma Clínica A, Turma Pediatria B · 3 estações')
  })

  it('soma finalizadas, ausentes e canceladas na prova Aberta em andamento', () => {
    const row = deriveExamRow(
      makeExam({
        status: 'OPEN',
        stationCount: 2,
        studentCount: 5,
        assessments: { expected: 10, finalized: 5, absent: 1, cancelled: 1 },
      }),
      cohorts,
    )
    expect(row.progressPrimary).toBe('7 de 10 avaliações')
    expect(row.progressSecondary).toBeNull()
    expect(row.progressText).toBe('7 de 10 avaliações')
    expect(row.progressBar).toEqual({ value: 7, max: 10, percent: 70 })
    expect(row.nextStep).toBe('Acompanhar avaliações')
    expect(row.allAssessmentsResolved).toBe(false)
  })

  it('marca Aberta pronta para encerrar quando todas as avaliacoes foram resolvidas', () => {
    const row = deriveExamRow(
      makeExam({
        status: 'OPEN',
        stationCount: 2,
        studentCount: 2,
        assessments: { expected: 4, finalized: 3, absent: 1, cancelled: 0 },
      }),
      cohorts,
    )
    expect(row.progressPrimary).toBe('Todas finalizadas')
    expect(row.progressSecondary).toBeNull()
    expect(row.progressText).toBe('Todas finalizadas')
    expect(row.progressBar).toEqual({ value: 4, max: 4, percent: 100 })
    expect(row.nextStep).toBe('Encerrar prova')
    expect(row.allAssessmentsResolved).toBe(true)
  })

  it('diferencia Encerrada sem revogacao de Encerrada retificada', () => {
    const ready = deriveExamRow(makeExam({ status: 'CLOSED', stationCount: 2, latestPublication: null }), cohorts)
    expect(ready.progressPrimary).toBe('Resultados prontos')
    expect(ready.progressSecondary).toBe('Ainda não publicados')
    expect(ready.progressText).toBe('Resultados prontos · Ainda não publicados')
    expect(ready.nextStep).toBe('Publicar resultados')

    const revoked = deriveExamRow(
      makeExam({
        status: 'CLOSED',
        stationCount: 2,
        latestPublication: {
          version: 2,
          publishedAt: '2026-10-10T14:00:00Z',
          revokedAt: '2026-10-11T10:00:00Z',
        },
      }),
      cohorts,
    )
    expect(revoked.progressPrimary).toBe('Retificada')
    expect(revoked.progressSecondary).toBe('versão 2 revogada')
    expect(revoked.progressText).toBe('Retificada · versão 2 revogada')
    expect(revoked.progressTone).toBe('warning')
    expect(revoked.nextStep).toBe('Republicar resultados')
  })

  it('deriva Publicada com versao em linha principal, data em linha secundaria e proximo passo de peso menor', () => {
    const row = deriveExamRow(
      makeExam({
        status: 'PUBLISHED',
        stationCount: 2,
        latestPublication: {
          version: 1,
          publishedAt: '2026-10-15T15:30:00Z',
          revokedAt: null,
        },
      }),
      cohorts,
    )
    expect(row.progressPrimary).toBe('Versão 1')
    expect(row.progressSecondary).toMatch(/^publicada em \d{2}\/\d{2}\/2026$/)
    expect(row.progressText).toMatch(/^Versão 1 · publicada em \d{2}\/\d{2}\/2026$/)
    expect(row.progressTone).toBe('default')
    expect(row.nextStep).toBe('Ver resultados')
    expect(row.nextStepTone).toBe('muted')
  })
})

describe('filterAndSortExams & countExamsByStatus', () => {
  const exams: ConfiguredExam[] = [
    makeExam({ id: 1, title: 'Publicada antiga', status: 'PUBLISHED', cohortIds: [10], stationCount: 2 }),
    makeExam({ id: 2, title: 'Em preparação', status: 'PREPARATION', cohortIds: [20], stationCount: 0 }),
    makeExam({
      id: 3,
      title: 'Aberta em andamento',
      status: 'OPEN',
      cohortIds: [10],
      stationCount: 2,
      assessments: { expected: 4, finalized: 1, absent: 0, cancelled: 0 },
    }),
    makeExam({ id: 4, title: 'Encerrada pronta', status: 'CLOSED', cohortIds: [10], stationCount: 2 }),
    makeExam({
      id: 5,
      title: 'Aberta todas resolvidas',
      status: 'OPEN',
      cohortIds: [20],
      stationCount: 1,
      assessments: { expected: 2, finalized: 2, absent: 0, cancelled: 0 },
    }),
    makeExam({ id: 6, title: 'Encerrada mais nova', status: 'CLOSED', cohortIds: [20], stationCount: 2 }),
  ]

  it('ordena acao primeiro no filtro Todas com desempate por id desc', () => {
    const result = filterAndSortExams(exams, cohorts, 'ALL', '')
    expect(result.map(item => item.exam.id)).toEqual([5, 6, 4, 3, 2, 1])
  })

  it('ordena por id desc dentro de filtros por situacao', () => {
    const open = filterAndSortExams(exams, cohorts, 'OPEN', '')
    expect(open.map(item => item.exam.id)).toEqual([5, 3])

    const closed = filterAndSortExams(exams, cohorts, 'CLOSED', '')
    expect(closed.map(item => item.exam.id)).toEqual([6, 4])
  })

  it('busca sem acentos por titulo da prova, nome da turma e codigo da turma', () => {
    expect(filterAndSortExams(exams, cohorts, 'ALL', 'preparacao').map(r => r.exam.id)).toEqual([2])
    expect(filterAndSortExams(exams, cohorts, 'ALL', 'pediatria').map(r => r.exam.id)).toEqual([5, 6, 2])
    expect(filterAndSortExams(exams, cohorts, 'ALL', 'med-6a').map(r => r.exam.id)).toEqual([4, 3, 1])
  })

  it('calcula contagens por situacao', () => {
    expect(countExamsByStatus(exams)).toEqual({
      ALL: 6,
      PREPARATION: 1,
      OPEN: 2,
      CLOSED: 2,
      PUBLISHED: 1,
    })
  })
})
