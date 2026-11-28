// Intercard DPL files, in the same layout A&A Global sends.
//
// Line 1 (header):  00-<VENDOR CODE>,<ORDER / INVOICE NUMBER>
// Each item line:   code,ITEM#-Name,unitType,totalPieces,packCost,ticketsEach,piecesPerPack,costEach,category
//   code         UPC barcode if known, otherwise the vendor's item number
//   unitType     EACH (sold one at a time), INNER (a pack/bag/dozen), CASE (a kit)
//   totalPieces  every piece received (packs x pieces per pack)

export interface OrderItem {
  id: string
  itemNumber: string // vendor item # (e.g. JK-CREWA)
  upc: string // barcode if known; blank = use the item number
  upcSource?: "vendor" | "store" // vendor = from the package or the vendor's bin tag; store = we made it
  name: string
  unitType: "EACH" | "INNER" | "CASE"
  packs: number
  piecesPerPack: number
  packCost: number
  category: string
  fastSeller: boolean
  tickets: number
  ticketsLocked: boolean // true = someone typed the ticket price; keep it
  needsCheck?: string // why the importer was unsure, shown to staff
}

export interface DplHeader {
  vendorCode: string
  orderNumber: string
}

export const costEach = (item: Pick<OrderItem, "packCost" | "piecesPerPack">) =>
  item.piecesPerPack > 0 ? item.packCost / item.piecesPerPack : 0

/** Numbers the way A&A writes them: no trailing zeros, no leading 0 (".35", "14", "2.87"). */
export function dplNumber(n: number, decimals = 2): string {
  let s = (Math.round(n * 10 ** decimals) / 10 ** decimals).toFixed(decimals)
  s = s.replace(/\.?0+$/, "")
  if (s.startsWith("0.")) s = s.slice(1)
  if (s === "" || s === "0" || s === ".") return "0"
  return s
}

const clean = (s: string) => s.replace(/[,\r\n]+/g, " ").replace(/\s+/g, " ").trim()

export function buildDpl(header: DplHeader, items: OrderItem[]): string {
  const lines: string[] = []
  if (header.vendorCode.trim()) {
    lines.push(`00-${clean(header.vendorCode).toUpperCase()},${clean(header.orderNumber)}`)
  }
  for (const it of items) {
    const code = clean(it.upc) || clean(it.itemNumber)
    const name = it.itemNumber ? `${clean(it.itemNumber)}-${clean(it.name)}` : clean(it.name)
    lines.push(
      [
        code,
        name,
        it.unitType,
        String(Math.round(it.packs * it.piecesPerPack)),
        dplNumber(it.packCost),
        String(Math.round(it.tickets)),
        String(it.piecesPerPack),
        dplNumber(costEach(it)),
        it.category,
      ].join(","),
    )
  }
  return lines.join("\r\n") + "\r\n"
}

/** Read a DPL file (e.g. one A&A sent) back into order lines. */
export function parseDpl(text: string): { header: DplHeader; items: OrderItem[] } {
  const header: DplHeader = { vendorCode: "", orderNumber: "" }
  const items: OrderItem[] = []
  text.split(/\r?\n/).forEach((line, i) => {
    const cols = line.split(",").map((c) => c.trim())
    if (cols.length === 2 && cols[0].startsWith("00-")) {
      header.vendorCode = cols[0].slice(3)
      header.orderNumber = cols[1]
      return
    }
    if (cols.length < 9) return
    const [code, fullName, unitType, totalPieces, packCost, tickets, perPack, , category] = cols
    const dash = fullName.indexOf("-")
    // "ITEM#-Name": the item number is the part before the first dash, if it has no spaces.
    const maybeItem = dash > 0 ? fullName.slice(0, dash) : ""
    const itemNumber = maybeItem && !/\s/.test(maybeItem) ? maybeItem : ""
    const name = itemNumber ? fullName.slice(dash + 1) : fullName
    const per = Number(perPack) || 1
    items.push({
      id: `dpl-${i}-${code}`,
      itemNumber,
      upc: code !== itemNumber ? code : "",
      upcSource: code !== itemNumber ? "vendor" : undefined,
      name,
      unitType: (["EACH", "INNER", "CASE"].includes(unitType) ? unitType : "INNER") as OrderItem["unitType"],
      packs: (Number(totalPieces) || 0) / per,
      piecesPerPack: per,
      packCost: Number(packCost) || 0,
      category: category || "RET",
      fastSeller: false,
      tickets: Number(tickets) || 0,
      ticketsLocked: true, // keep the vendor's ticket price unless staff ask for the house price
    })
  })
  return { header, items }
}
