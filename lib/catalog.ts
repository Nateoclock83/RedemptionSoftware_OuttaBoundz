// Remembers what staff decided about each vendor item (UPC, category, fast seller,
// a hand-set ticket price) so the next order of the same item fills itself in.
// Saved in this browser; use Pricing Rules > Backup to move it to another device.

import type { OrderItem } from "./dpl"

export interface CatalogEntry {
  upc?: string
  upcSource?: "vendor" | "store"
  category?: string
  fastSeller?: boolean
  lockedTickets?: number // only set when someone typed the ticket price
  tickets?: number // last ticket price used, for reprinting labels
  name?: string
  updated: string
}

const STORAGE_KEY = "outtaBoundzItemCatalog"

export function loadCatalog(): Record<string, CatalogEntry> {
  if (typeof window === "undefined") return {}
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "{}")
  } catch {
    return {}
  }
}

export function saveCatalog(catalog: Record<string, CatalogEntry>) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(catalog))
}

const key = (itemNumber: string) => itemNumber.trim().toUpperCase()

/** Fill an imported line with anything remembered about the same item. */
export function applyCatalog(item: OrderItem, catalog: Record<string, CatalogEntry>): OrderItem {
  const entry = item.itemNumber ? catalog[key(item.itemNumber)] : undefined
  if (!entry) return item
  return {
    ...item,
    upc: item.upc || entry.upc || "",
    upcSource: item.upc ? item.upcSource : entry.upc ? entry.upcSource : item.upcSource,
    category: entry.category || item.category,
    fastSeller: entry.fastSeller ?? item.fastSeller,
    ...(entry.lockedTickets ? { tickets: entry.lockedTickets, ticketsLocked: true } : {}),
  }
}

/** Remember the decisions on these lines for next time. */
export function rememberItems(items: OrderItem[]) {
  const catalog = loadCatalog()
  const now = new Date().toISOString()
  for (const it of items) {
    if (!it.itemNumber) continue
    catalog[key(it.itemNumber)] = {
      upc: it.upc || undefined,
      upcSource: it.upc ? it.upcSource : undefined,
      category: it.category,
      fastSeller: it.fastSeller,
      lockedTickets: it.ticketsLocked ? it.tickets : undefined,
      tickets: it.tickets,
      name: it.name,
      updated: now,
    }
  }
  saveCatalog(catalog)
}

/** Save a code made on the Labels page so the item keeps it next time. */
export function rememberUpc(itemNumber: string, upc: string, extra: Partial<CatalogEntry> = {}) {
  if (!itemNumber.trim()) return
  const catalog = loadCatalog()
  const k = key(itemNumber)
  catalog[k] = { ...catalog[k], ...extra, upc, upcSource: "store", updated: new Date().toISOString() }
  saveCatalog(catalog)
}

/** Every UPC this device knows about, so a new store code never repeats one. */
export function knownUpcs(): string[] {
  return Object.values(loadCatalog())
    .map((e) => e.upc)
    .filter((u): u is string => !!u)
}
