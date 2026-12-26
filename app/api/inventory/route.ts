// Shared label inventory, so every computer sees the same items.
// Stored in Upstash Redis through its REST API (no extra packages).
// Set up in Vercel: Storage → Create → Upstash for Redis → connect to this project.
// That adds KV_REST_API_URL and KV_REST_API_TOKEN (UPSTASH_REDIS_REST_* also work).

import { NextResponse } from "next/server"

export const dynamic = "force-dynamic"

const KEY = "outtaboundz:label-inventory"

function config() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN
  return url && token ? { url, token } : null
}

async function redis(cmd: string[]) {
  const cfg = config()
  if (!cfg) throw new Error("not configured")
  const res = await fetch(cfg.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
    cache: "no-store",
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || json.error) throw new Error(json.error || `Redis error ${res.status}`)
  return json.result
}

const notConfigured = () =>
  NextResponse.json({ error: "Shared inventory storage isn't set up yet." }, { status: 501 })

export async function GET() {
  if (!config()) return notConfigured()
  try {
    const value = await redis(["GET", KEY])
    return NextResponse.json({ data: value ? JSON.parse(value) : null })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 502 })
  }
}

export async function PUT(req: Request) {
  if (!config()) return notConfigured()
  try {
    const body = await req.json()
    if (!Array.isArray(body?.items) || !body.items.length) {
      return NextResponse.json({ error: "items must be a non-empty list" }, { status: 400 })
    }
    const items = body.items
      .filter((it: unknown) => it && typeof it === "object")
      .map((it: Record<string, unknown>) => ({
        id: String(it.id ?? ""),
        name: String(it.name ?? "").slice(0, 200),
        barcode: String(it.barcode ?? "").slice(0, 64),
        tickets: Math.max(0, Math.round(Number(it.tickets) || 0)),
        department: String(it.department ?? "").slice(0, 64),
      }))
    const meta = { source: String(body?.source ?? "").slice(0, 300), loadedAt: new Date().toISOString() }
    await redis(["SET", KEY, JSON.stringify({ items, meta })])
    return NextResponse.json({ ok: true, meta })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 502 })
  }
}

export async function DELETE() {
  if (!config()) return notConfigured()
  try {
    await redis(["DEL", KEY])
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 502 })
  }
}
