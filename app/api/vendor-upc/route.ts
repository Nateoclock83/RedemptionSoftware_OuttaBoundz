import { NextResponse } from "next/server"
import { lookupRinco, type VendorProduct } from "@/lib/vendor-lookup"

export const dynamic = "force-dynamic"

// POST { vendor: "RINCO", skus: ["GW-NINWA", ...] }
// -> { results: { [sku]: { upc, name, url } | null }, errors: { [sku]: message } }
export async function POST(req: Request) {
  const { vendor, skus } = (await req.json().catch(() => ({}))) as { vendor?: string; skus?: string[] }
  if (vendor !== "RINCO") return NextResponse.json({ error: "Only Rhode Island Novelty lookups are set up" }, { status: 400 })
  const list = [...new Set((skus || []).map((s) => String(s).trim().toUpperCase()).filter(Boolean))].slice(0, 100)

  const results: Record<string, VendorProduct | null> = {}
  const errors: Record<string, string> = {}
  // A few at a time so we don't hammer their site.
  const queue = [...list]
  const worker = async () => {
    while (queue.length) {
      const sku = queue.shift()!
      try {
        results[sku] = await lookupRinco(sku)
      } catch (e: any) {
        errors[sku] = e?.message || "lookup failed"
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, list.length) }, worker))
  return NextResponse.json({ results, errors })
}
