type Access = { accessToken: string; expiresAt: string; accountId: string }

export class NetworkError extends Error {}

export function unavailable(failure: unknown) {
  return failure instanceof NetworkError || (failure instanceof HttpError && [502, 503, 504].includes(failure.status))
}

export function activeAccount() { return access?.accountId }
export function lastAccount() { return preference(accountMarker) }
export function currentAccountEmail() { return preference(accountEmailMarker) }
export function endedEvent(event: StorageEvent) {
  return (event.key === localSignOut && Boolean(event.newValue)) ||
    (event.key === accountMarker && event.newValue !== access?.accountId)
}


export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message) }
}
let access: Access | undefined
let refreshPending: Promise<void> | undefined
const localSignOut = 'easy-osce-signed-out'
const accountMarker = 'easy-osce-account'
const accountEmailMarker = 'easy-osce-account-email'
let signedOut = false

function preference(name: string) {
  try { return localStorage.getItem(name) } catch { return null }
}

function setPreference(name: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(name)
    else localStorage.setItem(name, value)
  } catch {
    // A restricted browser can still use online authentication.
  }
}

export async function apiFetch(path: string, method = 'GET', headers: Record<string, string> = {}, payload?: object) {
  let response: Response
  try {
    response = await fetch('/api/v1' + path, {
      method,
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { ...headers, ...(payload && { 'Content-Type': 'application/json' }) },
      body: payload && JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    })
  } catch {
    throw new NetworkError('Sem confirmação do servidor. Verifique a conexão e tente novamente.')
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => null)
    const code = typeof problem?.code === 'string' ? problem.code : undefined
    throw new HttpError(response.status, (response.status < 500 && problem?.detail) ||
      (response.status === 401 ? 'Sua sessão terminou. Entre novamente.' :
        'Sem confirmação do servidor. Verifique a conexão e tente novamente.'), code)
  }
  return response
}

function authRequest(action: string, payload?: object) {
  return apiFetch('/auth/' + action, 'POST', { 'X-OSCE-Intent': 'session' }, payload)
}

function coordinated<T>(work: () => Promise<T>) {
  if (!navigator.locks) {
    throw new Error('Abra a demonstração por HTTPS em um navegador com suporte a Web Locks.')
  }
  return navigator.locks.request('easy-osce-session', work)
}

export function login(email: string, password: string, keepSignedIn: boolean) {
  return coordinated(async () => {
    access = await (await authRequest('login', { email, password, keepSignedIn })).json() as Access
    setPreference(accountMarker, access.accountId)
    setPreference(accountEmailMarker, email.trim().toLocaleLowerCase('pt-BR'))
    signedOut = false
    setPreference(localSignOut, null)
  })
}

export function refresh() {
  if (!refreshPending) {
    refreshPending = coordinated(async () => {
      if ((signedOut || preference(localSignOut))) {
        throw new HttpError(401, 'Entre novamente para continuar.')
      }
      const previous = access
      const next = await (await authRequest('refresh')).json() as Access
      if (signedOut || preference(localSignOut)) throw new HttpError(401, 'Entre novamente para continuar.')
      if (previous && previous.accountId !== next.accountId) {
        access = undefined
        throw new HttpError(401, 'A conta mudou em outra aba. Recarregue antes de continuar.')
      }
      access = next
      setPreference(accountMarker, next.accountId)
    }).finally(() => { refreshPending = undefined })
  }
  return refreshPending
}

export function logout() {
  signedOut = true
  setPreference(localSignOut, '1')
  setPreference(accountMarker, null)
  setPreference(accountEmailMarker, null)
  access = undefined
  return coordinated(async () => {
    try {
      await authRequest('logout')
    } catch (failure) {
      if (!unavailable(failure)) throw failure
    }
  })
}

async function signedResponse(path: string, method = 'GET', payload?: object, expectedAccount?: string): Promise<Response> {
  if ((signedOut || preference(localSignOut))) {
    throw new HttpError(401, 'Entre novamente para continuar.')
  }
  if (!access || Date.parse(access.expiresAt) <= Date.now() + 15000) await refresh()
  if (expectedAccount && access?.accountId !== expectedAccount) {
    throw new HttpError(401, 'Entre com a conta que iniciou esta avaliação.')
  }
  return apiFetch(path, method, { Authorization: 'Bearer ' + access?.accessToken }, payload)
}

export async function signedRequest<T>(path: string, method = 'GET', payload?: object, expectedAccount?: string): Promise<T> {
  const response = await signedResponse(path, method, payload, expectedAccount)
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export async function signedText(path: string): Promise<string> {
  const response = await signedResponse(path, 'GET')
  return response.text()
}

export async function signedBlob(path: string): Promise<Blob> {
  const response = await signedResponse(path, 'GET')
  return response.blob()
}
