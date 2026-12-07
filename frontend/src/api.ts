export type Station = {
  id: number
  title: string
  examTitle: string
  status: 'OPEN' | 'PREPARATION' | 'CLOSED'
  version: number
}

export type Student = { id: number; registration: string; name: string }

export type Assessment = {
  station: Station
  student: Student
  criteria: { position: number; label: string; options: { id: number; label: string; points: number }[] }[]
  answers: Record<number, number>
  finalizedAt: string | null
  score: number | null
}

export async function request<T>(path: string, method = 'GET', payload?: object): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api/v1/stations' + path, {
      method,
      cache: 'no-store',
      headers: { 'X-OSCE-Demo': '1', ...(payload && { 'Content-Type': 'application/json' }) },
      body: payload && JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    })
  } catch {
    throw new Error('Sem confirmação do servidor. Verifique a conexão e tente novamente.')
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => null)
    throw new Error((response.status < 500 && problem?.detail) ||
      'Sem confirmação do servidor. Verifique a conexão e tente novamente.')
  }
  return response.json() as Promise<T>
}

export function assessmentPath(station: number, student: number) {
  return '/' + station + '/assessments/' + student
}
