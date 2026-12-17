import { describe, expect, it } from 'vitest'
import { cameraIcon } from './cameraIcon'

const html = (icon: ReturnType<typeof cameraIcon>) => String(icon.options.html)

describe('cameraIcon', () => {
  it('arah tersimpan: kerucut padat diputar ke arah itu', () => {
    const h = html(cameraIcon('on', false, 135))
    expect(h).toContain('rotate(135 ')
    expect(h).not.toContain('stroke-dasharray')
  })

  it('arah belum diatur: kerucut putus-putus menghadap utara', () => {
    const h = html(cameraIcon('on', false, null))
    expect(h).toContain('<path')
    expect(h).toContain('stroke-dasharray')
    expect(h).toContain('rotate(0 ')
  })
})
