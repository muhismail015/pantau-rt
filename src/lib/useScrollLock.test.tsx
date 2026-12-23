import { render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useScrollLock } from './useScrollLock'

function Locker({ on = true }: { on?: boolean }) {
  useScrollLock(on)
  return null
}

function sizes(inner: number, client: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: inner })
  Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: client })
}

afterEach(() => {
  document.documentElement.style.overflow = ''
  document.documentElement.style.paddingRight = ''
  sizes(1024, 1024)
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

  it('mengganti lebar scrollbar supaya isi tidak bergeser', () => {
    sizes(1024, 1009)
    render(<Locker />)
    expect(document.documentElement.style.paddingRight).toBe('15px')
  })

  it('halaman yang meluap ke samping tidak dianggap scrollbar', () => {
    // Di HP, isi yang melebar membuat innerWidth jauh lebih besar dari clientWidth; jangan dijadikan padding.
    sizes(860, 393)
    render(<Locker />)
    expect(document.documentElement.style.overflow).toBe('hidden')
    expect(document.documentElement.style.paddingRight).toBe('')
  })

  it('tidak aktif tidak mengubah apa pun', () => {
    render(<Locker on={false} />)
    expect(document.documentElement.style.overflow).toBe('')
  })
})
