import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'

const posts = Array.from({ length: 65 }, (_, index) => ({
  id: `post-${index + 1}`,
  board_id: 'humor',
  title: `모바일 검사용 유머 글 ${index + 1}`,
  summary: '모바일 목록 확인용 요약입니다.',
  body: '모바일 화면에서 읽기 쉬운지 확인합니다.',
  source_name: '잼모아',
  source_url: null,
  editor_note: null,
  indexable: false,
  image_url: null,
  published_at: '2026-09-01T00:00:00.000Z',
  up_count: 0,
  comment_count: 0,
}))
const original = {
  ...posts[0], id: 'original-20261007-2', title: '셀프 계산대가 내 장바구니를 의심한 날',
  source_name: '잼모아 가상 창작', content_origin: 'original', indexable: true,
  editor_note: '외부 자료를 다시 싣지 않고 장바구니와 계산 화면을 소재로 새로 쓴 가상의 이야기입니다.',
  body: '우유와 식빵만 사려고 셀프 계산대로 갔다. 준비해 온 장바구니를 올려놓으니 예상하지 못한 물품이 놓였다는 안내가 나타났다.',
  ad_eligible: false,
}

const readerPost = {
  ...posts[0], id: 'reader-20261201-abcd1234', title: '5분 일찍 끝난 회의의 행방',
  source_name: '독자 작성', content_origin: 'licensed', author_kind: 'reader', author_display: '회의실단골', ai_assisted: true,
  body: '회의가 5분 일찍 끝났다. 커피를 마시려 했는데 그 5분 동안 다음 회의 일정을 잡았다.', editor_note: null, indexable: false, ad_eligible: false,
}
let submissionsOpen = false

const browserExecutable = process.env.JAMMOA_BROWSER_EXECUTABLE || (process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : undefined)
const browser = await chromium.launch({ headless: true, ...(browserExecutable ? { executablePath: browserExecutable } : {}) })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/activity') return route.fulfill({ json: { comments: [] } })
    if (url.pathname === '/api/boards') return route.fulfill({ json: { boards: [{ board_id: 'humor', total: posts.length }] } })
    if (url.pathname === '/api/posts') {
      const q = url.searchParams.get('q') || ''
      const board = url.searchParams.get('board')
      const filtered = posts.filter((post) => (!board || post.board_id === board) && (!q || post.title.includes(q)))
      const offset = Number(url.searchParams.get('offset') || 0)
      const limit = Number(url.searchParams.get('limit') || 30)
      return route.fulfill({ json: { posts: filtered.slice(offset, offset + limit), total: filtered.length } })
    }
    if (url.pathname === '/api/submission-config') return route.fulfill({ json: { open: submissionsOpen, turnstile_site_key: null, limits: {} } })
    if (url.pathname === '/api/submissions/status') return route.fulfill({ json: { submissions: [] } })
    if (url.pathname === `/api/posts/${readerPost.id}`) return route.fulfill({ json: { post: readerPost, comments: [] } })
    if (url.pathname === `/api/posts/${original.id}`) return route.fulfill({ json: { post: original, comments: [] } })
    return route.fulfill({ status: 404, json: {} })
  })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('link', { name: /모바일 검사용 유머 글 1(?:\s|\[|$)/ }).first().waitFor()
  assert.equal(await page.locator('script[src*="adsbygoogle"]').count(), 0, 'List pages must not load ad requests')
  assert.equal(await page.locator('meta[name="google-adsense-account"]').getAttribute('content'), 'ca-pub-2463440186274657')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  assert(overflow <= 1, `Mobile viewport overflows by ${overflow}px`)
  await page.screenshot({ path: 'reports/mobile-search-pages.png', fullPage: true })
  await page.getByRole('link', { name: '다음' }).click()
  await page.getByRole('link', { name: /모바일 검사용 유머 글 31(?:\s|\[|$)/ }).first().waitFor()
  assert.equal(new URL(page.url()).searchParams.get('page'), '2')
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('link', { name: /모바일 검사용 유머 글 31(?:\s|\[|$)/ }).first().waitFor()
  await page.getByRole('textbox', { name: '게시판 검색어' }).fill('유머 글 65')
  await page.locator('.board-search button[type="submit"]').click()
  await page.getByRole('link', { name: /모바일 검사용 유머 글 65(?:\s|\[|$)/ }).first().waitFor()
  assert.equal(new URL(page.url()).searchParams.get('q'), '유머 글 65')
  await page.goto('http://127.0.0.1:5173/?board=legend', { waitUntil: 'networkidle' })
  await page.getByText('출처·권리·편집 내용을 확인한 게시글을 준비하고 있습니다.').waitFor()
  assert.equal(await page.locator('script[src*="adsbygoogle"]').count(), 0)
  await page.goto('http://127.0.0.1:5173/humor-lab', { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: '한 줄 유머 실험실' }).waitFor()
  await page.getByRole('button', { name: '가상 예시 넣기' }).click()
  assert((await page.locator('.humor-lab__preview').innerText()).includes('다음 회의 일정을 잡았다'))
  assert.equal(await page.locator('script[src*="adsbygoogle"]').count(), 0, 'Original tool pages should remain ad-free during review')
  const labOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  assert(labOverflow <= 1, `Mobile tool viewport overflows by ${labOverflow}px`)
  await page.screenshot({ path: 'reports/mobile-humor-lab.png', fullPage: true })
  await page.goto(`http://127.0.0.1:5173/posts/${original.id}`, { waitUntil: 'networkidle' })
  await page.getByText('AI가 작성한 가상 창작 · 실화나 독자 제보가 아닙니다').waitFor()
  assert.equal(await page.getByText('출처 자료를 바탕으로 소개했습니다.').count(), 0)
  assert.equal(await page.locator('script[src*="adsbygoogle"]').count(), 0)
  await page.screenshot({ path: 'reports/mobile-original-post.png', fullPage: true })
  // Writing: closed by default, explicit consent before moving Humor Lab text.
  await page.goto('http://127.0.0.1:5173/write', { waitUntil: 'networkidle' })
  await page.getByText('지금은 글 접수를 준비하고 있습니다').waitFor()
  submissionsOpen = true
  await page.goto('http://127.0.0.1:5173/humor-lab', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '가상 예시 넣기' }).click()
  const moveButton = page.getByRole('button', { name: '이 문장으로 글쓰기' })
  assert(await moveButton.isDisabled(), 'Moving lab text requires explicit consent')
  await page.getByLabel(/글쓰기 화면으로 옮겨/).check()
  await moveButton.click()
  await page.waitForURL('**/write')
  await page.getByText('유머 실험실에서 만든 문장을 가져왔습니다').waitFor()
  assert((await page.locator('#write-body').inputValue()).includes('다음 회의 일정을 잡았다'))
  assert(await page.getByRole('button', { name: '검수 요청하기' }).isDisabled(), 'Rights confirmation is required before submitting')
  const writeOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  assert(writeOverflow <= 1, `Mobile write page overflows by ${writeOverflow}px`)
  assert.equal(await page.locator('script[src*="adsbygoogle"]').count(), 0)
  await page.screenshot({ path: 'reports/mobile-write.png', fullPage: true })
  await page.goto(`http://127.0.0.1:5173/posts/${readerPost.id}`, { waitUntil: 'networkidle' })
  await page.getByText('독자가 직접 쓴 글 · 운영자 검수 후 게시 · 작성자가 AI 도구 도움을 밝힘').waitFor()
  assert.equal(await page.getByText('AI가 작성한 가상 창작').count(), 0, 'Reader posts never carry the AI-original label')
  await page.getByRole('button', { name: '이 글 신고' }).waitFor()
  const readerOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  assert(readerOverflow <= 1, `Mobile reader post overflows by ${readerOverflow}px`)
  await page.screenshot({ path: 'reports/mobile-reader-post.png', fullPage: true })
  console.log('Mobile listing, pagination, reload, search, and width checks passed')
} finally {
  await browser.close()
}
