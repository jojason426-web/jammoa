import assert from 'node:assert/strict'
import worker from '../worker/src/index.ts'

const reviewed = Array.from({ length: 505 }, (_, index) => ({
  id: `post-${index + 1}`,
  board_id: 'humor',
  title: `검토한 게시글 ${index + 1}`,
  summary: '독자가 알아야 할 배경을 정리합니다.',
  body: '본문 내용과 실제 맥락을 확인합니다. '.repeat(12),
  image_url: null,
  source_image_url: null,
  source_url: `https://example.com/${index + 1}`,
  source_name: '원문',
  editor_note: '운영자가 자료의 출처와 맥락을 직접 확인하고 이 글에서 중요한 부분을 독자에게 설명합니다. 원문 내용만 반복하지 않고 상황과 의미를 덧붙였습니다. '.repeat(3),
  published_at: '2026-09-01T00:00:00.000Z',
  author_name: '잼모아',
  real_up_count: 0,
  real_comment_count: 0,
  ads_approved: index === 1 ? 0 : 1,
}))
const unreviewed = { ...reviewed[0], id: 'post-unreviewed', editor_note: null, ads_approved: 0 }
reviewed[0] = { ...reviewed[0], content_origin: 'original', source_url: 'https://jammoa.com/original-draft/post-1', source_name: '잼모아 가상 창작' }
const rows = [...reviewed, unreviewed]
const executed = []
const DB = {
  prepare(sql) {
    return {
      async all() {
        assert(sql.includes('JOIN editorial_reviews'), 'Public board counts must require approval')
        if (sql.startsWith('SELECT p.board_id')) return { results: [{ board_id: 'humor', total: reviewed.length }] }
        throw new Error(`Unexpected unbound query: ${sql}`)
      },
      bind(...params) {
        executed.push({ sql, params })
        return {
          async all() {
            assert(sql.includes('JOIN editorial_reviews'), 'Public queries must require human approval')
            if (sql.startsWith('SELECT p.id')) {
              const eligible = rows.filter((row) => row.editor_note?.trim().length >= 120)
              return { results: eligible.slice(params[0], params[0] + 500) }
            }
            if (sql.startsWith('SELECT p.board_id')) return { results: [{ board_id: 'humor', total: reviewed.length }] }
            if (sql.startsWith('SELECT p.*')) return { results: reviewed.slice(params.at(-1), params.at(-1) + params.at(-2)) }
            throw new Error(`Unexpected query: ${sql}`)
          },
          async first() {
            assert(sql.includes('JOIN editorial_reviews'), 'Public counts must require human approval')
            if (sql.startsWith('SELECT COUNT')) return { total: reviewed.length }
            if (sql.startsWith('SELECT p.id') || sql.startsWith('SELECT p.*')) return null
            throw new Error(`Unexpected query: ${sql}`)
          },
        }
      },
    }
  },
}

const env = { DB }
const list = await worker.fetch(new Request('https://jammoa.com/api/posts?limit=30&offset=300'), env)
assert.equal(list.status, 200)
const data = await list.json()
assert.equal(data.total, 505)
assert.equal(data.posts[0].id, 'post-301')
assert.equal(data.posts[0].indexable, true)
assert.equal(data.posts[0].ad_eligible, true)
assert.equal(data.posts.length, 30)
const firstPage = await (await worker.fetch(new Request('https://jammoa.com/api/posts?limit=5'), env)).json()
assert.equal(firstPage.posts[1].ad_eligible, false, 'Published review and ad approval must be separate')
assert.equal(firstPage.posts[0].content_origin, 'original')
assert.equal(firstPage.posts[0].source_url, null, 'Original posts must not show a synthetic self-source link')
assert.equal(firstPage.posts[0].source_name, '잼모아 가상 창작')
const boardCounts = await (await worker.fetch(new Request('https://jammoa.com/api/boards'), env)).json()
assert.deepEqual(boardCounts.boards, [{ board_id: 'humor', total: 505 }])
assert(executed.some(({ sql, params }) => sql.startsWith('SELECT p.*') && params.at(-1) === 300))

const sitemap = await worker.fetch(new Request('https://jammoa.com/sitemap.xml'), env)
assert.equal(sitemap.status, 200)
const xml = await sitemap.text()
assert(xml.includes('/posts/post-505</loc>'))
assert(!xml.includes('/posts/post-unreviewed</loc>'))
assert.equal((xml.match(/<loc>https:\/\/jammoa\.com\/posts\//g) ?? []).length, 505)

assert.equal((await worker.fetch(new Request('https://jammoa.com/posts/post-unreviewed'), env)).status, 404)
assert.equal((await worker.fetch(new Request('https://jammoa.com/api/posts/post-unreviewed'), env)).status, 404)

console.log('Search-page API and sitemap checks passed')
