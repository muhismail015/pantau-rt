import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { StateMessage } from './StateMessage'

describe('StateMessage', () => {
  it('error dengan aksi memanggil onClick', async () => {
    const onClick = vi.fn()
    render(<StateMessage kind="error" title="Server tidak terjangkau" action={{ label: 'Coba lagi', onClick }} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Server tidak terjangkau')
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
    expect(onClick).toHaveBeenCalledOnce()
  })

  it('loading memakai role status', () => {
    render(<StateMessage kind="loading" title="Memuat kamera" />)
    expect(screen.getByRole('status')).toHaveTextContent('Memuat kamera')
  })

  it('empty menampilkan detail', () => {
    render(<StateMessage kind="empty" title="Belum ada kamera publik." detail="Pemilik belum membuka kamera." />)
    expect(screen.getByText('Pemilik belum membuka kamera.')).toBeInTheDocument()
  })
})
