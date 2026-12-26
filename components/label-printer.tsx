"use client"

import type React from "react"
import { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Minus, Plus, Printer, Search, Trash2, Upload, RotateCcw, X, PackagePlus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { code128Path } from "@/lib/barcode128"
import {
  type InventoryItem,
  type InventoryMeta,
  loadSavedInventory,
  parseInventoryFile,
  parseDpl,
  mergeDpl,
  resetInventory,
  saveInventory,
  type SharedStatus,
  fetchSharedInventory,
  saveSharedInventory,
  clearSharedInventory,
} from "@/lib/inventory"

// ---------- Label sizes (DYMO LabelWriter) ----------
// Width x height are as the label reads (landscape). Sizes are in inches.
interface LabelSize {
  id: string
  name: string
  width: number
  height: number
  nameSize: number // pt
  ticketSize: number // pt
  barcodeHeight: number // in
  codeTextSize: number // pt
}

const LABEL_SIZES: LabelSize[] = [
  { id: "30252", name: 'DYMO 30252 Address — 3-1/2" × 1-1/8"', width: 3.5, height: 1.125, nameSize: 10, ticketSize: 15, barcodeHeight: 0.4, codeTextSize: 7 },
  { id: "30336", name: 'DYMO 30336 Multipurpose — 2-1/8" × 1"', width: 2.125, height: 1, nameSize: 7.5, ticketSize: 11, barcodeHeight: 0.36, codeTextSize: 6 },
  { id: "30334", name: 'DYMO 30334 Multipurpose — 2-1/4" × 1-1/4"', width: 2.25, height: 1.25, nameSize: 8.5, ticketSize: 13, barcodeHeight: 0.46, codeTextSize: 6.5 },
  { id: "30330", name: 'DYMO 30330 Return Address — 2" × 3/4"', width: 2, height: 0.75, nameSize: 6.5, ticketSize: 9, barcodeHeight: 0.27, codeTextSize: 5.5 },
]

interface QueueEntry {
  key: string
  item: InventoryItem
  qty: number
  tickets: number
}

const SETTINGS_KEY = "labelPrinterSettings"
const QUEUE_KEY = "labelPrinterQueue"

// ---------- Barcode ----------
function Barcode({ value, height }: { value: string; height: number }) {
  const bars = useMemo(() => {
    try {
      return code128Path(value, 100)
    } catch {
      return null
    }
  }, [value])

  if (!value) return <div style={{ fontSize: "6pt", color: "#b91c1c" }}>No barcode on file</div>
  if (!bars) return <div style={{ fontSize: "6pt", color: "#b91c1c" }}>Barcode has unsupported characters</div>

  const quiet = 10
  return (
    <svg
      viewBox={`${-quiet} 0 ${bars.width + quiet * 2} 100`}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      // Cap the bar width so short codes don't stretch across the whole label
      style={{ width: `min(100%, ${((bars.width + quiet * 2) * 0.016).toFixed(3)}in)`, height: `${height}in`, display: "block", margin: "0 auto" }}
      aria-label={`Barcode ${value}`}
    >
      <path d={bars.d} fill="#000" />
    </svg>
  )
}

// ---------- One label ----------
function LabelFace({
  name,
  barcode,
  tickets,
  size,
  showTickets,
  showCode,
  edge,
}: {
  name: string
  barcode: string
  tickets: number
  size: LabelSize
  showTickets: boolean
  showCode: boolean
  edge: number
}) {
  return (
    <div
      style={{
        width: `${size.width}in`,
        height: `${size.height}in`,
        padding: `0.06in ${edge}in`,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: "#fff",
        color: "#000",
        fontFamily: "Arial, Helvetica, sans-serif",
        overflow: "hidden",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: "0.06in", minHeight: 0 }}>
        <div
          style={{
            flex: 1,
            fontSize: `${size.nameSize}pt`,
            fontWeight: 700,
            lineHeight: 1.1,
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            wordBreak: "break-word",
          }}
        >
          {name}
        </div>
        {showTickets && tickets > 0 && (
          <div style={{ textAlign: "right", lineHeight: 1, whiteSpace: "nowrap" }}>
            <div style={{ fontSize: `${size.ticketSize}pt`, fontWeight: 800 }}>{tickets.toLocaleString()}</div>
            <div style={{ fontSize: `${Math.max(5, size.nameSize - 2.5)}pt`, fontWeight: 700, letterSpacing: "0.05em" }}>
              TICKETS
            </div>
          </div>
        )}
      </div>
      <div>
        <Barcode value={barcode} height={size.barcodeHeight} />
        {showCode && barcode && (
          <div style={{ fontSize: `${size.codeTextSize}pt`, textAlign: "center", letterSpacing: "0.08em", lineHeight: 1.1 }}>
            {barcode}
          </div>
        )}
      </div>
    </div>
  )
}

// ---------- Page ----------
export default function LabelPrinter() {
  const [inventory, setInventory] = useState<InventoryItem[]>([])
  const [meta, setMeta] = useState<InventoryMeta | null>(null)
  const [query, setQuery] = useState("")
  const [queue, setQueue] = useState<QueueEntry[]>([])
  const [sizeId, setSizeId] = useState(LABEL_SIZES[0].id)
  const [showTickets, setShowTickets] = useState(true)
  const [showCode, setShowCode] = useState(true)
  // Extra space at the label ends — DYMO printers can't print right to the edge
  const [edge, setEdge] = useState(0.2)
  const [previewKey, setPreviewKey] = useState<string | null>(null)
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null)
  const [mounted, setMounted] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const dplRef = useRef<HTMLInputElement>(null)
  const [shared, setShared] = useState<SharedStatus | "loading">("loading")
  const [received, setReceived] = useState<{
    vendor: string
    order: string
    fileName: string
    added: InventoryItem[]
    updated: InventoryItem[]
  } | null>(null)

  const size = LABEL_SIZES.find((s) => s.id === sizeId) ?? LABEL_SIZES[0]

  // Load inventory, settings and any queue left from last time
  useEffect(() => {
    const { items, meta } = loadSavedInventory()
    setInventory(items)
    setMeta(meta)
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}")
      if (s.sizeId && LABEL_SIZES.some((l) => l.id === s.sizeId)) setSizeId(s.sizeId)
      if (typeof s.showTickets === "boolean") setShowTickets(s.showTickets)
      if (typeof s.showCode === "boolean") setShowCode(s.showCode)
      if (typeof s.edge === "number") setEdge(s.edge)
      const q = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]")
      if (Array.isArray(q)) setQueue(q)
    } catch {
      // ignore bad saved settings
    }
    setMounted(true)
    searchRef.current?.focus()

    // Then pull the shared list from the server so every computer matches
    fetchSharedInventory().then(async ({ status, data }) => {
      setShared(status)
      if (status !== "on") return
      if (data) {
        setInventory(data.items)
        setMeta(data.meta)
        saveInventory(data.items, data.meta.source)
      } else if (meta) {
        // Server is empty but this computer has uploads saved — share them
        setShared(await saveSharedInventory(items, meta.source))
      }
    })
  }, [])

  // Saves locally and to the server; reports if the server copy failed
  const persist = async (items: InventoryItem[], source: string) => {
    saveInventory(items, source)
    const status = await saveSharedInventory(items, source)
    setShared(status)
    return status
  }

  const sharedNote = (status: SharedStatus) =>
    status === "on"
      ? " Saved for all computers."
      : status === "off"
        ? " Saved on this computer only (shared storage isn't set up)."
        : " Couldn't reach the server — saved on this computer only."

  useEffect(() => {
    if (!mounted) return
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ sizeId, showTickets, showCode, edge }))
      localStorage.setItem(QUEUE_KEY, JSON.stringify(queue))
    } catch {
      // ignore
    }
  }, [mounted, sizeId, showTickets, showCode, edge, queue])

  // Search: every word must match the name or barcode. An exact barcode (scanned) goes first.
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const words = q.split(/\s+/)
    const matches = inventory.filter((it) => {
      const hay = `${it.name} ${it.barcode}`.toLowerCase()
      return words.every((w) => hay.includes(w))
    })
    matches.sort((a, b) => {
      const ax = a.barcode.toLowerCase() === q ? 0 : a.name.toLowerCase().startsWith(q) ? 1 : 2
      const bx = b.barcode.toLowerCase() === q ? 0 : b.name.toLowerCase().startsWith(q) ? 1 : 2
      return ax - bx || a.name.localeCompare(b.name)
    })
    return matches
  }, [query, inventory])

  const addToQueue = (item: InventoryItem) => {
    const key = `${item.barcode}|${item.name}`
    setQueue((prev) => {
      const existing = prev.find((e) => e.key === key)
      if (existing) return prev.map((e) => (e.key === key ? { ...e, qty: e.qty + 1 } : e))
      return [...prev, { key, item, qty: 1, tickets: item.tickets }]
    })
    setPreviewKey(key)
  }

  const updateEntry = (key: string, patch: Partial<QueueEntry>) =>
    setQueue((prev) => prev.map((e) => (e.key === key ? { ...e, ...patch } : e)))

  const removeEntry = (key: string) => setQueue((prev) => prev.filter((e) => e.key !== key))

  const handleSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Scanner / Enter: add the top match and get ready for the next one
    if (e.key === "Enter" && results.length) {
      e.preventDefault()
      addToQueue(results[0])
      setQuery("")
    }
    if (e.key === "Escape") setQuery("")
  }

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    try {
      const items = await parseInventoryFile(file)
      setInventory(items)
      setMeta({ source: file.name, loadedAt: new Date().toISOString() })
      const status = await persist(items, file.name)
      setMessage({ kind: "ok", text: `Loaded ${items.length} items from ${file.name}.${sharedNote(status)}` })
    } catch (err) {
      setMessage({ kind: "error", text: err instanceof Error ? err.message : "Couldn't read that file." })
    }
  }

  // Vendor DPL: add the order's items to our inventory so labels can be printed
  const handleDpl = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ""
    if (!files.length) return
    try {
      // Start from the latest shared list so two computers don't overwrite each other
      let current = inventory
      let baseSource = meta?.source ?? "built-in list"
      const latest = await fetchSharedInventory()
      if (latest.status === "on" && latest.data) {
        current = latest.data.items
        baseSource = latest.data.meta.source
      }
      const added: InventoryItem[] = []
      const updated: InventoryItem[] = []
      const orders: string[] = []
      let vendor = ""
      for (const file of files) {
        const dpl = parseDpl(await file.text())
        const result = mergeDpl(current, dpl)
        current = result.inventory
        added.push(...result.added)
        updated.push(...result.updated)
        vendor = dpl.vendor || vendor
        orders.push(dpl.order || file.name)
      }
      const source = `${baseSource} + order ${orders.join(", ")}`.slice(-300)
      setInventory(current)
      setMeta({ source, loadedAt: new Date().toISOString() })
      const status = await persist(current, source)
      setReceived({ vendor, order: orders.join(", "), fileName: files.map((f) => f.name).join(", "), added, updated })
      setMessage({
        kind: "ok",
        text: `Order ${orders.join(", ")}: ${added.length} new item${added.length === 1 ? "" : "s"} added, ${updated.length} already in inventory (ticket values updated).${sharedNote(status)}`,
      })
    } catch (err) {
      setMessage({ kind: "error", text: err instanceof Error ? err.message : "Couldn't read that DPL file." })
    }
  }

  const addReceivedToQueue = () => {
    if (!received) return
    for (const it of [...received.added, ...received.updated]) {
      const latest = inventory.find((x) => x.barcode === it.barcode) ?? it
      addToQueue(latest)
    }
  }

  const handleReset = async () => {
    if (!window.confirm("Go back to the built-in list on every computer? Items added from DPL uploads will be removed.")) return
    resetInventory()
    const { items } = loadSavedInventory()
    setInventory(items)
    setMeta(null)
    const status = await clearSharedInventory()
    setShared(status)
    setMessage({ kind: "ok", text: `Back to the built-in inventory (${items.length} items).${sharedNote(status)}` })
  }

  const totalLabels = queue.reduce((n, e) => n + e.qty, 0)
  const printLabels = queue.flatMap((e) => Array.from({ length: e.qty }, (_, i) => ({ entry: e, i })))
  const previewEntry = queue.find((e) => e.key === previewKey) ?? queue[queue.length - 1]

  return (
    <div className="space-y-6">
      {message && (
        <Alert variant={message.kind === "error" ? "destructive" : "default"}>
          <AlertDescription className="flex items-center justify-between gap-4">
            <span>{message.text}</span>
            <button onClick={() => setMessage(null)} aria-label="Dismiss">
              <X className="h-4 w-4" />
            </button>
          </AlertDescription>
        </Alert>
      )}

      {/* ---------- Receive a vendor order ---------- */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
          <div className="space-y-1.5">
            <CardTitle>Receive vendor order</CardTitle>
            <CardDescription>
              Upload the vendor&apos;s DPL file (the same one you import into Intercard). New items are added to this
              inventory so you can print their labels.
            </CardDescription>
          </div>
          <input ref={dplRef} type="file" accept=".dpl,.txt,.csv" multiple className="hidden" onChange={handleDpl} />
          <Button onClick={() => dplRef.current?.click()}>
            <PackagePlus className="mr-2 h-4 w-4" /> Upload vendor DPL
          </Button>
        </CardHeader>
        {received && (
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-gray-600">
                {received.vendor && <strong>{received.vendor}</strong>} order {received.order} —{" "}
                {received.added.length} new, {received.updated.length} already on file
              </span>
              <span className="flex gap-2">
                <Button size="sm" onClick={addReceivedToQueue}>
                  <Plus className="mr-1 h-3 w-3" /> Add all {received.added.length + received.updated.length} to print list
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setReceived(null)}>
                  Close
                </Button>
              </span>
            </div>
            <ul className="max-h-[240px] divide-y overflow-y-auto rounded-md border">
              {[
                ...received.added.map((it) => ({ it, isNew: true })),
                ...received.updated.map((it) => ({ it, isNew: false })),
              ].map(({ it, isNew }) => (
                <li key={`${isNew}-${it.barcode}`}>
                  <button
                    onClick={() => addToQueue(inventory.find((x) => x.barcode === it.barcode) ?? it)}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-gray-50"
                  >
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        isNew ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {isNew ? "New" : "On file"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{it.name}</div>
                      <div className="font-mono text-xs text-gray-500">{it.barcode}</div>
                    </div>
                    <span className="whitespace-nowrap text-sm font-semibold text-gray-700">
                      {it.tickets.toLocaleString()} tix
                    </span>
                    <Plus className="h-4 w-4 text-gray-400" />
                  </button>
                </li>
              ))}
            </ul>
          </CardContent>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* ---------- Search ---------- */}
        <Card>
          <CardHeader>
            <CardTitle>Find items</CardTitle>
            <CardDescription>
              Type part of a name or barcode, or scan an item. Click a result (or press Enter) to add it.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKey}
                placeholder="Search inventory…"
                className="pl-9 text-base"
                autoComplete="off"
              />
            </div>

            <div className="max-h-[460px] overflow-y-auto rounded-md border">
              {!query.trim() ? (
                <p className="p-6 text-center text-sm text-gray-500">Start typing to search {inventory.length} items.</p>
              ) : results.length === 0 ? (
                <p className="p-6 text-center text-sm text-gray-500">No items match “{query}”.</p>
              ) : (
                <ul className="divide-y">
                  {results.slice(0, 100).map((it) => (
                    <li key={it.id}>
                      <button
                        onClick={() => {
                          addToQueue(it)
                          searchRef.current?.focus()
                        }}
                        className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-gray-50"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-gray-900">{it.name || "(no description)"}</div>
                          <div className="font-mono text-xs text-gray-500">{it.barcode || "no barcode"}</div>
                        </div>
                        <div className="whitespace-nowrap text-sm font-semibold text-gray-700">
                          {it.tickets > 0 ? `${it.tickets.toLocaleString()} tix` : "—"}
                        </div>
                        <Plus className="h-4 w-4 text-gray-400" />
                      </button>
                    </li>
                  ))}
                  {results.length > 100 && (
                    <li className="p-2 text-center text-xs text-gray-500">
                      Showing 100 of {results.length} — keep typing to narrow it down.
                    </li>
                  )}
                </ul>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
              <span>
                {meta
                  ? `Inventory: ${meta.source} (${inventory.length} items, loaded ${new Date(meta.loadedAt).toLocaleDateString()})`
                  : `Inventory: built-in list (${inventory.length} items)`}
                {shared === "on" && " · shared with all computers"}
                {shared === "off" && " · this computer only (shared storage not set up)"}
                {shared === "error" && " · couldn't reach server, showing this computer's copy"}
              </span>
              <span className="flex gap-2">
                <input ref={fileRef} type="file" accept=".xlsx,.csv" className="hidden" onChange={handleFile} />
                <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                  <Upload className="mr-1 h-3 w-3" /> Load new export
                </Button>
                {meta && (
                  <Button variant="ghost" size="sm" onClick={handleReset}>
                    <RotateCcw className="mr-1 h-3 w-3" /> Built-in list
                  </Button>
                )}
              </span>
            </div>
          </CardContent>
        </Card>

        {/* ---------- Queue + print ---------- */}
        <Card>
          <CardHeader>
            <CardTitle>Labels to print</CardTitle>
            <CardDescription>Set how many of each, then print.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {queue.length === 0 ? (
              <p className="rounded-md border border-dashed p-6 text-center text-sm text-gray-500">
                Nothing selected yet.
              </p>
            ) : (
              <ul className="max-h-[260px] divide-y overflow-y-auto rounded-md border">
                {queue.map((e) => (
                  <li
                    key={e.key}
                    className={`flex items-center gap-2 px-3 py-2 ${previewEntry?.key === e.key ? "bg-gray-50" : ""}`}
                    onClick={() => setPreviewKey(e.key)}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{e.item.name}</div>
                      <div className="font-mono text-xs text-gray-500">{e.item.barcode}</div>
                    </div>
                    <div className="flex items-center gap-1" title="Ticket value printed on the label">
                      <Input
                        type="number"
                        min={0}
                        value={e.tickets}
                        onChange={(ev) => updateEntry(e.key, { tickets: Math.max(0, Number(ev.target.value) || 0) })}
                        className="h-8 w-20 text-right"
                      />
                      <span className="text-xs text-gray-500">tix</span>
                    </div>
                    <div className="flex items-center">
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => updateEntry(e.key, { qty: Math.max(1, e.qty - 1) })}
                        aria-label="Fewer"
                      >
                        <Minus className="h-3 w-3" />
                      </Button>
                      <Input
                        type="number"
                        min={1}
                        value={e.qty}
                        onChange={(ev) => updateEntry(e.key, { qty: Math.max(1, Math.min(500, Number(ev.target.value) || 1)) })}
                        className="h-8 w-14 text-center"
                        aria-label="Quantity"
                      />
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => updateEntry(e.key, { qty: Math.min(500, e.qty + 1) })}
                        aria-label="More"
                      >
                        <Plus className="h-3 w-3" />
                      </Button>
                    </div>
                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => removeEntry(e.key)} aria-label="Remove">
                      <Trash2 className="h-4 w-4 text-red-500" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label>Label size</Label>
                <Select value={sizeId} onValueChange={setSizeId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LABEL_SIZES.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Edge margin (raise if text gets cut off at the ends)</Label>
                <Select value={String(edge)} onValueChange={(v) => setEdge(Number(v))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[0.1, 0.15, 0.2, 0.25, 0.3, 0.4].map((v) => (
                      <SelectItem key={v} value={String(v)}>
                        {v}"{v === 0.2 ? " (default)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={showTickets} onChange={(e) => setShowTickets(e.target.checked)} />
                Show ticket value
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={showCode} onChange={(e) => setShowCode(e.target.checked)} />
                Show barcode number
              </label>
            </div>

            {previewEntry && (
              <div className="space-y-1">
                <Label>Preview</Label>
                <div className="flex justify-center rounded-md bg-gray-100 p-4">
                  <div className="shadow-md ring-1 ring-gray-300">
                    <LabelFace
                      name={previewEntry.item.name}
                      barcode={previewEntry.item.barcode}
                      tickets={previewEntry.tickets}
                      size={size}
                      showTickets={showTickets}
                      showCode={showCode}
                      edge={edge}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <Button className="flex-1" disabled={!totalLabels} onClick={() => window.print()}>
                <Printer className="mr-2 h-4 w-4" />
                Print {totalLabels} label{totalLabels === 1 ? "" : "s"}
              </Button>
              <Button variant="outline" disabled={!queue.length} onClick={() => setQueue([])}>
                Clear
              </Button>
            </div>
            <p className="text-xs text-gray-500">
              In the print window choose the DYMO LabelWriter, set paper size to match the label, scale 100% (or
              “Default”), and margins “None”.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* ---------- Print-only output: one label per page ---------- */}
      {mounted &&
        createPortal(
          <div id="label-print-root">
            <style>{`
              @media screen { #label-print-root { display: none; } }
              @media print {
                @page { size: ${size.width}in ${size.height}in; margin: 0; }
                html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
                body > *:not(#label-print-root) { display: none !important; }
                #label-print-root { display: block; }
                .label-page { width: ${size.width}in; height: ${size.height}in; overflow: hidden; break-after: page; page-break-after: always; }
                .label-page:last-child { break-after: auto; page-break-after: auto; }
                * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
              }
            `}</style>
            {printLabels.map(({ entry, i }) => (
              <div className="label-page" key={`${entry.key}-${i}`}>
                <LabelFace
                  name={entry.item.name}
                  barcode={entry.item.barcode}
                  tickets={entry.tickets}
                  size={size}
                  showTickets={showTickets}
                  showCode={showCode}
                  edge={edge}
                />
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  )
}
