// House pricing rules for Outta Boundz redemption prizes.
//
// How a ticket price is worked out:
//   1. Start from the cost of ONE piece (pack cost / pieces in the pack).
//   2. Multiply by the category's markup. 1 ticket = 1 cent, so a 3x markup
//      means 300 tickets for every $1 of cost.
//   3. "Fast seller" items get an extra boost so they stay on the shelf longer.
//   4. Round to a price the room actually uses:
//      - small prizes go to the closest counter-bin label (10, 15, 25 ... 150),
//        but never below the bin floor markup;
//      - everything else rounds UP to a clean wall price (25s, then 100s, ...).
//
// These defaults match what A&A Global puts in its DPL files (about 300 tickets
// per $1 for normal prizes and about 500 per $1 for electronics/licensed items).

export type CategoryCode = "BTB" | "SUP" | "RET" | "PLK" | "SOW" | "RED"

export interface Category {
  code: CategoryCode
  label: string
  multiplier: number
}

export interface WallStep {
  upTo: number // applies to prices up to and including this many tickets
  step: number
}

export interface PricingSettings {
  categories: Category[]
  binLabels: number[]
  binFloorMultiplier: number
  wallSteps: WallStep[]
  fastSellerBoost: number // 0.25 = +25%
  addShippingToCost: boolean
  autoStoreUpc: boolean // give every item without a UPC an in-store UPC when an invoice is loaded
}

export const DEFAULT_SETTINGS: PricingSettings = {
  categories: [
    { code: "BTB", label: "Bin toy (small counter prize)", multiplier: 3 },
    { code: "SUP", label: "Bouncy ball", multiplier: 3 },
    { code: "RET", label: "Toy / wall prize", multiplier: 3 },
    { code: "PLK", label: "Plush", multiplier: 3 },
    { code: "SOW", label: "Premium (electronics, licensed)", multiplier: 5 },
    { code: "RED", label: "Candy", multiplier: 3 },
  ],
  binLabels: [10, 15, 25, 30, 50, 75, 100, 150],
  binFloorMultiplier: 2.5,
  wallSteps: [
    { upTo: 1000, step: 25 },
    { upTo: 2000, step: 100 },
    { upTo: 3000, step: 200 },
    { upTo: 10000, step: 500 },
    { upTo: Number.POSITIVE_INFINITY, step: 1000 },
  ],
  fastSellerBoost: 0.25,
  addShippingToCost: false,
  autoStoreUpc: true,
}

const STORAGE_KEY = "outtaBoundzPricingSettings"

export function loadSettings(): PricingSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_SETTINGS
    const saved = JSON.parse(raw) as Partial<PricingSettings>
    return {
      ...DEFAULT_SETTINGS,
      ...saved,
      // Infinity does not survive JSON, so the last step is always open-ended.
      wallSteps: (saved.wallSteps ?? DEFAULT_SETTINGS.wallSteps).map((s, i, all) => ({
        upTo: i === all.length - 1 ? Number.POSITIVE_INFINITY : Number(s.upTo),
        step: Number(s.step),
      })),
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveSettings(settings: PricingSettings) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
}

export function resetSettings() {
  window.localStorage.removeItem(STORAGE_KEY)
}

export function categoryFor(code: string, settings: PricingSettings = DEFAULT_SETTINGS): Category {
  return (
    settings.categories.find((c) => c.code === code) ??
    settings.categories.find((c) => c.code === "RET") ??
    DEFAULT_SETTINGS.categories[2]
  )
}

function roundWall(raw: number, settings: PricingSettings): number {
  const step = (settings.wallSteps.find((s) => raw <= s.upTo) ?? settings.wallSteps[settings.wallSteps.length - 1]).step
  // Small tolerance so 449.9999 from floating-point maths does not become 475.
  return Math.ceil(raw / step - 1e-9) * step
}

export interface TicketQuote {
  tickets: number
  raw: number // before rounding
  zone: "bin" | "wall"
}

/** Ticket price for one piece that cost `unitCost` dollars. */
export function quoteTickets(
  unitCost: number,
  categoryCode: string,
  fastSeller = false,
  settings: PricingSettings = DEFAULT_SETTINGS,
): TicketQuote {
  if (!Number.isFinite(unitCost) || unitCost <= 0) return { tickets: 0, raw: 0, zone: "bin" }
  const category = categoryFor(categoryCode, settings)
  const boost = fastSeller ? 1 + settings.fastSellerBoost : 1
  const raw = unitCost * 100 * category.multiplier * boost

  const labels = [...settings.binLabels].sort((a, b) => a - b)
  const topBin = labels[labels.length - 1] ?? 0
  if (labels.length > 0 && raw <= topBin) {
    // Closest bin label; ties go up.
    let best = labels[0]
    for (const label of labels) {
      if (Math.abs(label - raw) <= Math.abs(best - raw)) best = label
    }
    // Never sell a bin prize for less than the floor markup.
    const floor = unitCost * 100 * settings.binFloorMultiplier
    if (best < floor - 1e-9) {
      const higher = labels.find((l) => l >= floor - 1e-9)
      if (higher === undefined) return { tickets: roundWall(floor, settings), raw, zone: "wall" }
      best = higher
    }
    return { tickets: best, raw, zone: "bin" }
  }
  return { tickets: roundWall(raw, settings), raw, zone: "wall" }
}

/** Convenience for the older screens: a normal toy at the house markup. */
export function standardTickets(unitCost: number): number {
  return quoteTickets(unitCost, "RET", false, loadSettings()).tickets
}

/** Plain-English hint for where the prize goes in the redemption room. */
export function placementHint(tickets: number, settings: PricingSettings = DEFAULT_SETTINGS): string {
  if (tickets <= 0) return ""
  if (settings.binLabels.includes(tickets)) return `Counter bin marked ${tickets}`
  return `Wall: tag it ${tickets.toLocaleString()}`
}

/** First guess at a category from the item description. Staff can change it. */
export function guessCategory(description: string, unitCost: number): CategoryCode {
  const d = description.toUpperCase()
  if (/EARBUD|HEADPHONE|SPEAKER|BLUETOOTH|ELECTRONIC|WATCH|LED |DOODLE BOARD|LAMP/.test(d)) return "SOW"
  if (/SONIC|TMNT|NINJA TURTLE|POKEMON|POKÉMON|MARVEL|DISNEY|STITCH|DC COMICS|JUSTICE LEAGUE|HARRY POTTER|MINECRAFT|HELLO KITTY|PAW PATROL/.test(d))
    return unitCost < 0.5 ? "BTB" : "SOW"
  if (/BOUNCE|SUPER ?BALL/.test(d)) return "SUP"
  if (/PLUSH/.test(d)) return "PLK"
  if (/CANDY|LOLLIPOP|GUM\b|TAFFY/.test(d)) return "RED"
  if (unitCost < 0.5) return "BTB"
  return "RET"
}
