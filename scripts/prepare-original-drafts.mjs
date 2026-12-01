import { createHash } from 'node:crypto'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

const inputPath = resolve('content/original-humor-drafts-2026-10-07.md')
const publishArgument = process.argv.find((argument) => argument.startsWith('--publish='))
const outputArgument = process.argv.find((argument) => argument.startsWith('--output='))
const selected = new Set(publishArgument?.slice('--publish='.length).split(',').map((value) => value.trim()).filter(Boolean) ?? [])
const outputPath = resolve(outputArgument?.slice('--output='.length) || (selected.size ? 'reports/original-selected-publish.sql' : 'reports/original-drafts-review.sql'))
const source = await readFile(inputPath, 'utf8')
const headings = [...source.matchAll(/^## (\d+)\. (.+)$/gm)]
const sections = headings.map((match, index) => ({
  number: match[1],
  title: match[2],
  content: source.slice(match.index + match[0].length, headings[index + 1]?.index ?? source.indexOf('## 게시 전 검수')),
}))

function quote(value) {
  return value == null ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`
}

const statements = [
  selected.size
    ? '-- Original fiction selected for publication. No AdSense ad approval is granted.'
    : '-- Created original fiction drafts. These rows remain in review state.',
]

for (const { number, title, content: section } of sections) {
  if (selected.size && !selected.has(number)) continue
  const summary = section.match(/^- 요약:\s*(.+)$/m)?.[1]?.trim()
  const noteMarker = '**편집 메모 초안:**'
  const noteIndex = section.indexOf(noteMarker)
  const bodyMatch = section.match(/^- 요약:.*\r?\n([\s\S]*?)\*\*편집 메모 초안:\*\*/m)
  if (!summary || noteIndex < 0 || !bodyMatch) throw new Error(`Draft ${number} is missing a field`)
  const body = bodyMatch[1].trim()
  const editorNote = section.slice(noteIndex + noteMarker.length).trim()
  if (body.length < 220 || editorNote.length < 120) throw new Error(`Draft ${number} is too short`)
  if (/https?:\/\//i.test(body + editorNote)) throw new Error(`Draft ${number} contains an external URL`)
  const id = `original-20261007-${number}`
  const sourceUrl = `https://jammoa.com/posts/${id}`
  const hash = createHash('sha256').update(`${title}\n${body}`).digest('hex')
  statements.push(`INSERT OR IGNORE INTO posts (id, board_id, title, summary, body, source_name, source_url, author_name, status, content_hash, created_at, published_at, editor_note) VALUES (${[
    id, 'humor', title.trim(), summary, body, selected.size ? '잼모아 가상 창작' : '잼모아 창작 초안', sourceUrl, '잼모아', selected.size ? 'published' : 'review', hash, '2026-10-07T00:00:00+09:00', selected.size ? new Date().toISOString() : null, editorNote,
  ].map(quote).join(', ')});`)
  if (selected.size) {
    statements.push(`UPDATE posts SET status = 'published', published_at = ${quote(new Date().toISOString())}, source_name = '잼모아 가상 창작' WHERE id = ${quote(id)} AND content_hash = ${quote(hash)};`)
    statements.push(`INSERT OR IGNORE INTO editorial_reviews (post_id, decision, reviewed_at, reviewer, content_origin, rights_basis, value_added, ads_approved) SELECT ${[
      id, 'approved', new Date().toISOString(), 'Codex AI 검수', 'original', '이 작업에서 외부 글·이미지 없이 새로 쓴 가상의 생활 유머 원고. 실제 제보나 실화가 아님.', editorNote, 0,
    ].map(quote).join(', ')} FROM posts WHERE id = ${quote(id)} AND content_hash = ${quote(hash)};`)
  }
}

if (!sections.length || new Set(sections.map(({ number }) => number)).size !== sections.length) throw new Error('Draft numbers are missing or duplicated')
if (selected.size && selected.size * 3 !== statements.length - 1) throw new Error('Unknown draft number selected')
await mkdir(dirname(outputPath), { recursive: true })
await writeFile(outputPath, `${statements.join('\n\n')}\n`, 'utf8')
console.log(`Prepared ${selected.size || sections.length} ${selected.size ? 'selected publication' : 'review-only'} drafts: ${outputPath}`)
