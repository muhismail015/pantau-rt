import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { labelColor } from '../lib/labels'
import { LabelBadge } from './LabelBadge'

describe('LabelBadge', () => {
  it('menampilkan nama label berbahasa Indonesia dengan warnanya', () => {
    render(<LabelBadge label="car" />)
    const badge = screen.getByText('mobil').closest('[data-label]') as HTMLElement
    expect(badge.dataset.label).toBe('car')
    expect(badge.style.getPropertyValue('--lbl')).toBe(labelColor('car'))
    expect(badge.style.getPropertyValue('--lbl-t')).toBe(labelColor('car', 'terang'))
    expect(badge).toHaveClass('lbl')
    expect(badge.querySelector('svg')).not.toBeNull()
  })

  it('kejadian tanpa label tampil sebagai gerakan berwarna netral', () => {
    render(<LabelBadge label={null} />)
    expect(screen.getByText('gerakan')).toBeInTheDocument()
    expect(labelColor(null)).toBe(labelColor('label-asing'))
  })

  it('setiap label yang dikenal punya warna berbeda', () => {
    const known = ['person', 'car', 'motorcycle', 'bicycle', 'cat', 'dog', 'bird']
    const colors = known.map((l) => labelColor(l))
    expect(new Set(colors).size).toBe(known.length)
    expect(colors).not.toContain(labelColor(null))
    const terang = known.map((l) => labelColor(l, 'terang'))
    expect(new Set(terang).size).toBe(known.length)
    expect(terang).not.toEqual(colors)
  })
})
