import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'

const origin = process.argv[2] ?? 'https://jammoa.com'
const browserExecutable = process.env.JAMMOA_BROWSER_EXECUTABLE || (process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : undefined)
const browser = await chromium.launch({ headless: true, ...(browserExecutable ? { executablePath: browserExecutable } : {}) })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  const consoleErrors = []
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  await page.getByRole('link', { name: /단체 사진의 최종 후보/ }).first().waitFor()
  assert.equal(await page.locator('script[src*="adsbygoogle"]').count(), 0)
  assert.equal(await page.locator('meta[name="google-adsense-account"]').getAttribute('content'), 'ca-pub-2463440186274657')
  assert.equal(await page.locator('.featured-card').count(), 0, 'Text-only posts should not create empty image cards')
  assert.equal(await page.locator('.post-table--text').count(), 1)
  const homeOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  assert(homeOverflow <= 1, `mobile home overflows by ${homeOverflow}px`)
  await page.screenshot({ path: 'reports/live-mobile-home.png', fullPage: true })

  await page.getByRole('link', { name: /단체 사진의 최종 후보/ }).first().click()
  await page.getByText('AI가 작성한 가상 창작 · 실화나 독자 제보가 아닙니다').waitFor()
  await page.getByRole('heading', { name: '창작 메모' }).waitFor()
  assert.equal(await page.locator('script[src*="adsbygoogle"]').count(), 0)
  const detailOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  assert(detailOverflow <= 1, `mobile detail overflows by ${detailOverflow}px`)
  await page.screenshot({ path: 'reports/live-mobile-original.png', fullPage: true })

  await page.getByRole('link', { name: '한 줄 유머 실험실' }).first().click()
  await page.getByRole('heading', { name: '한 줄 유머 실험실' }).waitFor()
  const labOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  assert(labOverflow <= 1, `mobile tool overflows by ${labOverflow}px`)
  assert.deepEqual(consoleErrors, [])

  console.log(JSON.stringify({ origin, viewport: 390, homeOverflow, detailOverflow, labOverflow, consoleErrors, screenshots: ['reports/live-mobile-home.png', 'reports/live-mobile-original.png'] }, null, 2))
} finally {
  await browser.close()
}
