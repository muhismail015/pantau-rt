import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MonthCalendar } from './MonthCalendar'

function setup(month = '2026-12') {
  const onSelect = vi.fn()
  const onMonth = vi.fn()
  render(
    <MonthCalendar
      month={month}
      selected="2026-12-15"
      today="2026-12-17"
      marked={new Set(['2026-12-15', '2026-12-17'])}
      onSelect={onSelect}
      onMonth={onMonth}
    />,
  )
  return { onSelect, onMonth, grid: screen.getByRole('group', { name: 'Kalender Desember 2026' }) }
}

describe('MonthCalendar', () => {
  it('menandai tanggal terpilih, tanggal berekaman, dan menolak tanggal masa depan', () => {
    const { grid } = setup()
    const selected = within(grid).getByRole('button', { name: /Selasa, 15 Desember 2026/ })
    expect(selected).toHaveAttribute('aria-pressed', 'true')
    expect(selected).toHaveAccessibleName('Selasa, 15 Desember 2026, ada rekaman')
    expect(within(grid).getByRole('button', { name: 'Rabu, 16 Desember 2026' })).not.toBeDisabled()
    expect(within(grid).getByRole('button', { name: 'Jumat, 18 Desember 2026' })).toBeDisabled()
  })

  it('memilih tanggal dan berpindah bulan', () => {
    const { grid, onSelect, onMonth } = setup()
    fireEvent.click(within(grid).getByRole('button', { name: 'Rabu, 16 Desember 2026' }))
    expect(onSelect).toHaveBeenCalledWith('2026-12-16')
    expect(screen.getByRole('button', { name: 'Bulan berikutnya' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Bulan sebelumnya' }))
    expect(onMonth).toHaveBeenCalledWith('2026-11')
  })

  it('bulan lalu bisa maju ke bulan berikutnya', () => {
    const onMonth = vi.fn()
    render(<MonthCalendar month="2026-11" selected="2026-12-15" today="2026-12-17" marked={new Set()} onSelect={vi.fn()} onMonth={onMonth} />)
    fireEvent.click(screen.getByRole('button', { name: 'Bulan berikutnya' }))
    expect(onMonth).toHaveBeenCalledWith('2026-12')
  })
})
