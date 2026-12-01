const origin = process.argv[2] ?? 'https://jammoa.com'
const selectedIds = ['original-20261007-2', 'original-20261007-3', 'original-20261007-5', 'original-20261007-6', 'original-20261007-7']
const requests = [
  '/',
  '/api/health',
  '/api/posts',
  '/api/boards',
  '/sitemap.xml',
  '/ads.txt',
  '/robots.txt',
  ...selectedIds.map((id) => `/posts/${id}`),
  '/posts/post-5318',
  '/humor-lab',
]

const results = await Promise.all(requests.map(async (path) => {
  const response = await fetch(new URL(path, origin), { cache: 'no-store' })
  return {
    path,
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: await response.text(),
  }
}))

const byPath = new Map(results.map((item) => [item.path, item]))
const posts = JSON.parse(byPath.get('/api/posts').body)
const boards = JSON.parse(byPath.get('/api/boards').body)
const sitemap = byPath.get('/sitemap.xml').body
const errors = []
const expect = (condition, message) => { if (!condition) errors.push(message) }

expect(byPath.get('/api/health').status === 200, 'health endpoint failed')
expect(posts.total === selectedIds.length, `public post count is ${posts.total}, expected ${selectedIds.length}`)
expect(posts.posts.length === selectedIds.length, 'public post list count does not match selected originals')
expect(posts.posts.every((post) => selectedIds.includes(post.id)), 'public post list contains an unselected post')
expect(posts.posts.every((post) => !post.ad_eligible), 'an original post is marked ad eligible')
expect(byPath.get('/posts/post-5318').status === 404, 'legacy unreviewed post remains public')
expect(selectedIds.every((id) => sitemap.includes(`/posts/${id}`)), 'sitemap is missing an original post')
expect(!sitemap.includes('/posts/post-5318'), 'sitemap contains an unreviewed post')
expect([...sitemap.matchAll(/<loc>.*?<\/loc>/g)].filter((match) => match[0].includes('/posts/')).length === selectedIds.length, 'sitemap post URL count does not match selected originals')
expect(byPath.get('/ads.txt').status === 200 && byPath.get('/ads.txt').body.includes('pub-2463440186274657'), 'ads.txt is missing the publisher ID')
expect(byPath.get('/robots.txt').status === 200 && byPath.get('/robots.txt').body.includes('/sitemap.xml'), 'robots.txt is missing the sitemap')
expect(byPath.get('/').body.includes('google-adsense-account'), 'home is missing the AdSense ownership meta tag')
for (const path of ['/', '/humor-lab', ...selectedIds.map((id) => `/posts/${id}`)]) {
  const response = byPath.get(path)
  expect(response.status === 200, `${path} returned ${response.status}`)
  expect(!response.body.includes('adsbygoogle.js'), `${path} loads AdSense script`)
}
for (const id of selectedIds) {
  const page = byPath.get(`/posts/${id}`).body
  expect(page.includes('AI가 새로 쓴 가상의 이야기'), `${id} is not labeled as AI authored fiction in HTML`)
  expect(page.includes('편집 메모'), `${id} is missing the editorial note in HTML`)
  expect(/<meta name="robots" content="index, follow"/.test(page), `${id} is not indexable in the response HTML`)
  expect(page.includes(`https://jammoa.com/posts/${id}`), `${id} is missing its canonical URL`)
}

console.log(JSON.stringify({
  origin,
  checkedAt: new Date().toISOString(),
  statuses: Object.fromEntries(results.map(({ path, status }) => [path, status])),
  publicPostIds: posts.posts.map((post) => post.id),
  boardCounts: boards,
  sitemapUrls: [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]),
  errors,
}, null, 2))
if (errors.length) process.exitCode = 1
