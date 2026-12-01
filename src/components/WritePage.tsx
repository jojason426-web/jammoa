import { useCallback, useEffect, useRef, useState } from 'react'

export const LAB_DRAFT_KEY = 'jammoa_lab_draft'
const MY_SUBMISSIONS_KEY = 'jammoa_my_submissions'

type SubmissionConfig = {
  open: boolean
  turnstile_site_key: string | null
  limits: { nickname: [number, number]; title: [number, number]; body: [number, number] }
}

type MySubmission = { id: string; token: string; title: string; created_at: string }
type SubmissionStatus = { id: string; status: string; title?: string; public_reason?: string | null; post_url?: string | null }

type TurnstileApi = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string
  reset: (widgetId?: string) => void
  remove: (widgetId?: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

const statusLabels: Record<string, string> = {
  pending: '검수 대기',
  approved: '게시됨',
  rejected: '게시하지 않음',
  changes_requested: '수정 요청',
  unknown: '확인할 수 없음',
}

function readMySubmissions(): MySubmission[] {
  try {
    const value = JSON.parse(localStorage.getItem(MY_SUBMISSIONS_KEY) || '[]')
    return Array.isArray(value) ? value.filter((item) => item && typeof item.id === 'string' && typeof item.token === 'string') : []
  } catch {
    return []
  }
}

function readLabDraft(): string {
  try {
    const raw = sessionStorage.getItem(LAB_DRAFT_KEY)
    sessionStorage.removeItem(LAB_DRAFT_KEY)
    const parsed = raw ? JSON.parse(raw) as { text?: unknown } : null
    return typeof parsed?.text === 'string' ? parsed.text.slice(0, 3000) : ''
  } catch {
    return ''
  }
}

let turnstileScript: Promise<void> | null = null
function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve()
  turnstileScript ??= new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => { turnstileScript = null; reject(new Error('turnstile')) }
    document.head.append(script)
  })
  return turnstileScript
}

export function WritePage({ navigateTo }: { navigateTo: (path: string) => void }) {
  const [config, setConfig] = useState<SubmissionConfig | null>(null)
  const [configError, setConfigError] = useState(false)
  const [labText, setLabText] = useState(readLabDraft)
  const [nickname, setNickname] = useState('')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState(labText)
  const [board, setBoard] = useState<'humor' | 'issue'>('humor')
  const [aiAssisted, setAiAssisted] = useState(false)
  const [ownWork, setOwnWork] = useState(false)
  const [license, setLicense] = useState(false)
  const [noPersonalInfo, setNoPersonalInfo] = useState(false)
  const [showPreview, setShowPreview] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState('')
  const [receipt, setReceipt] = useState<MySubmission | null>(null)
  const [mine, setMine] = useState<MySubmission[]>(readMySubmissions)
  const [statuses, setStatuses] = useState<Record<string, SubmissionStatus>>({})
  const [checking, setChecking] = useState(false)
  const startedAt = useRef(0)
  const widgetHost = useRef<HTMLDivElement>(null)
  const widgetId = useRef<string | undefined>(undefined)

  useEffect(() => {
    startedAt.current = Date.now()
    fetch('/api/submission-config')
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('config')))
      .then((data: SubmissionConfig) => setConfig(data))
      .catch(() => setConfigError(true))
  }, [])

  const siteKey = config?.open ? config.turnstile_site_key : null
  useEffect(() => {
    if (!siteKey || !widgetHost.current) return
    let cancelled = false
    loadTurnstile().then(() => {
      if (cancelled || !widgetHost.current || !window.turnstile) return
      widgetId.current = window.turnstile.render(widgetHost.current, {
        sitekey: siteKey,
        action: 'submission',
        language: 'ko',
        size: 'flexible',
        callback: (token: string) => setTurnstileToken(token),
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken(''),
      })
    }).catch(() => setMessage('자동 등록 방지 확인을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.'))
    return () => {
      cancelled = true
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current)
      widgetId.current = undefined
    }
  }, [siteKey])

  const checkStatuses = useCallback(async (items: MySubmission[]) => {
    if (!items.length) return
    setChecking(true)
    try {
      const response = await fetch('/api/submissions/status', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ items: items.map(({ id, token }) => ({ id, token })) }),
      })
      const data = await response.json() as { submissions?: SubmissionStatus[] }
      setStatuses(Object.fromEntries((data.submissions ?? []).map((item) => [item.id, item])))
    } catch {
      // Status is optional; the list still shows what was sent.
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    const items = readMySubmissions()
    if (items.length) void checkStatuses(items)
  }, [checkStatuses])

  const rightsConfirmed = ownWork && license && noPersonalInfo
  const needsCaptcha = Boolean(siteKey)
  const canSubmit = Boolean(config?.open) && rightsConfirmed && !submitting && (!needsCaptcha || Boolean(turnstileToken))

  const submit = async () => {
    setMessage('')
    if (!canSubmit) return
    setSubmitting(true)
    try {
      const response = await fetch('/api/submissions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          author_name: nickname,
          title,
          body,
          board_id: board,
          origin: labText ? 'humor_lab' : 'write',
          ai_assisted: aiAssisted,
          rights: { own_work: ownWork, license, no_personal_info: noPersonalInfo },
          website: (document.getElementById('write-website') as HTMLInputElement | null)?.value || '',
          elapsed_ms: Date.now() - startedAt.current,
          turnstile_token: turnstileToken,
        }),
      })
      const data = await response.json() as { submission?: { id: string; created_at: string; title: string }; status_token?: string; error?: string }
      if (!response.ok || !data.submission || !data.status_token) throw new Error(data.error || '글을 보내지 못했습니다.')
      const entry = { id: data.submission.id, token: data.status_token, title: data.submission.title, created_at: data.submission.created_at }
      const next = [entry, ...readMySubmissions()].slice(0, 20)
      localStorage.setItem(MY_SUBMISSIONS_KEY, JSON.stringify(next))
      setMine(next)
      setStatuses((current) => ({ ...current, [entry.id]: { id: entry.id, status: 'pending' } }))
      setReceipt(entry)
      setLabText('')
      setTitle('')
      setBody('')
      setOwnWork(false)
      setLicense(false)
      setNoPersonalInfo(false)
      setShowPreview(false)
      window.scrollTo({ top: 0 })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '글을 보내지 못했습니다.')
    } finally {
      setSubmitting(false)
      setTurnstileToken('')
      if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current)
    }
  }

  const forgetSubmission = (id: string) => {
    const next = mine.filter((item) => item.id !== id)
    localStorage.setItem(MY_SUBMISSIONS_KEY, JSON.stringify(next))
    setMine(next)
  }

  const paragraphs = body.split(/\n{2,}|\n/).map((part) => part.trim()).filter(Boolean)

  return (
    <article className="write-page">
      <header>
        <p className="humor-lab__eyebrow">독자 글쓰기</p>
        <h1>직접 쓴 유머 글 보내기</h1>
        <p>회원가입 없이 텍스트 글을 보낼 수 있습니다. 보낸 글은 바로 공개되지 않고, 운영자가 원작성·개인정보·혐오 표현·저작권 기준을 확인한 뒤 게시 여부를 정합니다.</p>
      </header>

      {receipt && (
        <section className="write-receipt" role="status">
          <h2>접수되었습니다</h2>
          <p><strong>{receipt.title}</strong> 글이 검수 대기열에 들어갔습니다. 접수 번호 <code>{receipt.id.slice(0, 8)}</code></p>
          <p>검수 결과는 이 브라우저의 &lsquo;내가 보낸 글&rsquo;에서 확인할 수 있습니다. 브라우저 저장 공간을 지우면 상태를 확인할 수 없으니 접수 번호를 따로 적어 두세요.</p>
        </section>
      )}

      {!config && !configError && <p>글쓰기 설정을 확인하는 중입니다.</p>}
      {(configError || (config && !config.open)) && (
        <section className="write-closed">
          <h2>지금은 글 접수를 준비하고 있습니다</h2>
          <p>검수와 스팸 방지 설정을 마친 뒤 글쓰기를 엽니다. 그전까지 직접 쓴 글은 <a href="/contact" onClick={(event) => { event.preventDefault(); navigateTo('/contact') }}>문의 안내</a>의 이메일로 보내 주세요.</p>
          {labText && <p className="write-lab-note">유머 실험실에서 가져온 문장(서버로 보내지 않았습니다): {labText}</p>}
        </section>
      )}

      {config?.open && (
        <form className="write-form" onSubmit={(event) => { event.preventDefault(); void submit() }}>
          {labText && <p className="write-lab-note">유머 실험실에서 만든 문장을 가져왔습니다. 아직 서버로 보내지 않았습니다. 제목을 붙이고 내용을 다듬은 뒤 제출하세요.</p>}
          <label htmlFor="write-nickname">닉네임</label>
          <input id="write-nickname" required minLength={2} maxLength={20} value={nickname} onChange={(event) => setNickname(event.target.value)} placeholder="2~20자, 실명은 적지 마세요" autoComplete="nickname" />

          <label htmlFor="write-board">분류</label>
          <select id="write-board" value={board} onChange={(event) => setBoard(event.target.value as 'humor' | 'issue')}>
            <option value="humor">유머</option>
            <option value="issue">이슈</option>
          </select>

          <label htmlFor="write-title">제목</label>
          <input id="write-title" required minLength={4} maxLength={60} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="4~60자" />

          <label htmlFor="write-body">본문</label>
          <textarea id="write-body" required minLength={20} maxLength={3000} rows={10} value={body} onChange={(event) => setBody(event.target.value)} placeholder="직접 겪거나 지어낸 웃긴 이야기를 적어 주세요 (20~3000자). 링크와 이미지는 넣을 수 없습니다." />
          <p className="write-counter">{body.trim().length} / 3000자</p>

          <input id="write-website" className="honeypot" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" />

          <fieldset className="write-rights">
            <legend>제출 전 확인 (모두 필수)</legend>
            <label><input type="checkbox" checked={ownWork} onChange={(event) => setOwnWork(event.target.checked)} /> 제가 직접 쓴 글이며, 다른 사람의 글·이미지·영상을 옮기거나 조금 바꿔 쓴 것이 아닙니다.</label>
            <label><input type="checkbox" checked={license} onChange={(event) => setLicense(event.target.checked)} /> 저작권은 제게 남고, 잼모아가 이 글을 게시하고 맞춤법·분류 수준으로 다듬어 보여 주는 것을 허락합니다. 삭제는 언제든 요청할 수 있습니다.</label>
            <label><input type="checkbox" checked={noPersonalInfo} onChange={(event) => setNoPersonalInfo(event.target.checked)} /> 실존 인물을 알아볼 수 있는 정보, 연락처, 비방이나 혐오 표현을 넣지 않았습니다.</label>
          </fieldset>
          <label className="write-ai"><input type="checkbox" checked={aiAssisted} onChange={(event) => setAiAssisted(event.target.checked)} /> AI 글쓰기 도구의 도움을 받았습니다 (게시되면 글에 함께 표시됩니다)</label>

          <div className="write-actions">
            <button type="button" onClick={() => setShowPreview((value) => !value)} disabled={!title.trim() && !body.trim()}>{showPreview ? '미리보기 닫기' : '미리보기'}</button>
          </div>
          {showPreview && (
            <section className="write-preview" aria-label="미리보기">
              <p className="reader-post-label">독자가 직접 쓴 글 · 운영자 검수 후 게시{aiAssisted ? ' · AI 도구 도움' : ''}</p>
              <h2>{title || '제목'}</h2>
              <p className="write-preview__author">{nickname || '닉네임'} (독자)</p>
              {paragraphs.length ? paragraphs.map((paragraph, index) => <p key={`${index}-${paragraph}`}>{paragraph}</p>) : <p>본문을 적어 주세요.</p>}
            </section>
          )}

          {needsCaptcha && <div className="write-turnstile" ref={widgetHost} />}
          <p className="write-privacy">닉네임·제목·본문은 게시되면 공개됩니다. 남용을 막기 위해 방문자 쿠키와 접속 IP의 일방향 암호화 값, 제출 시각을 함께 저장합니다. 자세한 내용은 <a href="/privacy" onClick={(event) => { event.preventDefault(); navigateTo('/privacy') }}>개인정보처리방침</a>을 확인하세요.</p>
          <button type="submit" className="primary write-submit" disabled={!canSubmit}>{submitting ? '보내는 중...' : '검수 요청하기'}</button>
          {!rightsConfirmed && <p className="write-hint">제출 전 확인 세 가지에 모두 동의하면 보낼 수 있습니다.</p>}
          {rightsConfirmed && needsCaptcha && !turnstileToken && <p className="write-hint">자동 등록 방지 확인을 마치면 보낼 수 있습니다.</p>}
          {message && <p className="write-error" role="alert">{message}</p>}
        </form>
      )}

      {mine.length > 0 && (
        <section className="write-mine" aria-labelledby="write-mine-title">
          <div className="write-mine__header">
            <h2 id="write-mine-title">내가 보낸 글</h2>
            <button type="button" onClick={() => void checkStatuses(mine)} disabled={checking}>{checking ? '확인 중...' : '상태 새로고침'}</button>
          </div>
          <ul>
            {mine.map((item) => {
              const status = statuses[item.id]
              return (
                <li key={item.id}>
                  <div>
                    <strong>{item.title}</strong>
                    <span className={`write-status write-status--${status?.status || 'pending'}`}>{statusLabels[status?.status || 'pending'] || status?.status}</span>
                  </div>
                  <small>접수 번호 {item.id.slice(0, 8)} · {item.created_at.slice(0, 10)}</small>
                  {status?.public_reason && <p>운영자 안내: {status.public_reason}</p>}
                  {status?.post_url && <a href={status.post_url} onClick={(event) => { event.preventDefault(); navigateTo(status.post_url!) }}>게시된 글 보기</a>}
                  <button type="button" className="write-forget" onClick={() => forgetSubmission(item.id)}>이 브라우저 목록에서 지우기</button>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <section className="write-guide" aria-labelledby="write-guide-title">
        <h2 id="write-guide-title">이런 글은 게시하지 않습니다</h2>
        <ul>
          <li>다른 커뮤니티나 SNS 글을 옮기거나 조금 바꾼 글</li>
          <li>실존 인물을 알아볼 수 있게 놀리거나 사생활을 드러내는 글</li>
          <li>외모, 장애, 성별, 지역, 출신을 웃음거리로 삼는 글</li>
          <li>광고, 홍보, 링크 유도, 같은 내용 반복</li>
        </ul>
        <p>아이디어가 막히면 <a href="/humor-lab" onClick={(event) => { event.preventDefault(); navigateTo('/humor-lab') }}>한 줄 유머 실험실</a>에서 문장을 먼저 만들어 보세요.</p>
      </section>
    </article>
  )
}
