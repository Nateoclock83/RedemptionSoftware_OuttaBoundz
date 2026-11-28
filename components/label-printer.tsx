"use client"

import { useEffect, useMemo, useState } from "react"
import { Barcode, Plus, Printer, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { isValidUpcA, makeStoreUpc } from "@/lib/barcode"
import { knownUpcs, loadCatalog, rememberUpc, type CatalogEntry } from "@/lib/catalog"
import { LABEL_SIZES, canBarcode, printLabels } from "@/lib/labels"
import type { OrderItem } from "@/lib/dpl"

const DRAFT_KEY = "outtaBoundzReceiveOrderDraft"
const PREFS_KEY = "outtaBoundzLabelPrefs"

interface Row {
  key: string
  source: "order" | "saved" | "custom"
  storeUpc: boolean
  itemNumber: string
  name: string
  code: string
  tickets: number
  copies: number
  selected: boolean
}

export default function LabelPrinter() {
  const [rows, setRows] = useState<Row[]>([])
  const [sizeId, setSizeId] = useState("30252")
  const [showTickets, setShowTickets] = useState(true)
  const [showName, setShowName] = useState(true)
  const [filter, setFilter] = useState("")
  const [message, setMessage] = useState("")
  const [custom, setCustom] = useState({ name: "", tickets: "", code: "" })

  // Items from the order being received, then everything remembered on this device.
  useEffect(() => {
    try {
      const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}")
      if (prefs.sizeId) setSizeId(prefs.sizeId)
      if (typeof prefs.showTickets === "boolean") setShowTickets(prefs.showTickets)
      if (typeof prefs.showName === "boolean") setShowName(prefs.showName)
    } catch {}

    const list: Row[] = []
    const seen = new Set<string>()
    try {
      const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null")
      for (const it of (draft?.items ?? []) as OrderItem[]) {
        const k = (it.itemNumber || it.name).toUpperCase()
        seen.add(k)
        list.push({
          key: `o-${it.id}`,
          source: "order",
          itemNumber: it.itemNumber,
          name: it.name,
          code: it.upc || it.itemNumber,
          storeUpc: it.upcSource === "store",
          tickets: it.tickets,
          copies: 1,
          // Our own codes need a label; items with a vendor UPC or tag usually don't.
          selected: it.upcSource === "store" || !it.upc,
        })
      }
    } catch {}
    const catalog = loadCatalog()
    for (const [itemNumber, e] of Object.entries(catalog) as [string, CatalogEntry][]) {
      if (seen.has(itemNumber)) continue
      list.push({
        key: `s-${itemNumber}`,
        source: "saved",
        itemNumber,
        name: e.name || itemNumber,
        code: e.upc || itemNumber,
        storeUpc: e.upcSource === "store",
        tickets: e.lockedTickets ?? e.tickets ?? 0,
        copies: 1,
        selected: false,
      })
    }
    setRows(list)
  }, [])

  useEffect(() => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ sizeId, showTickets, showName }))
  }, [sizeId, showTickets, showName])

  const size = LABEL_SIZES.find((s) => s.id === sizeId) ?? LABEL_SIZES[0]
  const update = (key: string, patch: Partial<Row>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)))

  const usedCodes = () => [...knownUpcs(), ...rows.map((r) => r.code)]

  const makeUpc = (row: Row) => {
    const upc = makeStoreUpc(row.itemNumber || row.name, usedCodes())
    update(row.key, { code: upc, storeUpc: true })
    if (row.itemNumber) rememberUpc(row.itemNumber, upc, { name: row.name, tickets: row.tickets })
    // Keep the order being received in step with the new code.
    if (row.source === "order") {
      try {
        const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null")
        if (draft?.items) {
          draft.items = draft.items.map((it: OrderItem) => (`o-${it.id}` === row.key ? { ...it, upc, upcSource: "store" } : it))
          localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
        }
      } catch {}
    }
  }

  const addCustom = () => {
    if (!custom.name.trim()) return setMessage("Give the label a name.")
    const code = custom.code.trim() || makeStoreUpc(custom.name, usedCodes())
    if (!canBarcode(code)) return setMessage("That code has characters a barcode can't hold.")
    setRows((r) => [
      {
        key: `c-${Date.now()}`,
        source: "custom",
        itemNumber: "",
        storeUpc: !custom.code.trim(),
        name: custom.name.trim(),
        code,
        tickets: Number(custom.tickets) || 0,
        copies: 1,
        selected: true,
      },
      ...r,
    ])
    setCustom({ name: "", tickets: "", code: "" })
    setMessage("")
  }

  const visible = useMemo(() => {
    const f = filter.trim().toLowerCase()
    return f ? rows.filter((r) => `${r.name} ${r.itemNumber} ${r.code}`.toLowerCase().includes(f)) : rows
  }, [rows, filter])

  const chosen = rows.filter((r) => r.selected && canBarcode(r.code))
  const count = chosen.reduce((s, r) => s + Math.max(1, r.copies), 0)

  const print = () => {
    if (!chosen.length) return setMessage("Tick the labels you want to print.")
    const ok = printLabels(
      chosen.map((r) => ({ name: r.name, code: r.code, tickets: r.tickets, copies: r.copies })),
      { size, showTickets, showName },
    )
    setMessage(ok ? "" : "Your browser blocked the print window. Allow pop-ups for this site and try again.")
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Label setup</CardTitle>
          <CardDescription>For the DYMO LabelWriter 550 Turbo. It only prints on genuine DYMO labels.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <div>
            <Label>Label</Label>
            <select
              className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
              value={sizeId}
              onChange={(e) => setSizeId(e.target.value)}
            >
              {LABEL_SIZES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <input type="checkbox" className="h-4 w-4" checked={showTickets} onChange={(e) => setShowTickets(e.target.checked)} />
            Show ticket price
          </label>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <input type="checkbox" className="h-4 w-4" checked={showName} onChange={(e) => setShowName(e.target.checked)} />
            Show item name
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Make a label for something else</CardTitle>
          <CardDescription>A mixed bin or a prize that isn't on an order. Leave the code blank to make a new barcode.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-4">
          <Input placeholder="Name (e.g. 25 Ticket Mix Bin)" value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} />
          <Input type="number" placeholder="Tickets" value={custom.tickets} onChange={(e) => setCustom({ ...custom, tickets: e.target.value })} />
          <Input placeholder="Code (optional)" value={custom.code} onChange={(e) => setCustom({ ...custom, code: e.target.value })} />
          <Button variant="outline" onClick={addCustom}>
            <Plus className="mr-2 h-4 w-4" /> Add label
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Choose labels</CardTitle>
          <CardDescription>
            Items with an in-store UPC are ticked: they came without a vendor tag, so they need one of these. Items already in
            Intercard under an item # (like A&A's POOPB) print that item # as a barcode, which scans as the same item. Press
            "Make UPC" only before that item's DPL goes into Intercard.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Input placeholder="Search name, item # or code" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={visible.length > 0 && visible.every((r) => r.selected)}
                      onChange={(e) => {
                        const keys = new Set(visible.map((r) => r.key))
                        setRows((rs) => rs.map((r) => (keys.has(r.key) ? { ...r, selected: e.target.checked } : r)))
                      }}
                    />
                  </TableHead>
                  <TableHead className="min-w-[200px]">Item</TableHead>
                  <TableHead className="min-w-[220px]">Barcode</TableHead>
                  <TableHead className="w-24">Tickets</TableHead>
                  <TableHead className="w-20">Copies</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-gray-500">
                      Nothing here yet. Load an order on Receive Order, or add a label above.
                    </TableCell>
                  </TableRow>
                )}
                {visible.map((r) => (
                  <TableRow key={r.key}>
                    <TableCell>
                      <input type="checkbox" className="h-4 w-4" checked={r.selected} onChange={(e) => update(r.key, { selected: e.target.checked })} />
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{r.name}</div>
                      <div className="text-xs text-gray-500">
                        {r.itemNumber}
                        {r.source === "order" ? " · this order" : r.source === "custom" ? " · custom" : ""}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Input className="h-8 text-xs" value={r.code} onChange={(e) => update(r.key, { code: e.target.value.trim() })} />
                        {!isValidUpcA(r.code) && (
                          <Button size="sm" variant="outline" onClick={() => makeUpc(r)} title="Make an in-store UPC">
                            <Barcode className="mr-1 h-3 w-3" /> Make UPC
                          </Button>
                        )}
                      </div>
                      <div className="mt-1 text-xs text-gray-500">
                        {!r.code ? "No code" : isValidUpcA(r.code) ? (r.storeUpc ? "In-store UPC (needs a label)" : "Vendor UPC") : canBarcode(r.code) ? "Item # barcode" : "Can't make a barcode from this"}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Input type="number" className="h-8" value={r.tickets} onChange={(e) => update(r.key, { tickets: Number(e.target.value) })} />
                    </TableCell>
                    <TableCell>
                      <Input type="number" min={1} className="h-8" value={r.copies} onChange={(e) => update(r.key, { copies: Number(e.target.value) })} />
                    </TableCell>
                    <TableCell>
                      {r.source === "custom" && (
                        <button className="text-gray-400 hover:text-red-600" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {message && (
            <Alert>
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}
          <Button onClick={print} disabled={count === 0}>
            <Printer className="mr-2 h-4 w-4" /> Print {count} label{count === 1 ? "" : "s"}
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
