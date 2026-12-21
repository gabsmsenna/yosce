import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ConnectionStatus, resolveConnectionState } from './ConnectionStatus'

describe('ConnectionStatus', () => {
  it('resolve corretamente os quatro estados reais de conectividade e servidor', () => {
    expect(resolveConnectionState({ online: true })).toBe('online')
    expect(resolveConnectionState({ online: true, syncing: true })).toBe('syncing')
    expect(resolveConnectionState({ online: true, serverUnavailable: true })).toBe('server-unavailable')
    expect(resolveConnectionState({ online: false, offlineDraft: true })).toBe('offline-local')
    expect(resolveConnectionState({ online: false, offlineDraft: false })).toBe('offline')
    expect(resolveConnectionState({ online: false, syncing: true, serverUnavailable: true, offlineDraft: true })).toBe('offline-local')
  })

  it('nunca exibe estado Online quando o servidor está indisponível e oferece ação de nova tentativa', async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    render(<ConnectionStatus state="server-unavailable" onRetry={onRetry} />)

    expect(screen.getByText('Servidor indisponível')).toBeVisible()
    expect(screen.queryByText('Online')).not.toBeInTheDocument()

    const retry = screen.getByRole('button', { name: /Tentar novamente/i })
    await user.click(retry)
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('exibe rótulos corretos para Online, Sincronizando e Offline local', () => {
    const { rerender } = render(<ConnectionStatus state="online" />)
    expect(screen.getByText('Online')).toBeVisible()

    rerender(<ConnectionStatus state="syncing" />)
    expect(screen.getByText('Sincronizando…')).toBeVisible()

    rerender(<ConnectionStatus state="offline-local" />)
    expect(screen.getByText('Offline · salvando neste aparelho')).toBeVisible()

    rerender(<ConnectionStatus state="offline" />)
    expect(screen.getByText('Sem conexão')).toBeVisible()
  })

  it('respeita a flag announce para não duplicar regiões role=status', () => {
    const { rerender } = render(<ConnectionStatus state="online" announce />)
    expect(screen.getByRole('status')).toHaveTextContent('Online')

    rerender(<ConnectionStatus state="online" announce={false} />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
