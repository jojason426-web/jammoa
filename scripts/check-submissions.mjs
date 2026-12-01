// End-to-end checks for reader submissions, moderation, and reports.
// Runs the real Worker against an in-memory SQLite database (node:sqlite) that
// has migrations 0001-0004 applied, so SQL, constraints, and joins are real.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import worker from '../worker/src/index.ts'
import { networkKey } from '../worker/src/shared.ts'

const sqlite = new DatabaseSync(':memory:')
sqlite.exec('PRAGMA foreign_keys = ON')

function statement(sql, params = []) {
  return {
    bind: (...values) => statement(sql, values),
    async first(column) {
      const row = sqlite.prepare(sql).get(...params)
      if (!row) return null
      return column ? row[column] : { ...row }
    },
    async all() {
      return { results: sqlite.prepare(sql).all(...params).map((row) => ({ ...row })), success: true }
    },
    async run() {
      const result = sqlite.prepare(sql).run(...params)
      return { success: true, meta: { changes: Number(result.changes) } }
    },
  }
}
let beforeNextBatch = null
const DB = {
  prepare: (sql) => statement(sql),
  async batch(statements) {
    // Lets a test simulate another operator acting between read and write.
    if (beforeNextBatch) { const hook = beforeNextBatch; beforeNextBatch = null; hook() }
    sqlite.exec('BEGIN')
    try {
      const results = []
      for (const item of statements) results.push(await item.run())
      sqlite.exec('COMMIT')
      return results
    } catch (error) {
      sqlite.exec('ROLLBACK')
      throw error
    }
  },
}

const migrations = readdirSync(new URL('../migrations/', import.meta.url)).filter((name) => name.endsWith('.sql')).sort()
const applyMigration = (name) => sqlite.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'))
for (const name of migrations.filter((name) => name < '0004')) applyMigration(name)

// Seed: one board, five approved editorial posts, and unreviewed legacy posts.
sqlite.exec("INSERT INTO boards (id, name, description, sort_order) VALUES ('humor', '유머', '짧은 글', 1), ('issue', '이슈', '화제', 2)")
const longNote = '운영자가 이 가상 이야기의 소재와 전개를 직접 설계했고 외부 글을 옮기지 않았습니다. 독자가 장면을 이해하도록 배경을 덧붙였습니다. '.repeat(2)
const longBody = '셀프 계산대 앞에서 장바구니를 올렸더니 예상하지 못한 물품이 놓였다는 안내가 나왔다. '.repeat(5)
const insertPost = sqlite.prepare("INSERT INTO posts (id, board_id, title, summary, body, source_name, source_url, status, content_hash, created_at, published_at, editor_note, view_count, up_count) VALUES (?, 'humor', ?, ?, ?, ?, ?, 'published', ?, ?, ?, ?, ?, ?)")
for (let index = 1; index <= 5; index += 1) {
  insertPost.run(`original-${index}`, `가상 창작 ${index}`, '요약', longBody, '잼모아 가상 창작', `https://jammoa.com/original-draft/${index}`, `h${index}`, '2026-10-07T00:00:00.000Z', `2026-10-07T00:0${index}:00.000Z`, longNote, 0, 0)
  sqlite.prepare("INSERT INTO editorial_reviews (post_id, decision, reviewed_at, reviewer, content_origin, rights_basis, value_added, ads_approved) VALUES (?, 'approved', ?, 'Codex 검수', 'original', 'AI가 새로 작성한 가상 원고', ?, 0)")
    .run(`original-${index}`, '2026-10-07T00:00:00.000Z', '가상 원고를 검수했습니다. '.repeat(8))
}
for (let index = 1; index <= 30; index += 1) {
  insertPost.run(`post-${5300 + index}`, `수집 글 ${index}`, '요약', longBody, '루리웹', `https://example.com/${index}`, `legacy${index}`, '2026-08-01T00:00:00.000Z', '2026-08-01T00:00:00.000Z', null, 120, 33)
}
const legacySnapshot = () => createHash('sha256').update(JSON.stringify(sqlite.prepare('SELECT * FROM posts ORDER BY id').all())).digest('hex')
const reviewSnapshot = () => createHash('sha256').update(JSON.stringify(sqlite.prepare('SELECT * FROM editorial_reviews ORDER BY post_id').all())).digest('hex')
const beforePosts = legacySnapshot()
const beforeReviews = reviewSnapshot()

applyMigration('0004_reader_submissions.sql')
applyMigration('0004_reader_submissions.sql') // IF NOT EXISTS: a repeat must be harmless
assert.equal(legacySnapshot(), beforePosts, '0004 must not change existing posts')
assert.equal(reviewSnapshot(), beforeReviews, '0004 must not change existing reviews')

const ADMIN_TOKEN = 'test-admin-token-0123456789abcdef'
const baseEnv = { DB, ASSETS: { fetch: async () => new Response('<html></html>') } }
let env = { ...baseEnv }
const origin = 'https://jammoa.com'

async function call(path, { method = 'GET', body, ip = '203.0.113.1', cookie, admin, sameOrigin = true } = {}) {
  const headers = { 'cf-connecting-ip': ip }
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (sameOrigin) headers.origin = origin
  if (cookie) headers.cookie = cookie
  if (admin) headers.authorization = `Bearer ${admin}`
  const response = await worker.fetch(new Request(`${origin}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env)
  const text = await response.text()
  let data = null
  try { data = JSON.parse(text) } catch { data = text }
  return { status: response.status, data, cookie: response.headers.get('set-cookie')?.split(';')[0] }
}

const rights = { own_work: true, license: true, no_personal_info: true }
let counter = 0
const draft = (overrides = {}) => ({
  author_name: '퇴근길관찰자',
  title: `엘리베이터 버튼의 배신 ${++counter}`,
  body: `아침마다 닫힘 버튼을 누르는데 오늘은 문이 다시 열렸다. 뒤에서 뛰어오던 부장님이 고맙다고 했다. 번호 ${counter}.`,
  board_id: 'humor',
  origin: 'write',
  ai_assisted: false,
  rights,
  website: '',
  elapsed_ms: 8000,
  turnstile_token: 'token',
  ...overrides,
})

// 1. Closed by default: deploying the code alone does not open submissions.
let result = await call('/api/submission-config')
assert.equal(result.data.open, false)
result = await call('/api/submissions', { method: 'POST', body: draft() })
assert.equal(result.status, 503)
env = { ...baseEnv, TURNSTILE_SITE_KEY: 'site-key', TURNSTILE_SECRET_KEY: 'turnstile-secret' }
assert.equal((await call('/api/submission-config')).data.open, false, 'Turnstile alone does not open submissions')
result = await call('/api/submissions', { method: 'POST', body: draft() })
assert.equal(result.status, 503, 'SUBMISSIONS_OPEN must be set explicitly')
env = { ...baseEnv, SUBMISSIONS_OPEN: '1' }
result = await call('/api/submissions', { method: 'POST', body: draft() })
assert.equal(result.status, 503, 'Open without Turnstile and without the dev flag must stay closed')

// 2. Turnstile is verified on the server.
let turnstileSuccess = false
const realFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  assert.equal(String(input), 'https://challenges.cloudflare.com/turnstile/v0/siteverify')
  assert.equal(init.body.get('secret'), 'turnstile-secret')
  return new Response(JSON.stringify({ success: turnstileSuccess, action: 'submission' }))
}
env = { ...baseEnv, SUBMISSIONS_OPEN: '1', TURNSTILE_SITE_KEY: 'site-key', TURNSTILE_SECRET_KEY: 'turnstile-secret', ADMIN_TOKEN, IP_HASH_SALT: 'salt' }
result = await call('/api/submission-config')
assert.deepEqual([result.data.open, result.data.turnstile_site_key], [true, 'site-key'])
result = await call('/api/submissions', { method: 'POST', body: draft(), ip: '198.51.100.9' })
assert.equal(result.status, 403, 'Failed Turnstile must be rejected')
turnstileSuccess = true

// 3. Validation and spam defense.
const rejects = [
  [draft({ rights: { ...rights, license: false } }), 400, 'rights consent'],
  [draft({ website: 'http://spam' }), 400, 'honeypot'],
  [draft({ elapsed_ms: 500 }), 400, 'too fast'],
  [draft({ author_name: '잼모아운영자' }), 400, 'reserved nickname'],
  [draft({ body: '재밌는 글 보러 오세요 https://spam.example 지금 바로 방문' }), 400, 'link'],
  [draft({ body: '연락 주세요 010-1234-5678 로 문자 주시면 답장 드립니다' }), 400, 'phone number'],
  [draft({ title: '짧' }), 400, 'short title'],
]
for (const [body, status, label] of rejects) {
  result = await call('/api/submissions', { method: 'POST', body, ip: '198.51.100.10' })
  assert.equal(result.status, status, label)
}
result = await call('/api/submissions', { method: 'POST', body: draft(), sameOrigin: false })
assert.equal(result.status, 403, 'Cross-origin submissions are refused')
sqlite.exec("INSERT INTO blocked_terms (id, term) VALUES ('t1', '금지어테스트')")
result = await call('/api/submissions', { method: 'POST', body: draft({ body: '이 문장에는 금지어테스트 가 들어 있어서 접수되면 안 됩니다.' }), ip: '198.51.100.11' })
assert.equal(result.status, 400, 'blocked term')
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM submissions').get().n, 0, 'Rejected input must not be stored')

// 4. A valid submission goes to the private queue only.
const shortDraft = draft({ origin: 'humor_lab', ai_assisted: true })
result = await call('/api/submissions', { method: 'POST', body: shortDraft })
assert.equal(result.status, 201)
const first = { id: result.data.submission.id, token: result.data.status_token }
const visitorCookie = result.cookie
assert.match(visitorCookie, /^jammoa_visitor=/)
const stored = sqlite.prepare('SELECT * FROM submissions WHERE id = ?').get(first.id)
assert.equal(stored.status, 'pending')
assert.equal(stored.origin, 'humor_lab')
assert.equal(stored.ai_assisted, 1)
assert.notEqual(stored.status_token_hash, first.token, 'Only a hash of the status token is stored')
assert.notEqual(stored.ip_hash, '203.0.113.1', 'Raw IP addresses are not stored')
let list = await call('/api/posts?limit=50')
assert.equal(list.data.total, 5, 'Pending submissions are not public')
assert(!JSON.stringify(list.data).includes(shortDraft.title))
result = await call('/api/submissions', { method: 'POST', body: { ...shortDraft }, ip: '203.0.113.2' })
assert.equal(result.status, 409, 'Duplicate content is refused')

// 5. Per-visitor and per-network limits.
result = await call('/api/submissions', { method: 'POST', body: draft(), cookie: visitorCookie })
assert.equal(result.status, 201)
result = await call('/api/submissions', { method: 'POST', body: draft(), cookie: visitorCookie })
assert.equal(result.status, 201)
result = await call('/api/submissions', { method: 'POST', body: draft(), cookie: visitorCookie })
assert.equal(result.status, 429, 'Fourth submission in an hour from one visitor')
for (let index = 0; index < 2; index += 1) {
  result = await call('/api/submissions', { method: 'POST', body: draft(), ip: '203.0.113.1' })
  assert.equal(result.status, 201)
}
result = await call('/api/submissions', { method: 'POST', body: draft(), ip: '203.0.113.1' })
assert.equal(result.status, 429, 'Sixth submission in a day from one network')

// 6. Status lookup needs the private token.
result = await call('/api/submissions/status', { method: 'POST', body: { items: [{ id: first.id, token: 'wrong' }] } })
assert.equal(result.data.submissions[0].status, 'unknown')
result = await call('/api/submissions/status', { method: 'POST', body: { items: [first] } })
assert.equal(result.data.submissions[0].status, 'pending')

// 7. Admin API is locked.
result = await call('/api/admin/submissions')
assert.equal(result.status, 401)
result = await call('/api/admin/submissions', { admin: 'wrong-token-wrong-token-wrong' })
assert.equal(result.status, 401)
env = { ...env, ADMIN_TOKEN: 'short' }
result = await call('/api/admin/submissions', { admin: 'short' })
assert.equal(result.status, 503, 'A weak or missing admin token disables the admin API')
env = { ...env, ADMIN_TOKEN }
result = await call('/api/admin/submissions', { admin: ADMIN_TOKEN })
assert.equal(result.status, 200)
assert.equal(result.data.submissions.length, 5)
assert(!('status_token_hash' in result.data.submissions[0]) && !('visitor_key' in result.data.submissions[0]))
assert(result.data.submissions[0].spam_flags.includes('from-humor-lab'))

// 8. Reject and request changes need a reason the author can see.
const pending = result.data.submissions
result = await call(`/api/admin/submissions/${pending[1].id}/decision`, { method: 'POST', admin: ADMIN_TOKEN, body: { decision: 'reject', reviewer: '운영자A', public_reason: '' } })
assert.equal(result.status, 400)
result = await call(`/api/admin/submissions/${pending[1].id}/decision`, { method: 'POST', admin: ADMIN_TOKEN, body: { decision: 'reject', reviewer: '운영자A', public_reason: '실존 인물을 특정할 수 있어 게시하지 않습니다.' } })
assert.equal(result.data.status, 'rejected')
result = await call(`/api/admin/submissions/${pending[2].id}/decision`, { method: 'POST', admin: ADMIN_TOKEN, body: { decision: 'request_changes', reviewer: '운영자A', public_reason: '마지막 문장을 조금 더 다듬어 다시 보내 주세요.' } })
assert.equal(result.data.status, 'changes_requested')

// 9. Approval publishes a reader post with separate authorship and no ads.
result = await call(`/api/admin/submissions/${first.id}/decision`, { method: 'POST', admin: ADMIN_TOKEN, body: { decision: 'approve', reviewer: '운영자A', internal_note: '개인정보 없음 확인' } })
assert.equal(result.status, 200)
const readerPostId = result.data.post_id
result = await call(`/api/admin/submissions/${first.id}/decision`, { method: 'POST', admin: ADMIN_TOKEN, body: { decision: 'approve', reviewer: '운영자A' } })
assert.equal(result.status, 409, 'A submission cannot be published twice')
const review = sqlite.prepare('SELECT * FROM editorial_reviews WHERE post_id = ?').get(readerPostId)
assert.equal(review.ads_approved, 0, 'Approval never turns on ads')
assert.notEqual(review.content_origin, 'original', 'Reader posts never reuse the AI-original label')
list = await call('/api/posts?limit=50')
assert.equal(list.data.total, 6)
const readerPost = list.data.posts.find((post) => post.id === readerPostId)
assert.equal(readerPost.author_kind, 'reader')
assert.equal(readerPost.author_display, '퇴근길관찰자')
assert.equal(readerPost.ai_assisted, true)
assert.equal(readerPost.ad_eligible, false)
assert.equal(readerPost.indexable, false, 'Short reader posts are readable but kept out of the index')
assert.equal(readerPost.source_url, null)
assert.equal(readerPost.up_count, 0, 'No fake reactions')
assert.equal(readerPost.comment_count, 0)
const aiPost = list.data.posts.find((post) => post.id === 'original-1')
assert.equal(aiPost.author_kind, 'ai_original')
assert.equal(aiPost.author_display, '잼모아 AI 창작')
result = await call('/api/submissions/status', { method: 'POST', body: { items: [first, { id: pending[1].id, token: 'x' }] } })
assert.equal(result.data.submissions[0].post_url, `/posts/${readerPostId}`)
result = await call(`/api/posts?q=${encodeURIComponent('퇴근길관찰자')}&scope=source`)
assert.equal(result.data.total, 1, 'Author search finds reader nicknames')

// A long reader post is indexable and appears in the sitemap.
const longId = pending[3].id
result = await call(`/api/admin/submissions/${longId}/decision`, { method: 'POST', admin: ADMIN_TOKEN, body: { decision: 'approve', reviewer: '운영자A', body: `${'출근길 엘리베이터에서 생긴 일을 길게 적어 봅니다. 처음에는 닫힘 버튼을 눌렀고 문이 닫히는 듯했습니다. '.repeat(4)}` } })
const longPostId = result.data.post_id
const sitemap = await (await worker.fetch(new Request(`${origin}/sitemap.xml`), env)).text()
assert(sitemap.includes(`/posts/${longPostId}</loc>`))
assert(!sitemap.includes(`/posts/${readerPostId}</loc>`))
assert(!sitemap.includes('/posts/post-53'), 'Unreviewed legacy posts stay out of the sitemap')
const originalSubmission = sqlite.prepare('SELECT body FROM submissions WHERE id = ?').get(longId)
assert(!originalSubmission.body.startsWith('출근길'), 'The submitted original is kept unchanged when an operator edits')

// 10. Legacy data is untouched: unreviewed posts stay hidden, counts unchanged.
assert.equal((await call('/api/posts/post-5318')).status, 404)
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM editorial_reviews WHERE post_id LIKE 'post-%'").get().n, 0)
assert.equal(sqlite.prepare("SELECT SUM(up_count) AS n FROM posts WHERE id LIKE 'post-%'").get().n, 30 * 33)

// 11. Reports: reader posts and comments auto-hide after three networks; editorial posts wait.
const commenter = await call(`/api/posts/${readerPostId}/comments`, { method: 'POST', body: { author_name: '읽는사람', body: '저도 오늘 똑같은 일을 겪었어요 ㅋㅋ', website: '' }, ip: '192.0.2.50' })
assert.equal(commenter.status, 201)
const commentId = commenter.data.comment.id
result = await call('/api/reports', { method: 'POST', body: { target_type: 'post', target_id: readerPostId, reason: 'nope' } })
assert.equal(result.status, 400)
result = await call('/api/reports', { method: 'POST', body: { target_type: 'post', target_id: 'post-5318', reason: 'spam' } })
assert.equal(result.status, 404, 'Hidden posts cannot be reported through the public API')
for (const ip of ['192.0.2.1', '192.0.2.2']) {
  result = await call('/api/reports', { method: 'POST', body: { target_type: 'post', target_id: readerPostId, reason: 'privacy', detail: '실명이 보입니다' }, ip })
  assert.equal(result.data.hidden, false)
}
const sameVisitor = result.cookie
result = await call('/api/reports', { method: 'POST', body: { target_type: 'post', target_id: readerPostId, reason: 'privacy' }, ip: '192.0.2.2', cookie: sameVisitor })
assert.equal(result.data.already_reported, true, 'One visitor counts once')
result = await call('/api/reports', { method: 'POST', body: { target_type: 'post', target_id: readerPostId, reason: 'privacy' }, ip: '192.0.2.3' })
assert.equal(result.data.hidden, true)
assert.equal((await call(`/api/posts/${readerPostId}`)).status, 404, 'Auto-hidden reader post is no longer public')
for (const ip of ['192.0.2.11', '192.0.2.12', '192.0.2.13']) {
  await call('/api/reports', { method: 'POST', body: { target_type: 'post', target_id: 'original-1', reason: 'other' }, ip })
}
assert.equal((await call('/api/posts/original-1')).status, 200, 'Editorial posts are not auto-hidden by reports')
for (const ip of ['192.0.2.21', '192.0.2.22', '192.0.2.23']) {
  await call('/api/reports', { method: 'POST', body: { target_type: 'comment', target_id: commentId, reason: 'hate' }, ip })
}
// The parent post is hidden, so check the comment directly.
assert.equal(sqlite.prepare('SELECT status FROM comments WHERE id = ?').get(commentId).status, 'visible', 'Comments on hidden posts cannot be reported')
const editorialComment = await call('/api/posts/original-2/comments', { method: 'POST', body: { author_name: '읽는사람', body: '광고성 댓글 테스트입니다 정말로요', website: '' }, ip: '192.0.2.60' })
for (const ip of ['192.0.2.31', '192.0.2.32', '192.0.2.33']) {
  await call('/api/reports', { method: 'POST', body: { target_type: 'comment', target_id: editorialComment.data.comment.id, reason: 'spam' }, ip })
}
assert.equal(sqlite.prepare('SELECT status FROM comments WHERE id = ?').get(editorialComment.data.comment.id).status, 'hidden')
assert.equal((await call('/api/posts/original-2')).data.comments.length, 0)

// 12. Operators see reports, dismiss or act, and can restore what moderation hid.
result = await call('/api/admin/reports', { admin: ADMIN_TOKEN })
const editorialReport = result.data.reports.find((report) => report.target_id === 'original-1')
assert.equal(editorialReport.open_count, 3)
result = await call(`/api/admin/reports/${editorialReport.id}/resolve`, { method: 'POST', admin: ADMIN_TOKEN, body: { action: 'dismiss', reviewer: '운영자A' } })
assert.equal(result.data.status, 'dismissed')
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM content_reports WHERE target_id = 'original-1' AND status = 'open'").get().n, 0)
result = await call('/api/admin/moderate', { method: 'POST', admin: ADMIN_TOKEN, body: { target_type: 'post', target_id: readerPostId, action: 'restore', reviewer: '운영자A', note: '개인정보 아님 확인' } })
assert.equal(result.data.changed, true)
assert.equal((await call(`/api/posts/${readerPostId}`)).status, 200)
result = await call('/api/admin/moderate', { method: 'POST', admin: ADMIN_TOKEN, body: { target_type: 'post', target_id: 'post-5318', action: 'restore', reviewer: '운영자A' } })
assert.equal(result.data.changed, false, 'Restore cannot publish posts that moderation never hid')
result = await call('/api/admin/comments', { admin: ADMIN_TOKEN })
assert(result.data.comments.length >= 2)
assert(sqlite.prepare('SELECT COUNT(*) AS n FROM moderation_actions').get().n >= 6, 'Every decision is logged')

// 12b. Posts hidden earlier by cleanup scripts can never be republished via hide+restore.
sqlite.exec(`INSERT INTO posts (id, board_id, title, summary, body, source_name, source_url, status, content_hash, created_at, published_at, editor_note) VALUES ('post-script-hidden', 'humor', '정리 스크립트가 숨긴 글', '요약', '${longBody}', '루리웹', 'https://example.com/hidden', 'hidden', 'hh', '2026-08-01T00:00:00.000Z', '2026-08-01T00:00:00.000Z', '${longNote}')`)
sqlite.exec(`INSERT INTO editorial_reviews (post_id, decision, reviewed_at, reviewer, content_origin, rights_basis, value_added, ads_approved) VALUES ('post-script-hidden', 'approved', '2026-10-01T00:00:00.000Z', '검수자', 'commentary', '권리 근거 기록 테스트', '${'가치 설명 '.repeat(20)}', 0)`)
result = await call('/api/admin/moderate', { method: 'POST', admin: ADMIN_TOKEN, body: { target_type: 'post', target_id: 'post-script-hidden', action: 'hide', reviewer: '운영자A' } })
assert.equal(result.data.changed, false)
result = await call('/api/admin/moderate', { method: 'POST', admin: ADMIN_TOKEN, body: { target_type: 'post', target_id: 'post-script-hidden', action: 'restore', reviewer: '운영자A' } })
assert.equal(result.data.changed, false, 'A no-op hide must not unlock restore')
assert.equal(sqlite.prepare("SELECT status FROM posts WHERE id = 'post-script-hidden'").get().status, 'hidden')
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM moderation_actions WHERE target_id = 'post-script-hidden'").get().n, 0, 'No-op actions are not logged')

// 12c. One IPv6 /64 counts as one network for auto-hide.
assert.equal(networkKey('2001:db8:1:1::a'), networkKey('2001:0db8:0001:0001:ffff::1'))
assert.notEqual(networkKey('2001:db8:1:1::a'), networkKey('2001:db8:1:2::a'))
assert.equal(networkKey('203.0.113.7'), '203.0.113.7')
const ipv6Target = pending[4].id
result = await call(`/api/admin/submissions/${ipv6Target}/decision`, { method: 'POST', admin: ADMIN_TOKEN, body: { decision: 'approve', reviewer: '운영자A' } })
const ipv6PostId = result.data.post_id
for (const ip of ['2001:db8:5:5::1', '2001:db8:5:5::2', '2001:db8:5:5:abcd::3']) {
  result = await call('/api/reports', { method: 'POST', body: { target_type: 'post', target_id: ipv6PostId, reason: 'spam' }, ip })
  assert.equal(result.data.hidden, false, 'Rotating addresses inside one /64 is still one reporter')
}

// 12d. A reject that lands between read and write leaves no public post.
result = await call('/api/submissions', { method: 'POST', body: draft(), ip: '198.51.100.77' })
const raced = result.data.submission.id
beforeNextBatch = () => sqlite.prepare("UPDATE submissions SET status = 'rejected', public_reason = '동시 거절' WHERE id = ?").run(raced)
result = await call(`/api/admin/submissions/${raced}/decision`, { method: 'POST', admin: ADMIN_TOKEN, body: { decision: 'approve', reviewer: '운영자B' } })
assert.equal(result.status, 409)
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM posts WHERE id LIKE ?").get(`reader-%-${raced.slice(0, 8)}`).n, 0, 'No post for a submission someone else rejected')
assert.equal(sqlite.prepare('SELECT status FROM submissions WHERE id = ?').get(raced).status, 'rejected')

// 12e. Dropping cookies does not allow unlimited reports from one network.
let floodStatus = 0
for (let index = 0; index < 22; index += 1) {
  const res = await call('/api/reports', { method: 'POST', body: { target_type: 'post', target_id: index % 2 ? 'original-3' : 'original-4', reason: 'other' }, ip: '198.51.100.200' })
  floodStatus = res.status
}
assert.equal(floodStatus, 429)
assert(sqlite.prepare("SELECT COUNT(*) AS n FROM content_reports WHERE created_at > '2000'").get().n < 60)

// 13. Nothing above changed the legacy rows.
const legacyNow = sqlite.prepare("SELECT * FROM posts WHERE (id LIKE 'post-%' OR id LIKE 'original-%') AND id <> 'post-script-hidden' ORDER BY id").all()
assert.equal(legacyNow.length, 35)
assert(legacyNow.every((row) => row.status === 'published'))

globalThis.fetch = realFetch
console.log('Reader submission, moderation, report, and spam checks passed')
