export type CrawlMessage = {
  sourceId: string
  targetUrl: string
}

export type Env = {
  DB: D1Database
  IMAGES: R2Bucket
  CRAWL_QUEUE: Queue<CrawlMessage>
  ASSETS: Fetcher
  // Reader submissions stay closed unless this is exactly '1'.
  SUBMISSIONS_OPEN?: string
  TURNSTILE_SITE_KEY?: string
  TURNSTILE_SECRET_KEY?: string
  // Local development only: allow submissions without Turnstile.
  SUBMISSIONS_DEV_ALLOW_NO_CAPTCHA?: string
  // Admin API is disabled unless this secret is set (24+ characters).
  ADMIN_TOKEN?: string
  IP_HASH_SALT?: string
}

export const siteOrigin = 'https://jammoa.com'

const legacyQualityClause = "LENGTH(TRIM(COALESCE(p.editor_note, ''))) >= 120 AND LENGTH(TRIM(COALESCE(p.title, '') || ' ' || COALESCE(p.summary, '') || ' ' || COALESCE(p.body, ''))) >= 220"

// Every public query must use publicFrom + approvedPostClause.
// Existing posts (no post_authorship row) keep the October 2026 rules exactly.
// Reader posts were reviewed by a person through the submissions queue, so they
// are not required to carry an artificial 120-character editor note.
export const publicFrom = 'FROM posts p JOIN editorial_reviews r ON r.post_id = p.id LEFT JOIN post_authorship a ON a.post_id = p.id'
export const approvedPostClause = `p.status = 'published' AND r.decision = 'approved' AND ((a.post_id IS NULL AND ${legacyQualityClause}) OR (a.author_kind = 'reader' AND LENGTH(TRIM(COALESCE(p.body, ''))) >= 20))`

export function json(payload: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extraHeaders },
  })
}

export function sameOriginRequest(request: Request): boolean {
  const origin = request.headers.get('origin')
  return origin === new URL(request.url).origin && request.headers.get('content-type')?.includes('application/json') === true
}

export function visitorIdentity(request: Request): { key: string; cookie?: string } {
  const existing = request.headers.get('cookie')?.match(/(?:^|;\s*)jammoa_visitor=([0-9a-f-]{36})(?:;|$)/i)?.[1]
  if (existing && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(existing)) {
    return { key: existing }
  }
  const key = crypto.randomUUID()
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
  return { key, cookie: `jammoa_visitor=${key}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}` }
}

export function withVisitorCookie(response: Response, visitor: { cookie?: string }): Response {
  if (visitor.cookie) response.headers.set('set-cookie', visitor.cookie)
  return response
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function clientIpHash(request: Request, env: Env): Promise<string | null> {
  const ip = request.headers.get('cf-connecting-ip')
  if (!ip) return null
  return sha256Hex(`${env.IP_HASH_SALT || 'jammoa-ip'}:${networkKey(ip)}`)
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// One IPv6 subscriber usually controls a whole /64, so treat the /64 as one
// network for rate limits and "independent reporter" counts.
export function networkKey(ip: string): string {
  if (!ip.includes(':')) return ip
  const [head, tail = ''] = ip.toLowerCase().split('%')[0].split('::')
  const headParts = head ? head.split(':') : []
  const tailParts = ip.includes('::') && tail ? tail.split(':') : []
  const missing = Math.max(0, 8 - headParts.length - tailParts.length)
  const groups = ip.includes('::') ? [...headParts, ...Array(missing).fill('0'), ...tailParts] : headParts
  return `${groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, '') || '0').join(':')}::/64`
}
