import { useState } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { NewExamDialog } from './NewExamDialog'

const cohorts = [
  { id: 91, name: 'Turma A', academicTerm: '2026.2', code: 'MED-A', studentIds: [1, 2] },
  { id: 92, name: 'Turma B', academicTerm: '2026.2', code: null, studentIds: [2, 3] },
  { id: 93, name: 'Turma vazia', academicTerm: '2026.2', code: null, studentIds: [] },
]

describe('NewExamDialog', () => {
  it('valida titulo e turma com estudantes, mostra motivo e cria a prova', async () => {
    const user = userEvent.setup()
    const onCreate = vi.fn().mockResolvedValue(true)
    const onOpenChange = vi.fn()

    render(
      <NewExamDialog
        open
        onOpenChange={onOpenChange}
        cohorts={cohorts}
        pending={false}
        onCreate={onCreate}
      />,
    )

    const dialog = screen.getByRole('dialog', { name: 'Nova prova' })
    const submit = within(dialog).getByRole('button', { name: 'Criar e configurar estações' })
    const titleInput = within(dialog).getByLabelText('Título da prova')
    const cohortsGroup = within(dialog).getByRole('group', { name: 'Turmas elegíveis' })
    expect(submit).toBeDisabled()
    expect(submit).toHaveAccessibleDescription(
      'Informe o título da prova e selecione ao menos uma turma com estudantes.',
    )
    expect(titleInput).toHaveAccessibleDescription(
      'Informe o título da prova e selecione ao menos uma turma com estudantes.',
    )
    expect(cohortsGroup).toHaveAccessibleDescription(
      'Informe o título da prova e selecione ao menos uma turma com estudantes.',
    )
    expect(within(dialog).getByText('0 de 3 selecionadas')).toBeVisible()
    expect(within(dialog).getByRole('checkbox', { name: /Turma vazia/ })).toBeDisabled()

    await user.type(titleInput, 'OSCE Cirurgia 2026.2')
    expect(submit).toBeDisabled()
    expect(submit).toHaveAccessibleDescription('Selecione ao menos uma turma com estudantes vinculados.')
    expect(cohortsGroup).toHaveAccessibleDescription('Selecione ao menos uma turma com estudantes vinculados.')
    expect(within(dialog).getByText(/Selecione ao menos uma turma com estudantes/i)).toBeVisible()

    await user.click(within(dialog).getByRole('checkbox', { name: /Turma A/ }))
    expect(within(dialog).getByText('1 de 3 selecionada')).toBeVisible()
    await user.click(within(dialog).getByRole('checkbox', { name: /Turma B/ }))
    expect(within(dialog).getByText('2 de 3 selecionadas')).toBeVisible()
    expect(within(dialog).getByText(/2 turmas selecionadas · 3 estudantes únicos/)).toBeVisible()
    expect(submit).toHaveAccessibleDescription('2 turmas selecionadas · 3 estudantes únicos')
    expect(submit).toBeEnabled()

    await user.click(submit)
    expect(onCreate).toHaveBeenCalledWith({
      title: 'OSCE Cirurgia 2026.2',
      cohortIds: [91, 92],
    })
  })

  it('nao cria nada ao cancelar e preserva dados quando criacao falha', async () => {
    const user = userEvent.setup()
    const onCreate = vi.fn().mockResolvedValue(false)
    const onOpenChange = vi.fn()

    render(
      <NewExamDialog
        open
        onOpenChange={onOpenChange}
        cohorts={cohorts}
        pending={false}
        onCreate={onCreate}
      />,
    )

    const dialog = screen.getByRole('dialog', { name: 'Nova prova' })
    const titleInput = within(dialog).getByLabelText('Título da prova')
    await user.type(titleInput, 'Prova com erro')
    await user.click(within(dialog).getByRole('checkbox', { name: /Turma A/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Criar e configurar estações' }))

    expect(onCreate).toHaveBeenCalledTimes(1)
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(titleInput).toHaveValue('Prova com erro')
    expect(within(dialog).getByRole('checkbox', { name: /Turma A/ })).toBeChecked()

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('devolve o foco ao botao acionador ao fechar com Escape', async () => {
    const user = userEvent.setup()

    function Wrapper() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Nova prova
          </button>
          <NewExamDialog
            open={open}
            onOpenChange={setOpen}
            cohorts={cohorts}
            pending={false}
            onCreate={vi.fn().mockResolvedValue(true)}
          />
        </>
      )
    }

    render(<Wrapper />)
    const trigger = screen.getByRole('button', { name: 'Nova prova' })
    await user.click(trigger)

    const dialog = screen.getByRole('dialog', { name: 'Nova prova' })
    expect(within(dialog).getByLabelText('Título da prova')).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Nova prova' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('mantem o texto de apoio com largura total abaixo do titulo com botao fechar', () => {
    render(
      <NewExamDialog
        open
        onOpenChange={vi.fn()}
        cohorts={cohorts}
        pending={false}
        onCreate={vi.fn().mockResolvedValue(true)}
      />,
    )

    const dialog = screen.getByRole('dialog', { name: 'Nova prova' })
    const title = within(dialog).getByRole('heading', { name: 'Nova prova' })
    const description = within(dialog).getByText(/Os estudantes das turmas selecionadas serão elegíveis/)

    expect(title).toHaveClass('pr-10')
    expect(title.parentElement).toHaveClass('pr-0')
    expect(title.parentElement).not.toHaveClass('pr-8')
    expect(description).not.toHaveClass('pr-8')
  })

  it('preenche titulo e turmas ao editar uma prova em preparacao e envia alteracoes', async () => {
    const user = userEvent.setup()
    const onCreate = vi.fn().mockResolvedValue(true)
    const onOpenChange = vi.fn()

    render(
      <NewExamDialog
        open
        onOpenChange={onOpenChange}
        exam={{ id: 17, title: 'OSCE Inicial', cohortIds: [91] }}
        cohorts={cohorts}
        pending={false}
        onCreate={onCreate}
      />,
    )

    const dialog = screen.getByRole('dialog', { name: 'Editar prova' })
    const titleInput = within(dialog).getByLabelText('Título da prova')
    expect(titleInput).toHaveValue('OSCE Inicial')
    expect(within(dialog).getByRole('checkbox', { name: /Turma A/ })).toBeChecked()
    expect(within(dialog).getByRole('checkbox', { name: /Turma B/ })).not.toBeChecked()

    await user.clear(titleInput)
    await user.type(titleInput, 'OSCE Atualizada')
    await user.click(within(dialog).getByRole('checkbox', { name: /Turma A/ }))
    await user.click(within(dialog).getByRole('checkbox', { name: /Turma B/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Salvar alterações' }))

    expect(onCreate).toHaveBeenCalledWith({
      title: 'OSCE Atualizada',
      cohortIds: [92],
    })
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})
