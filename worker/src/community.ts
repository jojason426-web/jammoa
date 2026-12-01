// Reader submissions, reports, and the operator moderation API.
// Nothing a visitor submits becomes public without an operator decision, and
// no code here creates comments, votes, reports, or submissions on anyone's behalf.
import {
  type Env,
  approvedPostClause,
  clientIpHash,
  json,
  publicFrom,
  sameOriginRequest,
  sha256Hex,
  visitorIdentity,
  withVisitorCookie,
} from './shared.ts'

export const RIGHTS_VERSION = 'reader-rights-2026-12-01'
export const REPORT_AUTO_HIDE_THRESHOLD = 3

const LIMITS = {
  nickname: [2, 20],
  title: [4, 60],
  body: [20, 3000],
  minElapsedMs: 3000,
  perVisitorPerHour: 3,
  perIpPerDay: 5,
  pendingPerIp: 10,
  reportsPerVisitorPerHour: 10,
  reportsPerNetworkPerHour: 20,
} as const

const submissionBoards = new Set(['humor', 'issue'])
const reportReasons = new Set(['copyright', 'privacy', 'hate', 'sexual', 'spam', 'other'])
const reservedNickname = /잼모아|운영자|관리자|운영진|편집팀|admin|moderator|jammoa/i
const linkPattern = /https?:\/\/|www\.|<[^>]+>|\b[a-z0-9-]+\.(?:com|net|org|kr|co|io|me|ly|xyz|link|site|shop)\b/i
const phonePattern = /01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}/
const emailPattern = /[\w.+-]+@[\w-]+\.[\w.-]+/

export async function handleCommunityRoute(request: Request, env: Env, url: URL): Promise<Response | null> {
  const path = url.pathname
  const method = request.method

  if (path === '/api/submission-config' && method === 'GET') return submissionConfig(env)
  if (path === '/api/submissions' && method === 'POST') return createSubmission(request, env)
  if (path === '/api/submissions/status' && method === 'POST') return submissionStatus(request, env)
  if (path === '/api/reports' && method === 'POST') return createReport(request, env)

  if (path.startsWith('/api/admin/')) {
    const denied = await requireAdmin(request, env)
    if (denied) return denied
    if (path === '/api/admin/submissions' && method === 'GET') return adminListSubmissions(env, url)
    const decision = path.match(/^\/api\/admin\/submissions\/([^/]+)\/decision$/)
    if (decision && method === 'POST') return adminDecideSubmission(request, env, decodeURIComponent(decision[1]))
    if (path === '/api/admin/reports' && method === 'GET') return adminListReports(env, url)
    const resolve = path.match(/^\/api\/admin\/reports\/([^/]+)\/resolve$/)
    if (resolve && method === 'POST') return adminResolveReport(request, env, decodeURIComponent(resolve[1]))
    if (path === '/api/admin/comments' && method === 'GET') return adminListComments(env)
    if (path === '/api/admin/moderate' && method === 'POST') return adminModerate(request, env)
    return json({ error: 'Not found' }, 404)
  }
  return null
}

function submissionsOpen(env: Env): boolean {
  return env.SUBMISSIONS_OPEN === '1'
}

function captchaMode(env: Env): 'turnstile' | 'dev-none' | 'missing' {
  if (env.TURNSTILE_SECRET_KEY && env.TURNSTILE_SITE_KEY) return 'turnstile'
  if (env.SUBMISSIONS_DEV_ALLOW_NO_CAPTCHA === '1') return 'dev-none'
  return 'missing'
}

function submissionConfig(env: Env): Response {
  const mode = captchaMode(env)
  return json({
    open: submissionsOpen(env) && mode !== 'missing',
    turnstile_site_key: mode === 'turnstile' ? env.TURNSTILE_SITE_KEY : null,
    rights_version: RIGHTS_VERSION,
    limits: { nickname: LIMITS.nickname, title: LIMITS.title, body: LIMITS.body },
  })
}

async function verifyTurnstile(env: Env, token: string, ip: string | null): Promise<boolean> {
  if (!token || token.length > 2048) return false
  const form = new FormData()
  form.append('secret', env.TURNSTILE_SECRET_KEY || '')
  form.append('response', token)
  if (ip) form.append('remoteip', ip)
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form })
    const result = await response.json() as { success?: boolean; action?: string }
    return result.success === true && (!result.action || result.action === 'submission')
  } catch {
    return false
  }
}

function normalizeText(value: unknown, multiline = false): string {
  if (typeof value !== 'string') return ''
  // Strip control and bidi-override characters that can hide or reorder text.
  // oxlint-disable-next-line no-control-regex
  const cleaned = value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁦-⁩]/g, '')
  return multiline
    ? cleaned.split('\n').map((line) => line.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim()
    : cleaned.replace(/\s+/g, ' ').trim()
}

function within(value: string, [min, max]: readonly [number, number]): boolean {
  return value.length >= min && value.length <= max
}

async function blockedTerm(env: Env, text: string): Promise<string | null> {
  const terms = await env.DB.prepare('SELECT term FROM blocked_terms LIMIT 500').all<{ term: string }>()
  const lower = text.toLowerCase()
  return (terms.results ?? []).find((row) => row.term && lower.includes(row.term.toLowerCase()))?.term ?? null
}

type SubmissionPayload = {
  author_name?: unknown
  title?: unknown
  body?: unknown
  board_id?: unknown
  origin?: unknown
  ai_assisted?: unknown
  rights?: { own_work?: unknown; license?: unknown; no_personal_info?: unknown }
  website?: unknown
  elapsed_ms?: unknown
  turnstile_token?: unknown
}

async function createSubmission(request: Request, env: Env): Promise<Response> {
  if (!sameOriginRequest(request)) return json({ error: '잘못된 요청입니다.' }, 403)
  if (!submissionsOpen(env)) return json({ error: '지금은 글 접수를 받지 않습니다.' }, 503)
  const mode = captchaMode(env)
  if (mode === 'missing') return json({ error: '글쓰기 보호 설정이 준비되지 않아 접수를 받을 수 없습니다.' }, 503)

  let payload: SubmissionPayload
  try {
    payload = await request.json() as SubmissionPayload
  } catch {
    return json({ error: '잘못된 요청입니다.' }, 400)
  }
  if (payload.website) return json({ error: '등록할 수 없습니다.' }, 400)
  if (typeof payload.elapsed_ms !== 'number' || payload.elapsed_ms < LIMITS.minElapsedMs) {
    return json({ error: '내용을 확인한 뒤 잠시 후 다시 제출해 주세요.' }, 400)
  }

  const author = normalizeText(payload.author_name)
  const title = normalizeText(payload.title)
  const body = normalizeText(payload.body, true)
  const board = typeof payload.board_id === 'string' && submissionBoards.has(payload.board_id) ? payload.board_id : 'humor'
  const origin = payload.origin === 'humor_lab' ? 'humor_lab' : 'write'
  const aiAssisted = payload.ai_assisted === true ? 1 : 0
  const rights = payload.rights ?? {}

  if (rights.own_work !== true || rights.license !== true || rights.no_personal_info !== true) {
    return json({ error: '원작성, 게시 허락, 개인정보 확인 항목에 모두 동의해야 제출할 수 있습니다.' }, 400)
  }
  if (!within(author, LIMITS.nickname)) return json({ error: '닉네임은 2~20자로 적어 주세요.' }, 400)
  if (reservedNickname.test(author)) return json({ error: '운영자나 사이트로 오인될 수 있는 닉네임은 쓸 수 없습니다.' }, 400)
  if (!within(title, LIMITS.title)) return json({ error: '제목은 4~60자로 적어 주세요.' }, 400)
  if (!within(body, LIMITS.body)) return json({ error: '본문은 20~3000자로 적어 주세요.' }, 400)
  const fullText = `${author}\n${title}\n${body}`
  if (linkPattern.test(fullText)) return json({ error: '링크, 주소, HTML은 넣을 수 없습니다.' }, 400)
  if (phonePattern.test(fullText) || emailPattern.test(fullText)) return json({ error: '전화번호나 이메일 같은 개인정보는 지우고 제출해 주세요.' }, 400)
  if (await blockedTerm(env, fullText)) return json({ error: '운영 정책상 게시할 수 없는 표현이 있습니다.' }, 400)

  const ip = request.headers.get('cf-connecting-ip')
  if (mode === 'turnstile') {
    const token = typeof payload.turnstile_token === 'string' ? payload.turnstile_token : ''
    if (!await verifyTurnstile(env, token, ip)) return json({ error: '자동 등록 방지 확인에 실패했습니다. 확인을 다시 진행해 주세요.' }, 403)
  }

  const visitor = visitorIdentity(request)
  const ipHash = await clientIpHash(request, env)
  const now = new Date()
  const hourAgo = new Date(now.getTime() - 60 * 60 * 1000).toISOString()
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString()
  const byVisitor = await env.DB.prepare('SELECT COUNT(*) AS count FROM submissions WHERE visitor_key = ? AND created_at > ?')
    .bind(visitor.key, hourAgo).first<{ count: number }>()
  if ((byVisitor?.count || 0) >= LIMITS.perVisitorPerHour) return withVisitorCookie(json({ error: '한 시간에 글은 3개까지 보낼 수 있습니다.' }, 429), visitor)
  if (ipHash) {
    const byIp = await env.DB.prepare("SELECT SUM(CASE WHEN created_at > ? THEN 1 ELSE 0 END) AS today, SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending FROM submissions WHERE ip_hash = ?")
      .bind(dayAgo, ipHash).first<{ today: number | null; pending: number | null }>()
    if ((byIp?.today || 0) >= LIMITS.perIpPerDay || (byIp?.pending || 0) >= LIMITS.pendingPerIp) {
      return withVisitorCookie(json({ error: '같은 곳에서 보낸 글이 많아 잠시 후 다시 시도해 주세요.' }, 429), visitor)
    }
  }

  const contentHash = await sha256Hex(`${title}\n${body}`.replace(/\s+/g, ' ').toLowerCase())
  const duplicate = await env.DB.prepare('SELECT id FROM submissions WHERE content_hash = ? LIMIT 1').bind(contentHash).first()
  if (duplicate) return withVisitorCookie(json({ error: '이미 접수된 글과 같은 내용입니다.' }, 409), visitor)

  const flags: string[] = []
  if (/(.)\1{14,}/.test(body)) flags.push('repeated-characters')
  if (body.length < 40) flags.push('very-short')
  if (aiAssisted) flags.push('ai-assisted')
  if (origin === 'humor_lab') flags.push('from-humor-lab')

  const id = crypto.randomUUID()
  const statusToken = [...crypto.getRandomValues(new Uint8Array(24))].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  const createdAt = now.toISOString()
  await env.DB.prepare(
    `INSERT INTO submissions (id, board_id, title, body, author_name, origin, ai_assisted, rights_version, rights_confirmed_at, status, status_token_hash, visitor_key, ip_hash, content_hash, spam_flags, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)`,
  ).bind(id, board, title, body, author, origin, aiAssisted, RIGHTS_VERSION, createdAt, await sha256Hex(statusToken), visitor.key, ipHash, contentHash, flags.join(',') || null, createdAt).run()

  return withVisitorCookie(json({ submission: { id, status: 'pending', created_at: createdAt, title }, status_token: statusToken }, 201), visitor)
}

async function submissionStatus(request: Request, env: Env): Promise<Response> {
  if (!sameOriginRequest(request)) return json({ error: '잘못된 요청입니다.' }, 403)
  let payload: { items?: { id?: unknown; token?: unknown }[] }
  try {
    payload = await request.json() as typeof payload
  } catch {
    return json({ error: '잘못된 요청입니다.' }, 400)
  }
  const items = Array.isArray(payload.items) ? payload.items.slice(0, 20) : []
  const results = []
  for (const item of items) {
    if (typeof item.id !== 'string' || typeof item.token !== 'string' || item.token.length > 100) continue
    const row = await env.DB.prepare(
      `SELECT s.id, s.title, s.status, s.public_reason, s.created_at, s.reviewed_at, s.status_token_hash, s.post_id,
        (SELECT p.id ${publicFrom} WHERE p.id = s.post_id AND ${approvedPostClause}) AS public_post_id
       FROM submissions s WHERE s.id = ?`,
    ).bind(item.id).first<Record<string, string | null>>()
    if (!row || row.status_token_hash !== await sha256Hex(item.token)) {
      results.push({ id: item.id, status: 'unknown' })
      continue
    }
    results.push({
      id: row.id,
      title: row.title,
      status: row.status,
      public_reason: row.status === 'pending' ? null : row.public_reason,
      created_at: row.created_at,
      reviewed_at: row.reviewed_at,
      post_url: row.public_post_id ? `/posts/${encodeURIComponent(row.public_post_id)}` : null,
    })
  }
  return json({ submissions: results })
}

async function createReport(request: Request, env: Env): Promise<Response> {
  if (!sameOriginRequest(request)) return json({ error: '잘못된 요청입니다.' }, 403)
  let payload: { target_type?: unknown; target_id?: unknown; reason?: unknown; detail?: unknown; website?: unknown }
  try {
    payload = await request.json() as typeof payload
  } catch {
    return json({ error: '잘못된 요청입니다.' }, 400)
  }
  if (payload.website) return json({ error: '접수할 수 없습니다.' }, 400)
  const targetType = payload.target_type === 'comment' ? 'comment' : payload.target_type === 'post' ? 'post' : null
  const targetId = typeof payload.target_id === 'string' ? payload.target_id.slice(0, 120) : ''
  const reason = typeof payload.reason === 'string' && reportReasons.has(payload.reason) ? payload.reason : null
  const detail = normalizeText(payload.detail, true).slice(0, 300)
  if (!targetType || !targetId || !reason) return json({ error: '신고 대상과 사유를 선택해 주세요.' }, 400)
  if (detail && linkPattern.test(detail)) return json({ error: '신고 내용에는 링크를 넣을 수 없습니다. 권리 증빙은 문의 이메일로 보내 주세요.' }, 400)

  const target = targetType === 'post'
    ? await env.DB.prepare(`SELECT p.id, a.author_kind ${publicFrom} WHERE p.id = ? AND ${approvedPostClause}`).bind(targetId).first<{ id: string; author_kind: string | null }>()
    : await env.DB.prepare(`SELECT c.id ${publicFrom} JOIN comments c ON c.post_id = p.id WHERE c.id = ? AND c.status = 'visible' AND ${approvedPostClause}`).bind(targetId).first<{ id: string }>()
  if (!target) return json({ error: '신고할 글이나 의견을 찾을 수 없습니다.' }, 404)

  const visitor = visitorIdentity(request)
  const ipHash = await clientIpHash(request, env)
  const recent = await env.DB.prepare('SELECT COUNT(*) AS count FROM content_reports WHERE visitor_key = ? AND created_at > ?')
    .bind(visitor.key, new Date(Date.now() - 60 * 60 * 1000).toISOString()).first<{ count: number }>()
  if ((recent?.count || 0) >= LIMITS.reportsPerVisitorPerHour) return withVisitorCookie(json({ error: '잠시 후 다시 신고해 주세요.' }, 429), visitor)
  if (ipHash) {
    const byNetwork = await env.DB.prepare('SELECT COUNT(*) AS count FROM content_reports WHERE ip_hash = ? AND created_at > ?')
      .bind(ipHash, new Date(Date.now() - 60 * 60 * 1000).toISOString()).first<{ count: number }>()
    if ((byNetwork?.count || 0) >= LIMITS.reportsPerNetworkPerHour) return withVisitorCookie(json({ error: '잠시 후 다시 신고해 주세요.' }, 429), visitor)
  }

  const inserted = await env.DB.prepare(
    'INSERT OR IGNORE INTO content_reports (id, target_type, target_id, reason, detail, visitor_key, ip_hash, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(crypto.randomUUID(), targetType, targetId, reason, detail || null, visitor.key, ipHash, 'open', new Date().toISOString()).run()
  if ((inserted.meta?.changes || 0) === 0) return withVisitorCookie(json({ ok: true, already_reported: true }), visitor)

  // Hide automatically only reader-written posts and comments, and only after
  // reports from several different networks. Editorial posts wait for a person.
  const autoHideEligible = targetType === 'comment' || (target as { author_kind?: string | null }).author_kind === 'reader'
  let hidden = false
  if (autoHideEligible) {
    const distinct = await env.DB.prepare(
      "SELECT COUNT(DISTINCT COALESCE(ip_hash, visitor_key)) AS count FROM content_reports WHERE target_type = ? AND target_id = ? AND status = 'open'",
    ).bind(targetType, targetId).first<{ count: number }>()
    if ((distinct?.count || 0) >= REPORT_AUTO_HIDE_THRESHOLD) {
      hidden = await setVisibility(env, targetType, targetId, 'hide', 'auto-report', `독립된 신고 ${distinct?.count}건으로 자동 숨김, 운영자 확인 대기`)
    }
  }
  return withVisitorCookie(json({ ok: true, hidden }, 201), visitor)
}

async function setVisibility(env: Env, targetType: 'post' | 'comment', targetId: string, action: 'hide' | 'restore', actor: string, note: string): Promise<boolean> {
  if (action === 'restore') {
    // Only restore something moderation itself hid. Hides are logged only when
    // they actually changed a row, so posts hidden earlier by cleanup scripts or
    // never-reviewed drafts can never be republished through this path.
    const latest = await env.DB.prepare("SELECT action FROM moderation_actions WHERE target_type = ? AND target_id = ? AND action IN ('hide', 'restore') ORDER BY created_at DESC, rowid DESC LIMIT 1")
      .bind(targetType, targetId).first<{ action: string }>()
    if (latest?.action !== 'hide') return false
  }
  const statement = targetType === 'post'
    ? action === 'hide'
      ? "UPDATE posts SET status = 'hidden' WHERE id = ? AND status = 'published'"
      : "UPDATE posts SET status = 'published' WHERE id = ? AND status = 'hidden'"
    : action === 'hide'
      ? "UPDATE comments SET status = 'hidden' WHERE id = ? AND status = 'visible'"
      : "UPDATE comments SET status = 'visible' WHERE id = ? AND status = 'hidden'"
  const now = new Date().toISOString()
  const [update] = await env.DB.batch([
    env.DB.prepare(statement).bind(targetId),
    // changes() refers to the UPDATE just above within the same batch.
    env.DB.prepare('INSERT INTO moderation_actions (id, actor, action, target_type, target_id, note, created_at) SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() > 0')
      .bind(crypto.randomUUID(), actor, action, targetType, targetId, note, now),
  ])
  return (update.meta?.changes || 0) > 0
}

async function requireAdmin(request: Request, env: Env): Promise<Response | null> {
  const secret = env.ADMIN_TOKEN || ''
  if (secret.length < 24) return json({ error: '관리 기능이 설정되지 않았습니다.' }, 503)
  const supplied = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/)?.[1] ?? ''
  const [left, right] = await Promise.all([sha256Hex(supplied), sha256Hex(secret)])
  let difference = 0
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index)
  if (difference !== 0 || !supplied) return json({ error: '관리자 인증에 실패했습니다.' }, 401)
  if (request.method !== 'GET' && !sameOriginRequest(request)) return json({ error: '잘못된 요청입니다.' }, 403)
  return null
}

function readReviewer(value: unknown): string | null {
  const reviewer = normalizeText(value)
  return reviewer.length >= 2 && reviewer.length <= 30 ? reviewer : null
}

async function adminListSubmissions(env: Env, url: URL): Promise<Response> {
  const requested = url.searchParams.get('status') || 'pending'
  const status = ['pending', 'approved', 'rejected', 'changes_requested'].includes(requested) ? requested : 'pending'
  const rows = await env.DB.prepare(
    `SELECT s.id, s.board_id, s.title, s.body, s.author_name, s.origin, s.ai_assisted, s.rights_version, s.rights_confirmed_at, s.status, s.spam_flags, s.created_at, s.reviewed_at, s.reviewer, s.public_reason, s.internal_note, s.post_id,
      (SELECT COUNT(*) FROM submissions o WHERE o.ip_hash = s.ip_hash AND o.ip_hash IS NOT NULL) AS same_network_count
     FROM submissions s WHERE s.status = ? ORDER BY s.created_at ${status === 'pending' ? 'ASC' : 'DESC'} LIMIT 50`,
  ).bind(status).all()
  const counts = await env.DB.prepare('SELECT status, COUNT(*) AS total FROM submissions GROUP BY status').all<{ status: string; total: number }>()
  return json({ submissions: rows.results ?? [], counts: Object.fromEntries((counts.results ?? []).map((row) => [row.status, row.total])) })
}

type DecisionPayload = {
  decision?: unknown
  reviewer?: unknown
  public_reason?: unknown
  internal_note?: unknown
  title?: unknown
  body?: unknown
  board_id?: unknown
  editor_note?: unknown
}

async function adminDecideSubmission(request: Request, env: Env, id: string): Promise<Response> {
  let payload: DecisionPayload
  try {
    payload = await request.json() as DecisionPayload
  } catch {
    return json({ error: '잘못된 요청입니다.' }, 400)
  }
  const reviewer = readReviewer(payload.reviewer)
  if (!reviewer) return json({ error: '검수자 이름을 2~30자로 적어 주세요.' }, 400)
  const decision = payload.decision
  const publicReason = normalizeText(payload.public_reason, true).slice(0, 300)
  const internalNote = normalizeText(payload.internal_note, true).slice(0, 1000)
  const submission = await env.DB.prepare('SELECT * FROM submissions WHERE id = ?').bind(id).first<Record<string, string | number | null>>()
  if (!submission) return json({ error: '제출 글을 찾을 수 없습니다.' }, 404)
  if (submission.status !== 'pending') return json({ error: `이미 처리된 글입니다 (${submission.status}).` }, 409)
  const now = new Date().toISOString()

  if (decision === 'reject' || decision === 'request_changes') {
    if (publicReason.length < 5) return json({ error: '작성자에게 보여줄 사유를 5자 이상 적어 주세요.' }, 400)
    const status = decision === 'reject' ? 'rejected' : 'changes_requested'
    const [update] = await env.DB.batch([
      env.DB.prepare("UPDATE submissions SET status = ?, reviewed_at = ?, reviewer = ?, public_reason = ?, internal_note = ? WHERE id = ? AND status = 'pending'")
        .bind(status, now, reviewer, publicReason, internalNote || null, id),
      env.DB.prepare('INSERT INTO moderation_actions (id, actor, action, target_type, target_id, note, created_at) SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() > 0')
        .bind(crypto.randomUUID(), reviewer, status, 'submission', id, publicReason, now),
    ])
    if ((update.meta?.changes || 0) === 0) return json({ error: '다른 운영자가 먼저 처리했습니다.' }, 409)
    return json({ ok: true, status })
  }

  if (decision !== 'approve') return json({ error: '처리 방법을 선택해 주세요.' }, 400)

  // Operators may correct typos before publishing; the original stays in submissions.
  const title = normalizeText(payload.title) || String(submission.title)
  const body = normalizeText(payload.body, true) || String(submission.body)
  const board = typeof payload.board_id === 'string' && submissionBoards.has(payload.board_id) ? payload.board_id : String(submission.board_id)
  const editorNote = normalizeText(payload.editor_note, true).slice(0, 600)
  if (!within(title, LIMITS.title) || !within(body, LIMITS.body)) return json({ error: '제목 4~60자, 본문 20~3000자를 지켜 주세요.' }, 400)
  if (linkPattern.test(`${title}\n${body}`)) return json({ error: '링크나 HTML이 남아 있어 게시할 수 없습니다.' }, 400)

  const postId = `reader-${now.slice(0, 10).replace(/-/g, '')}-${id.slice(0, 8)}`
  const summary = body.replace(/\s+/g, ' ').slice(0, 120)
  const author = String(submission.author_name)
  const aiAssisted = Number(submission.ai_assisted) === 1 ? 1 : 0
  const rightsBasis = `독자가 원작성과 비독점 게시 허락을 확인함 (${submission.rights_version}, ${submission.rights_confirmed_at}, 제출 ${id})`
  const valueAdded = `독자 ${author}님이 잼모아 글쓰기에서 직접 작성해 제출한 글입니다. 운영자 ${reviewer}가 원작성·권리 확인 동의와 개인정보·혐오·저작권 기준을 검수한 뒤 게시를 승인했습니다.${internalNote ? ` 검수 메모: ${internalNote}` : ''}`
  const contentHash = await sha256Hex(`${title}\n${body}`)

  try {
    // Claim the submission first. Every insert below only runs if this exact
    // approval owns it, so a concurrent reject can never leave a public post.
    const claimed = "WHERE EXISTS (SELECT 1 FROM submissions WHERE id = ? AND status = 'approved' AND post_id = ? AND reviewed_at = ?)"
    const [claim] = await env.DB.batch([
      env.DB.prepare("UPDATE submissions SET status = 'approved', reviewed_at = ?, reviewer = ?, public_reason = ?, internal_note = ?, post_id = ? WHERE id = ? AND status = 'pending'")
        .bind(now, reviewer, publicReason || null, internalNote || null, postId, id),
      env.DB.prepare(
        `INSERT INTO posts (id, board_id, title, summary, body, source_name, source_url, author_name, status, content_hash, created_at, published_at, editor_note)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?, ?, ? ${claimed}`,
      ).bind(postId, board, title, summary, body, '독자 작성', `https://jammoa.com/submissions/${id}`, author, contentHash, String(submission.created_at), now, editorNote || null, id, postId, now),
      env.DB.prepare(
        `INSERT INTO editorial_reviews (post_id, decision, reviewed_at, reviewer, content_origin, rights_basis, value_added, ads_approved) SELECT ?, ?, ?, ?, ?, ?, ?, 0 ${claimed}`,
      ).bind(postId, 'approved', now, reviewer, 'licensed', rightsBasis, valueAdded, id, postId, now),
      env.DB.prepare(`INSERT INTO post_authorship (post_id, author_kind, submission_id, display_name, ai_assisted, created_at) SELECT ?, ?, ?, ?, ?, ? ${claimed}`)
        .bind(postId, 'reader', id, author, aiAssisted, now, id, postId, now),
      env.DB.prepare(`INSERT INTO moderation_actions (id, actor, action, target_type, target_id, note, created_at) SELECT ?, ?, ?, ?, ?, ?, ? ${claimed}`)
        .bind(crypto.randomUUID(), reviewer, 'approve', 'submission', id, postId, now, id, postId, now),
    ])
    if ((claim.meta?.changes || 0) === 0) return json({ error: '다른 운영자가 먼저 처리했습니다.' }, 409)
  } catch (error) {
    return json({ error: `게시하지 못했습니다: ${error instanceof Error ? error.message : 'unknown'}` }, 500)
  }
  return json({ ok: true, status: 'approved', post_id: postId, post_url: `/posts/${postId}` })
}

async function adminListReports(env: Env, url: URL): Promise<Response> {
  const requested = url.searchParams.get('status') || 'open'
  const status = ['open', 'actioned', 'dismissed'].includes(requested) ? requested : 'open'
  const rows = await env.DB.prepare(
    `SELECT r.id, r.target_type, r.target_id, r.reason, r.detail, r.status, r.created_at, r.resolved_at, r.resolver,
      CASE WHEN r.target_type = 'post' THEN (SELECT title FROM posts WHERE id = r.target_id) ELSE (SELECT body FROM comments WHERE id = r.target_id) END AS target_preview,
      CASE WHEN r.target_type = 'post' THEN (SELECT status FROM posts WHERE id = r.target_id) ELSE (SELECT status FROM comments WHERE id = r.target_id) END AS target_status,
      CASE WHEN r.target_type = 'post' THEN r.target_id ELSE (SELECT post_id FROM comments WHERE id = r.target_id) END AS post_id,
      (SELECT COUNT(*) FROM content_reports x WHERE x.target_type = r.target_type AND x.target_id = r.target_id AND x.status = 'open') AS open_count
     FROM content_reports r WHERE r.status = ? ORDER BY r.created_at DESC LIMIT 100`,
  ).bind(status).all()
  return json({ reports: rows.results ?? [] })
}

async function adminResolveReport(request: Request, env: Env, id: string): Promise<Response> {
  let payload: { action?: unknown; reviewer?: unknown; note?: unknown }
  try {
    payload = await request.json() as typeof payload
  } catch {
    return json({ error: '잘못된 요청입니다.' }, 400)
  }
  const reviewer = readReviewer(payload.reviewer)
  if (!reviewer) return json({ error: '검수자 이름을 2~30자로 적어 주세요.' }, 400)
  const report = await env.DB.prepare('SELECT target_type, target_id FROM content_reports WHERE id = ?').bind(id).first<{ target_type: 'post' | 'comment'; target_id: string }>()
  if (!report) return json({ error: '신고를 찾을 수 없습니다.' }, 404)
  const note = normalizeText(payload.note, true).slice(0, 300)
  const now = new Date().toISOString()
  if (payload.action === 'hide') {
    await setVisibility(env, report.target_type, report.target_id, 'hide', reviewer, note || '신고 확인 후 숨김')
    await env.DB.prepare("UPDATE content_reports SET status = 'actioned', resolved_at = ?, resolver = ? WHERE target_type = ? AND target_id = ? AND status = 'open'")
      .bind(now, reviewer, report.target_type, report.target_id).run()
    return json({ ok: true, status: 'actioned' })
  }
  if (payload.action === 'dismiss') {
    await env.DB.batch([
      env.DB.prepare("UPDATE content_reports SET status = 'dismissed', resolved_at = ?, resolver = ? WHERE target_type = ? AND target_id = ? AND status = 'open'")
        .bind(now, reviewer, report.target_type, report.target_id),
      env.DB.prepare('INSERT INTO moderation_actions (id, actor, action, target_type, target_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), reviewer, 'dismiss-reports', report.target_type, report.target_id, note || null, now),
    ])
    return json({ ok: true, status: 'dismissed' })
  }
  return json({ error: '처리 방법을 선택해 주세요.' }, 400)
}

async function adminListComments(env: Env): Promise<Response> {
  const rows = await env.DB.prepare(
    `SELECT c.id, c.post_id, p.title AS post_title, c.author_name, c.body, c.created_at, c.status,
      (SELECT COUNT(*) FROM content_reports x WHERE x.target_type = 'comment' AND x.target_id = c.id AND x.status = 'open') AS open_reports
     FROM comments c JOIN posts p ON p.id = c.post_id ORDER BY c.created_at DESC LIMIT 50`,
  ).all()
  return json({ comments: rows.results ?? [] })
}

async function adminModerate(request: Request, env: Env): Promise<Response> {
  let payload: { target_type?: unknown; target_id?: unknown; action?: unknown; reviewer?: unknown; note?: unknown }
  try {
    payload = await request.json() as typeof payload
  } catch {
    return json({ error: '잘못된 요청입니다.' }, 400)
  }
  const reviewer = readReviewer(payload.reviewer)
  if (!reviewer) return json({ error: '검수자 이름을 2~30자로 적어 주세요.' }, 400)
  const targetType = payload.target_type === 'post' || payload.target_type === 'comment' ? payload.target_type : null
  const action = payload.action === 'hide' || payload.action === 'restore' ? payload.action : null
  if (!targetType || !action || typeof payload.target_id !== 'string') return json({ error: '대상과 처리 방법을 확인해 주세요.' }, 400)
  const changed = await setVisibility(env, targetType, payload.target_id, action, reviewer, normalizeText(payload.note, true).slice(0, 300) || `운영자 ${action}`)
  return json({ ok: true, changed })
}
