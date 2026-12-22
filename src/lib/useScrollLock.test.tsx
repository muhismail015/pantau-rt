import { render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useScrollLock } from './useScrollLock'

function Locker({ on = true }: { on?: boolean }) {
  useScrollLock(on)
  return null
}

afterEach(() => {
  document.documentElement.style.overflow = ''
})

describe('useScrollLock', () => {
  it('mengunci gulir halaman selama aktif lalu memulihkannya', () => {
    const view = render(<Locker />)
    expect(document.documentElement.style.overflow).toBe('hidden')
    view.unmount()
    expect(document.documentElement.style.overflow).toBe('')
  })

  it('dua popup bertumpuk: kunci baru lepas setelah keduanya tutup', () => {
    const a = render(<Locker />)
    const b = render(<Locker />)
    a.unmount()
    expect(document.documentElement.style.overflow).toBe('hidden')
    b.unmount()
    expect(document.documentElement.style.overflow).toBe('')
  })

  it('tidak aktif tidak mengubah apa pun', () => {
    render(<Locker on={false} />)
    expect(document.documentElement.style.overflow).toBe('')
  })
})
