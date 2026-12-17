import { Link } from 'react-router'

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-kapur px-6 text-tanah">
      <div className="max-w-sm">
        <p className="font-osd text-sm text-terakota-tua">404</p>
        <h1 className="mt-2 text-2xl font-bold">Halaman ini tidak ada</h1>
        <p className="mt-2 text-tanah/80">Alamatnya mungkin salah ketik, atau halamannya sudah dipindah.</p>
        <Link
          to="/"
          className="mt-6 inline-flex min-h-11 items-center rounded-md bg-hijau px-5 font-semibold text-kapur hover:bg-tanah"
        >
          Kembali ke halaman awal
        </Link>
      </div>
    </main>
  )
}
