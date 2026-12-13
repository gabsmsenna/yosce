import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function token(accountId = 'examinador') {
  return Response.json({
    accessToken: 'token-de-teste',
    accountId,
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
  })
}

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  vi.stubGlobal('navigator', { locks: { request: (_name: string, work: () => unknown) => work() } })
})

afterEach(() => vi.unstubAllGlobals())

describe('sessão da interface', () => {
  it('compartilha a renovação entre chamadas concorrentes e envia o token nas duas', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(Response.json({ stations: [] }))
      .mockResolvedValueOnce(Response.json({ students: [] }))
    vi.stubGlobal('fetch', fetch)
    const { signedRequest } = await import('./session')

    await expect(Promise.all([signedRequest('/stations'), signedRequest('/students')]))
      .resolves.toEqual([{ stations: [] }, { students: [] }])
    expect(fetch.mock.calls.map(([path]) => path)).toEqual([
      '/api/v1/auth/refresh', '/api/v1/stations', '/api/v1/students',
    ])
    expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'same-origin', headers: { 'X-OSCE-Intent': 'session' } })
    for (const request of fetch.mock.calls.slice(1)) {
      expect(request[1]).toMatchObject({ headers: { Authorization: 'Bearer token-de-teste' } })
    }
  })

  it('protege uma avaliação de outra conta após renovar a sessão', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(token('outra-conta'))
    vi.stubGlobal('fetch', fetch)
    const { signedRequest } = await import('./session')

    await expect(signedRequest('/stations/1/assessments/2', 'PUT', {}, 'examinador'))
      .rejects.toMatchObject({ status: 401, message: 'Entre com a conta que iniciou esta avaliação.' })
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('distingue falha de transporte de uma rejeição do servidor', async () => {
    const fetch = vi.fn()
      .mockRejectedValueOnce(new TypeError('rede indisponível'))
      .mockResolvedValueOnce(Response.json({ detail: 'O rascunho mudou.' }, { status: 409 }))
    vi.stubGlobal('fetch', fetch)
    const { apiFetch, NetworkError } = await import('./session')

    await expect(apiFetch('/stations')).rejects.toBeInstanceOf(NetworkError)
    await expect(apiFetch('/stations')).rejects.toMatchObject({ status: 409, message: 'O rascunho mudou.' })
  })

  it('bloqueia chamadas autenticadas após sair mesmo se a rede estiver offline', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(token()).mockRejectedValueOnce(new TypeError('offline'))
    vi.stubGlobal('fetch', fetch)
    const { login, logout, signedRequest } = await import('./session')

    await login('teste@example.test', 'senha fictícia', false)
    await logout()
    await expect(signedRequest('/stations')).rejects.toMatchObject({ status: 401 })
    expect(localStorage.getItem('easy-osce-account')).toBeNull()
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/api/v1/auth/login', '/api/v1/auth/logout'])
  })
})
