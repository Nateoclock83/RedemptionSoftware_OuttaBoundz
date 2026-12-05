// Code 128 barcode encoder (no dependencies).
// Encodes the exact string stored in inventory so a scan returns the same code
// the POS / Intercard already knows — works for UPCs and letter SKUs alike.
// Uses Code C for long digit runs (keeps barcodes short) and Code B otherwise.

const PATTERNS: string[] = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
]

const START_B = 104
const START_C = 105
const CODE_B = 100
const CODE_C = 99
const STOP = 106

const isDigit = (c: string) => c >= "0" && c <= "9"

function digitRun(s: string, i: number): number {
  let n = 0
  while (i + n < s.length && isDigit(s[i + n])) n++
  return n
}

/** Returns symbol values (start .. checksum, without stop). Throws on unsupported chars. */
export function encodeCode128Values(text: string): number[] {
  for (const ch of text) {
    const code = ch.charCodeAt(0)
    if (code < 32 || code > 126) throw new Error(`Unsupported character "${ch}" in barcode`)
  }
  const values: number[] = []
  let set: "B" | "C"
  let i = 0

  const firstRun = digitRun(text, 0)
  if (firstRun >= 4) {
    set = "C"
    values.push(START_C)
  } else {
    set = "B"
    values.push(START_B)
  }

  while (i < text.length) {
    const run = digitRun(text, i)
    if (set === "C") {
      if (run >= 2) {
        values.push(parseInt(text.substr(i, 2), 10))
        i += 2
        continue
      }
      values.push(CODE_B)
      set = "B"
    }
    // set B: switch to C for a long even-able digit run
    const remaining = text.length - i
    if (run >= 6 || (run >= 4 && run === remaining)) {
      // keep an odd leading digit in B so C gets an even count
      if (run % 2 === 1) {
        values.push(text.charCodeAt(i) - 32)
        i += 1
      }
      values.push(CODE_C)
      set = "C"
      continue
    }
    values.push(text.charCodeAt(i) - 32)
    i += 1
  }

  let sum = values[0]
  for (let k = 1; k < values.length; k++) sum += values[k] * k
  values.push(sum % 103)
  return values
}

/** Bar/space module widths, starting with a bar. */
export function code128Modules(text: string): number[] {
  const values = encodeCode128Values(text)
  values.push(STOP)
  const widths: number[] = []
  for (const v of values) for (const d of PATTERNS[v]) widths.push(Number(d))
  return widths
}

/** Builds an SVG path ("M x 0 h w v H h -w Z ...") for the bars, in module units. */
export function code128Path(text: string, height = 50): { d: string; width: number } {
  const widths = code128Modules(text)
  let x = 0
  let d = ""
  widths.forEach((w, idx) => {
    if (idx % 2 === 0) d += `M${x} 0h${w}v${height}h-${w}Z`
    x += w
  })
  return { d, width: x }
}
