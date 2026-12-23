import type { RecordingCameraCount } from "../../../lib/recordings";

// Tanggal dari server sudah tanggal lokal RT; format sebagai UTC supaya tidak bergeser sehari.
const weekday = new Intl.DateTimeFormat("id-ID", {
  weekday: "short",
  timeZone: "UTC",
});
const dayMonth = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

function PerHari({ days, totals }: { days: string[]; totals: number[] }) {
  const max = Math.max(...totals, 1);
  const last = days.length - 1;
  return (
    <div className="rounded-md border border-garis bg-permukaan p-3">
      <h3 className="text-sm font-semibold">Per hari</h3>
      <ol
        aria-label="Kejadian per hari, 7 hari"
        className="mt-3 grid h-36 grid-cols-7 items-end gap-2"
      >
        {days.map((d, i) => {
          const n = totals[i];
          const label = `${weekday.format(asDate(d))} ${dayMonth.format(asDate(d))}: ${n} kejadian`;
          return (
            // Bisa difokus supaya angkanya muncul juga saat diketuk di HP atau lewat keyboard.
            <li
              key={d}
              tabIndex={0}
              aria-label={label}
              className="group flex h-full flex-col items-center gap-1.5 rounded-sm outline-offset-2 focus-visible:outline-2 focus-visible:outline-lampu"
            >
              <div
                aria-hidden="true"
                className="flex min-h-0 w-full flex-1 items-end justify-center pt-5"
              >
                <div
                  className={`relative w-full max-w-10 rounded-t-sm ${n > 0 ? "bg-lampu" : "bg-garis"} ${i === last ? "" : "opacity-80 group-hover:opacity-100"}`}
                  style={{
                    height: n > 0 ? `max(3px, ${(n / max) * 100}%)` : "1px",
                  }}
                >
                  <span
                    className={`absolute inset-x-0 bottom-full mb-1 text-center font-osd text-xs text-teks ${i === last ? "" : "invisible group-hover:visible group-focus:visible"}`}
                  >
                    {n}
                  </span>
                </div>
              </div>
              <span
                aria-hidden="true"
                className={`text-xs ${i === last ? "font-semibold text-teks" : "text-teks-redup"}`}
              >
                {i === last ? "Hari ini" : weekday.format(asDate(d))}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function PerKamera({ cameras }: { cameras: RecordingCameraCount[] }) {
  const sorted = [...cameras].sort(
    (a, b) => b.week - a.week || a.name.localeCompare(b.name, "id"),
  );
  const max = Math.max(...sorted.map((c) => c.week), 1);
  return (
    <div className="rounded-md border border-garis bg-permukaan p-3">
      <h3 className="text-sm font-semibold">Per kamera</h3>
      <ul aria-label="Kejadian per kamera, 7 hari" className="mt-3 space-y-3">
        {sorted.map((c) => (
          <li key={c.id}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate text-teks">{c.name}</span>
              <span className="shrink-0 text-teks-redup">
                <span className="font-osd text-teks">{c.week}</span> · {c.today}{" "}
                hari ini
              </span>
            </div>
            <div aria-hidden="true" className="mt-1 h-2 rounded-sm bg-white/5">
              <div
                className={`h-full rounded-sm ${c.week > 0 ? "bg-lampu" : ""}`}
                style={{
                  width: c.week > 0 ? `max(4px, ${(c.week / max) * 100}%)` : 0,
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Jumlah kejadian 7 hari terakhir: total per hari dan per kamera yang boleh dilihat. */
export function GrafikKejadian({
  days,
  cameras,
}: {
  days: string[];
  cameras: RecordingCameraCount[];
}) {
  const totals = days.map((_, i) =>
    cameras.reduce((sum, c) => sum + (c.daily[i] ?? 0), 0),
  );
  const week = totals.reduce((a, b) => a + b, 0);

  if (days.length === 0 || cameras.length === 0) return null;
  if (week === 0)
    return (
      <p className="text-sm text-teks-redup">
        Belum ada kejadian dalam 7 hari terakhir.
      </p>
    );

  return (
    <>
      <div className="grid gap-3 lg:grid-cols-2">
        <PerHari days={days} totals={totals} />
        <PerKamera cameras={cameras} />
      </div>
      {/* sr-only di pembungkus, bukan di tabel: tabel tetap selebar isinya dan melebarkan halaman. */}
      <div className="sr-only">
        <table>
          <caption>Kejadian per hari dan per kamera</caption>
          <thead>
            <tr>
              <th scope="col">Tanggal</th>
              {cameras.map((c) => (
                <th key={c.id} scope="col">
                  {c.name}
                </th>
              ))}
              <th scope="col">Semua kamera</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d, i) => (
              <tr key={d}>
                <th scope="row">{dayMonth.format(asDate(d))}</th>
                {cameras.map((c) => (
                  <td key={c.id}>{c.daily[i] ?? 0}</td>
                ))}
                <td>{totals[i]}</td>
              </tr>
            ))}
            <tr>
              <th scope="row">Total</th>
              {cameras.map((c) => (
                <td key={c.id}>{c.week}</td>
              ))}
              <td>{week}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}
