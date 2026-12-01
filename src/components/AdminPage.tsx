import { useCallback, useEffect, useState } from 'react'

const TOKEN_KEY = 'jammoa_admin_token'
const REVIEWER_KEY = 'jammoa_admin_reviewer'

type Submission = {
  id: string
  board_id: string
  title: string
  body: string
  author_name: string
  origin: string
  ai_assisted: number
  rights_version: string
  rights_confirmed_at: string
  status: string
  spam_flags: string | null
  created_at: string
  reviewed_at: string | null
  reviewer: string | null
  public_reason: string | null
  internal_note: string | null
  post_id: string | null
  same_network_count: number
}

type Report = {
  id: string
  target_type: 'post' | 'comment'
  target_id: string
  reason: string
  detail: string | null
  status: string
  created_at: string
  target_preview: string | null
  target_status: string | null
  post_id: string | null
  open_count: number
}

type AdminComment = { id: string; post_id: string; post_title: string; author_name: string; body: string; created_at: string; status: string; open_reports: number }

type Tab = 'pending' | 'done' | 'reports' | 'comments'

const reasonLabels: Record<string, string> = { copyright: '저작권', privacy: '개인정보', hate: '혐오·비방', sexual: '선정성', spam: '광고·도배', other: '기타' }

export function AdminPage() {
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) || '')
  const [tokenInput, setTokenInput] = useState('')
  const [reviewer, setReviewer] = useState(() => localStorage.getItem(REVIEWER_KEY) || '')
  const [tab, setTab] = useState<Tab>('pending')
  const [doneStatus, setDoneStatus] = useState('approved')
  const [submissions, setSubmissions] = useState<Submission[]>([])
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [reports, setReports] = useState<Report[]>([])
  const [comments, setComments] = useState<AdminComment[]>([])
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)

  const request = useCallback(async (path: string, init?: { method?: string; body?: unknown }) => {
    const response = await fetch(path, {
      method: init?.method || 'GET',
      headers: { authorization: `Bearer ${token}`, ...(init?.body ? { 'content-type': 'application/json' } : {}) },
      body: init?.body ? JSON.stringify(init.body) : undefined,
    })
    const data = await response.json().catch(() => ({})) as Record<string, unknown>
    if (response.status === 401) {
      sessionStorage.removeItem(TOKEN_KEY)
      setToken('')
    }
    if (!response.ok) throw new Error(String(data.error || `요청 실패 (${response.status})`))
    return data
  }, [token])

  const load = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setMessage('')
    try {
      if (tab === 'pending' || tab === 'done') {
        const data = await request(`/api/admin/submissions?status=${tab === 'pending' ? 'pending' : doneStatus}`)
        setSubmissions((data.submissions as Submission[]) ?? [])
        setCounts((data.counts as Record<string, number>) ?? {})
      } else if (tab === 'reports') {
        const data = await request('/api/admin/reports?status=open')
        setReports((data.reports as Report[]) ?? [])
      } else {
        const data = await request('/api/admin/comments')
        setComments((data.comments as AdminComment[]) ?? [])
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '불러오지 못했습니다.')
    } finally {
      setLoading(false)
    }
  }, [doneStatus, request, tab, token])

  useEffect(() => { void load() }, [load])

  const act = async (path: string, body: Record<string, unknown>, confirmText?: string) => {
    if (reviewer.trim().length < 2) {
      setMessage('검수자 이름을 먼저 적어 주세요.')
      return
    }
    if (confirmText && !window.confirm(confirmText)) return
    try {
      const data = await request(path, { method: 'POST', body: { ...body, reviewer } })
      await load()
      setMessage(data.post_url ? `게시했습니다: ${data.post_url}` : data.changed === false ? '바뀐 것이 없습니다.' : '처리했습니다.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '처리하지 못했습니다.')
    }
  }

  if (!token) {
    return (
      <article className="admin-page">
        <h1>운영자 검수</h1>
        <form className="admin-login" onSubmit={(event) => {
          event.preventDefault()
          sessionStorage.setItem(TOKEN_KEY, tokenInput.trim())
          setToken(tokenInput.trim())
          setTokenInput('')
        }}>
          <label htmlFor="admin-token">관리 토큰</label>
          <input id="admin-token" type="password" autoComplete="off" value={tokenInput} onChange={(event) => setTokenInput(event.target.value)} />
          <button type="submit" className="primary">확인</button>
          <p>토큰은 이 탭을 닫으면 지워집니다.</p>
          {message && <p role="alert">{message}</p>}
        </form>
      </article>
    )
  }

  return (
    <article className="admin-page">
      <header className="admin-header">
        <h1>운영자 검수</h1>
        <label>검수자 <input value={reviewer} maxLength={30} onChange={(event) => { setReviewer(event.target.value); localStorage.setItem(REVIEWER_KEY, event.target.value) }} placeholder="이름" /></label>
        <button type="button" onClick={() => { sessionStorage.removeItem(TOKEN_KEY); setToken('') }}>나가기</button>
      </header>
      <nav className="admin-tabs" aria-label="검수 메뉴">
        <button type="button" className={tab === 'pending' ? 'is-active' : ''} onClick={() => setTab('pending')}>검수 대기 {counts.pending ?? ''}</button>
        <button type="button" className={tab === 'done' ? 'is-active' : ''} onClick={() => setTab('done')}>처리한 글</button>
        <button type="button" className={tab === 'reports' ? 'is-active' : ''} onClick={() => setTab('reports')}>신고</button>
        <button type="button" className={tab === 'comments' ? 'is-active' : ''} onClick={() => setTab('comments')}>최근 댓글</button>
        <button type="button" onClick={() => void load()} disabled={loading}>새로고침</button>
      </nav>
      {message && <p className="admin-message" role="status">{message}</p>}

      {tab === 'done' && (
        <select aria-label="처리 상태" value={doneStatus} onChange={(event) => setDoneStatus(event.target.value)}>
          <option value="approved">게시 {counts.approved ?? 0}</option>
          <option value="changes_requested">수정 요청 {counts.changes_requested ?? 0}</option>
          <option value="rejected">거절 {counts.rejected ?? 0}</option>
        </select>
      )}

      {(tab === 'pending' || tab === 'done') && (
        <div className="admin-list">
          {!loading && submissions.length === 0 && <p>해당하는 글이 없습니다.</p>}
          {submissions.map((item) => tab === 'pending'
            ? <SubmissionReview key={item.id} item={item} onAct={act} />
            : (
              <section className="admin-card" key={item.id}>
                <h2>{item.title}</h2>
                <p className="admin-meta">{item.author_name} · {item.created_at.slice(0, 16).replace('T', ' ')} · {item.reviewer} 처리</p>
                {item.public_reason && <p>작성자 안내: {item.public_reason}</p>}
                {item.internal_note && <p>내부 메모: {item.internal_note}</p>}
                {item.post_id && <a href={`/posts/${item.post_id}`} target="_blank" rel="noreferrer">게시글 열기</a>}
                {item.post_id && <button type="button" onClick={() => void act('/api/admin/moderate', { target_type: 'post', target_id: item.post_id, action: 'hide', note: '운영자 숨김' }, '이 글을 숨길까요?')}>숨김</button>}
                {item.post_id && <button type="button" onClick={() => void act('/api/admin/moderate', { target_type: 'post', target_id: item.post_id, action: 'restore', note: '운영자 복구' })}>숨김 해제</button>}
              </section>
            ))}
        </div>
      )}

      {tab === 'reports' && (
        <div className="admin-list">
          {!loading && reports.length === 0 && <p>열린 신고가 없습니다.</p>}
          {reports.map((report) => (
            <section className="admin-card" key={report.id}>
              <p className="admin-meta">{report.target_type === 'post' ? '글' : '댓글'} · {reasonLabels[report.reason] || report.reason} · 같은 대상 신고 {report.open_count}건 · 현재 {report.target_status}</p>
              <p className="admin-preview">{report.target_preview}</p>
              {report.detail && <p>신고 내용: {report.detail}</p>}
              {report.post_id && <a href={`/posts/${report.post_id}`} target="_blank" rel="noreferrer">글 열기</a>}
              <div className="admin-actions">
                <button type="button" onClick={() => void act(`/api/admin/reports/${report.id}/resolve`, { action: 'hide', note: `신고 확인: ${reasonLabels[report.reason] || report.reason}` }, '대상을 숨기고 신고를 처리할까요?')}>숨기고 처리</button>
                <button type="button" onClick={() => void act(`/api/admin/reports/${report.id}/resolve`, { action: 'dismiss' })}>문제 없음</button>
                {report.target_status === 'hidden' && <button type="button" onClick={() => void act('/api/admin/moderate', { target_type: report.target_type, target_id: report.target_id, action: 'restore', note: '신고 검토 후 복구' })}>숨김 해제</button>}
              </div>
            </section>
          ))}
        </div>
      )}

      {tab === 'comments' && (
        <div className="admin-list">
          {comments.map((comment) => (
            <section className="admin-card" key={comment.id}>
              <p className="admin-meta">{comment.author_name} · {comment.created_at.slice(0, 16).replace('T', ' ')} · {comment.status}{comment.open_reports ? ` · 신고 ${comment.open_reports}` : ''}</p>
              <p className="admin-preview">{comment.body}</p>
              <a href={`/posts/${comment.post_id}`} target="_blank" rel="noreferrer">{comment.post_title}</a>
              <div className="admin-actions">
                {comment.status === 'visible'
                  ? <button type="button" onClick={() => void act('/api/admin/moderate', { target_type: 'comment', target_id: comment.id, action: 'hide', note: '운영자 댓글 숨김' })}>숨김</button>
                  : <button type="button" onClick={() => void act('/api/admin/moderate', { target_type: 'comment', target_id: comment.id, action: 'restore', note: '운영자 댓글 복구' })}>복구</button>}
              </div>
            </section>
          ))}
        </div>
      )}
    </article>
  )
}

function SubmissionReview({ item, onAct }: { item: Submission; onAct: (path: string, body: Record<string, unknown>, confirmText?: string) => Promise<void> }) {
  const [title, setTitle] = useState(item.title)
  const [body, setBody] = useState(item.body)
  const [board, setBoard] = useState(item.board_id)
  const [publicReason, setPublicReason] = useState('')
  const [internalNote, setInternalNote] = useState('')
  const path = `/api/admin/submissions/${encodeURIComponent(item.id)}/decision`
  const edited = title !== item.title || body !== item.body
  return (
    <section className="admin-card">
      <p className="admin-meta">
        {item.author_name} · {item.created_at.slice(0, 16).replace('T', ' ')} · {item.origin === 'humor_lab' ? '유머 실험실에서 가져옴' : '글쓰기'}
        {item.ai_assisted ? ' · AI 도움 표시' : ''} · 같은 네트워크 제출 {item.same_network_count}건
      </p>
      {item.spam_flags && <p className="admin-flags">자동 표시: {item.spam_flags}</p>}
      <label>제목<input value={title} maxLength={60} onChange={(event) => setTitle(event.target.value)} /></label>
      <label>본문<textarea rows={8} value={body} maxLength={3000} onChange={(event) => setBody(event.target.value)} /></label>
      {edited && <p className="admin-flags">운영자가 고친 내용으로 게시됩니다. 원문은 제출 기록에 남습니다.</p>}
      <label>분류<select value={board} onChange={(event) => setBoard(event.target.value)}><option value="humor">유머</option><option value="issue">이슈</option></select></label>
      <label>작성자에게 보일 안내 (거절·수정 요청 시 필수)<input value={publicReason} maxLength={300} onChange={(event) => setPublicReason(event.target.value)} /></label>
      <label>내부 메모 (공개되지 않음)<input value={internalNote} maxLength={1000} onChange={(event) => setInternalNote(event.target.value)} /></label>
      <p className="admin-meta">권리 확인: {item.rights_version} · {item.rights_confirmed_at.slice(0, 16).replace('T', ' ')}</p>
      <div className="admin-actions">
        <button type="button" className="primary" onClick={() => void onAct(path, { decision: 'approve', title, body, board_id: board, public_reason: publicReason, internal_note: internalNote }, '이 글을 바로 공개합니다. 광고는 켜지지 않습니다. 진행할까요?')}>게시 승인</button>
        <button type="button" onClick={() => void onAct(path, { decision: 'request_changes', public_reason: publicReason, internal_note: internalNote })}>수정 요청</button>
        <button type="button" onClick={() => void onAct(path, { decision: 'reject', public_reason: publicReason, internal_note: internalNote }, '거절할까요?')}>거절</button>
      </div>
    </section>
  )
}
