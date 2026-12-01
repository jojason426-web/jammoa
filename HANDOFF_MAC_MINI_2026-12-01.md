# 잼모아 맥 미니 Claude 작업 이관

2026년 12월 1일 기준으로 Windows 작업 공간의 코드와 진행 상태를 GitHub의 `codex/claude-handoff-2026-12-01` 브랜치에 옮깁니다. `main`은 2026년 9월의 이전 코드이므로 맥 미니에서 이 브랜치를 먼저 체크아웃하세요. 이 브랜치의 문서와 코드가 현재 작업을 이어가는 출발점입니다.

## 맥 미니에서 시작하기

```bash
git clone https://github.com/jojason426-web/jammoa.git
cd jammoa
git fetch origin
git switch --track origin/codex/claude-handoff-2026-12-01
node --version
npm ci
npm run lint
npm run build
npm run check:search
```

GitHub Actions는 `workflow_dispatch`로만 배포합니다. 브랜치 체크아웃이나 빌드만으로 운영 사이트가 바뀌지 않습니다. CI는 Node 22를 사용하므로 맥 미니에서도 Node 22를 권장합니다. 모바일 검사는 `npx playwright install chromium` 후 `npm run dev`를 실행해 둔 별도 터미널이 있어야 `npm run check:mobile`이 동작합니다. 설치된 Chrome을 쓰려면 `JAMMOA_BROWSER_EXECUTABLE`에 실행 파일 경로를 지정할 수 있습니다.

```bash
# 로컬 개발 서버와 별도 터미널의 모바일 검사
npm run dev
npm run check:mobile

# 운영 사이트 읽기 전용 검사
node scripts/check-live-deployment.mjs
node scripts/check-live-mobile.mjs
```

운영 검사는 현재 공개 글 다섯 편을 기대합니다. 글이 추가되면 `scripts/check-live-deployment.mjs`의 기대 ID도 업데이트해야 합니다. `.env.example`은 외부 이미지 가져오기 스크립트의 선택적 설정이며 일반적인 로컬 빌드에는 필요하지 않습니다. 실제 `.env`, `.dev.vars`, API 토큰은 Git에 넣지 않습니다. Cloudflare 계정 접근은 맥 미니에서 `npx wrangler login`으로 별도 설정합니다.

## 2026년 12월 1일 확인한 운영 상태

- `https://jammoa.com`은 Cloudflare Worker `jammoa-api`가 서비스합니다. 설정은 `wrangler.jsonc`, DB는 `jammoa-db`, 이미지 버킷은 `jammoa-images`입니다.
- 운영 API에는 공개 글 다섯 편만 나옵니다. 모두 2026년 10월 7일 작성한 AI 가상 생활 유머이며 사이트에서 그 사실을 표시합니다. 목록, 상세, 사이트맵, `ads.txt`, `robots.txt`, 창작 도구가 200 응답이었습니다.
- 기존 미검수 글의 예시 `/posts/post-5318`은 404입니다. 약 5,307건의 과거 글은 DB에 남아 있어도 편집 승인 기록이 없어 공개되지 않습니다. 해당 URL 복구나 일괄 승인에는 저작권, 광고 정책, 검색 유입 영향 검토가 필요합니다.
- 운영 페이지에는 애드센스 광고 요청 스크립트가 없고, 마지막 확인 시 공개 글의 광고 승인도 0이었습니다. 과거 심사 거절 사유는 ‘복제된 콘텐츠가 있는 화면에 Google 게재 광고’와 ‘가치가 별로 없는 콘텐츠’입니다. 애드센스 계정의 **현재** 심사 상태는 다시 확인해야 합니다.
- 2026년 10월 7일 D1 집계는 전체 5,327건, DB의 `published` 표시 5,312건, 편집 승인 5건, 광고 승인 0건이었습니다. 이 숫자는 12월 1일에 D1에서 다시 확인한 값이 아닙니다. 라이브 공개 API와 사이트맵은 12월 1일에 확인했습니다.

## 코드 구조와 중요한 제약

| 위치 | 역할 |
| --- | --- |
| `src/App.tsx`, `src/App.css` | 게시판, 글 상세, 댓글·추천, 안내 페이지, 모바일 UI |
| `src/components/HumorLab.tsx` | 브라우저 안에서만 작동하는 한 줄 유머 도구. 입력은 서버에 저장되지 않음 |
| `worker/src/index.ts` | 공개 API, 글 승인 필터, 사이트맵, SEO HTML, 댓글·추천, 큐 |
| `migrations/0001_schema.sql`~`0003_editorial_approval.sql` | D1 스키마. `0002`, `0003`은 운영 DB에 적용됨 |
| `content/original-humor-drafts-2026-10-07.md` | AI 가상 창작 원고 여덟 편. 2·3·5·6·7번 공개, 1·4번 DB 비공개 초안, 8번 미등록 수정 원고 |
| `reports/adsense-reapproval-2026-10-07.md` | 애드센스 거절 분석과 10월 시정 작업 기록 |

현재 작성자가 사이트에서 직접 글을 올리는 기능은 없습니다. ‘글 제보’는 `/contact`의 이메일 안내로 이동하고, 유머 실험실은 문장을 복사할 수만 있습니다. 댓글은 닉네임과 본문으로 즉시 공개되며 관리 UI가 없습니다. `editorial_reviews`는 승인 기록을 요구하고, Worker는 편집 메모 120자와 글 텍스트 220자를 내부 공개 기준으로 사용합니다. 이 글자 수는 Google이 정한 승인 기준이 아닙니다. 새 사용자 글 형식에 맞춰 검수·색인·광고 조건을 별도로 설계해야 합니다.

## 다음 작업의 우선순위

최근 사용자는 실제 방문자가 자발적으로 유머 글을 쓰는 방안을 요청했습니다. 아직 설계만 논의했으며 구현은 시작하지 않았습니다.

1. 첫 화면과 유머 실험실에서 연결되는 텍스트 글쓰기 화면을 만듭니다. 닉네임, 제목, 본문, 미리보기, 원작성·권리 확인을 받되 초기에는 회원가입과 이미지 업로드를 요구하지 않는 방향입니다.
2. `submissions` 같은 비공개 대기열과 운영자 검수 화면을 만듭니다. 제출 즉시 공개하거나 광고 대상으로 삼지 않습니다. 게시 결정, 수정 요청, 거절 사유, 신고·숨김을 기록합니다.
3. 실제 사용자 작성 글과 AI 창작 글의 표시·작성자·권리 근거를 분리합니다. 현재 화면은 `content_origin='original'`을 AI 창작으로 표시하고 목록 작성자도 ‘잼모아’로 고정합니다.
4. 공개 글쓰기 전에 댓글 검수·신고와 봇 방어를 보완합니다. 현재 쿠키 제한과 숨은 입력만으로는 대량 스팸을 막기 어렵습니다. Turnstile을 쓴다면 Worker의 서버 검증까지 필요합니다.
5. 게시 후 작성자에게 상태와 링크를 알려주는 흐름, 주간 주제, 실제 댓글 알림을 단계적으로 추가합니다. 가짜 방문자 수나 가짜 제보를 만들지 않습니다.

애드센스 재심사는 공개 글 수나 가짜 활동 수치만으로 결정하지 않습니다. 권리 확인과 실제 운영자 검수, 고유한 독자 가치, 전체 공개 화면의 정책 준수를 확인한 뒤 계정에서 현재 상태와 코드 요건을 확인하세요. `ADSENSE_IMPROVEMENT_PLAN.md`는 초기 계획이며 최신 운영 이력은 `reports/adsense-reapproval-2026-10-07.md`와 이 문서의 날짜가 붙은 확인 결과를 우선합니다.

## 운영 변경 전 확인

```bash
git status --short --branch
npx wrangler whoami
npx wrangler d1 execute jammoa-db --remote --command "SELECT COUNT(*) AS approved FROM editorial_reviews WHERE decision = 'approved';"
npx wrangler deploy --dry-run
```

`wrangler.jsonc`의 Cron은 30분마다 실행되며 Queue와 R2 바인딩이 있습니다. 기존 `0002`·`0003`을 다시 적용하거나 오래된 수집 글을 일괄 공개하지 마세요. D1 변경 전에는 현재 스키마와 데이터, 복구 방법을 확인하고, 배포 후에는 `node scripts/check-live-deployment.mjs`와 모바일 화면을 검사하세요. 기존 글 URL에 영향을 주는 변경은 검색 유입과 광고 정책에 직접 영향을 줍니다.

## 2026년 12월 1일 맥 미니 작업: 독자 글쓰기 첫 버전 (로컬 완료, 운영 미반영)

- 대표님 결정: 과거 미검수 글 약 5,307건은 계속 숨긴다. 새 글은 독자 글쓰기로 쌓는다.
- 회원가입 없는 텍스트 제출, 비공개 검수 대기열, `/admin` 승인·수정 요청·거절, 신고·숨김, Turnstile·속도 제한 등 스팸 방어, 유머 실험실 → 글쓰기(명시 동의)를 구현했다. 상세·검증·운영 반영 순서·복구 방법은 [reports/reader-submissions-2026-12-01.md](reports/reader-submissions-2026-12-01.md).
- 새 마이그레이션 `0004_reader_submissions.sql`은 운영 DB에 **아직 적용하지 않았다**. Worker는 반드시 0004 적용 뒤에 배포한다.
- 글쓰기는 `SUBMISSIONS_OPEN=1`과 Turnstile 키가 모두 있어야 열린다. 관리자 API는 `ADMIN_TOKEN`(24자 이상) 없이는 꺼져 있다.
- 새 검사: `npm run check:worker`, `npm run check:submissions`.
