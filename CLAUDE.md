# 잼모아 작업 안내

맥 미니에서 이 저장소를 열면 먼저 [이관 현황](HANDOFF_MAC_MINI_2026-12-01.md)과 [README](README.md)를 읽으세요. 사용자와의 대화는 한국어로 진행합니다. 이 저장소는 Cloudflare Workers, D1, R2와 React/Vite로 운영하는 `jammoa.com`입니다.

## 공개와 광고 기준

- `posts.status='published'`만으로 글이 공개되지 않습니다. `editorial_reviews` 승인과 Worker의 `approvedPostClause`를 함께 통과해야 목록, 상세, 사이트맵에 나옵니다.
- 광고는 별도 `ads_approved=1`이 필요합니다. 현재 공개된 다섯 글은 AI가 작성한 가상 창작물로 표시되어 있으며 광고 승인은 없습니다.
- 과거 외부 수집 글 약 5,307건은 편집 승인이 없어 공개되지 않습니다. 일괄 승인하거나 가짜 댓글·추천·제보를 만들지 마세요.
- 새 사용자 글을 도입할 때 기존 `content_origin='original'`의 AI 창작 표시와 고정 작성자명을 그대로 재사용하지 마세요. 실제 작성자, 권리 확인, 사람의 검수 결과를 구분해야 합니다.
- 현재 댓글은 즉시 공개됩니다. 글쓰기 기능을 열기 전에 신고와 검수 절차, 스팸 방어를 함께 구현하세요.

## 작업 순서

1. `git status`와 현재 브랜치를 확인합니다. 기존 사용자 변경을 덮어쓰지 않습니다.
2. `npm ci`, `npm run lint`, `npm run build`, `npm run check:search`로 기본 상태를 확인합니다.
3. 모바일 로컬 검사는 별도 터미널에서 `npm run dev`를 실행한 뒤 `npm run check:mobile`로 수행합니다. macOS에는 `npx playwright install chromium`이 필요할 수 있습니다.
4. D1 변경은 마이그레이션을 먼저 검토하고 로컬에서 확인합니다. `0002`와 `0003`은 운영 DB에 이미 적용됐습니다.
5. 배포는 수동입니다. 현재 사용자 요청이 운영 변경을 포함하는지 확인하고 영향 범위를 점검한 뒤 배포합니다. 공개 글, 사이트맵, 모바일, 광고 요청 여부를 운영 URL에서 다시 확인합니다.

`.env`, `.dev.vars`, Cloudflare 및 GitHub 인증 정보는 저장소에 넣지 않습니다. 맥 미니에서는 자체 GitHub 접근 권한과 `npx wrangler login`을 설정해야 합니다.
