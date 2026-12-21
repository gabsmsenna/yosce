import { useState } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ConfirmDialog } from './ConfirmDialog'
import { Button } from './components/ui/button'

function DialogHarness({ dismissible = true }: { dismissible?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir diálogo
      </button>
      {open && (
        <ConfirmDialog
          title="Confirmar ação"
          dismissible={dismissible}
          onClose={() => setOpen(false)}
          actions={
            <>
              <Button autoFocus variant="outline" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button onClick={() => setOpen(false)}>Confirmar</Button>
            </>
          }
        >
          <p>Deseja prosseguir?</p>
        </ConfirmDialog>
      )}
    </div>
  )
}

describe('ConfirmDialog', () => {
  it('restaura o foco para o botão acionador ao fechar com Escape', async () => {
    const user = userEvent.setup()
    render(<DialogHarness />)

    const trigger = screen.getByRole('button', { name: 'Abrir diálogo' })
    trigger.focus()
    await user.keyboard('{Enter}')

    const dialog = screen.getByRole('dialog', { name: 'Confirmar ação' })
    expect(dialog).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus()

    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog', { name: 'Confirmar ação' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('restaura o foco para o botão acionador ao fechar pelo botão de cancelar', async () => {
    const user = userEvent.setup()
    render(<DialogHarness />)

    const trigger = screen.getByRole('button', { name: 'Abrir diálogo' })
    await user.click(trigger)

    const dialog = screen.getByRole('dialog', { name: 'Confirmar ação' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('respeita dismissible=false impedindo fechamento por Escape', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(
      <ConfirmDialog
        title="Processando"
        dismissible={false}
        onClose={onClose}
        actions={<Button disabled>Confirmar</Button>}
      >
        <p>Aguarde o envio.</p>
      </ConfirmDialog>,
    )

    expect(screen.getByRole('dialog', { name: 'Processando' })).toBeVisible()
    await user.keyboard('{Escape}')
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Processando' })).toBeVisible()
  })
})
