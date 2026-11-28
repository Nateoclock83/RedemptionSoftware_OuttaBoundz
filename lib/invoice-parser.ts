// Turns the text of a Rhode Island Novelty invoice (read off the PDF with OCR)
// into order lines. Anything the parser is unsure about is flagged so staff can
// check it against the paper invoice.

import type { OrderItem } from "./dpl"

export interface ParsedInvoice {
  invoiceNumber: string
  items: OrderItem[]
  subtotal: number | null
  tax: number | null
  shipping: number | null
  unreadLines: string[] // lines that look like items but could not be read
}

// Pieces in one unit of measure when the description doesn't say "NNCT".
const UOM_PIECES: Record<string, number> = { DZ: 12, DZC: 12, DZCD: 12, DZCDI: 12, DOZ: 12, GR: 144, EA: 1, PC: 1, EACH: 1 }

const ITEM_LINE =
  /^([A-Z0-9]{2}-[A-Z0-9]{3,8})\s+(\d+)\S*\s+([A-Za-z]{2,8})\S*\s+\d+\S*\s+(.+?)\s+(\d+\.\d{2})\s+(\d+\.\d{2})\s*$/

const money = (s: string | undefined) => (s ? Number(s.replace(/[$,\s]/g, "")) : null)

function fixOcr(line: string): string {
  return line
    .replace(/[|\]}~`_]/g, " ") // stray box lines and specks read as | ] } ~ ` _
    .replace(/\s+/g, " ")
    .trim()
}

export function parseRincoInvoice(text: string): ParsedInvoice {
  const out: ParsedInvoice = { invoiceNumber: "", items: [], subtotal: null, tax: null, shipping: null, unreadLines: [] }

  const inv = text.match(/\bIN\d{6,8}\b/)
  if (inv) out.invoiceNumber = inv[0]
  out.subtotal = money(text.match(/Item Subtotal\s*\$?\s*([\d,]+\.\d{2})/i)?.[1])
  out.tax = money(text.match(/sales tax\s*\$?\s*([\d,]+\.\d{2})/i)?.[1])
  out.shipping = money(text.match(/Shipping\s*&\s*Handling\s*\$?\s*([\d,]+\.\d{2})/i)?.[1])

  text.split(/\r?\n/).forEach((rawLine, i) => {
    const line = fixOcr(rawLine)
    const m = line.match(ITEM_LINE)
    if (!m) {
      if (/^[A-Z]{2}-[A-Z0-9]{3,}/.test(line)) out.unreadLines.push(rawLine.trim())
      return
    }
    const [, itemNumber, qtyStr, uomRaw, descRaw, priceStr, extStr] = m
    const uom = uomRaw.toUpperCase()
    const packs = Number(qtyStr)
    const packCost = Number(priceStr)
    const ext = Number(extStr)

    // Description ends with the vendor's case/location code like "24/16" — drop it.
    let desc = descRaw.replace(/\s+\d+\/\d+\S*\s*$/, "").replace(/^[*=\s]+|[*=\s]+$/g, "").trim()
    // OCR sometimes adds a stray ")" at the end; drop it unless it closes a "(".
    while (desc.endsWith(")") && (desc.match(/\(/g)?.length ?? 0) < (desc.match(/\)/g)?.length ?? 0)) {
      desc = desc.slice(0, -1).trim()
    }

    const checks: string[] = []
    const ct = desc.match(/(\d+)\s*(?:CT|PC|PCS)\b/i)
    let per = ct ? Number(ct[1]) : UOM_PIECES[uom]
    if (!per) {
      per = 1
      checks.push(`How many pieces in one ${uom}? Set "Pcs/pack".`)
    }
    if (Math.abs(packs * packCost - ext) > 0.02) checks.push("Qty x price doesn't match the invoice total. Check qty and price.")

    out.items.push({
      id: `inv-${i}-${itemNumber}`,
      itemNumber,
      upc: "",
      name: desc,
      unitType: per === 1 ? "EACH" : "INNER",
      packs,
      piecesPerPack: per,
      packCost,
      category: "",
      fastSeller: false,
      tickets: 0,
      ticketsLocked: false,
      needsCheck: checks.join(" ") || undefined,
    })
  })
  return out
}
