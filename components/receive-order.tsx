"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { AlertTriangle, Barcode, Download, FileUp, Plus, Printer, RotateCcw, Search, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { buildDpl, costEach, parseDpl, type DplHeader, type OrderItem } from "@/lib/dpl"
import { parseRincoInvoice } from "@/lib/invoice-parser"
import { applyCatalog, knownUpcs, loadCatalog, rememberItems } from "@/lib/catalog"
import { isValidUpcA, makeStoreUpc } from "@/lib/barcode"
import {
  DEFAULT_SETTINGS,
  guessCategory,
  loadSettings,
  placementHint,
  quoteTickets,
  type PricingSettings,
} from "@/lib/pricing"

type Vendor = "RINCO" | "AA" | "OTHER"

interface OrderDraft {
  vendor: Vendor
  header: DplHeader
  extraCostPct: number // shipping + tax as a share of the item subtotal
  items: OrderItem[]
}

const DRAFT_KEY = "outtaBoundzReceiveOrderDraft"

const VENDORS: { id: Vendor; label: string; code: string; upload: string }[] = [
  { id: "RINCO", label: "Rhode Island Novelty", code: "RINCO", upload: "Invoice PDF or photo" },
  { id: "AA", label: "A&A Global", code: "SFFCPA", upload: "DPL file from A&A" },
  { id: "OTHER", label: "Other / type it in", code: "", upload: "" },
]

const emptyDraft = (vendor: Vendor = "RINCO"): OrderDraft => ({
  vendor,
  header: { vendorCode: VENDORS.find((v) => v.id === vendor)!.code, orderNumber: "" },
  extraCostPct: 0,
  items: [],
})

const money = (n: number) => `$${n.toFixed(2)}`

export default function ReceiveOrder() {
  const [settings, setSettings] = useState<PricingSettings>(DEFAULT_SETTINGS)
  const [draft, setDraft] = useState<OrderDraft>(emptyDraft())
  const [status, setStatus] = useState<string>("")
  const [error, setError] = useState<string>("")
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const loaded = useRef(false)

  // Load rules and any unfinished order from this browser.
  useEffect(() => {
    setSettings(loadSettings())
    try {
      const saved = localStorage.getItem(DRAFT_KEY)
      if (saved) setDraft(JSON.parse(saved))
    } catch {
      /* ignore a broken draft */
    }
    loaded.current = true
  }, [])

  useEffect(() => {
    if (loaded.current) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
  }, [draft])

  const costForPricing = (item: OrderItem, extraPct = draft.extraCostPct) =>
    costEach(item) * (settings.addShippingToCost ? 1 + extraPct : 1)

  const price = (item: OrderItem, extraPct = draft.extraCostPct): OrderItem => {
    const category = item.category || guessCategory(item.name, costEach(item))
    if (item.ticketsLocked) return { ...item, category }
    return { ...item, category, tickets: quoteTickets(costForPricing({ ...item }, extraPct), category, item.fastSeller, settings).tickets }
  }

  /** Items with no UPC get an in-store one, so loose prizes (bouncy balls, bins) can be scanned. */
  const withStoreUpcs = (items: OrderItem[]): OrderItem[] => {
    const used = [...knownUpcs(), ...items.map((x) => x.upc).filter(Boolean)]
    return items.map((it) => {
      if (it.upc || !(it.itemNumber || it.name)) return it
      const upc = makeStoreUpc(it.itemNumber || it.name, used)
      used.push(upc)
      return { ...it, upc, upcSource: "store" as const }
    })
  }

  /**
   * Vendor UPCs come first: look each item up on the vendor's site. Anything not
   * found keeps (or later gets) an in-store UPC.
   */
  const fillVendorUpcs = async (items: OrderItem[], vendor: Vendor): Promise<{ items: OrderItem[]; found: number; failed: boolean }> => {
    if (vendor !== "RINCO") return { items, found: 0, failed: false }
    const skus = items.filter((it) => it.itemNumber && it.upcSource !== "vendor").map((it) => it.itemNumber)
    if (skus.length === 0) return { items, found: 0, failed: false }
    try {
      const res = await fetch("/api/vendor-upc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendor, skus }),
      })
      if (!res.ok) throw new Error()
      const { results, errors } = (await res.json()) as {
        results: Record<string, { upc: string; name: string } | null>
        errors: Record<string, string>
      }
      let found = 0
      const out = items.map((it) => {
        const hit = results[it.itemNumber.toUpperCase()]
        if (!hit || !isValidUpcA(hit.upc) || it.upcSource === "vendor") return it
        found++
        const replacedStore = it.upcSource === "store" && it.upc && it.upc !== hit.upc
        return {
          ...it,
          upc: hit.upc,
          upcSource: "vendor" as const,
          name: hit.name || it.name,
          needsCheck: replacedStore
            ? [it.needsCheck, `Now uses the vendor UPC instead of our code ${it.upc}. Change it in Intercard and reprint its bin label.`]
                .filter(Boolean)
                .join(" ")
            : it.needsCheck,
        }
      })
      return { items: out, found, failed: Object.keys(errors).length === skus.length }
    } catch {
      return { items, found: 0, failed: true }
    }
  }

  const lookUpOne = async (it: OrderItem) => {
    setStatus(`Looking up ${it.itemNumber}…`)
    const { items, found, failed } = await fillVendorUpcs([{ ...it, upcSource: it.upcSource === "vendor" ? undefined : it.upcSource }], draft.vendor)
    if (found) updateItem(it.id, { upc: items[0].upc, upcSource: "vendor", name: items[0].name, needsCheck: items[0].needsCheck })
    setStatus(found ? `Found the vendor UPC for ${it.itemNumber}.` : failed ? "Couldn't reach rinovelty.com. Try again or scan the UPC." : `No UPC listed for ${it.itemNumber}. Scan it, or keep our code.`)
  }

  const setItems = (items: OrderItem[]) => setDraft((d) => ({ ...d, items }))

  const updateItem = (id: string, patch: Partial<OrderItem>) => {
    setDraft((d) => ({
      ...d,
      items: d.items.map((it) => (it.id === id ? price({ ...it, ...patch }) : it)),
    }))
  }

  const chooseVendor = (vendor: Vendor) => {
    if (draft.items.length > 0 && !confirm("Start a new order? The items below will be cleared.")) return
    setError("")
    setStatus("")
    setDraft(emptyDraft(vendor))
  }

  const handleFile = async (file: File) => {
    setError("")
    setBusy(true)
    const catalog = loadCatalog()
    try {
      if (draft.vendor === "AA" || file.name.toLowerCase().endsWith(".dpl")) {
        const { header, items } = parseDpl(await file.text())
        if (items.length === 0) throw new Error("No items found in that DPL file.")
        setDraft((d) => ({
          ...d,
          header: { vendorCode: header.vendorCode || d.header.vendorCode, orderNumber: header.orderNumber },
          extraCostPct: 0,
          items: items.map((it) => price(applyCatalog(it, catalog), 0)),
        }))
        setStatus(`Read ${items.length} items. A&A's ticket prices are kept; press ↺ on a row to use the house price instead.`)
      } else {
        const { readInvoiceText } = await import("@/lib/ocr")
        const text = await readInvoiceText(file, setStatus)
        const inv = parseRincoInvoice(text)
        if (inv.items.length === 0) throw new Error("Couldn't find any item lines. Try a clearer scan or photo.")
        const extra = inv.subtotal && inv.subtotal > 0 ? ((inv.shipping ?? 0) + (inv.tax ?? 0)) / inv.subtotal : 0
        const read = inv.items.reduce((s, it) => s + it.packs * it.packCost, 0)
        const totalsMatch = inv.subtotal === null || Math.abs(read - inv.subtotal) < 0.02
        setStatus("Looking up vendor UPCs on rinovelty.com…")
        const looked = await fillVendorUpcs(
          inv.items.map((it) => price(applyCatalog(it, catalog), extra)),
          draft.vendor,
        )
        const items = settings.autoStoreUpc ? withStoreUpcs(looked.items) : looked.items
        const ours = items.filter((it) => it.upcSource === "store").length
        setDraft((d) => ({
          ...d,
          header: { ...d.header, orderNumber: inv.invoiceNumber || d.header.orderNumber },
          extraCostPct: extra,
          items,
        }))
        setStatus(
          `Read ${inv.items.length} items (${money(read)}).` +
            (totalsMatch ? " Matches the invoice subtotal." : ` Invoice subtotal is ${money(inv.subtotal!)}: a line was misread or missed.`) +
            (looked.failed
              ? " Couldn't reach rinovelty.com for UPCs, so items got our own codes. Use the search button on a row to try again."
              : ` Vendor UPCs found for ${looked.found}` + (ours ? `; ${ours} got our own code.` : ".")),
        )
        if (!totalsMatch || inv.unreadLines.length > 0) {
          setError(
            (totalsMatch ? "" : "The items don't add up to the invoice subtotal. Compare with the paper invoice. ") +
              (inv.unreadLines.length ? `Couldn't read: ${inv.unreadLines.join(" | ")}. Add these with "Add item".` : ""),
          )
        }
      }
    } catch (e: any) {
      setError(e?.message || "Something went wrong reading that file.")
      setStatus("")
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  const addItem = () => {
    setItems([
      ...draft.items,
      {
        id: `new-${Date.now()}`,
        itemNumber: "",
        upc: "",
        name: "",
        unitType: "INNER",
        packs: 1,
        piecesPerPack: 12,
        packCost: 0,
        category: "RET",
        fastSeller: false,
        tickets: 0,
        ticketsLocked: false,
      },
    ])
  }

  const problems = useMemo(
    () =>
      draft.items.flatMap((it) => {
        const p: string[] = []
        const label = it.itemNumber || it.name || "A new item"
        if (!it.name.trim()) p.push(`${label}: needs a name`)
        if (!it.upc.trim() && !it.itemNumber.trim()) p.push(`${label}: needs a UPC or item #`)
        if (it.upc.length === 12 && !isValidUpcA(it.upc)) p.push(`${label}: UPC was misread, scan it again`)
        if (!(it.packCost > 0)) p.push(`${label}: needs a pack cost`)
        if (!(it.piecesPerPack > 0) || !(it.packs > 0)) p.push(`${label}: check packs and pieces`)
        if (!(it.tickets > 0)) p.push(`${label}: needs a ticket price`)
        return p
      }),
    [draft.items],
  )

  const totals = useMemo(() => {
    const pieces = draft.items.reduce((s, it) => s + it.packs * it.piecesPerPack, 0)
    const cost = draft.items.reduce((s, it) => s + it.packs * it.packCost, 0)
    return { pieces, cost }
  }, [draft.items])

  const download = () => {
    if (problems.length) return
    const items = settings.autoStoreUpc ? withStoreUpcs(draft.items) : draft.items
    if (items !== draft.items) setItems(items)
    const content = buildDpl(draft.header, items)
    const blob = new Blob([content], { type: "text/plain" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    const base = [draft.header.vendorCode || "ORDER", draft.header.orderNumber || new Date().toISOString().slice(0, 10)]
      .join("_")
      .replace(/[^A-Za-z0-9_-]/g, "")
    a.href = url
    a.download = `${base}.dpl`
    a.click()
    URL.revokeObjectURL(url)
    rememberItems(items)
    setStatus(`Saved ${a.download}. Import it in Intercard. Item details are remembered for next time.`)
  }

  const vendor = VENDORS.find((v) => v.id === draft.vendor)!

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>1. Who is the order from?</CardTitle>
          <CardDescription>Pick the vendor, then load the invoice. Ticket prices are worked out for you.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {VENDORS.map((v) => (
              <Button key={v.id} variant={draft.vendor === v.id ? "default" : "outline"} onClick={() => chooseVendor(v.id)}>
                {v.label}
              </Button>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label htmlFor="vendorCode">Vendor code (DPL)</Label>
              <Input
                id="vendorCode"
                value={draft.header.vendorCode}
                onChange={(e) => setDraft((d) => ({ ...d, header: { ...d.header, vendorCode: e.target.value } }))}
              />
            </div>
            <div>
              <Label htmlFor="orderNumber">Invoice / order #</Label>
              <Input
                id="orderNumber"
                value={draft.header.orderNumber}
                onChange={(e) => setDraft((d) => ({ ...d, header: { ...d.header, orderNumber: e.target.value } }))}
              />
            </div>
            {vendor.upload && (
              <div className="flex items-end">
                <input
                  ref={fileRef}
                  type="file"
                  className="hidden"
                  accept={draft.vendor === "AA" ? ".dpl,.txt,.csv" : "application/pdf,image/*,.dpl"}
                  onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
                />
                <Button className="w-full" disabled={busy} onClick={() => fileRef.current?.click()}>
                  <FileUp className="mr-2 h-4 w-4" />
                  {busy ? "Reading…" : `Load ${vendor.upload}`}
                </Button>
              </div>
            )}
          </div>

          {status && <p className="text-sm text-gray-700">{status}</p>}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          {draft.extraCostPct > 0 && (
            <p className="text-sm text-gray-500">
              Shipping and tax add {Math.round(draft.extraCostPct * 100)}% to this invoice.{" "}
              {settings.addShippingToCost ? "That's included in the ticket prices." : "Ticket prices use the item cost only (see Pricing Rules)."}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Check the items</CardTitle>
          <CardDescription>
            Compare packs and prices with the invoice. Yellow rows need a look. Type a ticket price to override it; ↺ puts the house
            price back. Tick "Fast seller" for prizes that fly off the shelf.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-[220px]">Item</TableHead>
                  <TableHead className="w-20">Packs</TableHead>
                  <TableHead className="w-20">Pcs / pack</TableHead>
                  <TableHead className="w-24">Pack cost</TableHead>
                  <TableHead className="w-20">Each</TableHead>
                  <TableHead className="min-w-[170px]">Category</TableHead>
                  <TableHead className="w-16">Fast seller</TableHead>
                  <TableHead className="w-28">Tickets</TableHead>
                  <TableHead className="min-w-[150px]">Where it goes</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {draft.items.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={10} className="text-center text-gray-500 py-8">
                      No items yet. Load an invoice or press "Add item".
                    </TableCell>
                  </TableRow>
                )}
                {draft.items.map((it) => (
                  <TableRow key={it.id} className={it.needsCheck ? "bg-yellow-50" : undefined}>
                    <TableCell className="align-top space-y-1">
                      <Input
                        placeholder="Item name"
                        value={it.name}
                        onChange={(e) => updateItem(it.id, { name: e.target.value })}
                      />
                      <div className="flex gap-1">
                        <Input
                          placeholder="Item #"
                          className="h-8 text-xs"
                          value={it.itemNumber}
                          onChange={(e) => updateItem(it.id, { itemNumber: e.target.value.toUpperCase() })}
                        />
                        <Input
                          placeholder="Scan vendor UPC"
                          title="Scan the barcode on the package or the vendor's bin tag"
                          className="h-8 text-xs"
                          value={it.upc}
                          onChange={(e) => {
                            const upc = e.target.value.replace(/\D/g, "")
                            updateItem(it.id, { upc, upcSource: upc ? "vendor" : undefined })
                          }}
                        />
                        {!it.upc && (it.itemNumber || it.name) && (
                          <button
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded border text-gray-600 hover:bg-gray-50"
                            title="Make an in-store UPC for this item"
                            onClick={() =>
                              updateItem(it.id, {
                                upc: makeStoreUpc(it.itemNumber || it.name, [...knownUpcs(), ...draft.items.map((x) => x.upc)]),
                                upcSource: "store",
                              })
                            }
                          >
                            <Barcode className="h-3 w-3" />
                          </button>
                        )}
                        {it.itemNumber && draft.vendor === "RINCO" && it.upcSource !== "vendor" && (
                          <button
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded border text-gray-600 hover:bg-gray-50"
                            title="Look up the vendor UPC on rinovelty.com"
                            onClick={() => lookUpOne(it)}
                          >
                            <Search className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                      {it.upcSource === "store" && (
                        <p className="text-xs text-blue-700">
                          Our own UPC (none found on the vendor's site): print a bin label. If the package has a barcode, scan it
                          into the UPC box instead.
                        </p>
                      )}
                      {it.upc.length === 12 && !isValidUpcA(it.upc) && (
                        <p className="text-xs text-red-700">This UPC doesn't check out. Scan it again.</p>
                      )}
                      {it.needsCheck && (
                        <p className="flex items-start gap-1 text-xs text-yellow-800">
                          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                          {it.needsCheck}{" "}
                          <button className="underline" onClick={() => updateItem(it.id, { needsCheck: undefined })}>
                            OK
                          </button>
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="align-top">
                      <Input
                        type="number"
                        min={0}
                        value={it.packs}
                        onChange={(e) => updateItem(it.id, { packs: Number(e.target.value) })}
                      />
                    </TableCell>
                    <TableCell className="align-top">
                      <Input
                        type="number"
                        min={1}
                        value={it.piecesPerPack}
                        onChange={(e) => {
                          const per = Number(e.target.value)
                          updateItem(it.id, { piecesPerPack: per, unitType: per === 1 ? "EACH" : it.unitType === "EACH" ? "INNER" : it.unitType })
                        }}
                      />
                    </TableCell>
                    <TableCell className="align-top">
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        value={it.packCost}
                        onChange={(e) => updateItem(it.id, { packCost: Number(e.target.value) })}
                      />
                    </TableCell>
                    <TableCell className="align-top pt-4 text-sm">{money(costEach(it))}</TableCell>
                    <TableCell className="align-top">
                      <select
                        className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                        value={it.category}
                        onChange={(e) => updateItem(it.id, { category: e.target.value })}
                      >
                        {settings.categories.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </TableCell>
                    <TableCell className="align-top pt-4 text-center">
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        checked={it.fastSeller}
                        onChange={(e) => updateItem(it.id, { fastSeller: e.target.checked })}
                      />
                    </TableCell>
                    <TableCell className="align-top">
                      <div className="flex items-center gap-1">
                        <Input
                          type="number"
                          min={0}
                          className={it.ticketsLocked ? "border-blue-400 font-semibold" : "font-semibold"}
                          value={it.tickets}
                          onChange={(e) => updateItem(it.id, { tickets: Number(e.target.value), ticketsLocked: true })}
                        />
                        {it.ticketsLocked && (
                          <button
                            title="Use the house price"
                            className="text-gray-500 hover:text-gray-900"
                            onClick={() => updateItem(it.id, { ticketsLocked: false })}
                          >
                            <RotateCcw className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                      {it.ticketsLocked && <p className="mt-1 text-xs text-blue-700">Set by hand</p>}
                    </TableCell>
                    <TableCell className="align-top pt-4 text-sm">{placementHint(it.tickets, settings)}</TableCell>
                    <TableCell className="align-top pt-3">
                      <button
                        title="Remove"
                        className="text-gray-400 hover:text-red-600"
                        onClick={() => setItems(draft.items.filter((x) => x.id !== it.id))}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="outline" onClick={addItem}>
              <Plus className="mr-2 h-4 w-4" /> Add item
            </Button>
            <p className="text-sm text-gray-600">
              {draft.items.length} items · {totals.pieces.toLocaleString()} pieces · {money(totals.cost)} before shipping
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>3. Send it to Intercard</CardTitle>
          <CardDescription>Download the DPL file and import it in Intercard, the same way as A&A's file.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {problems.length > 0 && (
            <Alert>
              <AlertDescription>
                Fix these first:
                <ul className="mt-1 list-disc pl-5">
                  {problems.slice(0, 8).map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                  {problems.length > 8 && <li>…and {problems.length - 8} more</li>}
                </ul>
              </AlertDescription>
            </Alert>
          )}
          <div className="flex flex-wrap gap-2">
            <Button disabled={draft.items.length === 0 || problems.length > 0} onClick={download}>
              <Download className="mr-2 h-4 w-4" /> Download DPL
            </Button>
            <Button variant="outline" asChild>
              <Link href="/labels">
                <Printer className="mr-2 h-4 w-4" /> Print bin labels
              </Link>
            </Button>
            <Button variant="ghost" onClick={() => draft.items.length && confirm("Clear this order?") && setDraft(emptyDraft(draft.vendor))}>
              Clear order
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
