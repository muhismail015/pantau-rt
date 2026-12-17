import { afterEach, describe, expect, it, vi } from 'vitest'
import { GeoSearchError, parseLocation, searchPlaces } from './geo'

describe('parseLocation', () => {
  it.each([
    ['-6.2345, 106.8123', { lat: -6.2345, lng: 106.8123 }],
    ['-6.2345 106.8123', { lat: -6.2345, lng: 106.8123 }],
    ['  -6.2345,106.8123  ', { lat: -6.2345, lng: 106.8123 }],
    ['https://maps.google.com/?q=-6.1,106.7', { lat: -6.1, lng: 106.7 }],
    ['https://www.google.com/maps/search/?api=1&query=-6.11,106.71', { lat: -6.11, lng: 106.71 }],
    ['https://www.google.com/maps/@-6.2,106.8,17z', { lat: -6.2, lng: 106.8 }],
  ])('koordinat: %s', (input, pos) => {
    expect(parseLocation(input)).toEqual({ kind: 'coords', pos })
  })

  it.each([
    ['https://www.google.com/maps/search/-6.1754,+106.8272?entry=ttu', { lat: -6.1754, lng: 106.8272 }],
    ['https://www.google.com/maps/place/-6.1754,106.8272', { lat: -6.1754, lng: 106.8272 }],
    [`6°10'31.4"S 106°49'37.8"E`, { lat: -6.175389, lng: 106.827167 }],
    [`6°10'31.4"N, 106°49'37.8"W`, { lat: 6.175389, lng: -106.827167 }],
  ])('format Google Maps lain: %s', (input, pos) => {
    const r = parseLocation(input)
    expect(r.kind).toBe('coords')
    if (r.kind === 'coords') {
      expect(r.pos.lat).toBeCloseTo(pos.lat, 5)
      expect(r.pos.lng).toBeCloseTo(pos.lng, 5)
    }
  })

  it('link tanpa koordinat tidak dikirim ke pencarian', () => {
    expect(parseLocation('https://www.google.com/maps/place/Masjid+Al-Ikhlas')).toEqual({ kind: 'nocoords' })
  })

  it('link tempat Google Maps: titik tempat (!3d/!4d) menang atas pusat layar (@)', () => {
    const url = 'https://www.google.com/maps/place/Masjid/@-6.20,106.80,17z/data=!3m1!4b1!4m6!3m5!8m2!3d-6.2345!4d106.8123'
    expect(parseLocation(url)).toEqual({ kind: 'coords', pos: { lat: -6.2345, lng: 106.8123 } })
  })

  it.each(['https://maps.app.goo.gl/AbC123', 'goo.gl/maps/xyz', 'https://goo.gl/maps/xyz'])('link pendek: %s', (input) => {
    expect(parseLocation(input)).toEqual({ kind: 'shortlink' })
  })

  it.each(['106.8, -6.2', '200, 10', '-6.2, 190'])('di luar rentang: %s', (input) => {
    expect(parseLocation(input)).toEqual({ kind: 'invalid' })
  })

  it.each(['Jl. Melati 12', 'Masjid Al-Ikhlas', 'RT 03 RW 05'])('teks biasa dicari: %s', (input) => {
    expect(parseLocation(input)).toEqual({ kind: 'text', query: input })
  })

  it('kosong', () => {
    expect(parseLocation('   ')).toEqual({ kind: 'empty' })
  })
})

describe('searchPlaces', () => {
  afterEach(() => vi.unstubAllGlobals())

  function stub(impl: (url: string) => Promise<Response>) {
    const fn = vi.fn(impl)
    vi.stubGlobal('fetch', fn)
    return fn
  }

  it('memanggil Nominatim dengan batas Indonesia dan area peta, lalu memetakan hasil', async () => {
    const fn = stub(async () =>
      new Response(
        JSON.stringify([
          { display_name: 'Masjid Al-Ikhlas, Jalan Melati, Sukamaju, Jawa Barat, Indonesia', lat: '-6.2345', lon: '106.8123' },
        ]),
        { status: 200 },
      ),
    )
    const places = await searchPlaces('masjid al ikhlas & co', { south: -6.3, west: 106.7, north: -6.1, east: 106.9 })
    const url = new URL(fn.mock.calls[0][0])
    expect(url.origin + url.pathname).toBe('https://nominatim.openstreetmap.org/search')
    expect(url.searchParams.get('q')).toBe('masjid al ikhlas & co')
    expect(url.searchParams.get('countrycodes')).toBe('id')
    expect(url.searchParams.get('limit')).toBe('5')
    expect(url.searchParams.get('format')).toBe('jsonv2')
    expect(url.searchParams.get('viewbox')).toBe('106.7,-6.1,106.9,-6.3')
    expect(places).toEqual([
      { name: 'Masjid Al-Ikhlas', detail: 'Jalan Melati, Sukamaju, Jawa Barat, Indonesia', pos: { lat: -6.2345, lng: 106.8123 } },
    ])
  })

  it('tanpa area peta tidak mengirim viewbox', async () => {
    const fn = stub(async () => new Response('[]', { status: 200 }))
    expect(await searchPlaces('x')).toEqual([])
    expect(new URL(fn.mock.calls[0][0]).searchParams.has('viewbox')).toBe(false)
  })

  it('HTTP gagal melempar GeoSearchError', async () => {
    stub(async () => new Response('busy', { status: 503 }))
    await expect(searchPlaces('x')).rejects.toBeInstanceOf(GeoSearchError)
  })

  it('jaringan gagal melempar GeoSearchError', async () => {
    stub(async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(searchPlaces('x')).rejects.toBeInstanceOf(GeoSearchError)
  })
})
