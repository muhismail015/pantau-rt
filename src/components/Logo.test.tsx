import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Logo } from './Logo'

describe('Logo', () => {
  it('memakai nama Pantau RT', () => {
    render(<Logo variant="light" withWordmark />)
    const logo = screen.getByRole('img', { name: 'Pantau RT' })
    expect(logo).toHaveTextContent('Pantau RT')
    expect(logo.getAttribute('viewBox')).toBe('0 0 248 64')
  })

  it('tanpa tulisan tetap bernama Pantau RT', () => {
    render(<Logo variant="dark" />)
    expect(screen.getByRole('img', { name: 'Pantau RT' }).getAttribute('viewBox')).toBe('0 0 64 64')
  })
})
