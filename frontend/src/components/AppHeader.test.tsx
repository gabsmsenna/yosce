import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ClipboardList, Users } from 'lucide-react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AppHeader, type AppRole } from './AppHeader'
import { AppShell } from './AppShell'

function viewport(width: number) {
  vi.stubGlobal('innerWidth', width)
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: width <= Number(/max-width: (\d+)px/.exec(query)?.[1] ?? 0),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
}

function renderShell(role?: AppRole) {
  const callbacks = { onSelect: vi.fn(), onRole: vi.fn(), onOpen: vi.fn(), onLogout: vi.fn() }
  const view = render(
    <AppShell>
      <AppHeader
        institution="Uniosce"
        accountEmail="coordenador@example.test"
        menu={{
          label: 'Preparação da prova',
          items: [{ id: 'exams', label: 'Provas', icon: ClipboardList }, { id: 'cohorts', label: 'Turmas', icon: Users }],
          active: 'exams',
          onSelect: callbacks.onSelect,
        }}
        role={role}
        onRole={role && callbacks.onRole}
        settings={{ active: false, onOpen: callbacks.onOpen }}
        onLogout={callbacks.onLogout}
      />
      <main>Conteúdo</main>
    </AppShell>,
  )
  return { ...callbacks, ...view, user: userEvent.setup() }
}

const sidebar = () => document.querySelector('[data-slot=sidebar][data-state]')

beforeEach(() => {
  document.cookie = 'sidebar_state=; path=/; max-age=0'
  viewport(1440)
})
afterEach(() => vi.unstubAllGlobals())

it('navega pelo menu lateral e destaca a seção atual', async () => {
  const { user, onSelect } = renderShell()
  const navigation = within(screen.getByRole('navigation', { name: 'Preparação da prova' }))
  expect(navigation.getByRole('button', { name: 'Provas' })).toHaveAttribute('aria-current', 'page')
  await user.click(navigation.getByRole('button', { name: 'Turmas' }))
  expect(onSelect).toHaveBeenCalledWith('cohorts')
})

it('recolhe para ícones, mantém os nomes acessíveis e lembra a escolha', async () => {
  const { user, unmount } = renderShell()
  expect(sidebar()).toHaveAttribute('data-state', 'expanded')
  await user.click(screen.getByRole('button', { name: 'Recolher menu' }))
  expect(sidebar()).toHaveAttribute('data-state', 'collapsed')
  expect(screen.getByRole('button', { name: 'Turmas' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Expandir menu' })).toBeInTheDocument()

  unmount()
  renderShell()
  expect(sidebar()).toHaveAttribute('data-state', 'collapsed')
  await user.keyboard('{Control>}b{/Control}')
  expect(sidebar()).toHaveAttribute('data-state', 'expanded')
})

it('troca de perfil pelo controle completo e pelo botão do modo recolhido', async () => {
  const { user, onRole } = renderShell('coordinator')
  const group = within(screen.getByRole('group', { name: 'Usar o yosce como' }))
  expect(group.getByRole('button', { name: 'Coordenador' })).toHaveAttribute('aria-pressed', 'true')
  await user.click(group.getByRole('button', { name: 'Avaliador' }))
  await user.click(screen.getByRole('button', { name: 'Usar como avaliador' }))
  expect(onRole.mock.calls).toEqual([['examiner'], ['examiner']])
})

it('abre o menu em gaveta em telas menores e fecha ao escolher uma seção', async () => {
  viewport(820)
  const { user, onSelect } = renderShell()
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Abrir menu' }))
  const drawer = within(screen.getByRole('dialog', { name: 'Menu' }))
  expect(drawer.getByRole('button', { name: 'Fechar menu' })).toBeVisible()
  expect(drawer.queryByRole('button', { name: 'Recolher menu' })).not.toBeInTheDocument()
  await user.click(drawer.getByRole('button', { name: 'Turmas' }))
  expect(onSelect).toHaveBeenCalledWith('cohorts')
  expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
})

it('devolve o foco ao botão do menu ao fechar a gaveta com Escape', async () => {
  viewport(820)
  const { user } = renderShell()
  const trigger = screen.getByRole('button', { name: 'Abrir menu' })
  await user.click(trigger)
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
  await waitFor(() => expect(trigger).toHaveFocus())
})

it.each([1440, 820])('ignora Ctrl+B quando não há menu na tela (%i px)', async width => {
  viewport(width)
  const user = userEvent.setup()
  const { rerender } = render(<AppShell><main>Avaliação</main></AppShell>)
  await user.keyboard('{Control>}b{/Control}')
  expect(document.cookie).not.toContain('sidebar_state')

  rerender(
    <AppShell>
      <AppHeader menu={{ label: 'Área do avaliador', items: [], onSelect: vi.fn() }} />
    </AppShell>,
  )
  expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
})

it('reúne configurações e saída em Minha conta e confirma antes de sair', async () => {
  const { user, onOpen, onLogout } = renderShell()
  const account = screen.getAllByRole('button', { name: /Minha conta/ })[0]
  await user.click(account)
  await user.click(screen.getByRole('button', { name: 'Configurações' }))
  expect(onOpen).toHaveBeenCalledOnce()
  await user.click(account)
  await user.click(screen.getByRole('button', { name: 'Sair' }))
  expect(onLogout).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Sair agora' }))
  expect(onLogout).toHaveBeenCalledOnce()
})
