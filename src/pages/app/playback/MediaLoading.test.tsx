import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { loadingStep } from './loadingStep'
import { MediaLoading } from './MediaLoading'

describe('loadingStep', () => {
  it('belum ada kabar dari server: tahap meminta', () => {
    expect(loadingStep(null)).toMatchObject({ step: 0, telegramPercent: null })
    expect(loadingStep({ state: 'idle', received: 0, total: 0 }).step).toBe(0)
  })

  it('mengunduh dari penyimpanan: persen dan ukuran dari server', () => {
    const s = loadingStep({ state: 'downloading', received: 3_355_443, total: 7_444_889 })
    expect(s.step).toBe(1)
    expect(s.telegramPercent).toBe(45)
    expect(s.detail).toBe('3,2 dari 7,1 MB')
    expect(s.overall).toBeGreaterThan(40)
    expect(s.overall).toBeLessThan(50)
  })

  it('menunggu antrean dan total belum diketahui tidak menulis 0%', () => {
    expect(loadingStep({ state: 'queued', received: 0, total: 0 })).toMatchObject({ step: 1, telegramPercent: null, detail: 'Menunggu antrean' })
    expect(loadingStep({ state: 'downloading', received: 0, total: 0 }).telegramPercent).toBeNull()
  })

  it('sudah di server: tahap mengirim ke perangkat', () => {
    expect(loadingStep({ state: 'ready', received: 0, total: 0 })).toMatchObject({ step: 2, overall: 95 })
  })
})

describe('MediaLoading', () => {
  it('menandai tahap yang selesai, sedang berjalan, dan belum', () => {
    render(<MediaLoading kind="video" progress={{ state: 'downloading', received: 50, total: 100 }} />)
    const status = screen.getByRole('status')
    const items = within(status).getAllByRole('listitem')
    expect(items.map((li) => li.getAttribute('data-state'))).toEqual(['done', 'current', 'todo'])
    expect(items[1]).toHaveTextContent('Mengambil video dari server penyimpanan')
    expect(items[1]).toHaveTextContent('50%')
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', String(loadingStep({ state: 'downloading', received: 50, total: 100 }).overall))
  })

  it('foto memakai kata foto', () => {
    render(<MediaLoading kind="photo" progress={null} />)
    expect(screen.getByRole('status')).toHaveTextContent('Mengambil foto dari server penyimpanan')
  })
})
