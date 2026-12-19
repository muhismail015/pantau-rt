import { describe, expect, it, vi } from 'vitest'
import { shieldMapClicks } from './shieldMapClicks'

describe('shieldMapClicks', () => {
  it('klik di dalam popup tidak sampai ke peta walau tombolnya sudah dilepas dari DOM', () => {
    const map = document.createElement('div')
    const popup = document.createElement('div')
    const button = document.createElement('button')
    popup.append(button)
    map.append(popup)
    document.body.append(map)
    const onMap = vi.fn()
    map.addEventListener('click', onMap)
    // Seperti React: tombol diganti saat diklik (Putar -> Memuat), sebelum event sampai ke peta.
    button.addEventListener('click', () => button.remove())
    shieldMapClicks(popup)
    shieldMapClicks(popup) // dipanggil tiap popup dibuka: tidak boleh memasang dua kali
    button.click()
    expect(onMap).not.toHaveBeenCalled()
    map.remove()
  })
})
