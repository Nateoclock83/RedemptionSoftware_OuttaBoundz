// Staff login helpers. They run on the server only (middleware and API routes),
// so the username and password never reach the browser or the code on GitHub.
//
// Set in Vercel > Project > Environment Variables, then redeploy:
//   STAFF_USERNAME, STAFF_PASSWORD
// If either is missing, nobody can sign in.

export const SESSION_COOKIE = "ob_staff_session"
export const SESSION_HOURS = 12

const enc = new TextEncoder()

async function hmac(key: string, message: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  const sig = await crypto.subtle.sign("HMAC", k, enc.encode(message))
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("")
}

function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function creds() {
  const user = process.env.STAFF_USERNAME
  const pass = process.env.STAFF_PASSWORD
  if (!user || !pass) return null
  // Changing the password signs everyone out.
  return { user, pass, key: `${user}\n${pass}\n${process.env.KV_REST_API_TOKEN ?? ""}` }
}

export const loginConfigured = () => creds() !== null

export async function checkLogin(username: string, password: string): Promise<boolean> {
  const c = creds()
  if (!c) return false
  const [u1, u2, p1, p2] = await Promise.all([
    hmac(c.key, `u:${username.trim().toLowerCase()}`),
    hmac(c.key, `u:${c.user.trim().toLowerCase()}`),
    hmac(c.key, `p:${password}`),
    hmac(c.key, `p:${c.pass}`),
  ])
  return same(u1, u2) && same(p1, p2)
}

export async function createSession(): Promise<string | null> {
  const c = creds()
  if (!c) return null
  const expires = String(Date.now() + SESSION_HOURS * 3600_000)
  return `${expires}.${await hmac(c.key, `s:${expires}`)}`
}

export async function checkSession(value: string | undefined): Promise<boolean> {
  const c = creds()
  if (!c || !value) return false
  const [expires, sig] = value.split(".")
  if (!/^\d+$/.test(expires) || !sig || Number(expires) < Date.now()) return false
  return same(sig, await hmac(c.key, `s:${expires}`))
}
