import { describe, expect, it, vi } from 'vitest'
import { dateLabel, isKnownLabel, isValidDate, labelFromKey, labelKey, labelText, progressUrl, shiftDate, timeIn, todayIn } from './recordings'

describe('recordings helpers', () => {
  it('menerjemahkan label deteksi', () => {
    expect(labelText('person')).toBe('orang')
    expect(labelText('motorcycle')).toBe('motor')
    expect(labelText('truck')).toBe('truck')
    expect(labelText(null)).toBe('gerakan')
  })

  it('hari ini mengikuti zona waktu server, bukan zona browser', () => {
    expect(todayIn('Asia/Jakarta', new Date('2026-12-17T18:30:00Z'))).toBe('2026-12-18')
    expect(todayIn('Asia/Jakarta', new Date('2026-12-17T16:59:59Z'))).toBe('2026-12-17')
  })

  it('menggeser tanggal melewati batas bulan dan tahun', () => {
    expect(shiftDate('2026-12-01', -1)).toBe('2026-11-30')
    expect(shiftDate('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('memeriksa tanggal', () => {
    expect(isValidDate('2026-12-17')).toBe(true)
    expect(isValidDate('2026-02-30')).toBe(false)
    expect(isValidDate('17-12-2026')).toBe(false)
    expect(isValidDate('')).toBe(false)
  })

  it('jam kejadian dalam zona waktu server, gaya OSD', () => {
    expect(timeIn('2026-12-17T07:02:11Z', 'Asia/Jakarta')).toBe('14:02:11')
    expect(timeIn('2026-12-17T17:00:05+00:00', 'Asia/Jakarta')).toBe('00:00:05')
  })

  it('judul tanggal dalam bahasa Indonesia', () => {
    expect(dateLabel('2026-12-17')).toBe('Kamis, 17 Desember 2026')
  })
})

describe('kunci tag', () => {
  it('label kosong memakai kunci lainnya, dan kunci dikenali', () => {
    expect(labelKey('person')).toBe('person')
    expect(labelKey(null)).toBe('lainnya')
    expect(labelFromKey('lainnya')).toBeNull()
    expect(labelFromKey('car')).toBe('car')
    expect(isKnownLabel('motorcycle')).toBe(true)
    expect(isKnownLabel('lainnya')).toBe(true)
    expect(isKnownLabel('toString')).toBe(false)
    expect(isKnownLabel('ufo')).toBe(false)
  })
})

describe('formatter jam di-cache', () => {
  it('membuat Intl.DateTimeFormat sekali per zona waktu, bukan per panggilan', () => {
    const spy = vi.spyOn(Intl, 'DateTimeFormat')
    for (let i = 0; i < 50; i++) timeIn(`2026-12-17T02:00:${String(i % 60).padStart(2, '0')}Z`, 'Asia/Makassar')
    expect(spy.mock.calls.length).toBeLessThanOrEqual(1)
    spy.mockRestore()
  })
})

describe('progressUrl', () => {
  it('menyisipkan /progress dan mempertahankan tanda tangan', () => {
    expect(progressUrl('/api/recordings/media/7?v=full&c=a&exp=1&sig=x')).toBe('/api/recordings/media/7/progress?v=full&c=a&exp=1&sig=x')
  })

  it('URL selain media rekaman tidak punya progres', () => {
    expect(progressUrl('/og.png')).toBeNull()
    expect(progressUrl('')).toBeNull()
  })
})
