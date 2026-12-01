import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Search } from 'lucide-react'
import './App.css'
import { AdSenseUnit } from './components/AdSenseUnit'
import { AdminPage } from './components/AdminPage'
import { HumorLab } from './components/HumorLab'
import { ReportButton } from './components/ReportButton'
import { WritePage } from './components/WritePage'
import { type BoardId, boards, type Post } from './data/mockPosts'

type SortMode = 'latest' | 'best'
type SearchScope = 'title' | 'source' | 'content'
type ViewMode = 'text' | 'image'

const postsPerPage = 30

function readPage(params: URLSearchParams) {
  const value = Number(params.get('page') || 1)
  return Number.isFinite(value) ? Math.max(1, Math.min(3334, Math.trunc(value))) : 1
}

type ApiPost = Omit<Post, 'body' | 'comments'> & {
  body?: string | string[]
  comments?: ApiComment[]
}

type ApiComment = {
  id: string
  author_name: string
  body: string
  created_at: string
}

type RecentComment = ApiComment & {
  post_id: string
  post_title: string
}

function normalizeApiPost(post: ApiPost): Post {
  const comments = (post.comments ?? []).filter((comment) => comment.id && comment.body)

  return {
    ...post,
    body: Array.isArray(post.body)
      ? post.body
      : post.body
        ? post.body.split(/\n{2,}/).map((paragraph) => paragraph.trim()).filter(Boolean)
        : [],
    comments,
  } as Post
}

const notices = [
  {
    id: 'notice-rules',
    title: '유머 게시판 공지 및 규정',
    body: [
      '잼모아는 누구나 편하게 읽을 수 있는 유머 게시판을 지향합니다.',
      '성인물, 혐오 표현, 불법 행위 조장, 개인정보 노출, 저작권 침해 게시물은 제한됩니다.',
      '반복적인 광고, 도배, 분쟁 유도성 글은 운영 정책에 따라 비공개 또는 삭제될 수 있습니다.',
    ],
  },
  {
    id: 'notice-moderation',
    title: '차단, 글 이동, 삭제, 관리 불만글 금지',
    body: [
      '게시글은 카테고리 성격에 맞게 이동될 수 있으며, 정책 위반이 확인되면 삭제될 수 있습니다.',
      '운영 관련 문의는 게시판 글이 아니라 문의 페이지를 통해 접수해주세요.',
      '명확한 사유가 있는 신고는 검토 후 빠르게 조치합니다.',
    ],
  },
  {
    id: 'notice-safety',
    title: '시위, 신고, 화력, 청원, 민원 요청 및 인증 금지',
    body: [
      '외부 사이트나 특정 개인을 대상으로 한 집단 행동 요청은 허용하지 않습니다.',
      '신고, 민원, 청원, 화력 지원 요청 및 인증 글은 게시판 안정성을 위해 제한합니다.',
      '게시글은 웃음과 정보 공유 목적에 맞게 작성해주세요.',
    ],
  },
]

type MainNavMode = BoardId | 'best' | 'notice' | 'lab' | 'write'

const galleryLinks: { label: string; mode: MainNavMode }[] = [
  { label: '전체글', mode: 'all' },
  { label: '독자 반응글', mode: 'best' },
  { label: '유머', mode: 'humor' },
  { label: '짤방', mode: 'meme' },
  { label: '움짤', mode: 'video' },
  { label: '이슈', mode: 'issue' },
  { label: '레전드', mode: 'legend' },
  { label: '유머 실험실', mode: 'lab' },
  { label: '글쓰기', mode: 'write' },
  { label: '공지', mode: 'notice' },
]
const sideNotices = ['저작권 신고는 문의 페이지에서 접수합니다.', '성인/혐오/불법 콘텐츠는 노출하지 않습니다.', '독자가 보낸 글은 운영자 검수 후 게시됩니다.']
const adSlots = {
  bottomRight: (import.meta.env.VITE_ADSENSE_SLOT_BOTTOM_RIGHT ||
    import.meta.env.VITE_ADSENSE_SLOT_SIDE) as string | undefined,
}
const businessInfo = {
  siteName: '잼모아',
  siteUrl: 'https://jammoa.com',
  companyName: '베스테노(Besteno)',
  operator: '조근형',
  businessNumber: '149-01-03629',
  businessAddress: '경기도 화성시 동탄중심상가2길 37, 902호 V27(반송동, 필프라자)',
  businessType: '도매 및 소매업',
  businessCategory: '전자상거래 소매 중개업',
  email: 'jojason426@gmail.com',
}

const noindexPaths = ['/ads', '/write', '/admin']

const infoPages = [
  {
    path: '/about',
    title: '서비스 소개',
    paragraphs: [
      '잼모아는 유머, 짤방, 이슈성 자료를 출처와 함께 소개하고 독자의 의견을 모으는 게시판형 사이트입니다.',
      `사이트명: ${businessInfo.siteName}`,
      `공식 URL: ${businessInfo.siteUrl}`,
      `운영사: ${businessInfo.companyName}`,
      `대표자: ${businessInfo.operator}`,
      '출처 자료와 잼모아 편집 메모를 구분해 표시합니다. 독자는 실제 댓글과 추천으로 자기 경험과 해석을 더할 수 있습니다.',
      '편집 메모가 없는 글은 검색 색인에서 제외하고, 원문을 덧붙여 다시 게시하는 일보다 독자에게 새로운 맥락을 제공하는 편집을 우선합니다.',
      '성인물, 혐오, 불법 행위 조장, 개인정보 노출, 저작권 침해 우려가 있는 콘텐츠는 운영 정책에 따라 제한하거나 삭제합니다.',
    ],
  },
  {
    path: '/editorial',
    title: '편집팀 안내',
    paragraphs: [
      '잼모아 편집팀은 사이트 주제에 맞는 유머, 짤방, 이슈성 콘텐츠를 선별하고 독자가 이해하기 쉽도록 정리합니다.',
      '게시 전 제목과 본문 일치 여부, 이미지 관련성, 출처, 선정성, 혐오 및 불법 표현, 권리 침해 가능성을 확인합니다.',
      '원문에서 확인할 수 있는 사실과 잼모아가 더한 해설을 따로 표시합니다. 편집 메모에는 왜 소개하는지, 장면을 이해할 맥락, 독자가 토론할 지점을 직접 작성합니다.',
      '출처가 불분명하거나 독립적인 해설이 없는 글은 검색 색인 대상에서 제외합니다. 댓글과 추천 수는 실제 독자 활동만 반영합니다.',
      '문제가 되는 게시물은 문의 접수 후 확인하며, 필요한 경우 수정, 비공개, 삭제 조치를 진행합니다.',
      `편집 및 운영 문의: ${businessInfo.email}`,
    ],
  },
  {
    path: '/business',
    title: '운영자 정보',
    paragraphs: [
      `사이트명: ${businessInfo.siteName}`,
      `비즈채널 URL: ${businessInfo.siteUrl}`,
      `상호: ${businessInfo.companyName}`,
      `대표자: ${businessInfo.operator}`,
      `사업자등록번호: ${businessInfo.businessNumber}`,
      `사업장 소재지: ${businessInfo.businessAddress}`,
      `업태: ${businessInfo.businessType}`,
      `종목: ${businessInfo.businessCategory}`,
      `문의 이메일: ${businessInfo.email}`,
      '잼모아는 게시판형 유머 콘텐츠를 정리해 제공하는 온라인 콘텐츠 서비스입니다.',
      '서비스 운영, 광고, 제휴, 권리 침해 신고와 관련된 문의는 위 이메일로 접수합니다.',
    ],
  },
  {
    path: '/contact',
    title: '문의',
    paragraphs: [
      `사이트명: ${businessInfo.siteName}`,
      `운영사: ${businessInfo.companyName}`,
      `운영자: ${businessInfo.operator}`,
      '운영 문의, 저작권 신고, 광고 및 제휴 문의는 이메일로 접수합니다.',
      '직접 쓴 유머 글은 사이트의 글쓰기 화면에서 회원가입 없이 보낼 수 있습니다. 직접 만든 짤 등 이미지는 아직 이메일로만 받으며, 권리 관계를 함께 알려주시면 확인 후 게시 여부를 결정합니다.',
      '보낸 글의 삭제를 원하면 접수 번호(글쓰기 화면의 내가 보낸 글에 표시)와 함께 이메일로 요청해 주세요.',
      `이메일: ${businessInfo.email}`,
      '신고 접수 시 게시글 주소, 문제 사유, 권리 증빙 자료를 함께 보내주시면 더 빠르게 확인할 수 있습니다.',
    ],
  },
  {
    path: '/privacy',
    title: '개인정보처리방침',
    paragraphs: [
      '잼모아는 서비스 제공, 보안, 통계 분석, 문의 대응을 위해 필요한 최소한의 정보를 처리합니다.',
      '댓글을 등록하면 닉네임, 댓글 내용, 작성 시각이 공개됩니다. 추천과 댓글의 중복 등록·남용을 줄이기 위해 무작위 방문자 식별 쿠키(jammoa_visitor)를 사용하며 유효기간은 최대 1년입니다.',
      '한 줄 유머 실험실에 입력한 문장은 브라우저 안에서만 처리하며 사이트 서버에 저장하지 않습니다. 방문자가 동의해 글쓰기 화면으로 옮긴 문장도 제출 버튼을 누르기 전까지는 서버로 보내지 않습니다.',
      '글쓰기로 글을 보내면 닉네임, 제목, 본문, 분류, AI 도구 사용 여부, 권리 확인 동의 시각을 저장하며, 게시가 승인되면 닉네임·제목·본문이 공개됩니다. 도배와 남용을 막기 위해 방문자 식별 쿠키, 접속 IP를 일방향 암호화한 값, 제출 시각을 함께 저장합니다. 원래 IP 주소는 저장하지 않습니다.',
      '글쓰기의 자동 등록 방지를 위해 Cloudflare Turnstile을 사용하며, 이 과정에서 Cloudflare가 브라우저 정보를 처리할 수 있습니다. 검수 상태 확인용 접수 번호는 방문자 브라우저의 저장 공간(localStorage)에만 보관됩니다.',
      '신고를 접수하면 신고 사유와 내용, 방문자 식별 쿠키, 접속 IP의 일방향 암호화 값을 저장합니다.',
      'Google AdSense 등 제3자 광고 서비스가 쿠키 또는 유사 기술을 사용해 광고를 표시할 수 있습니다.',
      '방문자는 브라우저 설정을 통해 쿠키 저장을 거부하거나 삭제할 수 있습니다.',
      `개인정보 관련 문의는 ${businessInfo.email} 으로 보내주세요.`,
    ],
  },
  {
    path: '/terms',
    title: '이용약관',
    paragraphs: [
      '잼모아 이용자는 관련 법령과 사이트 운영 정책을 준수해야 합니다.',
      '무단 광고, 스팸, 악성코드, 개인정보 노출, 저작권 침해 게시물은 제한됩니다.',
      '운영자는 신고 접수 또는 정책 위반 확인 시 게시물을 수정, 이동, 비공개 또는 삭제할 수 있습니다.',
      '글쓰기로 보낸 글의 저작권은 작성자에게 있습니다. 작성자는 잼모아가 그 글을 게시하고 맞춤법·분류 수준으로 다듬어 노출하는 것을 비독점적으로 허락하며, 언제든 삭제를 요청할 수 있습니다.',
      '다른 사람의 글·이미지를 옮긴 글, 실존 인물의 개인정보나 비방을 담은 글은 게시하지 않습니다. 여러 방문자의 신고가 쌓인 독자 글과 댓글은 운영자 확인 전까지 자동으로 숨겨질 수 있습니다.',
    ],
  },
  {
    path: '/content-policy',
    title: '콘텐츠 정책',
    paragraphs: [
      '잼모아는 안전한 광고 게재를 위해 콘텐츠 검수 기준을 운영합니다.',
      '성적으로 노골적인 콘텐츠, 폭력적이거나 혐오적인 콘텐츠, 불법 행위 조장 콘텐츠는 허용하지 않습니다.',
      '본문이 지나치게 짧거나 이미지와 제목이 맞지 않는 저품질 게시물은 보완 전까지 검색 색인 대상에서 제외합니다.',
      '저작권자가 삭제를 요청하면 확인 후 신속히 조치합니다.',
    ],
  },
  {
    path: '/ads',
    title: '광고 안내',
    paragraphs: [
      '이 페이지는 애드센스 심사를 위한 광고 고지와 사이트 신뢰 정보를 제공합니다.',
      '광고는 메뉴, 다운로드 버튼, 본문 링크와 혼동되지 않는 위치에만 배치합니다.',
      '운영자는 광고 클릭을 유도하지 않으며 무효 트래픽을 방지하기 위해 비정상 활동을 모니터링합니다.',
    ],
  },
]

function App() {
  const initialParams = new URLSearchParams(window.location.search)
  const [activeBoard, setActiveBoard] = useState<BoardId>(() => boards.some((board) => board.id === initialParams.get('board')) ? initialParams.get('board') as BoardId : 'all')
  const [sort, setSort] = useState<SortMode>(() => initialParams.get('sort') === 'best' ? 'best' : 'latest')
  const [query, setQuery] = useState(() => initialParams.get('q') || '')
  const [searchScope, setSearchScope] = useState<SearchScope>(() => ['title', 'source', 'content'].includes(initialParams.get('scope') || '') ? initialParams.get('scope') as SearchScope : 'title')
  const [currentPage, setCurrentPage] = useState(() => readPage(initialParams))
  const [viewMode, setViewMode] = useState<ViewMode>('text')
  const [posts, setPosts] = useState<Post[]>([])
  const [popularPosts, setPopularPosts] = useState<Post[]>([])
  const [boardCounts, setBoardCounts] = useState<Record<string, number>>({})
  const [totalPosts, setTotalPosts] = useState(0)
  const [detailPost, setDetailPost] = useState<Post | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [postsLoading, setPostsLoading] = useState(true)
  const [currentPath, setCurrentPath] = useState(window.location.pathname)
  const [commentName, setCommentName] = useState('')
  const [commentBody, setCommentBody] = useState('')
  const [commentStatus, setCommentStatus] = useState('')
  const [commentSubmitting, setCommentSubmitting] = useState(false)
  const [voteSubmitting, setVoteSubmitting] = useState(false)
  const [voteStatus, setVoteStatus] = useState('')
  const [recentComments, setRecentComments] = useState<RecentComment[]>([])

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ limit: String(postsPerPage), offset: String((currentPage - 1) * postsPerPage), sort, scope: searchScope })
    if (activeBoard !== 'all') params.set('board', activeBoard)
    if (query.trim()) params.set('q', query.trim())
    setPostsLoading(true)
    const timer = window.setTimeout(() => {
      fetch(`/api/posts?${params}`, { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : Promise.reject(new Error('API unavailable'))))
        .then((data: { posts?: ApiPost[]; total?: number }) => {
          setPosts((data.posts ?? []).map(normalizeApiPost))
          setTotalPosts(data.total ?? 0)
        })
        .catch((error) => { if (error?.name !== 'AbortError') { setPosts([]); setTotalPosts(0) } })
        .finally(() => { if (!controller.signal.aborted) setPostsLoading(false) })
    }, query ? 250 : 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [activeBoard, currentPage, query, searchScope, sort])

  useEffect(() => {
    fetch('/api/activity')
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Activity unavailable')))
      .then((data: { comments?: RecentComment[] }) => setRecentComments(data.comments ?? []))
      .catch(() => setRecentComments([]))
  }, [])

  useEffect(() => {
    fetch('/api/boards')
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Boards unavailable')))
      .then((data: { boards?: { board_id: string; total: number }[] }) => {
        setBoardCounts(Object.fromEntries((data.boards ?? []).map((item) => [item.board_id, item.total])))
      })
      .catch(() => setBoardCounts({}))
  }, [])

  useEffect(() => {
    fetch('/api/posts?sort=best&limit=5')
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Popular posts unavailable')))
      .then((data: { posts?: ApiPost[] }) => setPopularPosts((data.posts ?? []).map(normalizeApiPost).filter((post) => post.up_count + post.comment_count > 0)))
      .catch(() => setPopularPosts([]))
  }, [])

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(window.location.pathname)
      const params = new URLSearchParams(window.location.search)
      setActiveBoard(boards.some((board) => board.id === params.get('board')) ? params.get('board') as BoardId : 'all')
      setSort(params.get('sort') === 'best' ? 'best' : 'latest')
      setQuery(params.get('q') || '')
      setSearchScope(['title', 'source', 'content'].includes(params.get('scope') || '') ? params.get('scope') as SearchScope : 'title')
      setCurrentPage(readPage(params))
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  useEffect(() => {
    const robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]')
    if (!robots) return

    const params = new URLSearchParams(window.location.search)
    const hasSearchQuery = params.has('q')
    const postId = currentPath.match(/^\/posts\/([^/]+)$/)?.[1]
    const currentPost = postId
      ? (detailPost?.id === postId ? detailPost : posts.find((post) => post.id === postId))
      : undefined
    const shouldNoindex = noindexPaths.includes(currentPath) || currentPath.startsWith('/notices/') || hasSearchQuery || params.get('sort') === 'best' || Boolean(postId && (!currentPost || !currentPost.indexable))
    robots.setAttribute('content', shouldNoindex ? 'noindex, follow' : 'index, follow')
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (canonical) {
      const target = new URL(currentPath, window.location.origin)
      if (currentPath === '/') {
        if (params.get('board')) target.searchParams.set('board', params.get('board') || '')
        if (params.get('page') && params.get('page') !== '1') target.searchParams.set('page', params.get('page') || '')
      }
      canonical.href = target.toString()
    }
    const infoPage = infoPages.find((page) => page.path === currentPath)
    document.title = currentPost ? `${currentPost.title} | 잼모아` : currentPath === '/humor-lab' ? '한 줄 유머 실험실 | 잼모아' : currentPath === '/write' ? '글쓰기 | 잼모아' : currentPath === '/admin' ? '운영자 검수 | 잼모아' : infoPage ? `${infoPage.title} | 잼모아` : '게시글 목록 | 잼모아'
  }, [currentPath, query, posts, detailPost])

  const filteredPosts = posts
  const hasImagePosts = filteredPosts.some((post) => Boolean(post.image_url))
  const effectiveViewMode = hasImagePosts ? viewMode : 'text'
  const visibleBoards = boards.filter((board) => (boardCounts[board.id] ?? 0) > 0)
  const totalPages = Math.max(1, Math.ceil(totalPosts / postsPerPage))
  const safePage = Math.min(currentPage, totalPages)
  const pagePosts = posts

  const postMatch = currentPath.match(/^\/posts\/([^/]+)$/)
  const selectedPost = postMatch
    ? (detailPost?.id === postMatch[1] ? detailPost : undefined) || posts.find((post) => post.id === postMatch[1])
    : undefined
  const noticeMatch = currentPath.match(/^\/notices\/([^/]+)$/)
  const selectedNotice = noticeMatch ? notices.find((notice) => notice.id === noticeMatch[1]) : undefined
  const selectedInfoPage = infoPages.find((page) => page.path === currentPath)

  const navigateTo = (path: string) => {
    window.history.pushState({}, '', path)
    setCurrentPath(new URL(path, window.location.origin).pathname)
  }

  const navigateListing = (options: { board?: BoardId; sort?: SortMode; query?: string; scope?: SearchScope; page?: number } = {}) => {
    const nextBoard = options.board ?? activeBoard
    const nextSort = options.sort ?? sort
    const nextQuery = options.query ?? query
    const nextScope = options.scope ?? searchScope
    const nextPage = options.page ?? 1
    setActiveBoard(nextBoard)
    setSort(nextSort)
    setQuery(nextQuery)
    setSearchScope(nextScope)
    setCurrentPage(nextPage)
    const params = new URLSearchParams()
    if (nextBoard !== 'all') params.set('board', nextBoard)
    if (nextSort === 'best') params.set('sort', 'best')
    if (nextQuery.trim()) { params.set('q', nextQuery.trim()); if (nextScope !== 'title') params.set('scope', nextScope) }
    if (nextPage > 1) params.set('page', String(nextPage))
    navigateTo(`/${params.size ? `?${params}` : ''}`)
  }

  const handleMainNavClick = (mode: MainNavMode, searchTerm?: string) => {
    if (mode === 'lab') {
      navigateTo('/humor-lab')
      return
    }
    if (mode === 'write') {
      navigateTo('/write')
      return
    }
    if (mode === 'notice') {
      setSort('latest')
      setActiveBoard('all')
      setQuery('')
      navigateTo('/notices/notice-rules')
      return
    }

    if (mode === 'best') {
      navigateListing({ board: 'all', sort: 'best', query: '', page: 1 })
      return
    }

    navigateListing({ board: mode, sort: 'latest', query: searchTerm ?? '', page: 1 })
  }

  useEffect(() => {
    const match = currentPath.match(/^\/posts\/([^/]+)$/)
    if (!match) {
      setDetailPost(null)
      setDetailLoading(false)
      return
    }

    const id = decodeURIComponent(match[1])
    if (detailPost?.id === id) {
      setDetailLoading(false)
      return
    }

    let cancelled = false
    setDetailLoading(true)
    fetch(`/api/posts/${encodeURIComponent(id)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('Post unavailable'))))
      .then((data: { post?: ApiPost; comments?: ApiComment[] }) => {
        if (cancelled || !data.post) return
        const nextPost = normalizeApiPost({
          ...data.post,
          comments: data.comments ?? data.post.comments,
        })
        setDetailPost(nextPost)
        setPosts((currentPosts) => currentPosts.some((post) => post.id === nextPost.id)
          ? currentPosts.map((post) => post.id === nextPost.id ? { ...post, up_count: nextPost.up_count, comment_count: nextPost.comment_count } : post)
          : [nextPost, ...currentPosts])
      })
      .catch(() => {
        if (!cancelled) setDetailPost(null)
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [currentPath, detailPost?.id])

  useEffect(() => {
    setCommentStatus('')
    setVoteStatus('')
    setCommentBody('')
  }, [currentPath])

  const submitComment = async (post: Post) => {
    setCommentSubmitting(true)
    setCommentStatus('')
    try {
      const response = await fetch(`/api/posts/${encodeURIComponent(post.id)}/comments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ author_name: commentName, body: commentBody, website: '' }),
      })
      const data = await response.json() as { comment?: ApiComment; error?: string }
      if (!response.ok || !data.comment) throw new Error(data.error || '의견을 등록하지 못했습니다.')
      const comment = data.comment
      setDetailPost({ ...post, comments: [...post.comments, comment], comment_count: post.comment_count + 1 })
      setPosts((current) => current.map((item) => item.id === post.id ? { ...item, comment_count: item.comment_count + 1 } : item))
      setRecentComments((current) => [{ ...comment, post_id: post.id, post_title: post.title }, ...current].slice(0, 5))
      setCommentBody('')
      setCommentStatus('의견이 등록되었습니다.')
    } catch (error) {
      setCommentStatus(error instanceof Error ? error.message : '의견을 등록하지 못했습니다.')
    } finally {
      setCommentSubmitting(false)
    }
  }

  const submitVote = async (post: Post) => {
    setVoteSubmitting(true)
    setVoteStatus('')
    try {
      const response = await fetch(`/api/posts/${encodeURIComponent(post.id)}/vote`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
      const data = await response.json() as { up_count?: number; already_voted?: boolean; error?: string }
      if (!response.ok || typeof data.up_count !== 'number') throw new Error(data.error || '추천을 반영하지 못했습니다.')
      setDetailPost({ ...post, up_count: data.up_count })
      setPosts((current) => current.map((item) => item.id === post.id ? { ...item, up_count: data.up_count! } : item))
      setVoteStatus(data.already_voted ? '이미 추천한 글입니다.' : '추천을 반영했습니다.')
    } catch (error) {
      setVoteStatus(error instanceof Error ? error.message : '추천을 반영하지 못했습니다.')
    } finally {
      setVoteSubmitting(false)
    }
  }

  const activeNav: MainNavMode =
    currentPath === '/humor-lab'
      ? 'lab'
      : currentPath === '/write'
      ? 'write'
      : currentPath.startsWith('/notices/')
      ? 'notice'
      : sort === 'best'
        ? 'best'
        : activeBoard

  const frameProps = { query, setQuery, navigateTo, onMainNavClick: handleMainNavClick, visibleBoards, hasReactions: popularPosts.length > 0 }

  if (currentPath === '/humor-lab') {
    return <ForumFrame activeNav="lab" {...frameProps}><HumorLab navigateTo={navigateTo} /></ForumFrame>
  }

  if (currentPath === '/write') {
    return <ForumFrame activeNav="write" {...frameProps}><WritePage navigateTo={navigateTo} /></ForumFrame>
  }

  if (currentPath === '/admin') {
    return <ForumFrame activeNav="all" {...frameProps}><AdminPage /></ForumFrame>
  }

  if (selectedInfoPage) {
    return (
      <ForumFrame activeNav={activeNav} {...frameProps}>
        <InfoPage title={selectedInfoPage.title} paragraphs={selectedInfoPage.paragraphs} />
      </ForumFrame>
    )
  }

  if (selectedNotice) {
    return (
      <ForumFrame activeNav="notice" {...frameProps}>
        <article className="post-detail">
          <div className="detail-titlebar">
            <button onClick={() => navigateTo('/')}>목록으로</button>
            <span>공지</span>
          </div>
          <header className="detail-header">
            <h1>{selectedNotice.title}</h1>
            <dl>
              <div>
                <dt>글쓴이</dt>
                <dd>운영자</dd>
              </div>
              <div>
                <dt>분류</dt>
                <dd>공지</dd>
              </div>
            </dl>
          </header>
          <div className="detail-body detail-body--notice">
            {selectedNotice.body.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
        </article>
      </ForumFrame>
    )
  }

  if (postMatch && (postsLoading || detailLoading)) {
    return (
      <ForumFrame activeNav={activeNav} {...frameProps}>
        <article className="post-detail"><p>게시글을 불러오는 중입니다.</p></article>
      </ForumFrame>
    )
  }

  if (selectedPost) {
    const isReader = selectedPost.author_kind === 'reader'
    return (
      <ForumFrame activeNav={selectedPost.board_id} {...frameProps} showAds={Boolean(selectedPost.ad_eligible)}>
        <article className="post-detail">
          <div className="detail-titlebar">
            <button onClick={() => navigateTo('/')}>목록으로</button>
            <span>{boards.find((board) => board.id === selectedPost.board_id)?.name}</span>
          </div>
          <header className="detail-header">
            {isReader && <p className="reader-post-label">독자가 직접 쓴 글 · 운영자 검수 후 게시{selectedPost.ai_assisted ? ' · 작성자가 AI 도구 도움을 밝힘' : ''}</p>}
            {!isReader && selectedPost.content_origin === 'original' && <p className="original-post-label">AI가 작성한 가상 창작 · 실화나 독자 제보가 아닙니다</p>}
            <h1>{selectedPost.title}</h1>
            <dl>
              {isReader ? <>
                <div>
                  <dt>글쓴이</dt>
                  <dd>{selectedPost.author_display} <span className="reader-badge">독자</span></dd>
                </div>
                <div>
                  <dt>검수</dt>
                  <dd>잼모아 운영자</dd>
                </div>
              </> : <>
                <div>
                  <dt>정리</dt>
                  <dd>잼모아 편집팀</dd>
                </div>
                <div>
                  <dt>{selectedPost.content_origin === 'original' ? '원고' : '자료 출처'}</dt>
                  <dd>{selectedPost.content_origin === 'original' ? '잼모아 AI 창작' : selectedPost.source_name}</dd>
                </div>
              </>}
              <div>
                <dt>추천</dt>
                <dd>{selectedPost.up_count}</dd>
              </div>
              <div>
                <dt>댓글</dt>
                <dd>{selectedPost.comment_count}</dd>
              </div>
              <div>
                <dt>게시일</dt>
                <dd><time dateTime={selectedPost.published_at}>{formatDate(selectedPost.published_at)}</time></dd>
              </div>
            </dl>
          </header>
          <div className="detail-body">
            {selectedPost.editor_note?.trim() && (
              <section className="editor-note" aria-labelledby="editor-note-title">
                <p className="section-eyebrow">{isReader ? '운영자가 덧붙인 말' : selectedPost.content_origin === 'original' ? '이야기 설계' : '잼모아가 더한 맥락'}</p>
                <h2 id="editor-note-title">{isReader ? '운영자 메모' : selectedPost.content_origin === 'original' ? '창작 메모' : '편집 메모'}</h2>
                <p>{selectedPost.editor_note}</p>
              </section>
            )}
            {!isReader && hasDistinctSummary(selectedPost) && <section className="post-summary"><h2>한눈에 보기</h2><p>{selectedPost.summary}</p></section>}
            <section className="source-content" aria-labelledby="source-content-title">
              <h2 id="source-content-title">{isReader ? '독자 글' : selectedPost.content_origin === 'original' ? '가상 이야기' : '자료 내용'}</h2>
              {selectedPost.image_url && <img src={selectedPost.image_url} alt={`${selectedPost.title} 관련 이미지`} />}
              {selectedPost.body.map((paragraph, index) => (
                <p key={`${index}-${paragraph}`}>{paragraph}</p>
              ))}
            </section>
            <section className="source-note" aria-label="자료 출처">
              <h2>{isReader ? '작성 안내' : selectedPost.content_origin === 'original' ? '창작 안내' : '자료와 출처'}</h2>
              <p>{isReader
                ? '작성자가 직접 썼다고 확인하고 게시를 허락한 글입니다. 운영자가 개인정보·혐오 표현·저작권 기준을 확인한 뒤 공개했습니다. 문제가 보이면 신고해 주세요.'
                : selectedPost.content_origin === 'original'
                ? 'AI가 새로 쓴 가상의 이야기입니다. 실제 제보나 실화를 주장하지 않으며 외부 글과 이미지를 옮기지 않았습니다.'
                : '출처 자료를 바탕으로 소개했습니다. 편집 메모는 잼모아가 직접 작성한 설명입니다.'}</p>
              {selectedPost.source_url && <a href={selectedPost.source_url} target="_blank" rel="nofollow noopener noreferrer">원문 보기 · {selectedPost.source_name}</a>}
              <div className="post-report"><ReportButton key={selectedPost.id} targetType="post" targetId={selectedPost.id} label="이 글 신고" /></div>
            </section>
            <section className="reader-participation" aria-label="독자 참여">
              <h2>이 글에 대한 생각</h2>
              <p>비슷한 경험이나 다른 해석이 있다면 의견으로 남겨 주세요.</p>
              <button type="button" disabled={voteSubmitting} onClick={() => void submitVote(selectedPost)}>공감해요 · {selectedPost.up_count}</button>
              {voteStatus && <span role="status">{voteStatus}</span>}
            </section>
            <section className="comment-preview" aria-label="독자 의견">
              <h2>독자 의견 {selectedPost.comment_count}</h2>
              {selectedPost.comments.length ? (
                <ul>
                  {selectedPost.comments.map((comment) => (
                    <li key={comment.id}>
                      <div className="comment-meta"><strong>{comment.author_name}</strong><time dateTime={comment.created_at}>{formatDate(comment.created_at)}</time><ReportButton targetType="comment" targetId={comment.id} /></div>
                      <p>{comment.body}</p>
                    </li>
                  ))}
                </ul>
              ) : <p className="empty-comments">아직 의견이 없습니다. 첫 의견을 남겨 주세요.</p>}
              <form className="comment-form" onSubmit={(event) => { event.preventDefault(); void submitComment(selectedPost) }}>
                <label htmlFor="comment-name">닉네임</label>
                <input id="comment-name" required minLength={2} maxLength={20} value={commentName} onChange={(event) => setCommentName(event.target.value)} placeholder="2~20자" />
                <label htmlFor="comment-body">의견</label>
                <textarea id="comment-body" required minLength={10} maxLength={1000} value={commentBody} onChange={(event) => setCommentBody(event.target.value)} placeholder="읽고 든 생각을 적어 주세요 (10~1000자)" />
                <input className="honeypot" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" />
                <p>개인정보와 외부 링크는 적지 마세요. 운영 기준에 맞지 않는 의견은 삭제될 수 있습니다.</p>
                <button type="submit" disabled={commentSubmitting}>{commentSubmitting ? '등록 중...' : '의견 등록'}</button>
                {commentStatus && <span role="status">{commentStatus}</span>}
              </form>
            </section>
          </div>
        </article>
      </ForumFrame>
    )
  }

  if (postMatch) {
    return (
      <ForumFrame activeNav={activeNav} {...frameProps}>
        <article className="post-detail"><h1>게시글을 찾을 수 없습니다.</h1><p>삭제되었거나 공개되지 않은 글입니다.</p><a href="/" onClick={(event) => { event.preventDefault(); navigateListing({ board: 'all', sort: 'latest', query: '', page: 1 }) }}>전체글 보기</a></article>
      </ForumFrame>
    )
  }

  return (
    <ForumFrame activeNav={activeNav} {...frameProps}>
        <section className="board">
          <div className="board-titlebar">
            <h1>유머/움짤/이슈</h1>
            <div className="board-tools" aria-label="게시글 정렬">
              <button className={sort === 'latest' ? 'is-active' : ''} onClick={() => navigateListing({ sort: 'latest', page: 1 })}>
                최신글
              </button>
              {popularPosts.length > 0 && <button className={sort === 'best' ? 'is-active' : ''} onClick={() => navigateListing({ sort: 'best', page: 1 })}>
                인기글
              </button>}
            </div>
          </div>

          <div className="category-strip" aria-label="게시판 분류">
            <button
              className={activeBoard === 'all' && sort === 'latest' ? 'is-active' : ''}
              onClick={() => navigateListing({ board: 'all', sort: 'latest', query: '', page: 1 })}
            >
              전체
            </button>
            {visibleBoards.map((board) => (
              <button
                className={activeBoard === board.id ? 'is-active' : ''}
                key={board.id}
                onClick={() => navigateListing({ board: board.id, sort: 'latest', query: '', page: 1 })}
              >
                {board.name}
              </button>
            ))}
            <span className="category-separator" aria-hidden="true"></span>
            <button
              className={effectiveViewMode === 'text' ? 'is-active' : ''}
              onClick={() => setViewMode('text')}
            >
              {'\uD14D\uC2A4\uD2B8 \uD615\uC2DD'}
            </button>
            {hasImagePosts && <button
              className={effectiveViewMode === 'image' ? 'is-active' : ''}
              onClick={() => setViewMode('image')}
            >
              {'\uC774\uBBF8\uC9C0 \uD615\uC2DD'}
            </button>}
          </div>

          <FeaturedPosts posts={filteredPosts.filter((post) => Boolean(post.image_url)).slice(0, 4)} navigateTo={navigateTo} />

          <section className="recent-discussion" aria-labelledby="recent-discussion-title">
            <div className="recent-discussion__header">
              <h2 id="recent-discussion-title">최근 독자 의견</h2>
              <span>실제 등록된 댓글</span>
            </div>
            {recentComments.length ? <ul>
              {recentComments.slice(0, 3).map((comment) => <li key={comment.id}>
                <a href={`/posts/${comment.post_id}`} onClick={(event) => { event.preventDefault(); navigateTo(`/posts/${comment.post_id}`) }}>
                  <strong>{comment.post_title}</strong>
                  <span>{comment.author_name} · {comment.body}</span>
                </a>
              </li>)}
            </ul> : <p>아직 독자 의견이 없습니다. 글을 읽고 첫 의견을 남겨 주세요.</p>}
          </section>

          <table className={`post-table post-table--${effectiveViewMode}`}>
            <caption>잼모아 유머 게시판 글 목록</caption>
            <colgroup>
              <col className="col-number" />
              {effectiveViewMode === 'image' && <col className="col-thumb" />}
              <col className="col-title" />
              <col className="col-author" />
              <col className="col-date" />
              <col className="col-votes" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className="post-number-cell">번호</th>
                {effectiveViewMode === 'image' && <th scope="col">{'\uC774\uBBF8\uC9C0'}</th>}
                <th scope="col">제목</th>
                <th scope="col" className="post-author-cell">글쓴이</th>
                <th scope="col" className="post-date-cell">날짜</th>
                <th scope="col" className="post-votes-cell">추천</th>
              </tr>
            </thead>
            <tbody>
              {notices.map((notice) => (
                <tr className="notice-row" key={notice.id}>
                  <td className="post-number-cell">공지</td>
                  {effectiveViewMode === 'image' && <td aria-hidden="true" className="post-thumb-cell"><span className="mobile-notice-label">공지</span></td>}
                  <td className="post-title-cell">
                    <a href={`/notices/${notice.id}`} onClick={(event) => {
                      event.preventDefault()
                      navigateTo(`/notices/${notice.id}`)
                    }}>
                      <span className="label label--notice">공지</span>
                      <span className="post-title-text">{notice.title}</span>
                    </a>
                  </td>
                  <td className="post-author-cell">운영자</td>
                  <td className="post-date-cell">공지</td>
                  <td className="post-votes-cell">-</td>
                </tr>
              ))}
              {pagePosts.map((post, index) => (
                <tr key={post.id}>
                  <td className="post-number-cell">{totalPosts - ((safePage - 1) * postsPerPage + index)}</td>
                  {effectiveViewMode === 'image' && (
                    <td className="post-thumb-cell">
                      <PostThumbnail post={post} navigateTo={navigateTo} />
                    </td>
                  )}
                  <td className="post-title-cell">
                    <a href={`/posts/${post.id}`} onClick={(event) => {
                      event.preventDefault()
                      navigateTo(`/posts/${post.id}`)
                    }}>
                      <span className="board-badge">{boards.find((board) => board.id === post.board_id)?.name}</span>
                      <span className="post-title-text">{post.title}</span>
                      <span className="comment-count">[{post.comment_count}]</span>
                    </a>
                    <div className="mobile-post-meta">
                      <span>{authorLabel(post)}{post.author_kind === 'reader' ? ' (독자)' : ''} · {formatDate(post.published_at)}</span>
                      <span>추천 {post.up_count} · 의견 {post.comment_count}</span>
                    </div>
                  </td>
                  <td className="post-author-cell">{authorLabel(post)}{post.author_kind === 'reader' && <span className="reader-badge">독자</span>}</td>
                  <td className="post-date-cell">{formatDate(post.published_at)}</td>
                  <td className="post-votes-cell">{post.up_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!postsLoading && pagePosts.length === 0 && <p className="empty-comments">{query.trim() ? '검색 조건에 맞는 게시글이 없습니다.' : '출처·권리·편집 내용을 확인한 게시글을 준비하고 있습니다.'}</p>}

          <div className="board-actions">
            <button
              onClick={() => {
                navigateListing({ board: 'all', sort: 'latest', query: '', scope: 'title', page: 1 })
              }}
            >
              {'\uBAA9\uB85D'}
            </button>
            <button className="primary" onClick={() => navigateTo('/write')}>글쓰기</button>
          </div>

          <nav className="pagination" aria-label={'\uD398\uC774\uC9C0 \uC774\uB3D9'}>
            {Array.from({ length: Math.min(totalPages, 5) }, (_, index) => Math.max(1, Math.min(safePage - 2, totalPages - 4)) + index).map((page) => (
              <a
                className={page === safePage ? 'is-active' : ''}
                href={listingHref(activeBoard, sort, query, searchScope, page)}
                key={page}
                onClick={(event) => {
                  event.preventDefault()
                  navigateListing({ page })
                }}
              >
                {page}
              </a>
            ))}
            {safePage < totalPages && (
              <a
                href={listingHref(activeBoard, sort, query, searchScope, safePage + 1)}
                onClick={(event) => {
                  event.preventDefault()
                  navigateListing({ page: safePage + 1 })
                }}
              >
                {'\uB2E4\uC74C'}
              </a>
            )}
          </nav>

          <form className="board-search" onSubmit={(event) => {
            event.preventDefault()
            navigateListing({ query, scope: searchScope, page: 1 })
          }}>
            <select
              aria-label={'\uAC80\uC0C9 \uBC94\uC704'}
              value={searchScope}
              onChange={(event) => { setSearchScope(event.target.value as SearchScope); setCurrentPage(1) }}
            >
              <option value="title">{'\uC81C\uBAA9'}</option>
              <option value="source">{'\uAE00\uC4F4\uC774'}</option>
              <option value="content">{'\uB0B4\uC6A9'}</option>
            </select>
            <input
              aria-label={'\uAC8C\uC2DC\uD310 \uAC80\uC0C9\uC5B4'}
              value={query}
              onChange={(event) => { setQuery(event.target.value); setCurrentPage(1) }}
              placeholder={'\uAC80\uC0C9\uC5B4'}
            />
            <button type="submit">
              <Search size={13} aria-hidden="true" />
              {'\uAC80\uC0C9'}
            </button>
          </form>
        </section>

        <aside className="side-column" aria-label="인기 영역">
          {popularPosts.length > 0 && <section className="rank-panel">
            <h2>독자 반응글</h2>
            <div className="panel-tabs">
              <span>실제 추천·댓글 기준</span>
            </div>
            {popularPosts.length ? <ol>
              {popularPosts.map((post, index) => (
                <li key={`best-${post.id}`}>
                  <a href={`/posts/${post.id}`} onClick={(event) => {
                    event.preventDefault()
                    navigateTo(`/posts/${post.id}`)
                  }}>
                    <span>{index + 1}</span>
                    {post.title}
                  </a>
                </li>
              ))}
            </ol> : <p className="panel-empty">독자 반응이 쌓이면 이곳에 표시됩니다.</p>}
          </section>}

          {visibleBoards.length > 0 && <section className="rank-panel">
            <h2>게시판 바로가기</h2>
            <ol>
              {visibleBoards.map((board, index) => (
                <li key={board.id}>
                  <a href={`/?board=${board.id}`} onClick={(event) => {
                    event.preventDefault()
                    navigateListing({ board: board.id, sort: 'latest', query: '', page: 1 })
                  }}>
                    <span>{index + 1}</span>
                    {board.name}
                  </a>
                </li>
              ))}
            </ol>
          </section>}

          <section className="side-box side-box--notice">
            <h2>운영 안내</h2>
            <ul>
              {sideNotices.map((notice) => (
                <li key={notice}>{notice}</li>
              ))}
            </ul>
          </section>

          <section className="side-box side-box--status">
            <h2>사이트 정보</h2>
            <dl>
              <div>
                <dt>사이트명</dt>
                <dd>{businessInfo.siteName}</dd>
              </div>
              <div>
                <dt>운영사</dt>
                <dd>{businessInfo.companyName}</dd>
              </div>
              <div>
                <dt>대표자</dt>
                <dd>{businessInfo.operator}</dd>
              </div>
              <div>
                <dt>사업자번호</dt>
                <dd>{businessInfo.businessNumber}</dd>
              </div>
              <div>
                <dt>공식 URL</dt>
                <dd>jammoa.com</dd>
              </div>
              <div>
                <dt>운영 방식</dt>
                <dd>검수형</dd>
              </div>
              <div>
                <dt>문의 채널</dt>
                <dd>이메일</dd>
              </div>
              <div>
                <dt>광고 정책</dt>
                <dd>분리 표시</dd>
              </div>
            </dl>
          </section>

          <section className="side-box">
            <h2>저작권/삭제 요청</h2>
            <ul>
              <li>원문 권리자 요청은 확인 후 빠르게 조치합니다.</li>
              <li>게시글 주소와 요청 사유를 함께 보내주세요.</li>
              <li>문의: {businessInfo.email}</li>
            </ul>
          </section>

        </aside>
    </ForumFrame>
  )
}

function ForumFrame({
  activeNav,
  children,
  query,
  setQuery,
  navigateTo,
  onMainNavClick,
  visibleBoards,
  hasReactions,
  showAds = false,
}: {
  activeNav: MainNavMode
  children: ReactNode
  query: string
  setQuery: (value: string) => void
  navigateTo: (path: string) => void
  onMainNavClick: (mode: MainNavMode, searchTerm?: string) => void
  visibleBoards: typeof boards
  hasReactions: boolean
  showAds?: boolean
}) {
  const renderedLinks = galleryLinks.filter(({ mode }) => {
    if (mode === 'all' || mode === 'lab' || mode === 'notice' || mode === 'write') return true
    if (mode === 'best') return hasReactions
    return visibleBoards.some((board) => board.id === mode)
  })
  return (
    <div className="forum-page">
      <a className="skip-link" href="#main-content">
        본문 바로가기
      </a>
      <header className="site-header">
        <div className="utility-row">
          <div>
            <a href="/" onClick={(event) => {
              event.preventDefault()
              navigateTo('/')
            }}>전체글</a>
            <a href="/about" onClick={(event) => {
              event.preventDefault()
              navigateTo('/about')
            }}>서비스 소개</a>
            <a href="/contact" onClick={(event) => {
              event.preventDefault()
              navigateTo('/contact')
            }}>문의</a>
          </div>
          <div className="member-links">
            <a href="/privacy" onClick={(event) => {
              event.preventDefault()
              navigateTo('/privacy')
            }}>개인정보처리방침</a>
            <a href="/terms" onClick={(event) => {
              event.preventDefault()
              navigateTo('/terms')
            }}>이용약관</a>
          </div>
        </div>
        <div className="site-header__inner">
          <a href="/" className="site-logo" onClick={(event) => {
            event.preventDefault()
            navigateTo('/')
          }}>
            <strong>잼모아</strong>
            <span>재미를 모아드립니다</span>
          </a>
          <form className="hero-search" onSubmit={(event) => {
            event.preventDefault()
            onMainNavClick('all', query)
          }}>
            <label htmlFor="top-search">통합검색</label>
            <input
              id="top-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="검색어를 입력하세요"
            />
            <button type="submit">
              <Search size={14} aria-hidden="true" />
              검색
            </button>
          </form>
          <div className="site-stats">
            <span>출처와 편집 메모를 구분합니다</span>
            <span>{visibleBoards.length ? `공개 게시판 ${visibleBoards.length}개` : '검수된 게시글 준비 중'}</span>
          </div>
        </div>
        <nav className="blue-nav" aria-label="주요 메뉴">
          <div>
            {renderedLinks.map((link) => (
              <a
                className={isMainNavActive(link.mode, activeNav) ? 'is-active' : ''}
                href={link.mode === 'lab' ? '/humor-lab' : link.mode === 'write' ? '/write' : link.mode === 'notice' ? '/notices/notice-rules' : link.mode === 'best' ? '/?sort=best' : link.mode === 'all' ? '/' : `/?board=${link.mode}`}
                key={link.label}
                onClick={(event) => {
                  event.preventDefault()
                  onMainNavClick(link.mode)
                }}
              >
                {link.label}
              </a>
            ))}
          </div>
        </nav>
      </header>
      <main className="forum-shell" id="main-content">
        {children}
      </main>
      {showAds && <AdSenseUnit slot={adSlots.bottomRight} className="adsense-unit--bottom-right" />}
      <footer className="site-footer">
        <nav aria-label="사이트 정보">
          <a href="/humor-lab" onClick={(event) => { event.preventDefault(); navigateTo('/humor-lab') }}>한 줄 유머 실험실</a>
          <a href="/write" onClick={(event) => { event.preventDefault(); navigateTo('/write') }}>글쓰기</a>
          {infoPages.map((page) => (
            <a href={page.path} key={page.path} onClick={(event) => {
              event.preventDefault()
              navigateTo(page.path)
            }}>
              {page.title}
            </a>
          ))}
        </nav>
        <div className="footer-notice">
          <p>
            사이트명: {businessInfo.siteName} · 공식 URL: {businessInfo.siteUrl} · 상호: {businessInfo.companyName} · 대표자: {businessInfo.operator} · 사업자등록번호: {businessInfo.businessNumber}
          </p>
          <p>
            사업장 소재지: {businessInfo.businessAddress} · 업태: {businessInfo.businessType} · 종목: {businessInfo.businessCategory}
          </p>
          <p>
            잼모아는 출처 자료와 직접 작성한 편집 메모를 구분해 소개하고, 독자의 실제 의견과 추천을 함께 보여줍니다.
            특정 개인이나 단체에 정신적, 재산적 손해를 끼칠 의도는 없으며, 문제가 되는 게시물은 운영 기준에 따라 제한합니다.
          </p>
          <p>
            초상권, 저작권, 명예훼손 등 권리 침해 소지가 있거나 게시 중단이 필요한 경우 문의해 주시면 확인 후 신속히 수정,
            비공개 또는 삭제 조치하겠습니다.
          </p>
        </div>
        <p className="footer-contact">문의: {businessInfo.email}</p>
      </footer>
    </div>
  )
}

function InfoPage({ title, paragraphs }: { title: string; paragraphs: string[] }) {
  return (
    <article className="info-page">
      <header>
        <h1>{title}</h1>
      </header>
      <div>
        {paragraphs.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
      </div>
    </article>
  )
}

function FeaturedPosts({ posts, navigateTo }: { posts: Post[]; navigateTo: (path: string) => void }) {
  if (!posts.length) return null

  return (
    <section className="featured-posts" aria-label="눈에 띄는 글">
      <div className="featured-posts__header">
        <strong>눈에 띄는 글</strong>
        <span>사진과 함께 보는 게시글</span>
      </div>
      <div className="featured-posts__grid">
        {posts.map((post) => (
          <a
            className="featured-card"
            href={`/posts/${post.id}`}
            key={post.id}
            onClick={(event) => {
              event.preventDefault()
              navigateTo(`/posts/${post.id}`)
            }}
          >
            <img src={post.image_url} alt="" loading="lazy" />
            <span>{post.title}</span>
          </a>
        ))}
      </div>
    </section>
  )
}

function PostThumbnail({ post, navigateTo }: { post: Post; navigateTo: (path: string) => void }) {
  if (!post.image_url) return null
  return (
    <a
      className="post-thumb"
      href={`/posts/${post.id}`}
      aria-label={`${post.title} 썸네일`}
      onClick={(event) => {
        event.preventDefault()
        navigateTo(`/posts/${post.id}`)
      }}
    >
      <img src={post.image_url} alt="" loading="lazy" />
    </a>
  )
}

function isMainNavActive(mode: MainNavMode, activeNav: MainNavMode) {
  return mode === activeNav
}

function authorLabel(post: Post) {
  if (post.author_kind === 'reader' && post.author_display) return post.author_display
  if (post.author_kind === 'ai_original' || post.content_origin === 'original') return 'AI 창작'
  return '잼모아'
}

function formatDate(value: string) {
  const date = new Date(value)
  return `${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`
}

function hasDistinctSummary(post: Post) {
  const summary = post.summary.replace(/\s+/g, ' ').trim()
  const body = post.body.join(' ').replace(/\s+/g, ' ').trim()
  return summary.length > 30 && summary !== post.title && !body.startsWith(summary.slice(0, 80))
}

function listingHref(board: BoardId, sort: SortMode, query: string, scope: SearchScope, page: number) {
  const params = new URLSearchParams()
  if (board !== 'all') params.set('board', board)
  if (sort === 'best') params.set('sort', 'best')
  if (query.trim()) { params.set('q', query.trim()); if (scope !== 'title') params.set('scope', scope) }
  if (page > 1) params.set('page', String(page))
  return `/${params.size ? `?${params}` : ''}`
}

export default App
