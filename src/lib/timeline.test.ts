import { describe, expect, it } from 'vitest'
import type { RecordingEvent } from './recordings'
import { chronological, indicesNear, monthDates, monthGrid, monthOf, nearestIndex, secondOfDay, shiftMonth, ZOOMS } from './timeline'

const ev = (at: string): RecordingEvent => ({ at, label: null, photo: null, thumb: null, video: null, duration: null })

describe('timeline', () => {
  it('menghitung detik dalam hari di zona waktu server', () => {
    expect(secondOfDay('2026-12-17T02:00:05+00:00', 'Asia/Jakarta')).toBe(32405)
    expect(secondOfDay('2026-12-16T17:00:00+00:00', 'Asia/Jakarta')).toBe(0)
  })

  it('mencari kejadian terdekat dan di sekitar titik', () => {
    expect(nearestIndex([10, 50, 90], 60)).toBe(1)
    expect(nearestIndex([10, 50, 90], 1000)).toBe(2)
    expect(nearestIndex([], 5)).toBe(-1)
    expect(indicesNear([10, 50, 55, 90], 52, 5)).toEqual([1, 2])
  })

  it('mengurutkan kejadian dari yang terlama', () => {
    const list = [ev('2026-12-17T03:00:00+00:00'), ev('2026-12-17T01:00:00+00:00')]
    expect(chronological(list).map((e) => e.at)).toEqual(['2026-12-17T01:00:00+00:00', '2026-12-17T03:00:00+00:00'])
  })

  it('menyusun bulan dengan Senin sebagai awal minggu', () => {
    const grid = monthGrid('2026-12')
    expect(grid.slice(0, 2)).toEqual([null, '2026-12-01'])
    expect(grid.length % 7).toBe(0)
    expect(grid.filter(Boolean)).toHaveLength(31)
    expect(monthDates('2027-02')).toHaveLength(28)
    expect(monthOf('2026-12-17')).toBe('2026-12')
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(ZOOMS).toEqual([86400, 21600, 3600])
  })
})
