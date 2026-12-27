import { NextResponse, type NextRequest } from "next/server"
import { SESSION_COOKIE, checkSession } from "@/lib/session"

// Everything needs a staff login except the sign-in page and its API.
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl
  if (pathname === "/login" || pathname === "/api/login") return NextResponse.next()
  if (await checkSession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next()

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 })
  }
  return NextResponse.redirect(new URL("/login", req.url))
}

export const config = {
  matcher: ["/((?!_next/static/|_next/image/).*)"],
}
