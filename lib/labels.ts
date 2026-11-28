// Bin and shelf labels for the DYMO LabelWriter 550 / 550 Turbo.
// Labels open in their own window sized to the DYMO label, then the browser's
// print dialog sends them to the DYMO.

import { barcodeFor, barcodeSvg, escapeXml } from "./barcode"

export interface LabelSize {
  id: string
  name: string
  widthIn: number // long side, as the label reads
  heightIn: number
}

// Genuine DYMO labels (the 550 only prints on DYMO-brand labels).
export const LABEL_SIZES: LabelSize[] = [
  { id: "30252", name: "30252 Address, 1-1/8\" x 3-1/2\"", widthIn: 3.5, heightIn: 1.125 },
  { id: "30336", name: "30336 Multipurpose, 1\" x 2-1/8\"", widthIn: 2.125, heightIn: 1 },
  { id: "30334", name: "30334 Multipurpose, 2-1/4\" x 1-1/4\"", widthIn: 2.25, heightIn: 1.25 },
  { id: "30256", name: "30256 Shipping, 2-5/16\" x 4\"", widthIn: 4, heightIn: 2.3125 },
]

export interface LabelData {
  name: string
  code: string // what the barcode holds: a UPC, or the vendor item #
  tickets?: number
  copies: number
}

export interface LabelOptions {
  size: LabelSize
  showTickets: boolean
  showName: boolean
}

export function canBarcode(code: string): boolean {
  try {
    return code.trim().length > 0 && barcodeFor(code).bits.length > 0
  } catch {
    return false
  }
}

function labelHtml(l: LabelData, o: LabelOptions): string {
  const { widthIn: W, heightIn: H } = o.size
  const tall = H >= 2
  const ticketW = o.showTickets && l.tickets ? (tall ? W * 0.32 : W * 0.3) : 0
  const nameSize = Math.max(7, Math.min(tall ? 16 : 10, H * 9))
  const ticketSize = Math.min(H * (tall ? 30 : 34), ticketW * 22)
  const code = barcodeFor(l.code)
  const readable =
    code.kind === "UPC-A" ? `${code.text[0]} ${code.text.slice(1, 6)} ${code.text.slice(6, 11)} ${code.text[11]}` : code.text
  return `
<div class="label">
  ${
    ticketW
      ? `<div class="tix" style="width:${ticketW}in"><div class="num" style="font-size:${ticketSize}pt">${l.tickets!.toLocaleString()}</div><div class="word">TICKETS</div></div>`
      : ""
  }
  <div class="main">
    ${o.showName ? `<div class="name" style="font-size:${nameSize}pt">${escapeXml(l.name)}</div>` : ""}
    <div class="bars">${barcodeSvg(l.code, { showText: false })}</div>
    <div class="digits">${escapeXml(readable)}</div>
  </div>
</div>`
}

export function buildLabelsPage(labels: LabelData[], o: LabelOptions): string {
  const { widthIn: W, heightIn: H } = o.size
  const body = labels
    .filter((l) => canBarcode(l.code))
    .flatMap((l) => Array.from({ length: Math.max(1, Math.round(l.copies)) }, () => labelHtml(l, o)))
    .join("")
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Outta Boundz labels</title>
<style>
  @page { size: ${W}in ${H}in; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; font-family: Arial, Helvetica, sans-serif; color: #000; }
  .label { width: ${W}in; height: ${H}in; padding: 0.06in 0.1in; display: flex; gap: 0.08in; align-items: stretch;
           overflow: hidden; page-break-after: always; break-after: page; }
  .tix { display: flex; flex-direction: column; justify-content: center; align-items: center; border-right: 1.5pt solid #000; padding-right: 0.06in; }
  .tix .num { font-weight: 900; line-height: 1; }
  .tix .word { font-size: 6pt; font-weight: 700; letter-spacing: 0.08em; margin-top: 2pt; }
  .main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .name { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.15; }
  .bars { flex: 1; min-height: 0; padding-top: 2pt; }
  .bars svg { width: 100%; height: 100%; display: block; }
  .digits { font-size: 7pt; text-align: center; letter-spacing: 0.05em; line-height: 1.1; }
  @media screen {
    body { background: #e5e7eb; padding: 16px; }
    .label { background: #fff; margin: 0 auto 12px; box-shadow: 0 1px 3px rgba(0,0,0,.2); }
    .help { max-width: 520px; margin: 0 auto 16px; font-size: 14px; line-height: 1.4; }
  }
  @media print { .help { display: none; } }
</style></head>
<body>
<div class="help">
  <b>Print settings for the DYMO LabelWriter 550 Turbo:</b> Printer: DYMO LabelWriter 550 Turbo · Paper size: ${escapeXml(o.size.name.split(",")[0])} ·
  Margins: None · Scale: 100 · Headers and footers: off. If the label prints sideways, set Layout to Landscape.
</div>
${body}
<script>window.onload = function () { setTimeout(function () { window.print() }, 300) }</script>
</body></html>`
}

/** Opens the labels in a new window and brings up the print dialog. */
export function printLabels(labels: LabelData[], o: LabelOptions): boolean {
  const win = window.open("", "_blank", "width=700,height=800")
  if (!win) return false
  win.document.open()
  win.document.write(buildLabelsPage(labels, o))
  win.document.close()
  return true
}
