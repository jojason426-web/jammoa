# 잼모아

`jammoa.com`용 게시판형 유머 사이트입니다. Cloudflare Workers, D1, R2, Queues, Cron Triggers 기반으로 구성했습니다.

## 포함된 기능

- React/Vite 게시판 UI와 독자 댓글·추천 기능
- 입력 내용을 서버에 저장하지 않는 `/humor-lab` 유머 문장 창작 도구
- 게시글 목록·상세, 독자 반응, 큐 등록, 예약 수집을 처리하는 Cloudflare Worker API
- `migrations/0001_schema.sql`부터 `0003_editorial_approval.sql`까지의 D1 스키마
- 허용된 출처 이미지를 가져와 `webp`로 변환하고 R2에 업로드하는 스크립트
- Cloudflare 배포용 GitHub Actions 워크플로우

## 로컬 개발

```bash
npm install
npm run dev
```

## Cloudflare 설정

```bash
npx wrangler login
npx wrangler d1 create jammoa-db
npx wrangler r2 bucket create jammoa-images
npx wrangler queues create jammoa-crawl
```

생성된 D1 데이터베이스 ID를 `wrangler.jsonc`에 넣습니다. `0002_reader_participation.sql`은 `editor_note`와 댓글 방문자 키만 추가하고, `0003_editorial_approval.sql`은 글별 편집·권리 검수 기록을 추가합니다. 두 마이그레이션은 기존 게시물의 상태나 저장된 수치를 변경하지 않습니다. 공개 API는 저장된 반응 수 대신 실제 댓글·추천 기록을 집계합니다. 두 마이그레이션은 2026-10-07 운영 D1에 적용하고 이력에 기록했습니다. **Worker는 두 마이그레이션을 적용한 뒤 배포해야 합니다.** 배포 워크플로우는 수동 실행으로 변경되어 있습니다.

```bash
npm run db:migrate
npm run build
npm run cf:deploy
```

새로 수집한 자료는 `review` 상태로 저장됩니다. 편집자가 실제로 확인한 맥락을 `editor_note`에 120자 이상 작성하고 출처·권리·독자에게 더한 가치를 검토합니다. `status='published'`만으로는 글이 공개되지 않습니다. `editorial_reviews`에 승인 결정을 기록하고, 직접 작성·허가·해설의 근거를 남겨야 목록·상세·사이트맵에 보입니다. 광고는 별도로 `ads_approved=1`로 표시한 승인 글에서만 요청합니다. 단순히 `noindex`를 붙이는 것은 복제 콘텐츠 문제의 해결로 간주하지 않습니다. 기존 글도 개별 검수를 통과해야 공개됩니다. 원문을 바꿔 쓰거나 같은 설명을 여러 글에 붙이는 방식으로 메모를 채우지 마세요.

모든 글을 자동 승인하는 스크립트는 없습니다. 기존 외부 자료는 운영자가 원문·이미지 권리·본문의 사실 관계·편집 메모·댓글을 확인한 후에만 승인 기록을 작성해야 합니다. 기존 글 수천 건은 편집 승인이 없어 공개되지 않습니다. 가상 생활 유머 원고 여덟 편은 `content/original-humor-drafts-2026-10-07.md`에 있으며, 2026-10-07에 Codex AI 검수로 다섯 편을 공개했습니다. 1번·4번은 비공개 DB 초안, 8번은 미등록 수정 원고입니다. 실제 제보나 독자 활동으로 표시하지 않습니다. 충분한 고유 콘텐츠가 준비되기 전에는 애드센스 재심사를 요청하지 마세요. 상세 절차는 `reports/adsense-reapproval-2026-10-07.md`에 있습니다.

`npm run drafts:prepare`는 위 원고에서 `reports/original-drafts-review.sql`을 만듭니다. 생성된 SQL은 글을 `review` 상태로만 추가하고 공개 승인·광고 승인을 만들지 않습니다. 운영자가 원고를 승인한 뒤에만 별도 게시 결정을 기록하세요.

게시판은 `/api/posts?limit=30&offset=30`처럼 전체 공개 글을 서버에서 페이지별로 가져옵니다. `/`, `/?page=2`, `/?board=humor&page=2`의 초기 HTML에도 목록 링크가 포함되며, 검수 후 색인 가능한 게시글은 최신 300개 제한 없이 `/sitemap.xml`에 포함됩니다. 이미지가 없는 유용한 텍스트 글도 편집 메모와 본문 기준을 충족하면 색인 대상이 될 수 있습니다. 존재하지 않는 게시글과 경로는 404를 반환합니다.

```bash
npm run check:search
npm run build
npm run check:mobile # 별도 터미널에서 npm run dev 실행 후 Chrome 설치 환경에서 확인
```

검색 회복을 확인하려면 운영 DB에서 `0002` 적용 여부와 검수 완료 게시글 수를 확인합니다. 2026-10-07 배포 후 대표 글의 응답 헤더와 HTML에서 `noindex`가 없는지, 미검수 글 URL이 404인지, 사이트맵에 검수 글이 모두 포함되는지 확인했습니다. Search Console에는 사이트맵을 다시 제출하고 8월 급증 글과 최근 검수 글의 URL 검사를 실시합니다. 클릭·노출은 검색어와 페이지별로 주간 비교하며, 코드 배포 직후 순위 회복을 전제로 하지 않습니다.

독자 의견은 공개 후 즉시 표시됩니다. 운영자는 댓글을 확인하고 문제가 있으면 D1의 `comments.status`를 `hidden`으로 변경해야 합니다. 현재는 브라우저별 제한을 적용하며, 대규모 스팸 방어에는 Cloudflare WAF 또는 Turnstile 설정이 추가로 필요합니다.

## 독자 글쓰기와 검수

방문자는 `/write`에서 회원가입 없이 텍스트 글을 보낼 수 있습니다. 보낸 글은 비공개 `submissions` 대기열에 들어가고, 운영자가 `/admin`에서 승인해야 공개됩니다. 승인해도 광고는 켜지지 않습니다. 신고가 서로 다른 네트워크 3곳에서 쌓이면 독자 글과 댓글은 운영자 확인 전까지 자동으로 숨겨집니다. `0004_reader_submissions.sql` 적용 후 Worker를 배포하세요.

운영 설정(모두 `npx wrangler secret put`): `ADMIN_TOKEN`(24자 이상), `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `IP_HASH_SALT`, 접수를 열 때 `SUBMISSIONS_OPEN=1`. 로컬에서는 `.dev.vars`에 같은 이름으로 넣고 Turnstile 공식 시험 키를 씁니다. 절차와 복구 방법은 `reports/reader-submissions-2026-12-01.md`에 있습니다.

```bash
npm run check:worker
npm run check:submissions
```

## R2 webp 가져오기

`.env.example`을 기준으로 `.env`를 만든 뒤 실행합니다.

```bash
npm run import:source -- https://example.com/allowed-post
```

크롤링과 재사용을 허용한 출처만 사용해야 합니다. 가져오기 스크립트는 `robots.txt`를 확인하고, 메타데이터와 이미지 후보를 추출한 뒤 이미지를 `webp`로 변환해 R2에 업로드합니다.

## GitHub 연동

1. GitHub 저장소를 만듭니다.
2. 이 폴더를 `main` 브랜치로 푸시합니다.
3. 저장소 시크릿을 추가합니다.
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
4. 운영 DB 마이그레이션과 공개 글 검수를 마친 뒤 `.github/workflows/cloudflare.yml` 워크플로우를 수동 실행합니다.
