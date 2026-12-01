export type BoardId = 'all' | 'humor' | 'meme' | 'video' | 'issue' | 'legend'

export type Board = {
  id: Exclude<BoardId, 'all'>
  name: string
  description: string
}

export type Comment = {
  id: string
  author_name: string
  body: string
  created_at: string
}

export type Post = {
  id: string
  board_id: Exclude<BoardId, 'all'>
  title: string
  summary: string
  source_name: string
  source_url: string | null
  content_origin?: 'original' | 'licensed' | 'commentary'
  author_kind?: 'reader' | 'ai_original' | 'editorial'
  author_display?: string | null
  ai_assisted?: boolean
  editor_note?: string | null
  indexable?: boolean
  ad_eligible?: boolean
  image_url: string
  body: string[]
  comments: Comment[]
  up_count: number
  comment_count: number
  published_at: string
}

export const boards: Board[] = [
  { id: 'humor', name: '유머', description: '짧고 빠른 웃긴 글' },
  { id: 'meme', name: '짤방', description: '이미지와 밈 모음' },
  { id: 'video', name: '움짤', description: '짧은 영상과 움직이는 이미지' },
  { id: 'issue', name: '이슈', description: '오늘 반응 좋은 화제' },
  { id: 'legend', name: '레전드', description: '저장해둘 만한 인기글' },
]
