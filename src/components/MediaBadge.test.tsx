import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MediaBadge } from './MediaBadge'

describe('MediaBadge', () => {
  it('video menyebut durasi, klip pendek tidak tertulis 0 detik', () => {
    const { rerender } = render(<MediaBadge video duration={12.4} />)
    expect(screen.getByText('Video 12 dtk').closest('[data-media]')).toHaveAttribute('data-media', 'video')
    rerender(<MediaBadge video duration={0.4} />)
    expect(screen.getByText('Video <1 dtk')).toBeInTheDocument()
    rerender(<MediaBadge video duration={null} />)
    expect(screen.getByText('Video')).toBeInTheDocument()
  })

  it('tanpa video ditandai sebagai foto', () => {
    render(<MediaBadge video={false} duration={null} />)
    expect(screen.getByText('Foto').closest('[data-media]')).toHaveAttribute('data-media', 'photo')
  })
})
