"use client"

import { calculateTickets, TICKET_RULES, TICKETS_PER_DOLLAR } from "@/lib/ticket-rules"

const fmt = (n: number) => n.toLocaleString("en-US")

/** Big, plain-English ticket price readout for the entry forms. */
export function TicketPriceResult({ unitCost }: { unitCost: number }) {
  const has = Number.isFinite(unitCost) && unitCost > 0
  const calc = calculateTickets(has ? unitCost : 0)

  return (
    <div className="rounded-lg border-2 border-emerald-600 bg-emerald-50 p-4" aria-live="polite">
      <div className="text-sm font-semibold uppercase tracking-wide text-emerald-800">Ticket price</div>
      <div className="mt-1 text-4xl font-extrabold text-gray-900">
        {has ? `${fmt(calc.tickets)} tickets` : "—"}
      </div>
      <p className="mt-2 text-sm text-gray-700">{calc.explanation}</p>
      {has && (
        <p className="mt-1 text-sm text-gray-700">
          Print the <strong>{fmt(calc.tickets)}</strong> ticket tag for this prize.
        </p>
      )}
    </div>
  )
}

/** Fold-out cheat sheet that explains the rules in plain words. */
export function TicketRulesCheatSheet() {
  return (
    <details className="rounded-lg border bg-white p-4 text-sm">
      <summary className="cursor-pointer font-semibold text-gray-900">
        How ticket prices work (tap to open)
      </summary>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-gray-700">
        <li>
          Find what <strong>one</strong> prize cost us. If you only have the pack price, divide it by how many
          prizes are in the pack. The form does this for you.
        </li>
        <li>
          Multiply by <strong>{TICKETS_PER_DOLLAR}</strong>. Every $1 of prize costs a guest {TICKETS_PER_DOLLAR}{" "}
          tickets.
        </li>
        <li>Round up to a clean number using the table below, so it matches a printed ticket tag.</li>
      </ol>
      <table className="mt-3 w-full border-collapse text-left">
        <thead>
          <tr className="border-b">
            <th className="py-1 pr-2 font-semibold">One prize cost</th>
            <th className="py-1 pr-2 font-semibold">Round up to the next</th>
            <th className="py-1 font-semibold">Example</th>
          </tr>
        </thead>
        <tbody>
          {TICKET_RULES.map((r, i) => {
            const prev = i === 0 ? 0 : TICKET_RULES[i - 1].maxCost
            const sample = Number.isFinite(r.maxCost) ? Math.round(((prev + r.maxCost) / 2) * 100) / 100 : prev * 1.5
            const c = calculateTickets(sample)
            return (
              <tr key={r.label} className="border-b last:border-0">
                <td className="py-1 pr-2">{r.label}</td>
                <td className="py-1 pr-2">{fmt(r.roundTo)}</td>
                <td className="py-1 text-gray-600">
                  ${sample.toFixed(2)} → {fmt(c.tickets)}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="mt-3 text-gray-700">
        <strong>Hot seller?</strong> A manager can raise the ticket price on an item so it stays on the shelf longer.
        Use the edit button on the item and type in the custom ticket price.
      </p>
    </details>
  )
}
