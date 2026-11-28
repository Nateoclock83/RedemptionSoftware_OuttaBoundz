// Looks up a vendor item number on the vendor's website and returns its UPC.
// Rhode Island Novelty's site search answers with JSON that includes each
// product's UPC, so we can fill UPCs in without anyone scanning them.

export interface VendorProduct {
  sku: string
  upc: string
  name: string
  url: string
}

const RINCO = "https://rinovelty.com"

export async function lookupRinco(sku: string): Promise<VendorProduct | null> {
  const res = await fetch(`${RINCO}/search?term=${encodeURIComponent(sku)}`, {
    headers: {
      Accept: "application/json, text/javascript, */*; q=0.01",
      "X-Requested-With": "XMLHttpRequest",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    },
    cache: "no-store",
  })
  if (!res.ok) throw new Error(`rinovelty.com answered ${res.status}`)
  const type = res.headers.get("content-type") || ""
  if (!type.includes("json")) throw new Error("rinovelty.com didn't answer with product data")
  const body = (await res.json()) as { data?: { results?: Array<{ sku?: string; upc?: string; name?: string; href?: string }> } }
  const hit = body.data?.results?.find((r) => (r.sku || "").toUpperCase() === sku.toUpperCase())
  if (!hit) return null
  return {
    sku: hit.sku!,
    upc: (hit.upc || "").replace(/\D/g, ""),
    name: (hit.name || "").replace(/\s+/g, " ").trim(),
    url: hit.href ? RINCO + hit.href : "",
  }
}
