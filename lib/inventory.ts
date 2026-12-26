// Inventory loading for the label printer.
// Default data ships with the app (lib/inventory-data.json, built from the
// Intercard inventory export). Staff can load a newer export (.xlsx or .csv)
// from the Print Labels page; it is kept in this browser's localStorage.

import defaultInventory from "./inventory-data.json"

export interface InventoryItem {
  id: string
  name: string
  barcode: string
  tickets: number
  department: string
}

export const DEFAULT_INVENTORY = defaultInventory as InventoryItem[]
const STORAGE_KEY = "labelInventory"
const STORAGE_META_KEY = "labelInventoryMeta"

export interface InventoryMeta {
  source: string
  loadedAt: string
}

export function loadSavedInventory(): { items: InventoryItem[]; meta: InventoryMeta | null } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const meta = localStorage.getItem(STORAGE_META_KEY)
    if (raw) {
      const items = JSON.parse(raw) as InventoryItem[]
      if (Array.isArray(items) && items.length) {
        return { items, meta: meta ? (JSON.parse(meta) as InventoryMeta) : null }
      }
    }
  } catch {
    // fall through to the built-in list
  }
  return { items: DEFAULT_INVENTORY, meta: null }
}

export function saveInventory(items: InventoryItem[], source: string) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    localStorage.setItem(STORAGE_META_KEY, JSON.stringify({ source, loadedAt: new Date().toISOString() }))
  } catch {
    // storage full or blocked — the list still works for this session
  }
}

export function resetInventory() {
  try {
    localStorage.removeItem(STORAGE_KEY)
    localStorage.removeItem(STORAGE_META_KEY)
  } catch {
    // ignore
  }
}

// ---------- Parsing an uploaded export ----------

const clean = (v: unknown) =>
  String(v ?? "")
    .replace(/�/g, "")
    .replace(/\s+/g, " ")
    .trim()

function findColumn(headers: string[], candidates: string[]): number {
  const norm = headers.map((h) => h.toLowerCase().replace(/[^a-z]/g, ""))
  for (const c of candidates) {
    const idx = norm.indexOf(c)
    if (idx !== -1) return idx
  }
  for (const c of candidates) {
    const idx = norm.findIndex((h) => h.includes(c))
    if (idx !== -1) return idx
  }
  return -1
}

export function rowsToInventory(rows: string[][]): InventoryItem[] {
  const headerIdx = rows.findIndex((r) => r.some((c) => /description|barcode|upc/i.test(c)))
  if (headerIdx === -1) throw new Error("Couldn't find a header row with Description and UPC/Barcode columns.")
  const headers = rows[headerIdx].map((h) => clean(h))
  const nameCol = findColumn(headers, ["description", "productname", "name", "item"])
  const codeCol = findColumn(headers, ["upcbarcode", "barcode", "upc", "upccode", "sku"])
  const ticketCol = findColumn(headers, ["suggestedcouponvalue", "couponvalue", "ticketvalue", "tickets"])
  const deptCol = findColumn(headers, ["department"])
  if (nameCol === -1 || codeCol === -1) {
    throw new Error("The file needs a Description column and a UPC/Barcode column.")
  }

  const items: InventoryItem[] = []
  rows.slice(headerIdx + 1).forEach((r, i) => {
    const name = clean(r[nameCol])
    let barcode = clean(r[codeCol])
    // Numeric barcodes saved as numbers can come through in scientific notation
    if (/^\d+(\.\d+)?e\+\d+$/i.test(barcode)) barcode = BigInt(Math.round(Number(barcode))).toString()
    if (!name && !barcode) return
    const tickets = ticketCol === -1 ? 0 : Math.round(Number(clean(r[ticketCol]).replace(/,/g, "")) || 0)
    items.push({ id: String(i), name, barcode, tickets, department: deptCol === -1 ? "" : clean(r[deptCol]) })
  })
  if (!items.length) throw new Error("No items found in that file.")
  return items
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ""
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else inQuotes = false
      } else field += ch
    } else if (ch === '"') inQuotes = true
    else if (ch === ",") {
      row.push(field)
      field = ""
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++
      row.push(field)
      rows.push(row)
      row = []
      field = ""
    } else field += ch
  }
  if (field || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

// Minimal .xlsx reader: reads the first worksheet using the browser's
// built-in zip inflater (DecompressionStream), so no extra packages needed.
async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function unzip(buf: ArrayBuffer): Promise<Map<string, () => Promise<string>>> {
  const view = new DataView(buf)
  const bytes = new Uint8Array(buf)
  let eocd = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd === -1) throw new Error("That file isn't a valid .xlsx workbook.")
  const count = view.getUint16(eocd + 10, true)
  let ptr = view.getUint32(eocd + 16, true)
  const files = new Map<string, () => Promise<string>>()
  const decoder = new TextDecoder()
  for (let n = 0; n < count; n++) {
    const method = view.getUint16(ptr + 10, true)
    const compSize = view.getUint32(ptr + 20, true)
    const nameLen = view.getUint16(ptr + 28, true)
    const extraLen = view.getUint16(ptr + 30, true)
    const commentLen = view.getUint16(ptr + 32, true)
    const localOffset = view.getUint32(ptr + 42, true)
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen))
    ptr += 46 + nameLen + extraLen + commentLen

    const localNameLen = view.getUint16(localOffset + 26, true)
    const localExtraLen = view.getUint16(localOffset + 28, true)
    const start = localOffset + 30 + localNameLen + localExtraLen
    const data = bytes.subarray(start, start + compSize)
    files.set(name, async () => decoder.decode(method === 0 ? data : await inflateRaw(data)))
  }
  return files
}

function colIndex(ref: string): number {
  const letters = ref.replace(/[0-9]/g, "")
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

export async function parseXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const files = await unzip(buf)
  const parser = new DOMParser()

  const shared: string[] = []
  const sst = files.get("xl/sharedStrings.xml")
  if (sst) {
    const doc = parser.parseFromString(await sst(), "application/xml")
    for (const si of Array.from(doc.getElementsByTagName("si"))) {
      shared.push(Array.from(si.getElementsByTagName("t")).map((t) => t.textContent ?? "").join(""))
    }
  }

  // First sheet in workbook order
  let sheetPath = "xl/worksheets/sheet1.xml"
  const wb = files.get("xl/workbook.xml")
  const rels = files.get("xl/_rels/workbook.xml.rels")
  if (wb && rels) {
    const wbDoc = parser.parseFromString(await wb(), "application/xml")
    const relDoc = parser.parseFromString(await rels(), "application/xml")
    const first = wbDoc.getElementsByTagName("sheet")[0]
    const rid = first?.getAttribute("r:id") ?? first?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id")
    const rel = Array.from(relDoc.getElementsByTagName("Relationship")).find((r) => r.getAttribute("Id") === rid)
    const target = rel?.getAttribute("Target")
    if (target) sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target}`
  }
  const sheet = files.get(sheetPath)
  if (!sheet) throw new Error("Couldn't find a worksheet in that file.")

  const doc = parser.parseFromString(await sheet(), "application/xml")
  const rows: string[][] = []
  for (const r of Array.from(doc.getElementsByTagName("row"))) {
    const row: string[] = []
    for (const c of Array.from(r.getElementsByTagName("c"))) {
      const idx = colIndex(c.getAttribute("r") ?? "")
      const type = c.getAttribute("t")
      let value = ""
      if (type === "inlineStr") {
        value = Array.from(c.getElementsByTagName("t")).map((t) => t.textContent ?? "").join("")
      } else {
        const v = c.getElementsByTagName("v")[0]?.textContent ?? ""
        value = type === "s" ? shared[Number(v)] ?? "" : v
      }
      if (idx >= 0) row[idx] = value
    }
    rows.push(Array.from(row, (v) => v ?? ""))
  }
  return rows
}

export async function parseInventoryFile(file: File): Promise<InventoryItem[]> {
  if (/\.xlsx$/i.test(file.name)) return rowsToInventory(await parseXlsx(await file.arrayBuffer()))
  if (/\.(csv|txt)$/i.test(file.name)) return rowsToInventory(parseCsv(await file.text()))
  throw new Error("Please choose an .xlsx or .csv file. (For a vendor .dpl file, use Upload vendor DPL.)")
}

// ---------- Vendor DPL files ----------
// Same file the vendor sends for Intercard. Line 1 is "00-VENDOR,ORDER#"; each
// item line is: UPC,Description,UnitType,Qty,TotalCost,TicketValue,ItemsPerUnit,UnitCost,Type

export interface DplItem {
  barcode: string
  name: string
  tickets: number
  quantity: number
  type: string
}

export interface DplFile {
  vendor: string
  order: string
  items: DplItem[]
}

export function parseDpl(text: string): DplFile {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  let vendor = ""
  let order = ""
  const items: DplItem[] = []
  for (const line of lines) {
    const f = line.split(",").map((x) => x.trim())
    if (/^00-/.test(f[0])) {
      vendor = f[0].slice(3)
      order = f[1] ?? ""
      continue
    }
    if (f.length < 9) continue // not an item line
    // Description may itself contain commas: it's everything between the UPC and the last 7 fields
    const tail = f.slice(-7)
    const name = clean(f.slice(1, f.length - 7).join(","))
    const barcode = clean(f[0])
    if (!barcode) continue
    items.push({
      barcode,
      name,
      quantity: Number(tail[1]) || 0,
      tickets: Math.round(Number(tail[3]) || 0),
      type: tail[6] ?? "",
    })
  }
  if (!items.length) throw new Error("No items found in that DPL file.")
  return { vendor, order, items }
}

export interface MergeResult {
  inventory: InventoryItem[]
  added: InventoryItem[]
  updated: InventoryItem[]
}

/** Adds new items and updates the name/ticket value of ones already in inventory (matched by barcode). */
export function mergeDpl(inventory: InventoryItem[], dpl: DplFile): MergeResult {
  const next = inventory.map((it) => ({ ...it }))
  const byCode = new Map(next.map((it) => [it.barcode.toLowerCase(), it]))
  const added: InventoryItem[] = []
  const updated: InventoryItem[] = []
  let idSeq = Date.now()
  for (const d of dpl.items) {
    const existing = byCode.get(d.barcode.toLowerCase())
    if (existing) {
      existing.tickets = d.tickets
      if (d.name) existing.name = d.name
      updated.push(existing)
    } else {
      const item: InventoryItem = {
        id: `dpl-${idSeq++}`,
        name: d.name,
        barcode: d.barcode,
        tickets: d.tickets,
        department: "Redemption",
      }
      next.push(item)
      byCode.set(d.barcode.toLowerCase(), item)
      added.push(item)
    }
  }
  return { inventory: next, added, updated }
}

// ---------- Shared (server) inventory ----------
// "off" = server storage not set up; the page falls back to this browser only.
export type SharedStatus = "on" | "off" | "error"

export async function fetchSharedInventory(): Promise<{
  status: SharedStatus
  data: { items: InventoryItem[]; meta: InventoryMeta } | null
}> {
  try {
    const res = await fetch("/api/inventory", { cache: "no-store" })
    if (res.status === 501) return { status: "off", data: null }
    if (!res.ok) return { status: "error", data: null }
    const json = await res.json()
    const data = json?.data
    return { status: "on", data: data && Array.isArray(data.items) && data.items.length ? data : null }
  } catch {
    return { status: "error", data: null }
  }
}

export async function saveSharedInventory(items: InventoryItem[], source: string): Promise<SharedStatus> {
  try {
    const res = await fetch("/api/inventory", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items, source }),
    })
    if (res.status === 501) return "off"
    return res.ok ? "on" : "error"
  } catch {
    return "error"
  }
}

export async function clearSharedInventory(): Promise<SharedStatus> {
  try {
    const res = await fetch("/api/inventory", { method: "DELETE" })
    if (res.status === 501) return "off"
    return res.ok ? "on" : "error"
  } catch {
    return "error"
  }
}
