// ─────────────────────────────────────────────────────────────────────────────
// Outta Boundz ticket pricing rules: THE ONE PLACE TO CHANGE THEM
//
// Every screen in this app (DPL Export, Quick Entry, Redemption Manager) uses
// this file, so a prize always gets the same ticket price no matter where an
// employee enters it.
//
// These rules mirror the thresholds set up on A&A Global's "My Ticket Values"
// page (Jan 2027): 300 tickets per $1, then rounded to a clean number that
// matches the printed ticket tags. Change them here and on A&A together.
// ─────────────────────────────────────────────────────────────────────────────

/** Tickets a guest spends for every $1 the prize cost us. */
export const TICKETS_PER_DOLLAR = 300

export interface TicketRule {
  /** The rule applies to prizes that cost up to this much each (in dollars). */
  maxCost: number
  /** Ticket prices in this range are rounded UP to the next multiple of this. */
  roundTo: number
  /** Plain-English label shown to employees. */
  label: string
}

/** Ordered from cheapest to most expensive. The last rule covers everything above it. */
export const TICKET_RULES: TicketRule[] = [
  { maxCost: 0.1, roundTo: 5, label: "Up to 10¢" },
  { maxCost: 0.5, roundTo: 25, label: "11¢ – 50¢" },
  { maxCost: 1, roundTo: 50, label: "51¢ – $1" },
  { maxCost: 2, roundTo: 100, label: "$1.01 – $2" },
  { maxCost: 5, roundTo: 250, label: "$2.01 – $5" },
  { maxCost: 10, roundTo: 500, label: "$5.01 – $10" },
  { maxCost: 50, roundTo: 2500, label: "$10.01 – $50" },
  { maxCost: Number.POSITIVE_INFINITY, roundTo: 5000, label: "Over $50" },
]

/** The smallest ticket price any prize can have. */
export const MIN_TICKETS = 5

export interface TicketCalculation {
  /** Final ticket price to put in the DPL file and on the tag. */
  tickets: number
  /** Cost × 300 before rounding. */
  rawTickets: number
  /** The rule that was used. */
  rule: TicketRule
  /** One-line explanation an employee can read. */
  explanation: string
}

const money = (n: number) => `$${n.toFixed(2)}`

/**
 * Work out the ticket price for ONE prize from what ONE prize cost us.
 * Example: 0.42 → 126 raw tickets → rounded up to the next 25 → 150.
 */
export function calculateTickets(unitCost: number): TicketCalculation {
  const cost = Number.isFinite(unitCost) && unitCost > 0 ? unitCost : 0
  // Round the raw number to 2 decimals first so float noise (e.g. 0.1 × 300 =
  // 30.000000000000004) can't bump a price up a whole step.
  const rawTickets = Math.round(cost * TICKETS_PER_DOLLAR * 100) / 100
  // Match the rule on whole cents, same as the price tag.
  const cents = Math.round(cost * 100)
  const rule = TICKET_RULES.find((r) => cents <= Math.round(r.maxCost * 100)) ?? TICKET_RULES[TICKET_RULES.length - 1]
  const tickets = Math.max(MIN_TICKETS, Math.ceil(rawTickets / rule.roundTo) * rule.roundTo)

  const explanation =
    cost === 0
      ? "Enter what one prize cost to see its ticket price."
      : `${money(cost)} × ${TICKETS_PER_DOLLAR} = ${Math.round(rawTickets).toLocaleString("en-US")} tickets → rounded up to the next ${rule.roundTo.toLocaleString("en-US")} = ${tickets.toLocaleString("en-US")} tickets`

  return { tickets, rawTickets, rule, explanation }
}

/** Shortcut when you only need the number. */
export function ticketValueForCost(unitCost: number): number {
  return calculateTickets(unitCost).tickets
}

/** Cost of ONE prize when you only know the pack price and how many are in it. */
export function costPerPrize(packCost: number, prizesInPack: number): number {
  if (!Number.isFinite(packCost) || !Number.isFinite(prizesInPack) || prizesInPack <= 0) return 0
  return packCost / prizesInPack
}
