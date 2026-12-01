# 독자 글쓰기 첫 버전 (2026-12-01, 로컬 구현·검증 완료, 운영 미반영)

## 한 일

- 회원가입 없이 텍스트 글을 보내는 `/write` 화면. 닉네임·분류(유머/이슈)·제목·본문, 미리보기, 필수 확인 3개(원작성 / 비독점 게시 허락 / 개인정보·비방 없음), AI 도구 도움 여부.
- 보낸 글은 비공개 `submissions` 대기열에만 저장된다. 운영자가 승인해야 `posts`·`editorial_reviews`·`post_authorship`가 한 번에 생성되어 공개된다. 승인해도 `ads_approved=0`.
- 운영자 화면 `/admin`(관리 토큰 필요): 검수 대기, 승인(오타 수정 가능, 원문은 제출 기록에 보존)·수정 요청·거절(작성자에게 보일 사유 필수), 처리한 글 숨김·해제, 신고 처리, 최근 댓글 숨김·복구. 모든 결정은 `moderation_actions`에 남는다.
- 작성자는 같은 브라우저의 ‘내가 보낸 글’에서 검수 대기/게시됨/수정 요청/게시하지 않음과 운영자 안내를 확인한다(접수 토큰은 해시로만 저장).
- 신고: 모든 공개 글과 댓글에 ‘신고’ 버튼. 서로 다른 네트워크 3곳의 신고가 쌓이면 **독자 글과 댓글만** 자동 숨김, 편집·AI 글은 운영자 확인을 기다린다. 숨김 해제는 moderation이 숨긴 대상만 가능(미검수 과거 글을 이 경로로 공개할 수 없음).
- 스팸 방어: 같은 출처 요청 확인, Turnstile 서버 검증, 숨은 입력, 3초 미만 제출 거부, 방문자당 시간당 3건·네트워크당 하루 5건·대기 10건 제한, 같은 내용 중복 거부, 링크·HTML·전화번호·이메일 거부, `blocked_terms` 검사, 운영자 사칭 닉네임 거부. IP는 원문 대신 솔트 해시만 저장.
- 유머 실험실: ‘글쓰기 화면으로 옮겨 보낼 준비’ 체크 후에만 ‘이 문장으로 글쓰기’가 켜진다. 문장은 탭의 sessionStorage로만 넘기며 제출 전까지 서버로 보내지 않는다.
- 작성자 표시 분리: 독자 글은 닉네임 + ‘독자’ 표시, “독자가 직접 쓴 글 · 운영자 검수 후 게시”, JSON-LD 작성자는 Person. AI 창작 글은 목록 글쓴이가 ‘AI 창작’으로 바뀌고 기존 안내 유지. 독자 글에는 `content_origin='original'`을 쓰지 않는다(`licensed` + `post_authorship`).
- 색인: 독자 글은 220자 미만이면 공개하되 `noindex`, 사이트맵 제외. 기존 글의 공개 규칙(편집 메모 120자, 본문 220자)은 그대로.
- 개인정보처리방침·이용약관·문의 안내 문구를 글쓰기·신고에 맞게 추가.
- 가짜 댓글·추천·제보·제출은 만들지 않았다. 과거 미검수 글 약 5,307건은 건드리지 않았다(대표님 결정 2026-12-01: 숨김 유지).

## 바뀐 파일

| 파일 | 내용 |
| --- | --- |
| `migrations/0004_reader_submissions.sql` | 새 표 4개(`submissions`, `post_authorship`, `content_reports`, `moderation_actions`)와 인덱스. 기존 행 변경 없음 |
| `worker/src/shared.ts` | 공통 공개 조건(`publicFrom`, `approvedPostClause`), 쿠키·해시 도우미 |
| `worker/src/community.ts` | 제출·상태·신고 API, 관리자 API |
| `worker/src/index.ts` | 모든 공개 질의에 `post_authorship` 연결, 작성자 구분 표시, `/write`·`/admin` 경로(noindex) |
| `src/components/WritePage.tsx`, `AdminPage.tsx`, `ReportButton.tsx` | 글쓰기, 운영자 검수, 신고 UI |
| `src/components/HumorLab.tsx`, `src/App.tsx`, `src/App.css`, `src/data/mockPosts.ts` | 실험실 → 글쓰기 연결, 메뉴·버튼, 작성자 표시, 모바일 메뉴 5칸 |
| `scripts/check-submissions.mjs` | node:sqlite에 0001~0004를 실제 적용해 Worker 전체 흐름 검사 |
| `scripts/check-mobile-search.mjs` | 글쓰기 닫힘·동의·모바일 폭·독자 글 표시 검사 추가, 링크 이름 정규식 수정(아래) |
| `worker/tsconfig.check.json`, `package.json` | `npm run check:worker`, `npm run check:submissions` |
| `.github/workflows/cloudflare.yml` | 배포 전 시험 실행, 0004 표 존재 확인 |

## 검증 (2026-12-01, 맥 미니 Node 26)

- `npm run lint`, `npm run check:worker`, `npm run build`, `npm run check:search`, `npm run check:submissions`, `npm run check:mobile` 모두 통과.
- `check:submissions`는 실제 SQLite에서 확인한다: 기본 닫힘, Turnstile만 있어도 닫힘, Turnstile 실패 거부, 검증 규칙, 원본 IP·토큰 미저장, 대기 글 비공개, 중복·속도 제한, 관리자 인증(없음/틀림/짧은 토큰), 승인 시 광고 0·작성자 분리, 짧은 독자 글 noindex·긴 글 사이트맵 포함, 과거 미검수 글 404·사이트맵 제외·수치 불변, 신고 자동 숨김(독자 글·댓글만), 숨김 해제 제한, 0004 두 번 적용해도 기존 posts·reviews 해시 동일. 의도적으로 코드를 망가뜨려(자동 숨김 기준 2, 접수 스위치 무시) 시험이 실패하는 것도 확인했다.
- 로컬 `wrangler dev`(로컬 D1, Turnstile 공식 시험 키)에서 375px 모바일로 실험실 → 동의 → 글쓰기 → 제출 → 접수 번호 → `/admin` 승인 → 목록·상세·상태 ‘게시됨’ → 신고 접수까지 실제로 진행. 가로 넘침 0, 콘솔 오류 0, 광고 스크립트 0. SSR HTML에 독자 안내 문구, `/admin` `noindex, nofollow`·`no-store`, `/posts/post-5318` 404 확인.
- `npx wrangler deploy --dry-run` 번들 성공(60.7 KiB). 설정 파일에 접수 관련 값이 없어 배포만으로는 글쓰기가 열리지 않는다.
- 별도 검토 에이전트의 코드 리뷰에서 치명적 문제(관리자 인증 우회, SQL 주입, SSR XSS, 미검수 글 공개 경로)는 없었다. 지적된 4건은 고치고 시험을 추가했다: ① 아무것도 바꾸지 않은 숨김도 기록되어 정리 스크립트가 숨긴 과거 글을 ‘숨김 해제’로 다시 공개할 수 있던 문제 → 실제로 바뀐 경우만 기록하고, 마지막 기록이 숨김일 때만 해제 ② IPv6 한 가입자가 주소를 바꿔 ‘서로 다른 3곳’ 신고를 만들 수 있던 문제 → IPv6는 /64 단위로 묶음 ③ 동시에 거절·승인하면 거절된 글이 공개될 수 있던 문제 → 승인 시 제출 상태를 먼저 점유하고 점유한 경우에만 글 생성 ④ 쿠키를 지우며 신고를 무제한 넣을 수 있던 문제 → 네트워크당 시간당 20건 제한. 로컬 D1(workerd)에서도 같은 동작을 확인했다.
- 운영 DB·운영 사이트에는 아무것도 적용하지 않았다.

`check-mobile-search.mjs`의 기존 목록 링크 정규식 `글 1(?:\s|$)`은 링크 이름이 `…글 1[0]`(댓글 수가 공백 없이 붙음)이라 수정 전 코드에서도 실패했다. `글 1(?:\s|\[|$)`로 바꿔 `글 10`과는 여전히 구분한다.

## 운영 반영 순서 (대표님 요청 시)

1. 백업: `npx wrangler d1 export jammoa-db --remote --output reports/backup-before-0004-YYYYMMDD.sql` (Git 제외 대상)
2. 대기 마이그레이션 확인: `npx wrangler d1 migrations list jammoa-db --remote` → `0004_reader_submissions.sql`만 나와야 한다. 0002·0003이 나오면 멈춘다.
3. `npm run db:migrate` (0004만 적용). 확인: `SELECT name FROM sqlite_master WHERE name IN ('submissions','post_authorship','content_reports','moderation_actions');`
4. **0004 적용 뒤에** Worker 배포(GitHub Actions 수동 실행 또는 `npx wrangler deploy`). 순서를 바꾸면 모든 목록·상세 질의가 `post_authorship` 표를 찾지 못해 사이트가 500이 된다. 워크플로에는 표 확인 단계를 넣었다.
5. 이 시점의 화면 변화: 메뉴에 ‘글쓰기’, 목록의 ‘글 제보’ → ‘글쓰기’(아직 ‘접수 준비 중’ 안내), AI 창작 글 글쓴이 ‘잼모아’ → ‘AI 창작’, 글·댓글 ‘신고’ 버튼 즉시 작동(댓글은 3개 네트워크 신고 시 자동 숨김), 방침·약관 문구 추가. 공개 글 수·사이트맵·광고는 그대로.
6. Cloudflare 대시보드에서 `jammoa.com`용 Turnstile 위젯을 만들고 비밀값 등록(배포 때 지워지지 않도록 모두 secret으로):
   `npx wrangler secret put ADMIN_TOKEN` (24자 이상 무작위), `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `IP_HASH_SALT`
7. 권장: Cloudflare Access로 `jammoa.com/admin*`, `jammoa.com/api/admin/*`를 운영자 이메일로만 제한(토큰과 이중 보호).
8. `/admin` 로그인과 빈 대기열 확인 후 접수 열기: `npx wrangler secret put SUBMISSIONS_OPEN` → `1`.
9. 운영 확인: `/write` 제출 1건(운영자 본인 시험 글) → `/admin`에서 거절 → 공개 목록에 없는지, `node scripts/check-live-deployment.mjs`, 모바일 확인. 승인한 독자 글이 생기면 `check-live-deployment.mjs`의 기대 ID를 갱신한다.

## 복구 방법

- 접수만 즉시 닫기: `npx wrangler secret delete SUBMISSIONS_OPEN` (코드 그대로, 신고·검수는 유지)
- 코드 되돌리기: `npx wrangler rollback` 으로 이전 버전. 이전 코드는 새 표를 읽지 않으며, 승인된 독자 글은 기존 규칙(편집 메모 120자)에 걸려 비공개가 된다. 사이트는 깨지지 않는다.
- 특정 독자 글 내리기: `/admin` 처리한 글 → 숨김, 또는 `UPDATE posts SET status='hidden' WHERE id='reader-…';`
- 스키마 되돌리기(필요할 때만, 백업 후): 독자 글이 있으면 먼저 `DELETE FROM post_authorship; DELETE FROM editorial_reviews WHERE post_id LIKE 'reader-%'; DELETE FROM comments WHERE post_id LIKE 'reader-%'; DELETE FROM votes WHERE post_id LIKE 'reader-%'; DELETE FROM posts WHERE id LIKE 'reader-%';` 그다음 `DROP TABLE moderation_actions; DROP TABLE content_reports; DROP TABLE post_authorship; DROP TABLE submissions; DELETE FROM d1_migrations WHERE name='0004_reader_submissions.sql';` — 이 경우 Worker도 반드시 이전 버전으로 되돌린다.

## 남은 위험과 다음 일

- 제출 글 보관 기간과 자동 삭제가 없다. 방침에는 ‘이메일로 삭제 요청’만 적었다. 보관 기한(예: 거절 글 180일)을 정해 정리 작업을 추가해야 한다.
- 관리자 인증은 단일 토큰이다. Access 적용 전에는 토큰 유출이 곧 검수 권한이다. 실패 횟수 제한은 없다.
- 댓글은 여전히 즉시 공개다(신고·자동 숨김·운영자 숨김만 추가). 글쓰기를 연 뒤 댓글 스팸이 늘면 댓글에도 Turnstile을 붙인다.
- 독자 글 광고는 계속 꺼져 있다. 광고 승인 기준(분량, 운영자 판단 기록)은 별도로 정해야 한다.
- 기존 문제(이번 범위 밖, 기록만): `/api/crawl/enqueue`가 인증 없이 큐에 메시지를 넣을 수 있다.
