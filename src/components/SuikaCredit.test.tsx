import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SuikaCredit } from './SuikaCredit'

describe('SuikaCredit', () => {
  it('menautkan ke situs Suika Studio tanpa nofollow agar dihitung mesin pencari', () => {
    render(<SuikaCredit variant="light" />)
    const link = screen.getByRole('link', { name: 'Suika Studio' })
    expect(link).toHaveAttribute('href', 'https://www.suikastd.dev')
    expect(link.getAttribute('rel') ?? '').not.toMatch(/nofollow|noreferrer/)
    expect(screen.getByText('Supported by')).toBeInTheDocument()
  })

  it('memakai logo terang di latar terang dan logo gelap di latar gelap, lebar minimal brand 120px', () => {
    const { unmount } = render(<SuikaCredit variant="light" />)
    let img = screen.getByRole('img', { name: 'Suika Studio' })
    expect(img).toHaveAttribute('src', '/brand/suika-studio-light.webp')
    expect(img).toHaveAttribute('width', '120')
    unmount()
    render(<SuikaCredit variant="dark" />)
    img = screen.getByRole('img', { name: 'Suika Studio' })
    expect(img).toHaveAttribute('src', '/brand/suika-studio-dark.webp')
  })
  it('varian tema memuat kedua logo; CSS menampilkan yang cocok dengan tema', () => {
    const { container } = render(<SuikaCredit variant="tema" />)
    const imgs = [...container.querySelectorAll('img')]
    expect(imgs.map((i) => i.getAttribute('src'))).toEqual(['/brand/suika-studio-light.webp', '/brand/suika-studio-dark.webp'])
    expect(imgs[0]).toHaveClass('hanya-terang')
    expect(imgs[1]).toHaveClass('hanya-gelap')
    expect(imgs.every((i) => i.getAttribute('alt') === 'Suika Studio')).toBe(true)
  })
})
