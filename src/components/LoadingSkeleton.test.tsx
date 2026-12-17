import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { LoadingSkeleton } from './LoadingSkeleton'

describe('LoadingSkeleton', () => {
  it.each(['cards', 'rows', 'map', 'playback', 'page'] as const)('varian %s: kerangka tanpa teks terlihat, label untuk pembaca layar', (variant) => {
    const { container } = render(<LoadingSkeleton variant={variant} label="Memuat kamera" />)
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('Memuat kamera')
    expect(screen.getByText('Memuat kamera')).toHaveClass('sr-only')
    expect(container.querySelectorAll('[data-skeleton]').length).toBeGreaterThan(0)
  })
})
