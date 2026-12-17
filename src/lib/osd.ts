const pad = (n: number) => String(n).padStart(2, '0')

/** Format waktu seperti teks di rekaman DVR: DD-MM-YYYY HH:MM:SS. */
export function formatOsdTime(d: Date): string {
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
