import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { LabelFilter } from './LabelFilter'

const OPTIONS = [
  { key: 'person', count: 412 },
  { key: 'car', count: 31 },
  { key: 'lainnya', count: 2 },
]

describe('LabelFilter', () => {
  it('menampilkan chip berlabel Indonesia dengan jumlahnya', () => {
    render(<LabelFilter options={OPTIONS} selected={[]} onChange={vi.fn()} />)
    expect(screen.getByRole('group', { name: 'Filter tag' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Semua' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Orang 412' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'Mobil 31' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Gerakan 2' })).toBeInTheDocument()
  })

  it('menambah dan melepas pilihan, Semua mengosongkan', async () => {
    const onChange = vi.fn()
    const { rerender } = render(<LabelFilter options={OPTIONS} selected={[]} onChange={onChange} />)
    await userEvent.click(screen.getByRole('button', { name: 'Mobil 31' }))
    expect(onChange).toHaveBeenLastCalledWith(['car'])

    rerender(<LabelFilter options={OPTIONS} selected={['car']} onChange={onChange} />)
    expect(screen.getByRole('button', { name: 'Semua' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'Mobil 31' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'Orang 412' }))
    expect(onChange).toHaveBeenLastCalledWith(['car', 'person'])
    await userEvent.click(screen.getByRole('button', { name: 'Mobil 31' }))
    expect(onChange).toHaveBeenLastCalledWith([])
    await userEvent.click(screen.getByRole('button', { name: 'Semua' }))
    expect(onChange).toHaveBeenLastCalledWith([])
  })

  it('chip memakai warna labelnya; terpilih diisi warna itu', () => {
    render(<LabelFilter options={OPTIONS} selected={['car']} onChange={vi.fn()} />)
    const mobil = screen.getByRole('button', { name: 'Mobil 31' })
    const orang = screen.getByRole('button', { name: 'Orang 412' })
    expect(mobil.style.getPropertyValue('--lbl')).not.toBe('')
    expect(mobil.style.getPropertyValue('--lbl')).not.toBe(orang.style.getPropertyValue('--lbl'))
    expect(mobil).toHaveClass('lbl-isi')
    expect(orang).toHaveClass('lbl-tint')
  })
})
