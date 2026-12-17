import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as api from './api'
import { useCameras } from './useApi'

const cam = { id: 'a', name: 'A', lat: null, lng: null, online: true, snapshotAt: null, hls: '', whep: '', snapshot: null, hlsMain: null, whepMain: null }

afterEach(() => vi.restoreAllMocks())

describe('useCameras', () => {
  it('loading lalu ready', async () => {
    vi.spyOn(api, 'getCameras').mockResolvedValue([cam])
    const { result } = renderHook(() => useCameras(60_000))
    expect(result.current.state).toBe('loading')
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(result.current.state === 'ready' && result.current.data).toEqual([cam])
  })

  it('gagal pertama memberi error, reload memulihkan', async () => {
    const spy = vi.spyOn(api, 'getCameras').mockRejectedValueOnce(new api.ApiError(0, 'Server tidak terjangkau'))
    const { result } = renderHook(() => useCameras(60_000))
    await waitFor(() => expect(result.current.state).toBe('error'))
    spy.mockResolvedValue([cam])
    act(() => result.current.reload())
    await waitFor(() => expect(result.current.state).toBe('ready'))
  })

  it('gagal setelah ready mempertahankan data lama', async () => {
    const spy = vi.spyOn(api, 'getCameras').mockResolvedValueOnce([cam])
    const { result } = renderHook(() => useCameras(60_000))
    await waitFor(() => expect(result.current.state).toBe('ready'))
    spy.mockRejectedValue(new api.ApiError(500, 'x'))
    await act(async () => {
      result.current.reload()
    })
    expect(result.current.state).toBe('ready')
    expect(result.current.state === 'ready' && result.current.data).toEqual([cam])
  })

  it('replace mengganti satu kamera', async () => {
    vi.spyOn(api, 'getCameras').mockResolvedValue([cam])
    const { result } = renderHook(() => useCameras(60_000))
    await waitFor(() => expect(result.current.state).toBe('ready'))
    act(() => result.current.replace({ ...cam, lat: 1, lng: 2 }))
    expect(result.current.state === 'ready' && result.current.data[0].lat).toBe(1)
  })
})
