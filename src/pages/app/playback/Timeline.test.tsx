import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { labelColor } from '../../../lib/labels'
import { Timeline } from './Timeline'

function setup(seconds: number[], current = 0, width = 1000) {
  const onPick = vi.fn()
  const onCluster = vi.fn()
  render(<Timeline seconds={seconds} current={current} onPick={onPick} onCluster={onCluster} />)
  const track = screen.getByTestId('garis-waktu')
  track.getBoundingClientRect = () => ({ left: 0, width, top: 0, height: 40, right: width, bottom: 40, x: 0, y: 0, toJSON: () => ({}) })
  return { onPick, onCluster, track }
}

describe('Timeline', () => {
  it('klik dekat satu kejadian langsung memilihnya', () => {
    const { onPick, onCluster, track } = setup([3600, 43200])
    fireEvent.click(track, { clientX: 500 })
    expect(onPick).toHaveBeenCalledWith(1)
    expect(onCluster).not.toHaveBeenCalled()
  })

  it('klik di titik ramai membuka daftar', () => {
    const { onPick, onCluster, track } = setup([100, 43190, 43195, 43200, 43205, 43220])
    fireEvent.click(track, { clientX: 500 })
    expect(onCluster).toHaveBeenCalledWith([1, 2, 3, 4, 5])
    expect(onPick).not.toHaveBeenCalled()
  })

  it('di layar sempit jangkauan ketuk dibatasi 10 menit', () => {
    const { onPick, onCluster, track } = setup([43200, 43500, 43900, 44100], 0, 100)
    fireEvent.click(track, { clientX: 50 })
    expect(onCluster).not.toHaveBeenCalled()
    expect(onPick).toHaveBeenCalledWith(0)
  })

  it('klik di daerah kosong melompat ke kejadian terdekat', () => {
    const { onPick, track } = setup([3600, 80000])
    fireEvent.click(track, { clientX: 100 })
    expect(onPick).toHaveBeenCalledWith(0)
  })

  it('penanda posisi bisa digeser dengan panah', () => {
    const { onPick } = setup([10, 20, 30], 1)
    const slider = screen.getByRole('slider', { name: 'Posisi putar' })
    expect(slider).toHaveAttribute('aria-valuetext', '00:00:20')
    fireEvent.keyDown(slider, { key: 'ArrowRight' })
    expect(onPick).toHaveBeenLastCalledWith(2)
    fireEvent.keyDown(slider, { key: 'ArrowLeft' })
    expect(onPick).toHaveBeenLastCalledWith(0)
  })

  it('menyeret penanda lalu melepas memilih kejadian terdekat', () => {
    const { onPick } = setup([3600, 43200, 80000], 0)
    const slider = screen.getByRole('slider', { name: 'Posisi putar' })
    fireEvent.pointerDown(slider, { clientX: 42, pointerId: 1 })
    fireEvent.pointerMove(slider, { clientX: 510, pointerId: 1 })
    fireEvent.pointerUp(slider, { clientX: 510, pointerId: 1 })
    expect(onPick).toHaveBeenCalledWith(1)
  })

  it('perbesar sampai 1 jam lalu tombolnya mati', () => {
    setup([10])
    const zoomIn = screen.getByRole('button', { name: 'Perbesar' })
    const zoomOut = screen.getByRole('button', { name: 'Perkecil' })
    expect(zoomOut).toBeDisabled()
    fireEvent.click(zoomIn)
    fireEvent.click(zoomIn)
    expect(zoomIn).toBeDisabled()
    expect(screen.getByText('Rentang 1 jam')).toBeInTheDocument()
  })

  it('penanda diwarnai sesuai label terbanyak di titik itu', () => {
    render(
      <Timeline
        seconds={[3600, 43200, 43201, 43202]}
        labels={['car', 'person', 'person', 'motorcycle']}
        current={0}
        onPick={vi.fn()}
        onCluster={vi.fn()}
      />,
    )
    const bars = [...screen.getByTestId('garis-waktu').querySelectorAll<HTMLElement>('[data-bar]')]
    expect(bars.map((b) => b.dataset.bar)).toEqual(['car', 'person'])
    const rgb = (hex: string) => {
      const n = parseInt(hex.slice(1), 16)
      return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
    }
    expect(bars[0].style.backgroundColor).toBe(rgb(labelColor('car')))
  })
})
