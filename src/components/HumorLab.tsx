import { useState } from 'react'
import { LAB_DRAFT_KEY } from './WritePage'

const example = {
  scene: '회의가 5분 일찍 끝났다',
  expectation: '커피 마실 시간이 생겼다',
  twist: '그 5분 동안 다음 회의 일정을 잡았다',
}

export function HumorLab({ navigateTo }: { navigateTo: (path: string) => void }) {
  const [scene, setScene] = useState('')
  const [expectation, setExpectation] = useState('')
  const [twist, setTwist] = useState('')
  const [copyStatus, setCopyStatus] = useState('')
  const [moveConsent, setMoveConsent] = useState(false)
  const trimEnding = (value: string) => value.trim().replace(/[.!?。！？]+$/, '')
  const result = scene.trim() && expectation.trim() && twist.trim()
    ? `${trimEnding(scene)}. “${trimEnding(expectation)}”라고 생각했는데, ${trimEnding(twist)}.`
    : ''

  const loadExample = () => {
    setScene(example.scene)
    setExpectation(example.expectation)
    setTwist(example.twist)
    setCopyStatus('')
  }

  const copyResult = async () => {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result)
      setCopyStatus('문장을 복사했습니다.')
    } catch {
      setCopyStatus('복사할 수 없습니다. 문장을 직접 선택해 복사해 주세요.')
    }
  }

  const moveToWrite = () => {
    if (!result || !moveConsent) return
    try {
      // Kept only in this tab until the visitor submits from the write page.
      sessionStorage.setItem(LAB_DRAFT_KEY, JSON.stringify({ text: result }))
    } catch {
      setCopyStatus('브라우저 저장 공간을 쓸 수 없어 옮기지 못했습니다. 문장을 복사해 주세요.')
      return
    }
    navigateTo('/write')
  }

  return (
    <article className="humor-lab">
      <header>
        <p className="humor-lab__eyebrow">잼모아 창작 도구</p>
        <h1>한 줄 유머 실험실</h1>
        <p>일상에서 생긴 작은 어긋남을 자기 문장으로 정리해 보세요. 이 도구는 외부 글을 가져오지 않으며 입력한 내용은 서버에 저장되지 않습니다.</p>
      </header>

      <section aria-labelledby="lab-method">
        <h2 id="lab-method">관찰 → 예상 → 전환</h2>
        <p>상황을 먼저 짧게 보여주고, 보통 어떤 일이 일어날지 예상하게 한 다음, 실제로 달랐던 지점에서 끝냅니다. 마지막 문장이 앞의 상황과 연결될수록 설명을 길게 덧붙이지 않아도 웃음의 이유가 전달됩니다.</p>
        <ol>
          <li><strong>관찰:</strong> 누가 어디에서 무엇을 했는지 한 장면만 적습니다.</li>
          <li><strong>예상:</strong> 그 장면을 본 사람이 자연스럽게 기대할 결과를 적습니다.</li>
          <li><strong>전환:</strong> 예상과 달랐지만 앞의 장면 때문에 납득되는 결과를 적습니다.</li>
        </ol>
      </section>

      <section aria-labelledby="lab-write">
        <div className="humor-lab__section-heading">
          <h2 id="lab-write">내 문장 만들기</h2>
          <button type="button" onClick={loadExample}>가상 예시 넣기</button>
        </div>
        <div className="humor-lab__fields">
          <label>1. 어떤 장면이었나요?<input maxLength={100} value={scene} onChange={(event) => setScene(event.target.value)} placeholder="예: 회의가 5분 일찍 끝났다" /></label>
          <label>2. 무엇을 기대했나요?<input maxLength={100} value={expectation} onChange={(event) => setExpectation(event.target.value)} placeholder="예: 커피 마실 시간이 생겼다" /></label>
          <label>3. 실제로 어떻게 달랐나요?<input maxLength={100} value={twist} onChange={(event) => setTwist(event.target.value)} placeholder="예: 다음 회의 일정을 잡았다" /></label>
        </div>
        <div className="humor-lab__preview" aria-live="polite">
          <h3>미리보기</h3>
          <p>{result || '세 칸을 채우면 여기에서 문장을 확인할 수 있습니다.'}</p>
          <button type="button" disabled={!result} onClick={() => void copyResult()}>문장 복사</button>
          <span role="status">{copyStatus}</span>
          <div className="humor-lab__move">
            <label>
              <input type="checkbox" checked={moveConsent} disabled={!result} onChange={(event) => setMoveConsent(event.target.checked)} />
              이 문장을 글쓰기 화면으로 옮겨 잼모아에 보낼 준비를 합니다. 글쓰기 화면에서 제출하기 전까지 서버로 보내지 않습니다.
            </label>
            <button type="button" className="primary" disabled={!result || !moveConsent} onClick={moveToWrite}>이 문장으로 글쓰기</button>
          </div>
        </div>
      </section>

      <section aria-labelledby="lab-review">
        <h2 id="lab-review">공유하기 전 확인</h2>
        <ul>
          <li>처음 읽는 사람도 장면을 이해할 수 있나요? 사전 지식이 꼭 필요하면 배경을 한 문장 덧붙이세요.</li>
          <li>웃음의 대상이 특정 개인의 사생활, 외모, 장애, 피해 경험이 되지 않는지 살펴보세요.</li>
          <li>다른 사람의 글이나 이미지를 거의 그대로 옮기지 않았는지, 이미지 사용 권한이 있는지 확인하세요.</li>
        </ul>
        <p>이 페이지의 예시는 실제 제보가 아닌 가상의 장면입니다. 직접 만든 글은 <a href="/write" onClick={(event) => { event.preventDefault(); navigateTo('/write') }}>글쓰기</a>에서 보낼 수 있습니다. 보낸 글은 운영자 검수 후 게시 여부를 결정합니다.</p>
      </section>
    </article>
  )
}
