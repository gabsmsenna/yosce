import { useState } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { ChecklistEditor, type ChecklistDraft, type ChecklistVersion } from './ChecklistEditor'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

const sampleDraft: ChecklistDraft = {
  id: 10,
  title: 'Dor Torácica Aguda',
  publishedVersionId: null,
  criteria: [
    {
      label: 'Solicita eletrocardiograma em até 10 minutos',
      options: [
        { label: 'Realizado', points: 2 },
        { label: 'Parcial', points: 1 },
        { label: 'Não Realizado', points: 0 },
      ],
    },
  ],
}

const samplePublishedDraft: ChecklistDraft = {
  id: 11,
  title: 'Acolhimento Inicial',
  publishedVersionId: 101,
  criteria: [
    {
      label: 'Higieniza as mãos antes do atendimento',
      options: [
        { label: 'Sim', points: 1 },
        { label: 'Não', points: 0 },
      ],
    },
  ],
}

const sampleVersions: ChecklistVersion[] = [
  { id: 101, title: 'Acolhimento Inicial', version: 1 },
  { id: 102, title: 'Exame Cardiovascular', version: 2 },
]

function renderEditor({
  initialDrafts = [sampleDraft, samplePublishedDraft],
  initialVersions = sampleVersions,
  saveImpl,
}: {
  initialDrafts?: ChecklistDraft[]
  initialVersions?: ChecklistVersion[]
  saveImpl?: <T>(path: string, method: 'POST' | 'PUT', body?: object) => Promise<T>
} = {}) {
  const save = vi.fn(
    saveImpl ??
      (async () => {
        throw new Error('Unexpected save call')
      }),
  )

  function Harness() {
    const [drafts, setDrafts] = useState<ChecklistDraft[]>(initialDrafts)
    const [versions, setVersions] = useState<ChecklistVersion[]>(initialVersions)

    return (
      <ChecklistEditor
        drafts={drafts}
        versions={versions}
        pending={false}
        save={save as <T>(path: string, method: 'POST' | 'PUT', body?: object) => Promise<T>}
        perform={async (work, apply) => {
          apply(await work())
        }}
        update={updated => {
          setDrafts(current => [updated, ...current.filter(item => item.id !== updated.id)])
          if (updated.publishedVersionId !== null) {
            setVersions(current =>
              current.some(v => v.id === updated.publishedVersionId)
                ? current
                : [{ id: updated.publishedVersionId!, title: updated.title, version: 1 }, ...current],
            )
          }
        }}
      />
    )
  }

  const user = userEvent.setup()
  render(<Harness />)
  return { user, save }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('ChecklistEditor', () => {
  it('exibe inicialmente a lista de checklists com estados, filtros e busca por título ou critério', async () => {
    const { user } = renderEditor()

    // Mostra lista por padrão e não abre o formulário de criação automaticamente
    expect(screen.queryByLabelText('Título do checklist')).not.toBeInTheDocument()
    expect(screen.getByText('Dor Torácica Aguda')).toBeInTheDocument()
    expect(screen.getByText('Acolhimento Inicial')).toBeInTheDocument()
    expect(screen.getByText('Exame Cardiovascular')).toBeInTheDocument()

    // Filtra apenas rascunhos
    await user.click(screen.getByRole('button', { name: /Rascunhos/i }))
    expect(screen.getByText('Dor Torácica Aguda')).toBeInTheDocument()
    expect(screen.queryByText('Acolhimento Inicial')).not.toBeInTheDocument()
    expect(screen.queryByText('Exame Cardiovascular')).not.toBeInTheDocument()

    // Filtra apenas publicados
    await user.click(screen.getByRole('button', { name: /Publicados/i }))
    expect(screen.queryByText('Dor Torácica Aguda')).not.toBeInTheDocument()
    expect(screen.getByText('Acolhimento Inicial')).toBeInTheDocument()
    expect(screen.getByText('Exame Cardiovascular')).toBeInTheDocument()

    // Volta para todos e busca por texto de critério ignorando acentos/maiúsculas
    await user.click(screen.getByRole('button', { name: /Todos/i }))
    const search = screen.getByLabelText(/Buscar checklist/i)
    await user.type(search, 'eletrocardiograma')
    expect(screen.getByText('Dor Torácica Aguda')).toBeInTheDocument()
    expect(screen.queryByText('Acolhimento Inicial')).not.toBeInTheDocument()

    // Busca sem resultados oferece botão para limpar filtros
    await user.clear(search)
    await user.type(search, 'inexistente-xyz')
    expect(screen.getByText(/Nenhum checklist encontrado para os filtros aplicados/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }))
    expect(screen.getByText('Dor Torácica Aguda')).toBeInTheDocument()
    expect(screen.getByText('Exame Cardiovascular')).toBeInTheDocument()
  })

  it('permite escolher as opções padrão (Sim ou Não / Realizado, Parcial e Não Realizado), editar, duplicar, reordenar e remover', async () => {
    const { user } = renderEditor({ initialDrafts: [], initialVersions: [] })

    await user.click(screen.getByRole('button', { name: /Novo checklist/i }))

    // Seleciona padrão Sim ou Não e cria o primeiro critério
    await user.click(screen.getByRole('radio', { name: /Sim ou Não/i }))
    await user.click(screen.getByRole('button', { name: 'Sim / Não' }))

    expect(screen.getByLabelText('Opção 1 do critério 1')).toHaveValue('Sim')
    expect(screen.getByLabelText('Pontos da opção 1 do critério 1')).toHaveValue(1)
    expect(screen.getByLabelText('Opção 2 do critério 1')).toHaveValue('Não')
    expect(screen.getByLabelText('Pontos da opção 2 do critério 1')).toHaveValue(0)

    await user.type(screen.getByLabelText('Descrição'), 'Apresenta-se ao paciente')

    // Troca o padrão para Realizado, Parcial e Não Realizado e adiciona um segundo critério
    await user.click(screen.getByRole('radio', { name: /Realizado, Parcial e Não Realizado/i }))
    await user.click(screen.getByRole('button', { name: /Adicionar critério/i }))

    expect(screen.getByLabelText('Opção 1 do critério 2')).toHaveValue('Realizado')
    expect(screen.getByLabelText('Pontos da opção 1 do critério 2')).toHaveValue(1)
    expect(screen.getByLabelText('Opção 2 do critério 2')).toHaveValue('Parcial')
    expect(screen.getByLabelText('Pontos da opção 2 do critério 2')).toHaveValue(0.5)
    expect(screen.getByLabelText('Opção 3 do critério 2')).toHaveValue('Não Realizado')
    expect(screen.getByLabelText('Pontos da opção 3 do critério 2')).toHaveValue(0)

    const descInputs = screen.getAllByLabelText('Descrição')
    await user.type(descInputs[1], 'Realiza ausculta cardíaca')

    // Reordena critério 2 para cima
    await user.click(screen.getByRole('button', { name: 'Mover critério 2 para cima' }))
    expect(screen.getAllByLabelText('Descrição')[0]).toHaveValue('Realiza ausculta cardíaca')
    expect(screen.getAllByLabelText('Descrição')[1]).toHaveValue('Apresenta-se ao paciente')

    // Remove uma opção do critério 1 usando o botão ícone de lixeira
    await user.click(screen.getByRole('button', { name: 'Remover opção 2 do critério 1' }))
    expect(screen.queryByLabelText('Opção 3 do critério 1')).not.toBeInTheDocument()

    // Duplica critério 1 e remove a cópia
    await user.click(screen.getByRole('button', { name: 'Duplicar critério 1' }))
    expect(screen.getAllByLabelText('Descrição')).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: 'Remover critério 2' }))
    expect(screen.getAllByLabelText('Descrição')).toHaveLength(2)
  })

  it('salva rascunho enviando payload limpo e dispara toast orientando sobre a publicação', async () => {
    const { user, save } = renderEditor({
      initialDrafts: [],
      initialVersions: [],
      saveImpl: async (_path, _method, body) => {
        const payload = body as { title: string; criteria: ChecklistDraft['criteria'] }
        return { id: 55, title: payload.title, criteria: payload.criteria, publishedVersionId: null } as never
      },
    })

    await user.click(screen.getByRole('button', { name: /Novo checklist/i }))
    await user.type(screen.getByLabelText('Título do checklist'), 'Anamnese Pediátrica')
    await user.click(screen.getByRole('button', { name: 'Sim / Não' }))
    await user.type(screen.getByLabelText('Descrição'), 'Verifica caderneta vacinal')

    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }))

    expect(save).toHaveBeenCalledWith('/checklists', 'POST', {
      title: 'Anamnese Pediátrica',
      criteria: [
        {
          label: 'Verifica caderneta vacinal',
          options: [
            { label: 'Sim', points: 1 },
            { label: 'Não', points: 0 },
          ],
        },
      ],
    })
    expect(toast.success).toHaveBeenCalledWith(
      'Rascunho salvo com sucesso.',
      expect.objectContaining({
        description: expect.stringContaining('Publicar checklist'),
      }),
    )
  })

  it('valida regras antes de publicar e permite salvar automaticamente + publicar com confirmação', async () => {
    const { user, save } = renderEditor({
      initialDrafts: [],
      initialVersions: [],
      saveImpl: async (path, method, body) => {
        if (path === '/checklists' && method === 'POST') {
          const payload = body as { title: string; criteria: ChecklistDraft['criteria'] }
          return { id: 77, title: payload.title, criteria: payload.criteria, publishedVersionId: null } as never
        }
        if (path === '/checklists/77/publication' && method === 'PUT') {
          return {
            id: 77,
            title: 'Sutura Simples',
            criteria: [
              {
                label: 'Mantém técnica asséptica',
                options: [
                  { label: 'Sim', points: 1 },
                  { label: 'Não', points: 0 },
                ],
              },
            ],
            publishedVersionId: 201,
          } as never
        }
        throw new Error(`Unexpected call: ${method} ${path}`)
      },
    })

    await user.click(screen.getByRole('button', { name: /Novo checklist/i }))
    await user.type(screen.getByLabelText('Título do checklist'), 'Sutura Simples')

    // 1. Sem critérios: bloqueia publicação e sinaliza erro
    await user.click(screen.getByRole('button', { name: /Publicar checklist/i }))
    expect(screen.getByRole('alert')).toHaveTextContent('Adicione pelo menos um critério antes de publicar o checklist.')
    expect(toast.error).toHaveBeenCalledWith('Adicione pelo menos um critério antes de publicar o checklist.')
    expect(save).not.toHaveBeenCalled()

    // 2. Adiciona critério com Sim / Não, remove uma opção (< 2 opções): bloqueia publicação
    await user.click(screen.getByRole('button', { name: 'Sim / Não' }))
    await user.type(screen.getByLabelText('Descrição'), 'Mantém técnica asséptica')
    await user.click(screen.getByRole('button', { name: 'Remover opção 2 do critério 1' }))

    await user.click(screen.getByRole('button', { name: /Publicar checklist/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(
      'O critério 1 precisa ter pelo menos duas opções de resposta para publicação.',
    )
    expect(save).not.toHaveBeenCalled()

    // 3. Restaura segunda opção com 0 pontos e publica diretamente (salva rascunho + publica)
    await user.click(screen.getByRole('button', { name: /Adicionar opção/i }))
    await user.type(screen.getByLabelText('Opção 2 do critério 1'), 'Não')

    await user.click(screen.getByRole('button', { name: /Publicar checklist/i }))

    const dialog = screen.getByRole('dialog', { name: 'Publicar checklist' })
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByText(/As alterações pendentes serão salvas automaticamente/i)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: /Confirmar publicação/i }))

    expect(save).toHaveBeenNthCalledWith(1, '/checklists', 'POST', {
      title: 'Sutura Simples',
      criteria: [
        {
          label: 'Mantém técnica asséptica',
          options: [
            { label: 'Sim', points: 1 },
            { label: 'Não', points: 0 },
          ],
        },
      ],
    })
    expect(save).toHaveBeenNthCalledWith(2, '/checklists/77/publication', 'PUT')
    expect(toast.success).toHaveBeenCalledWith(
      'Checklist publicado.',
      expect.objectContaining({
        description: expect.stringContaining('versão imutável'),
      }),
    )

    // Retorna para a lista já com o checklist publicado
    expect(screen.getByText('Sutura Simples')).toBeInTheDocument()
    expect(screen.getByText('Publicado')).toBeInTheDocument()
  })

  it('protege alterações não salvas ao voltar para a lista e abre versão publicada em modo somente leitura', async () => {
    const { user } = renderEditor()

    // Abre rascunho existente e faz uma alteração sem salvar
    await user.click(screen.getByRole('button', { name: /Editar rascunho/i }))
    await user.type(screen.getByLabelText('Título do checklist'), ' (Revisado)')

    // Tentar voltar abre diálogo de confirmação
    await user.click(screen.getByRole('button', { name: /Voltar para checklists/i }))
    const discardDialog = screen.getByRole('dialog', { name: 'Descartar alterações não salvas?' })
    expect(discardDialog).toBeInTheDocument()

    // Cancelar mantém no editor
    await user.click(within(discardDialog).getByRole('button', { name: 'Continuar editando' }))
    expect(screen.getByLabelText('Título do checklist')).toHaveValue('Dor Torácica Aguda (Revisado)')

    // Confirmar descarta e volta para a lista
    await user.click(screen.getByRole('button', { name: /Voltar para checklists/i }))
    await user.click(screen.getByRole('button', { name: 'Sair sem salvar' }))
    expect(screen.getByText('Dor Torácica Aguda')).toBeInTheDocument()

    // Visualizar checklist publicado abre em modo somente leitura sem barra de publicação
    await user.click(screen.getByRole('button', { name: /Visualizar/i }))
    expect(screen.getByText('Visualizar checklist publicado')).toBeInTheDocument()
    expect(screen.getByLabelText('Título do checklist')).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Publicar checklist/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Salvar rascunho' })).not.toBeInTheDocument()
  })

  it('alinha Publicar checklist ao token primário e protege a barra sticky contra sobreposição', async () => {
    const { user } = renderEditor()

    await user.click(screen.getByRole('button', { name: /Editar rascunho/i }))
    const publishButton = screen.getByRole('button', { name: /Publicar checklist/i })
    expect(publishButton).toHaveClass('bg-primary')
    expect(publishButton).not.toHaveClass('bg-station-action')

    const stickyBar = publishButton.closest('[data-checklist-sticky-bar]')
    expect(stickyBar).toBeInTheDocument()

    await user.click(publishButton)
    const dialog = screen.getByRole('dialog', { name: 'Publicar checklist' })
    const confirmButton = within(dialog).getByRole('button', { name: /Confirmar publicação/i })
    expect(confirmButton).toHaveClass('bg-primary')
    expect(confirmButton).not.toHaveClass('bg-station-action')
  })

  it('padroniza a lista de checklists sem duplicar H1 e mantendo consistência visual nas linhas publicadas', () => {
    renderEditor()

    expect(screen.getByRole('heading', { level: 2, name: 'Checklists da instituição' })).toBeVisible()
    const viewButton = screen.getByRole('button', { name: /Visualizar/i })
    expect(viewButton).toHaveClass('border')
  })
})
