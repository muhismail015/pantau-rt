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

  it('varian tema mengambil warna dari CSS sehingga ikut tema gelap/terang', () => {
    render(<Logo variant="tema" withWordmark />)
    const logo = screen.getByRole('img', { name: 'Pantau RT' })
    expect(logo.querySelector('rect')).toHaveAttribute('fill', 'var(--logo-badan)')
    expect(logo.querySelector('text')).toHaveAttribute('fill', 'var(--logo-teks)')
    expect(logo.querySelector('tspan')).toHaveAttribute('fill', 'var(--logo-rt)')
  })
})
