import { useEffect, useState } from 'react'
import { pluralize } from '@/lib/format'

export function updatedText(at: number, now: number) {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000)
  if (minutes < 1) return 'Atualizado agora'
  if (minutes < 60) return `Atualizado há ${pluralize(minutes, 'minuto', 'minutos')}`
  return `Atualizado há ${pluralize(Math.floor(minutes / 60), 'hora', 'horas')}`
}

export function UpdatedAgo({ at }: { at: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [at])
  return <>{updatedText(at, now)}</>
}
