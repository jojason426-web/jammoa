type Env = {
  DB: D1Database
  IMAGES: R2Bucket
  CRAWL_QUEUE: Queue<CrawlMessage>
  ASSETS: Fetcher
}

type CrawlMessage = {
  sourceId: string
  targetUrl: string
}

const jsonHeaders = {
  'content-type': 'application/json; charset=utf-8',
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (url.hostname === 'www.jammoa.com') {
      url.hostname = 'jammoa.com'
      return Response.redirect(url.toString(), request.method === 'GET' || request.method === 'HEAD' ? 301 : 308)
    }

    if (url.pathname.startsWith('/images/')) {
      return serveR2Image(env, url)
    }

    if (url.pathname === '/google51bc3364bc8630ce.html') {
      return new Response('google-site-verification: google51bc3364bc8630ce.html', {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'public, max-age=300',
        },
      })
    }

    if (url.pathname === '/sitemap.xml' && request.method === 'GET') {
      return serveSitemap(env)
    }

    const publicPostMatch = url.pathname.match(/^\/posts\/([^/]+)$/)
    if (publicPostMatch && request.method === 'GET') {
      return servePostPage(request, env, decodeURIComponent(publicPostMatch[1]))
    }

    if (!url.pathname.startsWith('/api/')) {
      if (shouldServeAssetDirectly(url.pathname)) {
        return env.ASSETS.fetch(request)
      }
      return serveAppPage(request, env)
    }

    try {
      if (url.pathname === '/api/health') {
        return json({ ok: true, service: 'jammoa-api' })
      }

      if (url.pathname === '/api/posts' && request.method === 'GET') {
        return listPosts(env, url)
      }

      if (url.pathname === '/api/boards' && request.method === 'GET') {
        return listBoardCounts(env)
      }

      if (url.pathname === '/api/activity' && request.method === 'GET') {
        return recentActivity(env)
      }

      const postMatch = url.pathname.match(/^\/api\/posts\/([^/]+)$/)
      if (postMatch && request.method === 'GET') {
        return getPost(env, postMatch[1])
      }

      const commentMatch = url.pathname.match(/^\/api\/posts\/([^/]+)\/comments$/)
      if (commentMatch && request.method === 'POST') {
        return addComment(request, env, commentMatch[1])
      }

      const voteMatch = url.pathname.match(/^\/api\/posts\/([^/]+)\/vote$/)
      if (voteMatch && request.method === 'POST') {
        return addVote(request, env, voteMatch[1])
      }

      if (url.pathname === '/api/crawl/enqueue' && request.method === 'POST') {
        const body = (await request.json()) as CrawlMessage
        await env.CRAWL_QUEUE.send(body)
        return json({ ok: true, queued: body })
      }

      return json({ error: 'Not found' }, 404)
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : 'Unknown error' }, 500)
    }
  },

  async scheduled(_event: ScheduledEvent, env: Env): Promise<void> {
    const sources = await env.DB.prepare(
      'SELECT id, list_url FROM crawl_sources WHERE enabled = 1 ORDER BY last_crawled_at ASC LIMIT 10',
    ).all<{ id: string; list_url: string }>()

    for (const source of sources.results ?? []) {
      await env.CRAWL_QUEUE.send({ sourceId: source.id, targetUrl: source.list_url })
      await env.DB.prepare('UPDATE crawl_sources SET last_crawled_at = ? WHERE id = ?')
        .bind(new Date().toISOString(), source.id)
        .run()
    }
  },

  async queue(batch: MessageBatch<CrawlMessage>, env: Env): Promise<void> {
    for (const message of batch.messages) {
      await env.DB.prepare(
        'INSERT INTO crawl_jobs (id, source_id, target_url, status, message, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
        .bind(crypto.randomUUID(), message.body.sourceId, message.body.targetUrl, 'queued', 'Queued for allowlisted importer', new Date().toISOString())
        .run()
      message.ack()
    }
  },
}

function shouldServeAssetDirectly(pathname: string): boolean {
  return /^\/(assets|icons?|favicon|google|ads\.txt|robots\.txt)/.test(pathname) || /\.[a-z0-9]+$/i.test(pathname)
}

async function serveAppPage(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const knownPages = new Set(['/', '/humor-lab', '/about', '/editorial', '/business', '/contact', '/privacy', '/terms', '/content-policy', '/ads'])
  if (!knownPages.has(url.pathname) && !/^\/notices\/(notice-rules|notice-moderation|notice-safety)$/.test(url.pathname)) {
    return new Response('페이지를 찾을 수 없습니다.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
  }
  const assetRequest = new Request(`${url.origin}/`, request)
  const assetResponse = await env.ASSETS.fetch(assetRequest)
  const boardNames: Record<string, string> = { humor: '유머', meme: '짤방', video: '움짤', issue: '이슈', legend: '레전드' }
  const board = url.searchParams.get('board')
  let shouldNoindex = url.pathname === '/ads' || url.pathname.startsWith('/notices/') || url.searchParams.has('q') || url.searchParams.get('sort') === 'best' || Boolean(board && !boardNames[board])
  let rewriter = new HTMLRewriter()
  if (url.pathname === '/') {
    const rawPage = Number(url.searchParams.get('page') || 1)
    const page = Number.isFinite(rawPage) ? Math.max(1, Math.min(Math.trunc(rawPage), 3334)) : 1
    const listUrl = new URL(url)
    listUrl.searchParams.set('limit', '30')
    listUrl.searchParams.set('offset', String((page - 1) * 30))
    const { posts, total } = await fetchListPage(env, listUrl)
    if (total === 0 || (page > 1 && (page - 1) * 30 >= total)) shouldNoindex = true
    const listTitle = `${board ? boardNames[board] || '게시글' : '전체글'} 목록${page > 1 ? ` ${page}페이지` : ''} | 잼모아`
    rewriter = rewriter
      .on('title', { element(element) { element.setInnerContent(listTitle) } })
      .on('meta[name="description"]', { element(element) { element.setAttribute('content', `${board ? boardNames[board] || '게시글' : '전체'} 게시글 ${total}개를 페이지별로 탐색하고 독자 의견을 확인하세요.`) } })
    rewriter = rewriter.on('#root', {
      element(element) {
        element.prepend(renderListFallback(posts, total, page, url), { html: true })
      },
    })
    const canonical = new URL(url.origin)
    canonical.pathname = '/'
    for (const key of ['board', 'page']) {
      const value = url.searchParams.get(key)
      if (value && !(key === 'page' && page === 1)) canonical.searchParams.set(key, value)
    }
    rewriter = rewriter.on('link[rel="canonical"]', { element(element) { element.setAttribute('href', canonical.toString()) } })
  } else if (url.pathname === '/humor-lab') {
    rewriter = rewriter
      .on('title', { element(element) { element.setInnerContent('한 줄 유머 실험실 | 잼모아') } })
      .on('meta[name="description"]', { element(element) { element.setAttribute('content', '일상에서 관찰한 장면을 예상과 전환으로 연결해 자기 문장으로 만드는 잼모아 창작 도구입니다.') } })
      .on('link[rel="canonical"]', { element(element) { element.setAttribute('href', `${siteOrigin}/humor-lab`) } })
      .on('#root', { element(element) { element.prepend(renderLabFallback(), { html: true }) } })
  }
  if (shouldNoindex) {
    rewriter = rewriter.on('meta[name="robots"]', {
      element(element) {
        element.setAttribute('content', 'noindex, follow')
      },
    })
  }
  const transformed = rewriter.transform(assetResponse)
  const headers = new Headers(transformed.headers)
  if (shouldNoindex) headers.set('x-robots-tag', 'noindex, follow')
  headers.set('cache-control', 'public, max-age=60')
  return new Response(transformed.body, { status: transformed.status, headers })
}

function renderLabFallback(): string {
  return '<main><article><h1>한 줄 유머 실험실</h1><p>일상에서 관찰한 장면을 직접 만든 유머 문장으로 정리하는 도구입니다. 입력한 내용은 서버에 저장되지 않습니다.</p><h2>관찰, 예상, 전환</h2><p>한 장면을 짧게 묘사하고 보통 기대할 결과를 적은 뒤, 실제로 달랐던 지점에서 끝냅니다. 마지막 문장은 앞의 상황과 연결되어야 처음 읽는 사람도 웃음의 이유를 이해할 수 있습니다.</p><ol><li>관찰: 누가 어디에서 무엇을 했는지 적습니다.</li><li>예상: 그 장면에서 자연스럽게 기대할 결과를 적습니다.</li><li>전환: 예상과 달랐지만 앞의 장면 때문에 납득되는 결과를 적습니다.</li></ol><p>가상 예시: 회의가 5분 일찍 끝났다. 커피 마실 시간이 생겼다고 생각했는데, 그 5분 동안 다음 회의 일정을 잡았다.</p><h2>공유하기 전 확인</h2><p>다른 사람의 글이나 이미지를 그대로 옮기지 않았는지, 특정인의 사생활이나 피해를 웃음거리로 삼지 않는지 확인하세요.</p><p><a href="/contact">직접 만든 글 제안 방법</a></p></article></main>'
}

function renderListFallback(posts: Record<string, unknown>[], total: number, page: number, url: URL): string {
  const links = posts.map((post) => `<li><a href="/posts/${encodeURIComponent(String(post.id))}">${escapeHtml(String(post.title))}</a></li>`).join('')
  const pages = Math.ceil(total / 30)
  const pageLinks = [page - 1, page + 1].filter((number) => number >= 1 && number <= pages).map((number) => {
    const target = new URL(url)
    if (number === 1) target.searchParams.delete('page')
    else target.searchParams.set('page', String(number))
    return `<a href="${escapeHtml(target.pathname + target.search)}">${number < page ? '이전' : '다음'} 페이지</a>`
  }).join(' ')
  return `<main data-static-list="true"><h1>잼모아 게시글</h1><p>${total}개 글 중 ${page}페이지</p><ol>${links}</ol><nav aria-label="목록 페이지">${pageLinks}</nav></main>`
}

type SocialPost = {
  id: string
  title: string
  summary: string | null
  body: string | null
  image_url: string | null
  source_image_url: string | null
  source_url: string | null
  source_name: string | null
  editor_note: string | null
  published_at: string | null
  author_name: string | null
  ads_approved?: number | null
  content_origin?: 'original' | 'licensed' | 'commentary' | null
}

const approvedPostClause = "p.status = 'published' AND r.decision = 'approved' AND LENGTH(TRIM(COALESCE(p.editor_note, ''))) >= 120 AND LENGTH(TRIM(COALESCE(p.title, '') || ' ' || COALESCE(p.summary, '') || ' ' || COALESCE(p.body, ''))) >= 220"

async function servePostPage(request: Request, env: Env, id: string): Promise<Response> {
  const post = await env.DB.prepare(
    `SELECT p.id, p.title, p.summary, p.body, p.image_url, p.source_image_url, p.source_url, p.source_name, p.editor_note, p.published_at, p.author_name, r.ads_approved, r.content_origin FROM posts p JOIN editorial_reviews r ON r.post_id = p.id WHERE p.id = ? AND ${approvedPostClause}`,
  ).bind(id).first<SocialPost>()

  if (!post) {
    return new Response('게시글을 찾을 수 없습니다.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
  }

  const url = new URL(request.url)
  const canonicalUrl = `${url.origin}/posts/${encodeURIComponent(post.id)}`
  const description = toDescription(post.editor_note || post.summary || post.body || post.title)
  const imagePath = post.image_url || post.source_image_url
  const imageUrl = imagePath ? new URL(imagePath, url.origin).toString() : null
  const pageTitle = `${post.title} | \uC7BC\uBAA8\uC544`
  const shouldNoindex = isLowQualityPost(post)
  const commentResult = await env.DB.prepare('SELECT author_name, body, created_at FROM comments WHERE post_id = ? AND status = ? ORDER BY created_at ASC LIMIT 200')
    .bind(id, 'visible').all<{ author_name: string; body: string; created_at: string }>()
  const comments = commentResult.results ?? []
  // Cloudflare Assets redirects /index.html to /. Fetch the root asset directly so
  // the transformed post response remains a 200 instead of inheriting that 307.
  const assetRequest = new Request(`${url.origin}/`, request)
  const assetResponse = await env.ASSETS.fetch(assetRequest)

  let rewriter = new HTMLRewriter()
    .on('title', { element(element) { element.setInnerContent(pageTitle) } })
    .on('link[rel="canonical"]', { element(element) { element.setAttribute('href', canonicalUrl) } })
    .on('meta[name="robots"]', { element(element) { element.setAttribute('content', shouldNoindex ? 'noindex, follow' : 'index, follow') } })
    .on('meta[name="description"]', { element(element) { element.setAttribute('content', description) } })
    .on('meta[property="og:type"]', { element(element) { element.setAttribute('content', 'article') } })
    .on('meta[property="og:title"]', { element(element) { element.setAttribute('content', post.title) } })
    .on('meta[property="og:description"]', { element(element) { element.setAttribute('content', description) } })
    .on('meta[property="og:url"]', { element(element) { element.setAttribute('content', canonicalUrl) } })

  if (imageUrl) {
    rewriter = rewriter.on('head', {
      element(element) {
        element.append(`<meta property="og:image" content="${escapeHtml(imageUrl)}" />`, { html: true })
        element.append('<meta name="twitter:card" content="summary_large_image" />', { html: true })
        element.append(`<meta name="twitter:image" content="${escapeHtml(imageUrl)}" />`, { html: true })
      },
    })
  }

  if (!shouldNoindex && Number(post.ads_approved || 0) === 1) {
    rewriter = rewriter.on('head', {
      element(element) {
        element.append('<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-2463440186274657" crossorigin="anonymous"></script>', { html: true })
      },
    })
  }

  rewriter = rewriter.on('#root', {
    element(element) {
      element.prepend(renderPostFallback(post, canonicalUrl, comments), { html: true })
    },
  })

  if (!shouldNoindex) {
    const structuredData = {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: post.title,
      description,
      mainEntityOfPage: canonicalUrl,
      datePublished: post.published_at || undefined,
      author: { '@type': 'Organization', name: '잼모아 편집팀' },
      publisher: { '@type': 'Organization', name: '베스테노(Besteno)', url: siteOrigin },
      isBasedOn: validSourceUrl(post.source_url) || undefined,
    }
    rewriter = rewriter.on('head', {
      element(element) {
        element.append(`<script type="application/ld+json">${JSON.stringify(structuredData).replace(/</g, '\\u003c')}</script>`, { html: true })
      },
    })
  }

  const transformed = rewriter.transform(assetResponse)
  const headers = new Headers(transformed.headers)
  headers.set('x-jammoa-social-meta', 'dynamic')
  if (shouldNoindex) {
    headers.set('x-robots-tag', 'noindex, follow')
  }
  headers.set('cache-control', 'public, max-age=60')
  return new Response(transformed.body, { status: transformed.status, headers })
}

function isLowQualityPost(post: SocialPost): boolean {
  const text = `${post.title} ${post.summary || ''} ${post.body || ''}`.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  return text.length < 220 || (post.editor_note?.trim().length || 0) < 120
}

function validSourceUrl(value: string | null): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.hostname === 'jammoa.com') return null
    url.hash = ''
    return url.toString()
  } catch {
    return null
  }
}

function renderPostFallback(post: SocialPost, canonicalUrl: string, comments: { author_name: string; body: string; created_at: string }[]): string {
  const paragraphs = (post.body || '').split(/\n{2,}|\n/).map((part) => part.trim()).filter(Boolean)
  const sourceUrl = validSourceUrl(post.source_url)
  const source = sourceUrl ? `<p>원문: <a href="${escapeHtml(sourceUrl)}" rel="nofollow noopener noreferrer">${escapeHtml(new URL(sourceUrl).hostname)}</a></p>` : ''
  const note = post.editor_note?.trim() ? `<section><h2>잼모아 편집 메모</h2><p>${escapeHtml(post.editor_note)}</p></section>` : ''
  const readerComments = comments.length
    ? `<section><h2>독자 의견</h2>${comments.map((comment) => `<p><strong>${escapeHtml(comment.author_name)}</strong> <time datetime="${escapeHtml(comment.created_at)}">${escapeHtml(comment.created_at.slice(0, 10))}</time><br>${escapeHtml(comment.body)}</p>`).join('')}</section>`
    : ''
  const summary = (post.summary || '').replace(/\s+/g, ' ').trim()
  const body = (post.body || '').replace(/\s+/g, ' ').trim()
  const distinctSummary = summary.length > 30 && summary !== post.title && !body.startsWith(summary.slice(0, 80))
  const origin = post.content_origin === 'original' ? '<p>AI가 새로 쓴 가상의 이야기입니다. 실제 제보나 실화가 아닙니다.</p>' : ''
  return `<article data-static-post="true"><h1>${escapeHtml(post.title)}</h1>${origin}${distinctSummary ? `<p>${escapeHtml(summary)}</p>` : ''}${note}<section><h2>게시글 내용</h2>${paragraphs.map((part) => `<p>${escapeHtml(part)}</p>`).join('')}</section>${source}${readerComments}<p><a href="${escapeHtml(canonicalUrl)}">잼모아에서 보기</a></p></article>`
}

function toDescription(value: string): string {
  return value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180)
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

const siteOrigin = 'https://jammoa.com'

async function serveSitemap(env: Env): Promise<Response> {
  const postUrls: { loc: string; lastmod: string }[] = []
  const now = new Date().toISOString()
  // D1 limits rows returned by a query. Walk all reviewed posts so older URLs
  // remain discoverable instead of silently dropping off the sitemap.
  for (let offset = 0; ; offset += 500) {
    const batch = await env.DB.prepare(
      `SELECT p.id, p.title, p.summary, p.body, p.image_url, p.source_image_url, p.source_url, p.source_name, p.editor_note, p.published_at, p.author_name, r.content_origin FROM posts p JOIN editorial_reviews r ON r.post_id = p.id WHERE ${approvedPostClause} ORDER BY p.published_at DESC, p.id DESC LIMIT 500 OFFSET ?`,
    ).bind(offset).all<SocialPost>()
    for (const post of batch.results ?? []) {
      if (!isLowQualityPost(post)) postUrls.push({ loc: `${siteOrigin}/posts/${encodeURIComponent(post.id)}`, lastmod: post.published_at || now })
    }
    if ((batch.results?.length ?? 0) < 500) break
  }
  const urls = [
    { loc: `${siteOrigin}/`, lastmod: now },
    { loc: `${siteOrigin}/about`, lastmod: now },
    { loc: `${siteOrigin}/humor-lab`, lastmod: now },
    { loc: `${siteOrigin}/editorial`, lastmod: now },
    { loc: `${siteOrigin}/business`, lastmod: now },
    { loc: `${siteOrigin}/contact`, lastmod: now },
    { loc: `${siteOrigin}/privacy`, lastmod: now },
    { loc: `${siteOrigin}/terms`, lastmod: now },
    { loc: `${siteOrigin}/content-policy`, lastmod: now },
    ...postUrls,
  ]
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((item) => `  <url>\n    <loc>${escapeHtml(item.loc)}</loc>\n    <lastmod>${escapeHtml(item.lastmod)}</lastmod>\n  </url>`)
    .join('\n')}\n</urlset>\n`

  return new Response(xml, {
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, max-age=300',
    },
  })
}

async function listPosts(env: Env, url: URL): Promise<Response> {
  const { posts, total } = await fetchListPage(env, url)
  return json({ posts: posts.map(toPublicPost), total })
}

async function fetchListPage(env: Env, url: URL): Promise<{ posts: Record<string, unknown>[]; total: number }> {
  const board = url.searchParams.get('board')
  const sort = url.searchParams.get('sort') === 'best' ? 'best' : 'latest'
  const scope = url.searchParams.get('scope')
  const search = url.searchParams.get('q')?.trim().slice(0, 100) || ''
  const rawLimit = Number(url.searchParams.get('limit') ?? 30)
  const rawOffset = Number(url.searchParams.get('offset') ?? 0)
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(Math.trunc(rawLimit), 100)) : 30
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.min(Math.trunc(rawOffset), 100000)) : 0
  const conditions = [approvedPostClause]
  const bindings: (string | number)[] = []
  if (board && board !== 'all') {
    conditions.push('p.board_id = ?')
    bindings.push(board)
  }
  if (search) {
    const field = scope === 'source' ? 'p.source_name' : scope === 'content'
      ? "p.title || ' ' || p.summary || ' ' || p.body || ' ' || p.source_name" : 'p.title'
    conditions.push(`INSTR(LOWER(${field}), LOWER(?)) > 0`)
    bindings.push(search)
  }
  const where = `WHERE ${conditions.join(' AND ')}`

  const orderBy =
    sort === 'best'
      ? '(real_up_count * 3 + real_comment_count * 1.5) DESC, p.published_at DESC, p.id DESC'
      : 'p.published_at DESC, p.id DESC'

  const from = 'FROM posts p JOIN editorial_reviews r ON r.post_id = p.id'
  const query = `SELECT p.*, r.ads_approved, r.content_origin, (SELECT COUNT(*) FROM votes v WHERE v.post_id = p.id AND v.value = 1) AS real_up_count, (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id AND c.status = 'visible') AS real_comment_count ${from} ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`
  const [result, count] = await Promise.all([
    env.DB.prepare(query).bind(...bindings, limit, offset).all<Record<string, unknown>>(),
    env.DB.prepare(`SELECT COUNT(*) AS total ${from} ${where}`).bind(...bindings).first<{ total: number }>(),
  ])
  return { posts: result.results ?? [], total: Number(count?.total || 0) }
}

async function recentActivity(env: Env): Promise<Response> {
  const comments = await env.DB.prepare(
    `SELECT c.id, c.post_id, p.title AS post_title, c.author_name, c.body, c.created_at FROM comments c JOIN posts p ON p.id = c.post_id JOIN editorial_reviews r ON r.post_id = p.id WHERE c.status = 'visible' AND ${approvedPostClause} ORDER BY c.created_at DESC LIMIT 5`,
  ).all()
  return json({ comments: comments.results ?? [] })
}

async function listBoardCounts(env: Env): Promise<Response> {
  const result = await env.DB.prepare(
    `SELECT p.board_id, COUNT(*) AS total FROM posts p JOIN editorial_reviews r ON r.post_id = p.id WHERE ${approvedPostClause} GROUP BY p.board_id`,
  ).all<{ board_id: string; total: number }>()
  return json({ boards: result.results ?? [] })
}

async function getPost(env: Env, id: string): Promise<Response> {
  const post = await env.DB.prepare(`SELECT p.*, r.ads_approved, r.content_origin, (SELECT COUNT(*) FROM votes v WHERE v.post_id = p.id AND v.value = 1) AS real_up_count, (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id AND c.status = 'visible') AS real_comment_count FROM posts p JOIN editorial_reviews r ON r.post_id = p.id WHERE p.id = ? AND ${approvedPostClause}`).bind(id).first()
  if (!post) {
    return json({ error: 'Post not found' }, 404)
  }

  const comments = await env.DB.prepare('SELECT id, author_name, body, created_at FROM comments WHERE post_id = ? AND status = ? ORDER BY created_at ASC LIMIT 200')
    .bind(id, 'visible')
    .all()

  return json({ post: toPublicPost(post), comments: comments.results ?? [] })
}

function toPublicPost(post: Record<string, unknown>): Record<string, unknown> {
  const sourceUrl = validSourceUrl(typeof post.source_url === 'string' ? post.source_url : null)
  return {
    id: post.id,
    board_id: post.board_id,
    title: post.title,
    summary: post.summary,
    body: post.body,
    source_url: sourceUrl,
    source_name: sourceUrl ? new URL(sourceUrl).hostname : String(post.source_name || '잼모아'),
    content_origin: post.content_origin,
    editor_note: post.editor_note,
    indexable: !isLowQualityPost(post as SocialPost),
    ad_eligible: Number(post.ads_approved || 0) === 1 && !isLowQualityPost(post as SocialPost),
    image_url: post.image_url || post.source_image_url,
    published_at: post.published_at,
    up_count: Number(post.real_up_count || 0),
    comment_count: Number(post.real_comment_count || 0),
  }
}

function sameOriginRequest(request: Request): boolean {
  const origin = request.headers.get('origin')
  return origin === new URL(request.url).origin && request.headers.get('content-type')?.includes('application/json') === true
}

function visitorIdentity(request: Request): { key: string; cookie?: string } {
  const existing = request.headers.get('cookie')?.match(/(?:^|;\s*)jammoa_visitor=([0-9a-f-]{36})(?:;|$)/i)?.[1]
  if (existing && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(existing)) {
    return { key: existing }
  }
  const key = crypto.randomUUID()
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
  return { key, cookie: `jammoa_visitor=${key}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}` }
}

async function addComment(request: Request, env: Env, id: string): Promise<Response> {
  if (!sameOriginRequest(request)) return json({ error: '잘못된 요청입니다.' }, 403)
  const payload = await request.json() as { author_name?: unknown; body?: unknown; website?: unknown }
  if (payload.website) return json({ error: '등록할 수 없습니다.' }, 400)
  const author = typeof payload.author_name === 'string' ? payload.author_name.trim() : ''
  const body = typeof payload.body === 'string' ? payload.body.trim() : ''
  if (author.length < 2 || author.length > 20 || body.length < 10 || body.length > 1000 || /https?:\/\/|<[^>]+>/i.test(body)) {
    return json({ error: '닉네임은 2~20자, 의견은 10~1000자로 작성하고 링크는 제외해 주세요.' }, 400)
  }
  const post = await env.DB.prepare(`SELECT p.id FROM posts p JOIN editorial_reviews r ON r.post_id = p.id WHERE p.id = ? AND ${approvedPostClause}`).bind(id).first()
  if (!post) return json({ error: '게시글을 찾을 수 없습니다.' }, 404)
  const visitor = visitorIdentity(request)
  const recent = await env.DB.prepare('SELECT COUNT(*) AS count FROM comments WHERE visitor_key = ? AND created_at > ?')
    .bind(visitor.key, new Date(Date.now() - 60 * 60 * 1000).toISOString()).first<{ count: number }>()
  if ((recent?.count || 0) >= 3) return json({ error: '한 시간에 의견은 3개까지 남길 수 있습니다.' }, 429)
  const duplicate = await env.DB.prepare('SELECT id FROM comments WHERE post_id = ? AND visitor_key = ? AND body = ? LIMIT 1')
    .bind(id, visitor.key, body).first()
  if (duplicate) return json({ error: '이미 등록한 의견입니다.' }, 409)
  const comment = { id: crypto.randomUUID(), author_name: author, body, created_at: new Date().toISOString() }
  await env.DB.prepare('INSERT INTO comments (id, post_id, author_name, body, created_at, status, visitor_key) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(comment.id, id, author, body, comment.created_at, 'visible', visitor.key).run()
  const response = json({ comment }, 201)
  if (visitor.cookie) response.headers.set('set-cookie', visitor.cookie)
  return response
}

async function addVote(request: Request, env: Env, id: string): Promise<Response> {
  if (!sameOriginRequest(request)) return json({ error: '잘못된 요청입니다.' }, 403)
  const post = await env.DB.prepare(`SELECT p.id FROM posts p JOIN editorial_reviews r ON r.post_id = p.id WHERE p.id = ? AND ${approvedPostClause}`).bind(id).first()
  if (!post) return json({ error: '게시글을 찾을 수 없습니다.' }, 404)
  const visitor = visitorIdentity(request)
  const result = await env.DB.prepare('INSERT OR IGNORE INTO votes (id, post_id, voter_key, value, created_at) VALUES (?, ?, ?, 1, ?)')
    .bind(crypto.randomUUID(), id, visitor.key, new Date().toISOString()).run()
  const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM votes WHERE post_id = ? AND value = 1').bind(id).first<{ count: number }>()
  const response = json({ up_count: count?.count || 0, already_voted: (result.meta?.changes || 0) === 0 })
  if (visitor.cookie) response.headers.set('set-cookie', visitor.cookie)
  return response
}

async function serveR2Image(env: Env, url: URL): Promise<Response> {
  const key = decodeURIComponent(url.pathname.replace(/^\/images\//, ''))
  if (!key || key.includes('..')) {
    return new Response('Bad image key', { status: 400 })
  }

  const object = await env.IMAGES.get(key)
  if (!object) {
    return new Response('Image not found', { status: 404 })
  }

  const headers = new Headers()
  object.writeHttpMetadata(headers)
  headers.set('etag', object.httpEtag)
  headers.set('content-type', object.httpMetadata?.contentType ?? 'image/webp')
  headers.set('cache-control', 'public, max-age=31536000, immutable')

  return new Response(object.body, { headers })
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: jsonHeaders,
  })
}
