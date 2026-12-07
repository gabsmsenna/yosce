import type { Assessment } from './api'

export const offlineEnabled = import.meta.env.PROD && import.meta.env.MODE === 'authenticated'
const duration = 30 * 60 * 1000
const retention = 24 * 60 * 60 * 1000
const leaseKey = 'lease'
const encryptionKey = 'encryption-key'

export type DraftScope = { account: string; tenant: number; institution: string }
export type DraftOperation = { id: string; baseRevision: number; position: number; optionId: number }
type DraftData = { server: Assessment; queue: DraftOperation[] }
type EncryptedDraft = { iv: Uint8Array<ArrayBuffer>; ciphertext: ArrayBuffer; savedAt: number }
export type DraftLease = DraftScope & { station: number; student: number; until: number }
export type PreparedDraft = { lease: DraftLease; data: DraftData }

let database: Promise<IDBDatabase> | undefined
let workerRegistration: Promise<ServiceWorkerRegistration> | undefined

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
      const request = indexedDB.open('easy-osce-offline', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('drafts')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Armazenamento local bloqueado.'))
    })
    database.catch(() => { database = undefined })
  }
  return database
}

async function store<T>(operation: (values: IDBObjectStore) => IDBRequest<T>, mode: IDBTransactionMode = 'readonly') {
  const db = await openDatabase()
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction('drafts', mode)
    const request = operation(transaction.objectStore('drafts'))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = () => reject(transaction.error ?? request.error)
    transaction.onerror = () => reject(transaction.error ?? request.error)
  })
}

const get = <T>(key: string) => store<T | undefined>(values => values.get(key))
const put = (key: string, value: unknown) => store(values => values.put(value, key), 'readwrite')
const remove = (key: string) => store(values => values.delete(key), 'readwrite')

function lock<T>(key: string, work: () => Promise<T>) {
  return navigator.locks.request('easy-osce:' + key, work)
}

function keyFor(scope: DraftLease) {
  return [scope.account, scope.tenant, scope.station, scope.student].join(':')
}

async function key() {
  return lock(encryptionKey, async () => {
    const current = await get<CryptoKey>(encryptionKey)
    if (current) return current
    const created = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    await put(encryptionKey, created)
    return created
  })
}

function associatedData(id: string) {
  return new TextEncoder().encode(id)
}

async function read(id: string): Promise<DraftData | undefined> {
  const value = await get<EncryptedDraft>(id)
  if (!value) return undefined
  if (Date.now() - value.savedAt > retention) {
    await remove(id)
    return undefined
  }
  const plain = await crypto.subtle.decrypt({
    name: 'AES-GCM', iv: value.iv, additionalData: associatedData(id),
  }, await key(), value.ciphertext)
  return JSON.parse(new TextDecoder().decode(plain)) as DraftData
}

async function write(id: string, data: DraftData) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: associatedData(id) },
    await key(), new TextEncoder().encode(JSON.stringify(data)))
  await put(id, { iv, ciphertext, savedAt: Date.now() } satisfies EncryptedDraft)
}

async function stashLease(scope: DraftLease) {
  await lock(leaseKey, async () => {
    await put(leaseKey, scope)
    const db = await openDatabase()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('drafts', 'readwrite')
      const cursor = tx.objectStore('drafts').openCursor()
      cursor.onsuccess = () => {
        const item = cursor.result
        if (!item) return
        const value = item.value as Partial<EncryptedDraft>
        if (value.savedAt !== undefined && Date.now() - value.savedAt > retention) item.delete()
        item.continue()
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
  })
}

export async function clearLease() {
  if (offlineEnabled) await lock(leaseKey, () => remove(leaseKey))
}

export async function restoreDraft(params: URLSearchParams): Promise<PreparedDraft | undefined> {
  if (!offlineEnabled) return undefined
  const lease = await get<DraftLease>(leaseKey)
  if (!lease || lease.until <= Date.now() || lease.tenant !== Number(params.get('instituicao')) ||
    lease.station !== Number(params.get('estacao')) || lease.student !== Number(params.get('estudante'))) return undefined
  const id = keyFor(lease)
  const data = await lock(id, () => read(id))
  return data ? { lease, data } : undefined
}

export async function prepareDraft(scope: DraftScope, server: Assessment, discard = false): Promise<PreparedDraft> {
  const lease = { ...scope, station: server.station.id, student: server.student.id, until: Date.now() + duration }
  const id = keyFor(lease)
  const data = await lock(id, async () => {
    const cached = discard ? undefined : await read(id)
    if (cached?.queue.length) return cached
    const next = { server, queue: [] }
    await write(id, next)
    return next
  })
  await stashLease(lease)
  return { lease, data }
}

export async function pendingDraft(scope: DraftScope, server: Assessment): Promise<PreparedDraft | undefined> {
  const lease = { ...scope, station: server.station.id, student: server.student.id, until: Date.now() + duration }
  const id = keyFor(lease)
  const data = await lock(id, async () => {
    const current = await read(id)
    if (current && !current.queue.length) await remove(id)
    return current
  })
  if (!data?.queue.length) await forgetLease(lease)
  return data?.queue.length ? { lease, data } : undefined
}

export function displayDraft(data: DraftData): Assessment {
  const answers = { ...data.server.answers }
  data.queue.forEach(operation => { answers[operation.position] = operation.optionId })
  return { ...data.server, answers }
}

export async function enqueue(lease: DraftLease, position: number, optionId: number) {
  const id = keyFor(lease)
  return lock(id, async () => {
    if (Date.now() >= lease.until) throw new Error('O acesso offline expirou. Reconecte para continuar.')
    const data = await read(id)
    if (!data) throw new Error('Rascunho local indisponível. Reconecte para recuperar a avaliação.')
    const next = { ...data, queue: [...data.queue, {
      id: crypto.randomUUID(), baseRevision: data.server.revision + data.queue.length, position, optionId,
    }] }
    await write(id, next)
    return next
  })
}

export async function syncDraft(lease: DraftLease,
  send: (operation: DraftOperation) => Promise<{ revision: number }>,
  updated: (data: DraftData) => void) {
  const id = keyFor(lease)
  return lock('sync:' + id, async () => {
    for (;;) {
      const draft = await lock(id, () => read(id))
      if (!draft) return
      const operation = draft.queue[0]
      if (!operation) {
        updated(draft)
        return
      }
      const ack = await send(operation)
      if (ack.revision !== operation.baseRevision + 1) throw new Error('O servidor retornou uma revisão inesperada.')
      await lock(id, async () => {
        const current = await read(id)
        if (!current || current.queue[0]?.id !== operation.id) return
        const server = { ...current.server, revision: ack.revision,
          answers: { ...current.server.answers, [operation.position]: operation.optionId } }
        const next = { server, queue: current.queue.slice(1) }
        await write(id, next)
        updated(next)
      })
    }
  })
}

export class LocalDraftChanged extends Error {}

export async function finalizeDraft(lease: DraftLease, revision: number, submit: () => Promise<Assessment>) {
  const id = keyFor(lease)
  const final = await lock('sync:' + id, () => lock(id, async () => {
    const draft = await read(id)
    if (!draft || draft.queue.length || draft.server.revision !== revision) {
      throw new LocalDraftChanged('As respostas mudaram em outra aba. Confira o rascunho antes de finalizar.')
    }
    const view = await submit()
    await remove(id).catch(() => {})
    return view
  }))
  await forgetLease(lease).catch(() => {})
  return final
}

export async function forgetDraft(lease: DraftLease) {
  const id = keyFor(lease)
  await lock(id, () => remove(id))
  await forgetLease(lease)
}

async function forgetLease(lease: DraftLease) {
  const id = keyFor(lease)
  await lock(leaseKey, async () => {
    const current = await get<DraftLease>(leaseKey)
    if (current && keyFor(current) === id) await remove(leaseKey)
  })
}
