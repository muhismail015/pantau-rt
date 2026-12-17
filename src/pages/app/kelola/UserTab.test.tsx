import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type AdminCamera, type AdminUser } from '../../../lib/api'
import { UserTab } from './UserTab'

const api = vi.hoisted(() => ({
  adminListUsers: vi.fn(),
  adminCreateUser: vi.fn(),
  adminUpdateUser: vi.fn(),
  adminDeleteUser: vi.fn(),
  adminListCameras: vi.fn(),
}))
vi.mock('../../../lib/api', async (orig) => ({ ...(await orig<typeof import('../../../lib/api')>()), ...api }))

const cam = (id: string, name: string): AdminCamera => ({
  id, name, mainUrl: 'rtsp://h', subUrl: null, isPublic: false, lockedPrivate: true, transcodeSub: false, lat: null, lng: null, online: null, telegramTopic: null,
})
const ibu: AdminUser = { uid: 'u-ibu', username: 'ibu', role: 'admin', allowedCameraIds: [], disabled: false }
const ayah: AdminUser = { uid: 'u-ayah', username: 'ayah', role: 'user', allowedCameraIds: ['rumah-depan'], disabled: false }
const adik: AdminUser = { uid: 'u-adik', username: 'adik', role: 'user', allowedCameraIds: [], disabled: true }

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset())
  api.adminListUsers.mockResolvedValue([adik, ayah, ibu])
  api.adminListCameras.mockResolvedValue([cam('rumah-depan', 'Rumah depan'), cam('rumah-gerbang', 'Rumah gerbang')])
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open')
  }
})

const row = (name: string) => screen.getByRole('listitem', { name })

describe('UserTab', () => {
  it('daftar user dengan peran, status, dan penanda akun sendiri', async () => {
    render(<UserTab me="ibu" />)
    expect(screen.getByText('Memuat user')).toBeInTheDocument()
    await screen.findByRole('listitem', { name: 'ayah' })
    expect(within(row('ayah')).getByText('1 kamera')).toBeInTheDocument()
    expect(within(row('ibu')).getByText('Semua kamera')).toBeInTheDocument()
    expect(within(row('ibu')).getByText('(Anda)')).toBeInTheDocument()
    expect(within(row('adik')).getByText('Nonaktif')).toBeInTheDocument()
  })

  it('akun sendiri tidak punya Nonaktifkan dan Hapus user', async () => {
    render(<UserTab me="ibu" />)
    await screen.findByRole('listitem', { name: 'ibu' })
    expect(within(row('ibu')).queryByRole('button', { name: /Nonaktifkan/ })).toBeNull()
    expect(within(row('ayah')).getByRole('button', { name: 'Nonaktifkan ayah' })).toBeInTheDocument()
    expect(within(row('adik')).getByRole('button', { name: 'Aktifkan adik' })).toBeInTheDocument()
  })

  it('buat user dengan izin kamera', async () => {
    api.adminCreateUser.mockResolvedValue(ayah)
    render(<UserTab me="ibu" />)
    await userEvent.click(await screen.findByRole('button', { name: 'Buat user' }))
    await userEvent.type(screen.getByLabelText('Username'), 'kakak')
    await userEvent.type(screen.getByLabelText('Password'), 'rahasia123')
    await userEvent.click(await screen.findByLabelText('Rumah depan'))
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }))
    expect(api.adminCreateUser).toHaveBeenCalledWith({
      username: 'kakak', password: 'rahasia123', role: 'user', allowedCameraIds: ['rumah-depan'],
    })
  })

  it('peran Admin mengganti daftar kamera dengan keterangan', async () => {
    render(<UserTab me="ibu" />)
    await userEvent.click(await screen.findByRole('button', { name: 'Buat user' }))
    await screen.findByLabelText('Rumah depan')
    await userEvent.click(screen.getByRole('radio', { name: 'Admin' }))
    expect(screen.queryByLabelText('Rumah depan')).toBeNull()
    expect(screen.getByText('Admin melihat semua kamera')).toBeInTheDocument()
  })

  it('ubah tanpa password tidak mengirim password', async () => {
    api.adminUpdateUser.mockResolvedValue(ayah)
    render(<UserTab me="ibu" />)
    await userEvent.click(await screen.findByRole('button', { name: 'Ubah ayah' }))
    expect(screen.queryByLabelText('Username')).toBeNull()
    expect(await screen.findByLabelText('Rumah depan')).toBeChecked()
    await userEvent.click(screen.getByLabelText('Rumah gerbang'))
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }))
    expect(api.adminUpdateUser).toHaveBeenCalledWith('u-ayah', { role: 'user', allowedCameraIds: ['rumah-depan', 'rumah-gerbang'] })
  })

  it('error 409 dari server tampil apa adanya', async () => {
    api.adminCreateUser.mockRejectedValue(new ApiError(409, 'Username sudah dipakai'))
    render(<UserTab me="ibu" />)
    await userEvent.click(await screen.findByRole('button', { name: 'Buat user' }))
    await userEvent.type(screen.getByLabelText('Username'), 'ayah')
    await userEvent.type(screen.getByLabelText('Password'), 'rahasia123')
    await userEvent.click(screen.getByRole('button', { name: 'Simpan' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Username sudah dipakai')
  })

  it('nonaktifkan langsung, hapus lewat konfirmasi', async () => {
    api.adminUpdateUser.mockResolvedValue({ ...ayah, disabled: true })
    api.adminDeleteUser.mockResolvedValue(undefined)
    render(<UserTab me="ibu" />)
    await userEvent.click(await screen.findByRole('button', { name: 'Nonaktifkan ayah' }))
    expect(api.adminUpdateUser).toHaveBeenCalledWith('u-ayah', { disabled: true })
    await userEvent.click(within(row('adik')).getByRole('button', { name: 'Hapus user adik' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Hapus user' }))
    expect(api.adminDeleteUser).toHaveBeenCalledWith('u-adik')
  })
})
