import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Checkbox } from './checkbox'

function ControlledCheckbox() {
  const [checked, setChecked] = useState(false)
  return (
    <label>
      <Checkbox checked={checked} onChange={event => setChecked(event.target.checked)} />
      Exibir critérios detalhados
    </label>
  )
}

describe('Checkbox', () => {
  it('alterna estado por clique e teclado preservando role checkbox', async () => {
    const user = userEvent.setup()
    render(<ControlledCheckbox />)

    const checkbox = screen.getByRole('checkbox', { name: 'Exibir critérios detalhados' })
    expect(checkbox).not.toBeChecked()

    await user.click(checkbox)
    expect(checkbox).toBeChecked()

    await user.keyboard(' ')
    expect(checkbox).not.toBeChecked()
  })
})
