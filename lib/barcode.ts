// Barcodes for bin and shelf labels, drawn as SVG (no extra packages).
//
// - UPC-A for 12-digit codes (real product UPCs and the in-store codes we make).
// - Code 128 for anything else, e.g. a vendor item number like "POOPB" that is
//   already the item's code in Intercard.
//
// In-store UPCs start with "2". That number system is reserved for codes a store
// makes for itself, so they never clash with a real product's UPC.

const L_CODES = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"]
const R_CODES = L_CODES.map((c) => c.replace(/./g, (b) => (b === "0" ? "1" : "0")))

/** Check digit for the first 11 digits of a UPC-A. */
export function upcCheckDigit(first11: string): number {
  let sum = 0
  for (let i = 0; i < 11; i++) sum += Number(first11[i]) * (i % 2 === 0 ? 3 : 1)
  return (10 - (sum % 10)) % 10
}

export function isValidUpcA(code: string): boolean {
  return /^\d{12}$/.test(code) && upcCheckDigit(code.slice(0, 11)) === Number(code[11])
}

function fnv1a(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

/**
 * Makes an in-store UPC from an item number or name. The same item always gets
 * the same code, on any device, so a reprinted label still scans as the same item.
 * Pass codes already in use to avoid the (very rare) case of two items matching.
 */
export function makeStoreUpc(seed: string, inUse: Iterable<string> = []): string {
  const taken = new Set(inUse)
  const base = seed.trim().toUpperCase() || String(Date.now())
  for (let salt = 0; salt < 1000; salt++) {
    const n = fnv1a(salt ? `${base}#${salt}` : base) % 10_000_000_000
    const first11 = "2" + String(n).padStart(10, "0")
    const code = first11 + upcCheckDigit(first11)
    if (!taken.has(code)) return code
  }
  throw new Error("Could not make a free barcode number")
}

/** Bars for a UPC-A as a string of 1s (black) and 0s (white), one per module. */
export function upcABits(code: string): string {
  if (!isValidUpcA(code)) throw new Error(`Not a valid UPC-A: ${code}`)
  let bits = "101"
  for (let i = 0; i < 6; i++) bits += L_CODES[Number(code[i])]
  bits += "01010"
  for (let i = 6; i < 12; i++) bits += R_CODES[Number(code[i])]
  return bits + "101"
}

// Code 128 bar/space widths for values 0-106.
const C128 = [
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

/** Bars for Code 128 (set B: letters, digits and common symbols). */
export function code128Bits(text: string): string {
  const values = [104] // Start B
  for (const ch of text) {
    const v = ch.charCodeAt(0) - 32
    if (v < 0 || v > 94) throw new Error(`Can't put "${ch}" in a barcode`)
    values.push(v)
  }
  const check = values.reduce((sum, v, i) => sum + v * (i === 0 ? 1 : i), 0) % 103
  values.push(check, 106)
  let bits = ""
  for (const v of values) {
    const widths = C128[v]
    for (let i = 0; i < widths.length; i++) bits += (i % 2 === 0 ? "1" : "0").repeat(Number(widths[i]))
  }
  return bits
}

export type BarcodeKind = "UPC-A" | "CODE128"

export function barcodeFor(code: string): { kind: BarcodeKind; bits: string; text: string } {
  const clean = code.trim()
  if (isValidUpcA(clean)) return { kind: "UPC-A", bits: upcABits(clean), text: clean }
  return { kind: "CODE128", bits: code128Bits(clean), text: clean }
}

/**
 * SVG for a barcode. Width and height are in the SVG's own units; it scales to
 * whatever size the label gives it. Includes the quiet zones scanners need.
 */
export function barcodeSvg(code: string, opts: { height?: number; showText?: boolean } = {}): string {
  const { kind, bits, text } = barcodeFor(code)
  const quiet = kind === "UPC-A" ? 9 : 10
  const barH = opts.height ?? 50
  const textH = opts.showText === false ? 0 : 11
  const width = bits.length + quiet * 2
  let rects = ""
  let i = 0
  while (i < bits.length) {
    if (bits[i] === "1") {
      let j = i
      while (bits[j] === "1") j++
      rects += `<rect x="${quiet + i}" y="0" width="${j - i}" height="${barH}"/>`
      i = j
    } else i++
  }
  const label =
    textH > 0
      ? `<text x="${width / 2}" y="${barH + 10}" font-family="Arial, Helvetica, sans-serif" font-size="10" text-anchor="middle">${escapeXml(
          kind === "UPC-A" ? `${text[0]} ${text.slice(1, 6)} ${text.slice(6, 11)} ${text[11]}` : text,
        )}</text>`
      : ""
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${barH + textH}" preserveAspectRatio="none" shape-rendering="crispEdges"><rect width="${width}" height="${barH + textH}" fill="#fff"/><g fill="#000">${rects}</g>${label}</svg>`
}

export function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)
}
