import { NextResponse } from "next/server"
import { SESSION_COOKIE, SESSION_HOURS, checkLogin, createSession, loginConfigured } from "@/lib/session"

export const dynamic = "force-dynamic"

const MAX_FAILURES = 10
const LOCK_SECONDS = 15 * 60

// Failed tries are counted in the same Upstash store as the inventory.
// If the store can't be reached, sign-in still works without the limit.
async function redis(cmd: (string | number)[]): Promise<unknown> {
  const url = process.env.KV_REST_API_URL
  const token = process.env.KV_REST_API_TOKEN
  if (!url || !token) return null
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(cmd),
      cache: "no-store",
    })
    return (await res.json())?.result ?? null
  } catch {
    return null
  }
}

export async function POST(req: Request) {
  if (!loginConfigured()) {
    return NextResponse.json({ error: "Sign-in isn't set up yet. Please tell a manager." }, { status: 503 })
  }
  const ip = req.headers.get("x-real-ip") ?? "unknown"
  const failKey = `outtaboundz:login-fail:${ip}`
  if (Number(await redis(["GET", failKey])) >= MAX_FAILURES) {
    return NextResponse.json({ error: "Too many tries. Please wait 15 minutes." }, { status: 429 })
  }

  const body = await req.json().catch(() => null)
  const ok = await checkLogin(String(body?.username ?? ""), String(body?.password ?? ""))
  const session = ok ? await createSession() : null
  if (!session) {
    await redis(["INCR", failKey])
    await redis(["EXPIRE", failKey, LOCK_SECONDS])
    return NextResponse.json({ error: "Invalid username or password" }, { status: 401 })
  }

  await redis(["DEL", failKey])
  const res = NextResponse.json({ ok: true })
  res.cookies.set(SESSION_COOKIE, session, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_HOURS * 3600,
  })
  return res
}

// Sign out
export async function DELETE() {
  const res = NextResponse.json({ ok: true })
  res.cookies.delete(SESSION_COOKIE)
  return res
}
