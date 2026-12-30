import type { Assessment, OfflinePack } from './api'
import { HttpError } from './session'

export const offlineEnabled = import.meta.env.PROD && import.meta.env.MODE === 'authenticated'
export const OFFLINE_WINDOW_MS = 2 * 60 * 60 * 1000
const retention = 24 * 60 * 60 * 1000
const DB_NAME = 'easy-osce-offline'
const DB_VERSION = 2
const LEGACY_STORE = 'drafts'
const META_STORE = 'meta'
const PACKS_STORE = 'packs'
const ASSESSMENTS_STORE = 'assessments'
const legacyLeaseKey = 'lease'
const activeStationKey = 'active-station'
const encryptionKey = 'encryption-key'

export type DraftScope = { account: string; tenant: number; institution: string }
export type DraftOperation = { id: string; baseRevision: number; position: number; optionId: number }
type DraftData = { server: Assessment; queue: DraftOperation[] }
type EncryptedRecord = { iv: Uint8Array<ArrayBuffer>; ciphertext: ArrayBuffer; savedAt: number; protect?: boolean }
export type DraftLease = DraftScope & { station: number; student: number; until: number }
export type StationLease = DraftScope & { station: number; until: number; activeStudent?: number }
export type PreparedDraft = { lease: DraftLease; data: DraftData }

export type LocalSyncState = 'editing' | 'pending' | 'confirmed' | 'conflict'

export type FinalizationIntent = {
  submissionId: string
  checklistId: number
  checklistVersion: number
  baseRevision: number
  pendingOperationIds: string[]
  answers: Record<number, number>
  notes: string | null
  clientFinalizedAt: string
}

export type LocalConflict = {
  code?: string
  message: string
  at: string
}

export type LocalAssessmentRecord = {
  scope: DraftScope
  stationId: number
  studentId: number
  server: Assessment
  serverExists: boolean
  queue: DraftOperation[]
  notesDraft: string
  notesDirty: boolean
  syncState: LocalSyncState
  finalIntent?: FinalizationIntent
  conflict?: LocalConflict
  updatedAt: number
}

export type StationPackRecord = {
  scope: DraftScope
  pack: OfflinePack
  savedAt: number
}

export type RestoredOfflineSession = {
  lease: StationLease
  expired: boolean
  pack?: StationPackRecord
  records: LocalAssessmentRecord[]
  activeRecord?: LocalAssessmentRecord
}

export type DrainSummary = {
  confirmed: number
  conflicts: number
  transientFailure: boolean
  authEnded: boolean
  lastError?: string
}

let database: Promise<IDBDatabase> | undefined
let workerRegistration: Promise<ServiceWorkerRegistration> | undefined

export async function resetOfflineDatabaseForTests() {
  if (database) {
    try {
      const db = await database
      db.close()
    } catch {
      // ignore close errors during test teardown
    }
    database = undefined
  }
}

export async function prepareShell() {
  if (!('serviceWorker' in navigator)) throw new Error('O navegador não aceita o modo offline.')
  if (navigator.serviceWorker.controller) return
  workerRegistration ??= navigator.serviceWorker.register('/service-worker.js').catch(failure => {
    workerRegistration = undefined
    throw failure
  })
  await workerRegistration
  if (!navigator.serviceWorker.controller) {
    await new Promise<void>((resolve, reject) => {
      const switched = () => {
        window.clearTimeout(timeout)
        resolve()
      }
      const timeout = window.setTimeout(() => {
        navigator.serviceWorker.removeEventListener('controllerchange', switched)
        reject(new Error('A interface offline não ficou pronta.'))
      }, 4000)
      navigator.serviceWorker.addEventListener('controllerchange', switched, { once: true })
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.removeEventListener('controllerchange', switched)
        switched()
      }
    })
  }
}

function openDatabase() {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = event => {
        const db = request.result
        const tx = request.transaction!
        if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE)
        if (!db.objectStoreNames.contains(PACKS_STORE)) db.createObjectStore(PACKS_STORE)
        if (!db.objectStoreNames.contains(ASSESSMENTS_STORE)) db.createObjectStore(ASSESSMENTS_STORE)
        if (event.oldVersion < 2 && db.objectStoreNames.contains(LEGACY_STORE)) {
          const legacy = tx.objectStore(LEGACY_STORE)
          const meta = tx.objectStore(META_STORE)
          const assessments = tx.objectStore(ASSESSMENTS_STORE)
          const cursorReq = legacy.openCursor()
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result
            if (!cursor) {
              db.deleteObjectStore(LEGACY_STORE)
              return
            }
            const itemKey = String(cursor.key)
            const value = cursor.value
            if (itemKey === encryptionKey) {
              meta.put(value, encryptionKey)
            } else if (itemKey === legacyLeaseKey && value && typeof value === 'object') {
              const oldLease = value as DraftLease
              const stationLease: StationLease = {
                account: oldLease.account,
                tenant: oldLease.tenant,
                institution: oldLease.institution,
                station: oldLease.station,
                until: oldLease.until,
                activeStudent: oldLease.student,
              }
              meta.put(stationLease, activeStationKey)
              meta.put(stationLease, stationLeaseKey(oldLease, oldLease.station))
            } else if (value && typeof value === 'object' && 'ciphertext' in value) {
              const enc = value as EncryptedRecord
              assessments.put({ ...enc, protect: true } satisfies EncryptedRecord, itemKey)
            }
            cursor.continue()
          }
        }
      }
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => {
          db.close()
          database = undefined
        }
        resolve(db)
      }
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Feche outras abas do yOSCE para concluir a atualização do armazenamento offline.'))
    })
    database.catch(() => { database = undefined })
  }
  return database
}

async function storeOp<T>(storeName: string, operation: (values: IDBObjectStore) => IDBRequest<T>, mode: IDBTransactionMode = 'readonly') {
  const db = await openDatabase()
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(storeName, mode)
    const request = operation(transaction.objectStore(storeName))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = () => reject(transaction.error ?? request.error)
    transaction.onerror = () => reject(transaction.error ?? request.error)
  })
}

const getRaw = <T>(storeName: string, key: string) => storeOp<T | undefined>(storeName, values => values.get(key))
const putRaw = (storeName: string, key: string, value: unknown) => storeOp(storeName, values => values.put(value, key), 'readwrite')
const removeRaw = (storeName: string, key: string) => storeOp(storeName, values => values.delete(key), 'readwrite')

function lock<T>(key: string, work: () => Promise<T>) {
  return navigator.locks.request('easy-osce:' + key, work)
}

function assessmentKey(scope: Pick<DraftScope, 'account' | 'tenant'>, station: number, student: number) {
  return [scope.account, scope.tenant, station, student].join(':')
}

function packKey(scope: Pick<DraftScope, 'account' | 'tenant'>, station: number) {
  return [scope.account, scope.tenant, station].join(':')
}

function stationLeaseKey(scope: Pick<DraftScope, 'account' | 'tenant'>, station: number) {
  return 'lease:' + packKey(scope, station)
}

async function key() {
  return lock(encryptionKey, async () => {
    const current = await getRaw<CryptoKey>(META_STORE, encryptionKey)
    if (current) return current
    const created = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    await putRaw(META_STORE, encryptionKey, created)
    return created
  })
}

function associatedData(id: string) {
  return new TextEncoder().encode(id)
}

async function encryptValue(id: string, payload: unknown, protect: boolean): Promise<EncryptedRecord> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: associatedData(id) },
    await key(),
    new TextEncoder().encode(JSON.stringify(payload)),
  )
  return { iv, ciphertext, savedAt: Date.now(), protect }
}

async function decryptValue<T>(id: string, record: EncryptedRecord): Promise<T> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: record.iv, additionalData: associatedData(id) },
    await key(),
    record.ciphertext,
  )
  return JSON.parse(new TextDecoder().decode(plain)) as T
}

function hasUnsyncedLocalWork(record: LocalAssessmentRecord) {
  if (record.syncState === 'pending' || record.syncState === 'conflict') return true
  if (record.syncState === 'editing') {
    return record.queue.length > 0 || record.notesDirty || (!record.serverExists && Object.keys(record.server.answers).length > 0)
  }
  return false
}

function shouldProtect(record: LocalAssessmentRecord) {
  return hasUnsyncedLocalWork(record) || (record.syncState === 'editing' && Object.keys(record.server.answers).length > 0)
}

function normalizeRecord(id: string, raw: LocalAssessmentRecord | DraftData, savedAt: number): LocalAssessmentRecord {
  if ('syncState' in raw) return raw
  const [account, tenantStr, stationStr, studentStr] = id.split(':')
  return {
    scope: { account, tenant: Number(tenantStr), institution: '' },
    stationId: Number(stationStr),
    studentId: Number(studentStr),
    server: raw.server,
    serverExists: true,
    queue: raw.queue ?? [],
    notesDraft: raw.server.notes ?? '',
    notesDirty: false,
    syncState: 'editing',
    updatedAt: savedAt,
  }
}

async function readRecord(id: string): Promise<LocalAssessmentRecord | undefined> {
  const value = await getRaw<EncryptedRecord>(ASSESSMENTS_STORE, id)
  if (!value) return undefined
  if (!value.protect && Date.now() - value.savedAt > retention) {
    await removeRaw(ASSESSMENTS_STORE, id)
    return undefined
  }
  const parsed = await decryptValue<LocalAssessmentRecord | DraftData>(id, value)
  return normalizeRecord(id, parsed, value.savedAt)
}

async function writeRecord(id: string, record: LocalAssessmentRecord) {
  const encrypted = await encryptValue(id, record, shouldProtect(record))
  await putRaw(ASSESSMENTS_STORE, id, encrypted)
}

async function sweepExpiredUnprotected() {
  const db = await openDatabase()
  const now = Date.now()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([ASSESSMENTS_STORE, PACKS_STORE], 'readwrite')
    const sweep = (storeName: string) => {
      const cursor = tx.objectStore(storeName).openCursor()
      cursor.onsuccess = () => {
        const item = cursor.result
        if (!item) return
        const value = item.value as Partial<EncryptedRecord>
        if (!value.protect && value.savedAt !== undefined && now - value.savedAt > retention) {
          item.delete()
        }
        item.continue()
      }
    }
    sweep(ASSESSMENTS_STORE)
    sweep(PACKS_STORE)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    tx.onerror = () => reject(tx.error)
  })
}

async function refreshStationLease(scope: DraftScope, stationId: number, activeStudent?: number | null): Promise<StationLease> {
  return lock(activeStationKey, async () => {
    const existing = await getRaw<StationLease>(META_STORE, stationLeaseKey(scope, stationId))
    const resolvedStudent = activeStudent === undefined ? existing?.activeStudent : (activeStudent ?? undefined)
    const lease: StationLease = {
      ...scope,
      station: stationId,
      until: Date.now() + OFFLINE_WINDOW_MS,
      activeStudent: resolvedStudent,
    }
    const db = await openDatabase()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readwrite')
      const meta = tx.objectStore(META_STORE)
      meta.put(lease, activeStationKey)
      meta.put(lease, stationLeaseKey(scope, stationId))
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      tx.onerror = () => reject(tx.error)
    })
    return lease
  })
}

export async function getStationLease(scope: Pick<DraftScope, 'account' | 'tenant'>, stationId: number): Promise<StationLease | undefined> {
  return getRaw<StationLease>(META_STORE, stationLeaseKey(scope, stationId))
}

async function requireActiveWindow(scope: Pick<DraftScope, 'account' | 'tenant'>, stationId: number) {
  const lease = await getStationLease(scope, stationId)
  if (!lease || lease.until <= Date.now()) {
    throw new Error('O acesso offline expirou. Reconecte para continuar.')
  }
  return lease
}

export async function setActiveStationStudent(scope: DraftScope, stationId: number, studentId?: number) {
  await lock(activeStationKey, async () => {
    const current = await getRaw<StationLease>(META_STORE, stationLeaseKey(scope, stationId))
    if (!current) return
    const updated: StationLease = { ...current, activeStudent: studentId }
    const db = await openDatabase()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readwrite')
      const meta = tx.objectStore(META_STORE)
      meta.put(updated, activeStationKey)
      meta.put(updated, stationLeaseKey(scope, stationId))
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      tx.onerror = () => reject(tx.error)
    })
  })
}

export async function saveStationPack(scope: DraftScope, pack: OfflinePack): Promise<{ lease: StationLease; packRecord: StationPackRecord }> {
  const id = packKey(scope, pack.station.id)
  const packRecord: StationPackRecord = { scope, pack, savedAt: Date.now() }
  await lock('pack:' + id, async () => {
    const encrypted = await encryptValue(id, packRecord, false)
    await putRaw(PACKS_STORE, id, encrypted)
  })
  const lease = await refreshStationLease(scope, pack.station.id)
  await sweepExpiredUnprotected().catch(() => {})
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    void navigator.storage.persist().catch(() => {})
  }
  return { lease, packRecord }
}

export async function loadStationPack(scope: Pick<DraftScope, 'account' | 'tenant'>, stationId: number): Promise<StationPackRecord | undefined> {
  const id = packKey(scope, stationId)
  const raw = await getRaw<EncryptedRecord>(PACKS_STORE, id)
  if (!raw) return undefined
  if (!raw.protect && Date.now() - raw.savedAt > retention) {
    await removeRaw(PACKS_STORE, id)
    return undefined
  }
  return decryptValue<StationPackRecord>(id, raw)
}

export async function listAccountAssessments(account: string, tenant: number): Promise<LocalAssessmentRecord[]> {
  const prefix = `${account}:${tenant}:`
  const db = await openDatabase()
  const matched: { key: string; value: EncryptedRecord }[] = []
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(ASSESSMENTS_STORE, 'readonly')
    const cursor = tx.objectStore(ASSESSMENTS_STORE).openCursor()
    cursor.onsuccess = () => {
      const item = cursor.result
      if (!item) return
      const itemKey = String(item.key)
      if (itemKey.startsWith(prefix)) {
        matched.push({ key: itemKey, value: item.value as EncryptedRecord })
      }
      item.continue()
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    tx.onerror = () => reject(tx.error)
  })

  const results: LocalAssessmentRecord[] = []
  for (const entry of matched) {
    if (!entry.value.protect && Date.now() - entry.value.savedAt > retention) {
      await removeRaw(ASSESSMENTS_STORE, entry.key).catch(() => {})
      continue
    }
    try {
      const parsed = await decryptValue<LocalAssessmentRecord | DraftData>(entry.key, entry.value)
      results.push(normalizeRecord(entry.key, parsed, entry.value.savedAt))
    } catch {
      // Ignore unreadable foreign/corrupted entry
    }
  }
  return results.sort((a, b) => a.updatedAt - b.updatedAt)
}

export async function countAccountPending(account: string, tenant: number): Promise<number> {
  const records = await listAccountAssessments(account, tenant)
  return records.filter(isPendingOrDirty).length
}

export function isPendingOrDirty(record: LocalAssessmentRecord) {
  return record.syncState === 'pending' || record.syncState === 'conflict' ||
    (record.syncState === 'editing' && (record.queue.length > 0 || record.notesDirty || (!record.serverExists && Object.keys(record.server.answers).length > 0)))
}

export async function loadLocalAssessment(scope: Pick<DraftScope, 'account' | 'tenant'>, stationId: number, studentId: number): Promise<LocalAssessmentRecord | undefined> {
  const id = assessmentKey(scope, stationId, studentId)
  return lock(id, () => readRecord(id))
}

export function displayRecord(record: LocalAssessmentRecord): Assessment {
  if (record.finalIntent && (record.syncState === 'pending' || record.syncState === 'conflict')) {
    return {
      ...record.server,
      answers: { ...record.finalIntent.answers },
      notes: record.finalIntent.notes,
    }
  }
  const answers = { ...record.server.answers }
  record.queue.forEach(operation => { answers[operation.position] = operation.optionId })
  return { ...record.server, answers, notes: record.notesDraft || null }
}

export async function openLocalAssessment(scope: DraftScope, pack: OfflinePack, studentId: number): Promise<{ record: LocalAssessmentRecord; lease: StationLease }> {
  const stationId = pack.station.id
  const id = assessmentKey(scope, stationId, studentId)
  let activeLease: StationLease | undefined
  const record = await lock(id, async () => {
    const existing = await readRecord(id)
    if (existing) {
      activeLease = existing.syncState === 'editing'
        ? await requireActiveWindow(scope, stationId)
        : await getStationLease(scope, stationId)
      return existing
    }
    const entry = pack.students.find(item => item.student.id === studentId)
    if (!entry) throw new Error('Estudante não encontrado no pacote offline desta estação.')
    if (entry.availability === 'OTHER_EXAMINER') {
      throw new Error('Esta avaliação está em andamento com outro avaliador.')
    }
    if (entry.availability === 'OCCURRENCE') {
      throw new Error('Há uma ocorrência registrada pela coordenação para este estudante.')
    }
    if (entry.availability === 'FINALIZED') {
      throw new Error('Esta avaliação já foi finalizada no servidor.')
    }
    activeLease = await requireActiveWindow(scope, stationId)
    const isOwnDraft = entry.availability === 'OWN_DRAFT' && Boolean(entry.ownDraft)
    const synthesized: Assessment = {
      station: pack.station,
      student: entry.student,
      criteria: pack.criteria,
      answers: isOwnDraft ? { ...entry.ownDraft!.answers } : {},
      finalizedAt: null,
      score: null,
      revision: isOwnDraft ? entry.ownDraft!.revision : 0,
      notes: isOwnDraft ? entry.ownDraft!.notes : null,
    }
    const created: LocalAssessmentRecord = {
      scope,
      stationId,
      studentId,
      server: synthesized,
      serverExists: isOwnDraft,
      queue: [],
      notesDraft: synthesized.notes ?? '',
      notesDirty: false,
      syncState: 'editing',
      updatedAt: Date.now(),
    }
    await writeRecord(id, created)
    return created
  })
  await setActiveStationStudent(scope, stationId, studentId)
  const lease: StationLease = {
    ...(activeLease ?? { ...scope, station: stationId, until: Date.now() + OFFLINE_WINDOW_MS }),
    activeStudent: studentId,
  }
  return { record, lease }
}

export async function saveLocalAnswer(scope: DraftScope, stationId: number, studentId: number, position: number, optionId: number): Promise<LocalAssessmentRecord> {
  const id = assessmentKey(scope, stationId, studentId)
  return lock(id, async () => {
    await requireActiveWindow(scope, stationId)
    const record = await readRecord(id)
    if (!record) throw new Error('Rascunho local indisponível. Reconecte para recuperar a avaliação.')
    if (record.syncState !== 'editing') {
      throw new Error('Esta avaliação já está pendente ou finalizada neste dispositivo.')
    }
    const next: LocalAssessmentRecord = record.serverExists
      ? {
          ...record,
          queue: [...record.queue, {
            id: crypto.randomUUID(),
            baseRevision: record.server.revision + record.queue.length,
            position,
            optionId,
          }],
          updatedAt: Date.now(),
        }
      : {
          ...record,
          server: {
            ...record.server,
            answers: { ...record.server.answers, [position]: optionId },
          },
          updatedAt: Date.now(),
        }
    await writeRecord(id, next)
    return next
  })
}

export async function saveLocalNotes(scope: DraftScope, stationId: number, studentId: number, notes: string): Promise<LocalAssessmentRecord | undefined> {
  const id = assessmentKey(scope, stationId, studentId)
  return lock(id, async () => {
    const record = await readRecord(id)
    if (!record || record.syncState !== 'editing') return record
    const serverNotes = record.server.notes ?? ''
    const next: LocalAssessmentRecord = {
      ...record,
      notesDraft: notes,
      notesDirty: notes !== serverNotes,
      updatedAt: Date.now(),
    }
    await writeRecord(id, next)
    return next
  })
}

export async function discardEditingDraft(scope: Pick<DraftScope, 'account' | 'tenant'>, stationId: number, studentId: number) {
  const id = assessmentKey(scope, stationId, studentId)
  await lock('sync:' + id, () => lock(id, async () => {
    const record = await readRecord(id)
    if (!record || record.syncState !== 'editing') return
    await removeRaw(ASSESSMENTS_STORE, id)
  }))
}

export async function discardConflictRecord(scope: Pick<DraftScope, 'account' | 'tenant'>, stationId: number, studentId: number) {
  const id = assessmentKey(scope, stationId, studentId)
  await lock('sync:' + id, () => lock(id, async () => {
    const record = await readRecord(id)
    if (!record) return
    if (record.syncState === 'conflict' || record.syncState === 'editing') {
      await removeRaw(ASSESSMENTS_STORE, id)
    }
  }))
}

function validateAndMergeAnswers(record: LocalAssessmentRecord) {
  const answers: Record<number, number> = { ...record.server.answers }
  record.queue.forEach(op => { answers[op.position] = op.optionId })
  let maxTotal = 0
  for (const criterion of record.server.criteria) {
    const selected = answers[criterion.position]
    const option = criterion.options.find(candidate => candidate.id === selected)
    if (!option) throw new Error('Responda a todos os critérios antes de finalizar.')
    maxTotal += Math.max(0, ...criterion.options.map(candidate => candidate.points))
  }
  if (maxTotal <= 0) throw new Error('O checklist precisa ter uma pontuação máxima positiva.')
  return answers
}

export async function commitOfflineFinalization(
  scope: DraftScope,
  stationId: number,
  studentId: number,
  notes: string,
): Promise<LocalAssessmentRecord> {
  const id = assessmentKey(scope, stationId, studentId)
  return lock('sync:' + id, () => lock(id, async () => {
    await requireActiveWindow(scope, stationId)
    const record = await readRecord(id)
    if (!record) throw new Error('Rascunho local indisponível. Reconecte para recuperar a avaliação.')
    if (record.syncState !== 'editing') {
      throw new Error('Esta avaliação já foi finalizada neste dispositivo.')
    }
    const answers = validateAndMergeAnswers(record)
    const cleaned = notes.trim() ? notes.trim() : null
    if (cleaned && cleaned.length > 2000) {
      throw new Error('A observação deve ter no máximo 2000 caracteres.')
    }
    const checklistId = record.server.station.checklistId
    if (!checklistId || checklistId <= 0) {
      throw new Error('Pacote da estação incompleto. Reconecte para finalizar.')
    }
    const intent: FinalizationIntent = {
      submissionId: crypto.randomUUID(),
      checklistId,
      checklistVersion: record.server.station.version,
      baseRevision: record.serverExists ? record.server.revision : 0,
      pendingOperationIds: record.queue.map(op => op.id),
      answers,
      notes: cleaned,
      clientFinalizedAt: new Date().toISOString(),
    }
    const next: LocalAssessmentRecord = {
      ...record,
      notesDraft: cleaned ?? '',
      notesDirty: false,
      syncState: 'pending',
      finalIntent: intent,
      conflict: undefined,
      updatedAt: Date.now(),
    }
    await writeRecord(id, next)
    return next
  }))
}

export async function drainPendingSubmissions(
  account: string,
  tenant: number,
  submit: (record: LocalAssessmentRecord) => Promise<Assessment>,
  onUpdate?: (record: LocalAssessmentRecord) => void,
): Promise<DrainSummary> {
  const all = await listAccountAssessments(account, tenant)
  const pending = all
    .filter(record => record.syncState === 'pending' && record.finalIntent)
    .sort((a, b) => Date.parse(a.finalIntent!.clientFinalizedAt) - Date.parse(b.finalIntent!.clientFinalizedAt))

  const summary: DrainSummary = { confirmed: 0, conflicts: 0, transientFailure: false, authEnded: false }

  for (const candidate of pending) {
    const id = assessmentKey({ account, tenant }, candidate.stationId, candidate.studentId)
    let stop = false
    await lock('sync:' + id, async () => {
      const current = await lock(id, () => readRecord(id))
      if (!current || current.syncState !== 'pending' || !current.finalIntent) return
      try {
        const confirmedView = await submit(current)
        const confirmedRecord: LocalAssessmentRecord = {
          ...current,
          server: confirmedView,
          serverExists: true,
          queue: [],
          notesDraft: confirmedView.notes ?? '',
          notesDirty: false,
          syncState: 'confirmed',
          conflict: undefined,
          updatedAt: Date.now(),
        }
        await lock(id, () => writeRecord(id, confirmedRecord))
        summary.confirmed += 1
        onUpdate?.(confirmedRecord)
      } catch (failure) {
        if (failure instanceof HttpError && failure.status === 401) {
          summary.authEnded = true
          summary.lastError = failure.message
          stop = true
          return
        }
        if (failure instanceof HttpError && [404, 409, 422].includes(failure.status)) {
          const conflictedRecord: LocalAssessmentRecord = {
            ...current,
            syncState: 'conflict',
            conflict: {
              code: failure.code,
              message: failure.message,
              at: new Date().toISOString(),
            },
            updatedAt: Date.now(),
          }
          await lock(id, () => writeRecord(id, conflictedRecord))
          summary.conflicts += 1
          onUpdate?.(conflictedRecord)
          return
        }
        summary.transientFailure = true
        summary.lastError = failure instanceof Error ? failure.message : 'Sem confirmação do servidor. Verifique a conexão e tente novamente.'
        stop = true
      }
    })
    if (stop) break
  }

  return summary
}

export async function clearLease() {
  if (!offlineEnabled) return
  await lock(activeStationKey, () => removeRaw(META_STORE, activeStationKey))
}

export async function clearAllLeases() {
  await lock(activeStationKey, async () => {
    const db = await openDatabase()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readwrite')
      const cursor = tx.objectStore(META_STORE).openCursor()
      cursor.onsuccess = () => {
        const item = cursor.result
        if (!item) return
        const k = String(item.key)
        if (k === activeStationKey || k.startsWith('lease:')) item.delete()
        item.continue()
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      tx.onerror = () => reject(tx.error)
    })
  })
}

export async function restoreOfflineSession(params: URLSearchParams, expectedAccount?: string | null): Promise<RestoredOfflineSession | undefined> {
  const active = await getRaw<StationLease>(META_STORE, activeStationKey)
  const tenantParam = Number(params.get('instituicao'))
  const stationParam = Number(params.get('estacao'))
  const studentParam = Number(params.get('estudante'))

  let lease: StationLease | undefined
  if (expectedAccount && Number.isSafeInteger(tenantParam) && tenantParam > 0 && Number.isSafeInteger(stationParam) && stationParam > 0) {
    lease = await getStationLease({ account: expectedAccount, tenant: tenantParam }, stationParam)
  }
  if (!lease && active && (!expectedAccount || active.account === expectedAccount)) {
    if (!Number.isSafeInteger(tenantParam) || tenantParam <= 0 || active.tenant === tenantParam) {
      lease = active
    }
  }
  if (!lease) return undefined

  const expired = lease.until <= Date.now()
  const pack = await loadStationPack(lease, lease.station).catch(() => undefined)
  const allRecords = await listAccountAssessments(lease.account, lease.tenant)
  const stationRecords = allRecords.filter(r => r.stationId === lease.station)
  const targetStudent = Number.isSafeInteger(studentParam) && studentParam > 0 ? studentParam : lease.activeStudent
  const activeRecord = targetStudent ? stationRecords.find(r => r.studentId === targetStudent) : undefined
  return { lease, expired, pack, records: stationRecords, activeRecord }
}

// Legacy-compatible wrappers used by online/hybrid draft flows
export async function restoreDraft(params: URLSearchParams): Promise<PreparedDraft | undefined> {
  if (!offlineEnabled) return undefined
  const active = await getRaw<StationLease>(META_STORE, activeStationKey)
  if (!active || active.until <= Date.now()) return undefined
  const tenant = Number(params.get('instituicao'))
  const station = Number(params.get('estacao'))
  const student = Number(params.get('estudante'))
  if (active.tenant !== tenant || active.station !== station || !Number.isSafeInteger(student) || student <= 0) return undefined
  const id = assessmentKey(active, station, student)
  const record = await lock(id, () => readRecord(id))
  if (!record) return undefined
  return {
    lease: { ...active, student },
    data: { server: record.server, queue: record.queue },
  }
}

export async function prepareDraft(scope: DraftScope, server: Assessment, discard = false): Promise<PreparedDraft> {
  const stationId = server.station.id
  const studentId = server.student.id
  const stationLease = await refreshStationLease(scope, stationId, studentId)
  const lease: DraftLease = { ...stationLease, student: studentId }
  const id = assessmentKey(scope, stationId, studentId)
  const record = await lock(id, async () => {
    const cached = discard ? undefined : await readRecord(id)
    if (cached && hasUnsyncedLocalWork(cached)) {
      if (!cached.serverExists && cached.syncState === 'editing') {
        const localAnswers = Object.entries(cached.server.answers)
          .map(([pos, opt]) => [Number(pos), opt] as const)
          .sort((a, b) => a[0] - b[0])
        const promotedQueue: DraftOperation[] = localAnswers.map(([position, optionId], index) => ({
          id: crypto.randomUUID(),
          baseRevision: server.revision + index,
          position,
          optionId,
        }))
        const promoted: LocalAssessmentRecord = {
          ...cached,
          server,
          serverExists: true,
          queue: promotedQueue,
          notesDraft: cached.notesDraft,
          notesDirty: cached.notesDraft !== (server.notes ?? ''),
          updatedAt: Date.now(),
        }
        await writeRecord(id, promoted)
        return promoted
      }
      return cached
    }
    const next: LocalAssessmentRecord = {
      scope,
      stationId,
      studentId,
      server,
      serverExists: true,
      queue: [],
      notesDraft: cached?.notesDirty ? cached.notesDraft : (server.notes ?? ''),
      notesDirty: Boolean(cached?.notesDirty && cached.notesDraft !== (server.notes ?? '')),
      syncState: server.finalizedAt ? 'confirmed' : 'editing',
      updatedAt: Date.now(),
    }
    await writeRecord(id, next)
    return next
  })
  return { lease, data: { server: record.server, queue: record.queue } }
}

export async function pendingDraft(scope: DraftScope, server: Assessment): Promise<PreparedDraft | undefined> {
  const stationId = server.station.id
  const studentId = server.student.id
  const id = assessmentKey(scope, stationId, studentId)
  const record = await lock(id, async () => {
    const current = await readRecord(id)
    if (current && current.syncState === 'editing' && !hasUnsyncedLocalWork(current)) {
      await removeRaw(ASSESSMENTS_STORE, id)
      return undefined
    }
    return current
  })
  if (!record) return undefined
  const stationLease = (await getStationLease(scope, stationId)) ?? { ...scope, station: stationId, until: Date.now() + OFFLINE_WINDOW_MS }
  return {
    lease: { ...stationLease, student: studentId },
    data: { server: record.server, queue: record.queue },
  }
}

export function displayDraft(data: DraftData): Assessment {
  const answers = { ...data.server.answers }
  data.queue.forEach(operation => { answers[operation.position] = operation.optionId })
  return { ...data.server, answers }
}

export async function enqueue(lease: DraftLease, position: number, optionId: number): Promise<DraftData> {
  const next = await saveLocalAnswer(lease, lease.station, lease.student, position, optionId)
  return { server: next.server, queue: next.queue }
}

export async function syncDraft(
  lease: DraftLease,
  send: (operation: DraftOperation) => Promise<{ revision: number }>,
  updated: (data: DraftData) => void,
) {
  const id = assessmentKey(lease, lease.station, lease.student)
  return lock('sync:' + id, async () => {
    for (;;) {
      const record = await lock(id, () => readRecord(id))
      if (!record || record.syncState !== 'editing') return
      const operation = record.queue[0]
      if (!operation) {
        updated({ server: record.server, queue: [] })
        return
      }
      const ack = await send(operation)
      if (ack.revision !== operation.baseRevision + 1) throw new Error('O servidor retornou uma revisão inesperada.')
      await lock(id, async () => {
        const current = await readRecord(id)
        if (!current || current.syncState !== 'editing' || current.queue[0]?.id !== operation.id) return
        const server = {
          ...current.server,
          revision: ack.revision,
          answers: { ...current.server.answers, [operation.position]: operation.optionId },
        }
        const next: LocalAssessmentRecord = { ...current, server, queue: current.queue.slice(1), updatedAt: Date.now() }
        await writeRecord(id, next)
        updated({ server: next.server, queue: next.queue })
      })
    }
  })
}

export class LocalDraftChanged extends Error {}

export async function finalizeDraft(lease: DraftLease, revision: number, submit: () => Promise<Assessment>) {
  const id = assessmentKey(lease, lease.station, lease.student)
  return lock('sync:' + id, () => lock(id, async () => {
    const record = await readRecord(id)
    if (!record || record.syncState !== 'editing' || record.queue.length || record.server.revision !== revision) {
      throw new LocalDraftChanged('As respostas mudaram em outra aba. Confira o rascunho antes de finalizar.')
    }
    const view = await submit()
    await removeRaw(ASSESSMENTS_STORE, id).catch(() => {})
    return view
  }))
}

export async function forgetDraft(lease: DraftLease) {
  const id = assessmentKey(lease, lease.station, lease.student)
  await lock(id, () => removeRaw(ASSESSMENTS_STORE, id))
}
