"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { loadCatalog, saveCatalog } from "@/lib/catalog"
import {
  DEFAULT_SETTINGS,
  loadSettings,
  placementHint,
  quoteTickets,
  resetSettings,
  saveSettings,
  type PricingSettings,
} from "@/lib/pricing"

export default function PricingSettingsPanel() {
  const [s, setS] = useState<PricingSettings>(DEFAULT_SETTINGS)
  const [binText, setBinText] = useState(DEFAULT_SETTINGS.binLabels.join(", "))
  const [saved, setSaved] = useState("")
  const [tryCost, setTryCost] = useState("1.50")
  const [tryCat, setTryCat] = useState("RET")
  const [tryFast, setTryFast] = useState(false)

  useEffect(() => {
    const loaded = loadSettings()
    setS(loaded)
    setBinText(loaded.binLabels.join(", "))
  }, [])

  const update = (patch: Partial<PricingSettings>) => {
    setS((prev) => ({ ...prev, ...patch }))
    setSaved("")
  }

  const save = () => {
    const binLabels = binText
      .split(/[,\s]+/)
      .map(Number)
      .filter((n) => n > 0)
      .sort((a, b) => a - b)
    const next = { ...s, binLabels }
    saveSettings(next)
    setS(next)
    setSaved("Saved. New orders will use these rules.")
  }

  const reset = () => {
    if (!confirm("Put every pricing rule back to the defaults?")) return
    resetSettings()
    setS(DEFAULT_SETTINGS)
    setBinText(DEFAULT_SETTINGS.binLabels.join(", "))
    setSaved("Back to the defaults.")
  }

  const backup = () => {
    const blob = new Blob([JSON.stringify({ settings: s, catalog: loadCatalog() }, null, 2)], { type: "application/json" })
    const a = document.createElement("a")
    a.href = URL.createObjectURL(blob)
    a.download = `outtaboundz-pricing-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
  }

  const restore = async (file: File) => {
    try {
      const data = JSON.parse(await file.text())
      if (data.settings) {
        saveSettings(data.settings)
        const loaded = loadSettings()
        setS(loaded)
        setBinText(loaded.binLabels.join(", "))
      }
      if (data.catalog) saveCatalog({ ...loadCatalog(), ...data.catalog })
      setSaved("Backup loaded on this device.")
    } catch {
      setSaved("That file isn't a pricing backup.")
    }
  }

  const quote = quoteTickets(Number(tryCost), tryCat, tryFast, {
    ...s,
    binLabels: binText.split(/[,\s]+/).map(Number).filter((n) => n > 0),
  })

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Try a price</CardTitle>
          <CardDescription>Type what one piece costs us and see the ticket price.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-4">
          <div>
            <Label>Cost of one piece ($)</Label>
            <Input type="number" step="0.01" value={tryCost} onChange={(e) => setTryCost(e.target.value)} />
          </div>
          <div>
            <Label>Category</Label>
            <select
              className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
              value={tryCat}
              onChange={(e) => setTryCat(e.target.value)}
            >
              {s.categories.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <input type="checkbox" className="h-4 w-4" checked={tryFast} onChange={(e) => setTryFast(e.target.checked)} />
            Fast seller
          </label>
          <div className="rounded-md bg-gray-50 p-3">
            <p className="text-2xl font-bold">{quote.tickets.toLocaleString()} tickets</p>
            <p className="text-sm text-gray-600">{placementHint(quote.tickets, s)}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pricing rules (supervisors)</CardTitle>
          <CardDescription>
            1 ticket = 1¢. A markup of 3 means a $1.00 prize costs 300 tickets. These defaults match A&A Global's own ticket values.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <Label>Markup by category</Label>
            {s.categories.map((c, i) => (
              <div key={c.code} className="flex items-center gap-3">
                <span className="w-64 text-sm">
                  {c.label} <span className="text-gray-400">({c.code})</span>
                </span>
                <Input
                  className="w-24"
                  type="number"
                  step="0.1"
                  value={c.multiplier}
                  onChange={(e) =>
                    update({
                      categories: s.categories.map((x, j) => (j === i ? { ...x, multiplier: Number(e.target.value) } : x)),
                    })
                  }
                />
                <span className="text-sm text-gray-500">= {Math.round(c.multiplier * 100)} tickets per $1</span>
              </div>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>Counter bin labels (tickets)</Label>
              <Input value={binText} onChange={(e) => (setBinText(e.target.value), setSaved(""))} />
              <p className="mt-1 text-xs text-gray-500">Small prizes snap to the closest of these so they fit a bin you already have.</p>
            </div>
            <div>
              <Label>Lowest markup allowed for bin prizes</Label>
              <Input
                type="number"
                step="0.1"
                value={s.binFloorMultiplier}
                onChange={(e) => update({ binFloorMultiplier: Number(e.target.value) })}
              />
              <p className="mt-1 text-xs text-gray-500">If the closest bin is cheaper than this, the next bin up is used.</p>
            </div>
            <div>
              <Label>Fast seller boost (%)</Label>
              <Input
                type="number"
                value={Math.round(s.fastSellerBoost * 100)}
                onChange={(e) => update({ fastSellerBoost: Number(e.target.value) / 100 })}
              />
              <p className="mt-1 text-xs text-gray-500">Extra tickets on prizes that sell out, so they last longer.</p>
            </div>
            <label className="flex items-start gap-2 pt-6 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4"
                checked={s.addShippingToCost}
                onChange={(e) => update({ addShippingToCost: e.target.checked })}
              />
              <span>
                Add the invoice's shipping and tax to each prize's cost
                <span className="block text-xs text-gray-500">
                  Off by default so prices line up with A&A's file, which leaves shipping out.
                </span>
              </span>
            </label>
          </div>

          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4"
              checked={s.autoStoreUpc}
              onChange={(e) => update({ autoStoreUpc: e.target.checked })}
            />
            <span>
              Give items without a UPC an in-store UPC automatically
              <span className="block text-xs text-gray-500">
                For loose prizes like bouncy balls. Staff can still scan the vendor's UPC over it when a tag comes in the box.
              </span>
            </span>
          </label>

          <div className="space-y-2">
            <Label>Wall prices round up to</Label>
            {s.wallSteps.map((w, i) => (
              <div key={i} className="flex items-center gap-2 text-sm">
                <span>steps of</span>
                <Input
                  className="w-24"
                  type="number"
                  value={w.step}
                  onChange={(e) => update({ wallSteps: s.wallSteps.map((x, j) => (j === i ? { ...x, step: Number(e.target.value) } : x)) })}
                />
                {Number.isFinite(w.upTo) ? (
                  <>
                    <span>up to</span>
                    <Input
                      className="w-28"
                      type="number"
                      value={w.upTo}
                      onChange={(e) =>
                        update({ wallSteps: s.wallSteps.map((x, j) => (j === i ? { ...x, upTo: Number(e.target.value) } : x)) })
                      }
                    />
                    <span>tickets</span>
                  </>
                ) : (
                  <span>above that</span>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={save}>Save rules</Button>
            <Button variant="outline" onClick={reset}>
              Reset to defaults
            </Button>
            {saved && <span className="text-sm text-gray-600">{saved}</span>}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Backup</CardTitle>
          <CardDescription>
            Rules and remembered items (UPCs, categories, hand-set prices) are saved in this browser. Download a backup to load
            them on another computer or tablet.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={backup}>
            Download backup
          </Button>
          <label className="inline-flex cursor-pointer items-center rounded-md border px-4 py-2 text-sm hover:bg-gray-50">
            Load backup
            <input type="file" accept="application/json" className="hidden" onChange={(e) => e.target.files?.[0] && restore(e.target.files[0])} />
          </label>
        </CardContent>
      </Card>
    </div>
  )
}
