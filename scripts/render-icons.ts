// Render ikon PNG dari public/favicon.svg. Jalankan: bun scripts/render-icons.ts
import { Resvg } from '@resvg/resvg-js'
import { readFileSync, writeFileSync } from 'node:fs'

const svg = readFileSync('public/favicon.svg', 'utf8')

for (const size of [192, 512]) {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng()
  writeFileSync(`public/icon-${size}.png`, png)
  console.log(`public/icon-${size}.png`, png.length, 'byte')
}
