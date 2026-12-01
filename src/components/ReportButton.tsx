import { useState } from 'react'

const reasons = [
  ['copyright', '저작권 침해·무단 전재'],
  ['privacy', '개인정보·실존 인물 노출'],
  ['hate', '혐오·비방'],
  ['sexual', '선정적인 내용'],
  ['spam', '광고·도배'],
  ['other', '기타'],
] as const

export function ReportButton({ targetType, targetId, label = '신고' }: { targetType: 'post' | 'comment'; targetId: string; label?: string }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [detail, setDetail] = useState('')
  const [status, setStatus] = useState('')
  const [sending, setSending] = useState(false)
  const [done, setDone] = useState(false)

  const send = async () => {
    if (!reason) {
      setStatus('신고 사유를 선택해 주세요.')
      return
    }
    setSending(true)
    setStatus('')
    try {
      const response = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ target_type: targetType, target_id: targetId, reason, detail, website: '' }),
      })
      const data = await response.json() as { ok?: boolean; already_reported?: boolean; hidden?: boolean; error?: string }
      if (!response.ok || !data.ok) throw new Error(data.error || '신고를 접수하지 못했습니다.')
      setDone(true)
      setOpen(false)
      setStatus(data.already_reported ? '이미 신고한 항목입니다.' : data.hidden ? '신고가 접수되어 운영자 확인 전까지 숨김 처리됩니다.' : '신고가 접수되었습니다. 운영자가 확인합니다.')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : '신고를 접수하지 못했습니다.')
    } finally {
      setSending(false)
    }
  }

  return (
    <span className="report">
      {!done && <button type="button" className="report__toggle" aria-expanded={open} onClick={() => setOpen((value) => !value)}>{label}</button>}
      {open && (
        <span className="report__panel">
          <select aria-label="신고 사유" value={reason} onChange={(event) => setReason(event.target.value)}>
            <option value="">사유 선택</option>
            {reasons.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
          <input aria-label="신고 내용" maxLength={300} value={detail} onChange={(event) => setDetail(event.target.value)} placeholder="자세한 내용 (선택, 링크 제외)" />
          <button type="button" disabled={sending} onClick={() => void send()}>{sending ? '접수 중...' : '신고 접수'}</button>
        </span>
      )}
      {status && <span className="report__status" role="status">{status}</span>}
    </span>
  )
}
