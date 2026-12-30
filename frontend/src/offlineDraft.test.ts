import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Assessment, OfflinePack } from './api'
import { HttpError, NetworkError } from './session'
import {
  OFFLINE_WINDOW_MS,
  clearAllLeases,
  commitOfflineFinalization,
  countAccountPending,
  discardConflictRecord,
  discardEditingDraft,
  displayRecord,
  drainPendingSubmissions,
  enqueue,
  listAccountAssessments,
  loadStationPack,
  openLocalAssessment,
  pendingDraft,
  prepareDraft,
  resetOfflineDatabaseForTests,
  restoreOfflineSession,
  saveLocalAnswer,
  saveLocalNotes,
  saveStationPack,
  type DraftScope,
  type LocalAssessmentRecord,
} from './offlineDraft'

const lockQueues = new Map<string, Promise<unknown>>()
function installWebLocks() {
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request: async <T,>(name: string, cb: () => Promise<T>): Promise<T> => {
        const previous = lockQueues.get(name) ?? Promise.resolve()
        let release!: () => void
        const current = new Promise<void>(resolve => { release = resolve })
        lockQueues.set(name, previous.then(() => current))
        await previous
        try {
          return await cb()
        } finally {
          release()
        }
      },
    },
  })
}

const scopeA: DraftScope = { account: 'acc-a', tenant: 1, institution: 'Uniosce' }
const scopeB: DraftScope = { account: 'acc-b', tenant: 1, institution: 'Uniosce' }

const criteria = [
  {
    position: 1,
    label: 'Higienização das mãos',
    options: [
      { id: 1, label: 'Não realizou', points: 0 },
      { id: 2, label: 'Realizou', points: 2 },
    ],
  },
  {
    position: 2,
    label: 'Anamnese dirigida',
    options: [
      { id: 1, label: 'Não realizou', points: 0 },
      { id: 2, label: 'Parcial', points: 1 },
      { id: 3, label: 'Completo', points: 2 },
    ],
  },
]

const packFixture: OfflinePack = {
  station: { id: 10, title: 'Estação Clínica', examTitle: 'OSCE 2026', status: 'OPEN', checklistId: 50, version: 1 },
  criteria,
  students: [
    { student: { id: 101, registration: 'M-101', name: 'Ana' }, availability: 'AVAILABLE', finalizedAt: null, ownScore: null, occurrenceKind: null, ownDraft: null, cohorts: [] },
    {
      student: { id: 102, registration: 'M-102', name: 'Bruno' },
      availability: 'OWN_DRAFT',
      finalizedAt: null,
      ownScore: null,
      occurrenceKind: null,
      ownDraft: { revision: 1, answers: { 1: 2 }, notes: 'Inicial' },
      cohorts: [],
    },
    { student: { id: 103, registration: 'M-103', name: 'Carla' }, availability: 'AVAILABLE', finalizedAt: null, ownScore: null, occurrenceKind: null, ownDraft: null, cohorts: [] },
    { student: { id: 104, registration: 'M-104', name: 'Diego' }, availability: 'OTHER_EXAMINER', finalizedAt: null, ownScore: null, occurrenceKind: null, ownDraft: null, cohorts: [] },
    { student: { id: 105, registration: 'M-105', name: 'Eva' }, availability: 'OCCURRENCE', finalizedAt: null, ownScore: null, occurrenceKind: 'ABSENT', ownDraft: null, cohorts: [] },
    { student: { id: 106, registration: 'M-106', name: 'Fábio' }, availability: 'FINALIZED', finalizedAt: '2026-12-29T10:00:00Z', ownScore: 10, occurrenceKind: null, ownDraft: null, cohorts: [] },
  ],
  preparedAt: '2026-12-29T12:00:00Z',
}

function makeServerAssessment(studentId: number, name: string, answers: Record<number, number>, notes: string | null, finalizedAt: string | null, score: number | null, revision = 0): Assessment {
  return {
    station: packFixture.station,
    student: { id: studentId, registration: `M-${studentId}`, name },
    criteria,
    answers,
    finalizedAt,
    score,
    revision,
    notes,
  }
}

async function deleteDatabase() {
  await resetOfflineDatabaseForTests()
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase('easy-osce-offline')
    req.onsuccess = () => resolve()
    req.onerror = () => reject(req.error)
    req.onblocked = () => resolve()
  })
}

describe('offlineDraft v2 (IndexedDB cifrado e fila multi-aluno)', () => {
  beforeEach(async () => {
    vi.restoreAllMocks()
    lockQueues.clear()
    installWebLocks()
    await deleteDatabase()
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await deleteDatabase()
  })

  it('migra banco v1 do KAN-15 preservando rascunho cifrado com fila pendente e lease', async () => {
    const cryptoKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    const recordKey = 'acc-a:1:10:102'
    const v1Draft = {
      server: makeServerAssessment(102, 'Bruno', { 1: 2 }, 'Nota antiga', null, null, 1),
      queue: [{ id: '11111111-1111-4111-8111-111111111111', baseRevision: 1, position: 2, optionId: 3 }],
    }
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(recordKey) },
      cryptoKey,
      new TextEncoder().encode(JSON.stringify(v1Draft)),
    )

    // Seed legacy v1 DB directly
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('easy-osce-offline', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('drafts')
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('drafts', 'readwrite')
        const store = tx.objectStore('drafts')
        store.put(cryptoKey, 'encryption-key')
        store.put({ ...scopeA, station: 10, student: 102, until: Date.now() + 60_000 }, 'lease')
        store.put({ iv, ciphertext, savedAt: Date.now() }, recordKey)
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => reject(tx.error)
      }
      req.onerror = () => reject(req.error)
    })

    const records = await listAccountAssessments('acc-a', 1)
    expect(records).toHaveLength(1)
    expect(records[0].studentId).toBe(102)
    expect(records[0].syncState).toBe('editing')
    expect(records[0].queue).toHaveLength(1)
    expect(records[0].queue[0].id).toBe('11111111-1111-4111-8111-111111111111')
    expect(displayRecord(records[0]).answers).toEqual({ 1: 2, 2: 3 })
  })

  it('permite avaliar e finalizar 3 estudantes consecutivos offline com observação, nota zero e congelamento de pendingOperationIds', async () => {
    await saveStationPack(scopeA, packFixture)
    const savedPack = await loadStationPack(scopeA, 10)
    expect(savedPack?.pack.students).toHaveLength(6)

    // Bloqueia abrir aluno de outro avaliador ou com ocorrência
    await expect(openLocalAssessment(scopeA, packFixture, 104)).rejects.toThrow(/outro avaliador/i)
    await expect(openLocalAssessment(scopeA, packFixture, 105)).rejects.toThrow(/ocorrência/i)

    // Estudante 1 (novo offline, nota zero em um critério + observação)
    const opened1 = await openLocalAssessment(scopeA, packFixture, 101)
    expect(opened1.lease.station).toBe(10)
    expect(opened1.lease.activeStudent).toBe(101)
    await saveLocalAnswer(scopeA, 10, 101, 1, 1) // 0 pts
    await saveLocalAnswer(scopeA, 10, 101, 2, 2) // 1 pt
    await saveLocalNotes(scopeA, 10, 101, 'Observação Ana')
    const restored1 = await restoreOfflineSession(new URLSearchParams('instituicao=1&estacao=10&estudante=101'), 'acc-a')
    expect(restored1?.activeRecord?.notesDraft).toBe('Observação Ana')
    expect(displayRecord(restored1!.activeRecord!).answers).toEqual({ 1: 1, 2: 2 })

    const finalized1 = await commitOfflineFinalization(scopeA, 10, 101, 'Observação Ana')
    expect(finalized1.syncState).toBe('pending')
    expect(finalized1.finalIntent?.submissionId).toMatch(/^[0-9a-f-]{36}$/i)
    expect(finalized1.finalIntent?.answers).toEqual({ 1: 1, 2: 2 })
    expect(finalized1.finalIntent?.notes).toBe('Observação Ana')
    expect(finalized1.finalIntent?.pendingOperationIds).toEqual([])
    // Travada após finalizar offline
    await expect(saveLocalAnswer(scopeA, 10, 101, 1, 2)).rejects.toThrow(/finalizada|pendente/i)

    // Estudante 2 (híbrido: iniciado online com queue de draft-operation)
    const hybridServer = makeServerAssessment(102, 'Bruno', { 1: 2 }, 'Inicial', null, null, 1)
    const hybridPrepared = await prepareDraft(scopeA, hybridServer)
    const afterEnqueue = await enqueue(hybridPrepared.lease, 2, 3)
    const opId = afterEnqueue.queue[0].id
    const finalized2 = await commitOfflineFinalization(scopeA, 10, 102, 'Nota híbrida')
    expect(finalized2.syncState).toBe('pending')
    expect(finalized2.finalIntent?.baseRevision).toBe(1)
    expect(finalized2.finalIntent?.pendingOperationIds).toEqual([opId])
    expect(finalized2.finalIntent?.answers).toEqual({ 1: 2, 2: 3 })

    // Estudante 3 (novo offline)
    await openLocalAssessment(scopeA, packFixture, 103)
    await saveLocalAnswer(scopeA, 10, 103, 1, 2)
    await saveLocalAnswer(scopeA, 10, 103, 2, 3)
    const finalized3 = await commitOfflineFinalization(scopeA, 10, 103, '')
    expect(finalized3.syncState).toBe('pending')
    expect(finalized3.finalIntent?.notes).toBeNull()

    expect(await countAccountPending('acc-a', 1)).toBe(3)
  })

  it('expira edição após 2 horas mas nunca apaga fichas pendentes ou em conflito mesmo após 24 horas', async () => {
    let now = new Date('2026-12-29T12:00:00Z').getTime()
    vi.spyOn(Date, 'now').mockImplementation(() => now)

    await saveStationPack(scopeA, packFixture)
    await openLocalAssessment(scopeA, packFixture, 101)
    await saveLocalAnswer(scopeA, 10, 101, 1, 2)
    await saveLocalAnswer(scopeA, 10, 101, 2, 3)
    await commitOfflineFinalization(scopeA, 10, 101, 'Pendente')

    await openLocalAssessment(scopeA, packFixture, 103)
    await saveLocalAnswer(scopeA, 10, 103, 1, 2)

    // Avança 2h + 1ms -> novas edições bloqueadas
    now += OFFLINE_WINDOW_MS + 1
    await expect(saveLocalAnswer(scopeA, 10, 103, 2, 3)).rejects.toThrow(/expirou/i)

    // Avança 26h (> 24h retention) e dispara limpeza ao salvar pack
    now += 24 * 60 * 60 * 1000
    await saveStationPack(scopeA, packFixture)

    const records = await listAccountAssessments('acc-a', 1)
    const pendingRec = records.find(r => r.studentId === 101)
    expect(pendingRec?.syncState).toBe('pending')
    expect(pendingRec?.finalIntent?.notes).toBe('Pendente')
  })

  it('drena fila sequencialmente, repete mesmo UUID após erro transitório, isola conflitos e respeita 401', async () => {
    await saveStationPack(scopeA, packFixture)
    for (const studentId of [101, 102, 103]) {
      await openLocalAssessment(scopeA, packFixture, studentId)
      await saveLocalAnswer(scopeA, 10, studentId, 1, 2)
      await saveLocalAnswer(scopeA, 10, studentId, 2, 3)
      await commitOfflineFinalization(scopeA, 10, studentId, `Nota ${studentId}`)
    }

    const seenSubmissionIds = new Map<number, string>()
    let failFirstStudentOnce = true

    // 1a tentativa: aluno 101 falha por rede -> para e mantém mesmo UUID
    const firstPass = await drainPendingSubmissions('acc-a', 1, async (rec) => {
      seenSubmissionIds.set(rec.studentId, rec.finalIntent!.submissionId)
      if (rec.studentId === 101 && failFirstStudentOnce) {
        failFirstStudentOnce = false
        throw new NetworkError('Sem rede')
      }
      return makeServerAssessment(rec.studentId, rec.server.student.name, rec.finalIntent!.answers, rec.finalIntent!.notes, '2026-12-29T13:00:00Z', 10, 1)
    })
    expect(firstPass.transientFailure).toBe(true)
    expect(await countAccountPending('acc-a', 1)).toBe(3)

    // 2a tentativa: 101 usa o MESMO UUID e confirma; 102 dá 409 OCCURRENCE_RECORDED; 103 NÃO trava e confirma!
    let replayedIdFor101 = ''
    const secondPass = await drainPendingSubmissions('acc-a', 1, async (rec) => {
      if (rec.studentId === 101) replayedIdFor101 = rec.finalIntent!.submissionId
      if (rec.studentId === 102) {
        throw new HttpError(409, 'Ocorrência registrada', 'OCCURRENCE_RECORDED')
      }
      return makeServerAssessment(rec.studentId, rec.server.student.name, rec.finalIntent!.answers, rec.finalIntent!.notes, '2026-12-29T13:05:00Z', 10, 1)
    })
    expect(replayedIdFor101).toBe(seenSubmissionIds.get(101))
    expect(secondPass.confirmed).toBe(2)
    expect(secondPass.conflicts).toBe(1)

    const all = await listAccountAssessments('acc-a', 1)
    const byId = new Map<number, LocalAssessmentRecord>(all.map(r => [r.studentId, r]))
    expect(byId.get(101)?.syncState).toBe('confirmed')
    expect(byId.get(102)?.syncState).toBe('conflict')
    expect(byId.get(102)?.conflict?.code).toBe('OCCURRENCE_RECORDED')
    expect(byId.get(102)?.finalIntent?.notes).toBe('Nota 102')
    expect(byId.get(103)?.syncState).toBe('confirmed')

    // Descarte explícito do conflito limpa apenas o 102
    await discardConflictRecord(scopeA, 10, 102)
    const afterDiscard = await listAccountAssessments('acc-a', 1)
    expect(afterDiscard.find(r => r.studentId === 102)).toBeUndefined()

    // 401 durante drenagem pausa imediatamente, reporta authEnded=true e preserva pendências
    await openLocalAssessment(scopeA, packFixture, 102)
    await saveLocalAnswer(scopeA, 10, 102, 1, 2)
    await saveLocalAnswer(scopeA, 10, 102, 2, 3)
    await commitOfflineFinalization(scopeA, 10, 102, 'Aguardando reauth')

    const authFail = await drainPendingSubmissions('acc-a', 1, async () => {
      throw new HttpError(401, 'Sua sessão terminou. Entre novamente.')
    })
    expect(authFail.authEnded).toBe(true)
    expect(authFail.confirmed).toBe(0)
    expect(authFail.conflicts).toBe(0)
    expect(await countAccountPending('acc-a', 1)).toBe(1)
  })

  it('preserva respostas de rascunho criado offline ao reabrir online e mantém activeStudent ao atualizar pacote', async () => {
    let now = new Date('2026-12-29T12:00:00Z').getTime()
    vi.spyOn(Date, 'now').mockImplementation(() => now)

    await saveStationPack(scopeA, packFixture)
    // Abre OWN_DRAFT offline -> retorna lease ativo para sincronização ao reconectar
    const openedOwn = await openLocalAssessment(scopeA, packFixture, 102)
    expect(openedOwn.record.serverExists).toBe(true)
    expect(openedOwn.lease.until).toBe(now + OFFLINE_WINDOW_MS)

    // Abre aluno novo offline (serverExists: false), responde 1 critério e digita observação
    await openLocalAssessment(scopeA, packFixture, 101)
    await saveLocalAnswer(scopeA, 10, 101, 1, 2)
    await saveLocalNotes(scopeA, 10, 101, 'Observação pré-reconexão')

    // pendingDraft NÃO pode descartar trabalho local não sincronizado
    const freshServer = makeServerAssessment(101, 'Ana', {}, null, null, null, 0)
    const pendingCheck = await pendingDraft(scopeA, freshServer)
    expect(pendingCheck).toBeDefined()

    // Reabrir online (prepareDraft) promove respostas locais para queue sem sobrescrever!
    const promoted = await prepareDraft(scopeA, freshServer)
    expect(promoted.data.queue).toHaveLength(1)
    expect(promoted.data.queue[0]).toMatchObject({ baseRevision: 0, position: 1, optionId: 2 })
    const records = await listAccountAssessments('acc-a', 1)
    const rec101 = records.find(r => r.studentId === 101)
    expect(rec101?.serverExists).toBe(true)
    expect(rec101?.notesDraft).toBe('Observação pré-reconexão')
    expect(rec101?.notesDirty).toBe(true)

    // Expiração da janela de 2h em rascunho local + renovação via saveStationPack preserva activeStudent e destrava
    await openLocalAssessment(scopeA, packFixture, 103)
    await saveLocalAnswer(scopeA, 10, 103, 1, 1)
    now += OFFLINE_WINDOW_MS + 1000
    await expect(saveLocalAnswer(scopeA, 10, 103, 2, 2)).rejects.toThrow(/expirou/i)

    const renewed = await saveStationPack(scopeA, packFixture)
    expect(renewed.lease.activeStudent).toBe(103)
    expect(renewed.lease.until).toBe(now + OFFLINE_WINDOW_MS)
    const afterRenew = await saveLocalAnswer(scopeA, 10, 103, 2, 2)
    expect(displayRecord(afterRenew).answers).toEqual({ 1: 1, 2: 2 })
  })

  it('isola contas em tablet compartilhado e permite descartar rascunho em edição antes de trocar aluno', async () => {
    await saveStationPack(scopeA, packFixture)
    await openLocalAssessment(scopeA, packFixture, 101)
    await saveLocalAnswer(scopeA, 10, 101, 1, 2)
    await saveLocalAnswer(scopeA, 10, 101, 2, 3)
    await commitOfflineFinalization(scopeA, 10, 101, 'Conta A')

    // Conta A abre aluno 103 em edição e depois descarta o rascunho
    await openLocalAssessment(scopeA, packFixture, 103)
    await saveLocalAnswer(scopeA, 10, 103, 1, 1)
    await discardEditingDraft(scopeA, 10, 103)

    // Logout limpa leases mas mantém ficha pendente da conta A cifrada
    await clearAllLeases()

    // Conta B não enxerga nada da Conta A
    expect(await countAccountPending('acc-b', 1)).toBe(0)
    expect(await listAccountAssessments('acc-b', 1)).toEqual([])
    expect(await loadStationPack(scopeB, 10)).toBeUndefined()

    // Conta A volta e encontra sua ficha pendente intacta
    expect(await countAccountPending('acc-a', 1)).toBe(1)
    const recovered = await listAccountAssessments('acc-a', 1)
    expect(recovered.map(r => r.studentId)).toEqual([101])
    expect(recovered[0].syncState).toBe('pending')
  })
})
