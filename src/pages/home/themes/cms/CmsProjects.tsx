import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { useAuth } from '../../../../contexts/useAuth'
import { projectsDetailOutputs } from '../../../../data/homeContent'
import { listClubProjects } from '../../../../services/clubProjectApi'
import { projectImageHref, safeProjectLinkUrl } from '../../../../utils/appProjectUrls'
import { workViewerKey } from '../../../../utils/workViewerKey'
import '../../../../styles/cms-projects.css'

type Project = {
  id: number
  title: string
  eyebrow?: string
  description?: string
  madeBy?: string
  category?: string
  categoryName?: string
  linkUrl?: string
  images?: { id: number; url: string }[]
}

function chooseFeatured(projects: Project[]) {
  return projects.find((project) => /COM['’]?s.*(웹사이트|사이트)|공식 웹사이트/i.test(project.title))
    ?? projects.find((project) => /^(TeamMate|Daily Coding)$/i.test(project.title))
    ?? projects.find((project) => project.images?.some((image) => projectImageHref(image.url)))
    ?? projects[0]
}

export default function CmsProjects() {
  const { user } = useAuth()
  const projects = useQuery({ queryKey: ['projects-page', 'works', workViewerKey(user)], queryFn: listClubProjects })
  const [category, setCategory] = useState('all')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const works: Project[] = Array.isArray(projects.data) ? projects.data : []
  const categories = [...new Map(works.map((work) => [work.category || 'other', work.categoryName || work.category || '기타'])).entries()]
  const visible = category === 'all' ? works : works.filter((work) => (work.category || 'other') === category)
  const selected = visible.find((work) => work.id === selectedId) ?? (category === 'all' ? chooseFeatured(visible) : visible[0])
  const image = selected?.images?.map((item) => projectImageHref(item.url)).find(Boolean)
  const external = safeProjectLinkUrl(selected?.linkUrl)

  return (
    <main className="cms-projects projects-page apple-detail-page theme-home">
      <div className="cms-projects__shell">
        <header className="cms-projects__head">
          <div className="cms-projects__kicker"><span>KW COM’s</span><span>MAKE / PROJECTS</span></div>
          <p className="cms-projects__chapter">배움에서 실제 화면으로</p>
          <h1>만든 것이<br /><em>다음 배움이 됩니다.</em></h1>
          <div className="cms-projects__lead">
            <p>부원들이 동아리 웹사이트를 만들었습니다. 2026년 11월 해커톤에서는 네 팀이 아이디어를 구현하고 발표했습니다. 아래에서 등록된 작품을 직접 살펴보세요.</p>
            <Link to="/apps">작품 전체 보기 <ArrowUpRight size={17} aria-hidden="true" /></Link>
          </div>
        </header>

        <section className="cms-projects__gallery" aria-labelledby="cms-projects-gallery-title">
          <div className="cms-projects__browse">
            <div className="cms-projects__browse-head"><span>01 / PROJECT INDEX</span><h2 id="cms-projects-gallery-title">부원 작품</h2><span>{works.length.toString().padStart(2, '0')}</span></div>
            {categories.length > 0 && <div className="cms-projects__filters" role="group" aria-label="작품 분류">
              <button type="button" aria-pressed={category === 'all'} onClick={() => setCategory('all')}>전체</button>
              {categories.map(([key, label]) => <button type="button" key={key} aria-pressed={category === key} onClick={() => setCategory(key)}>{label}</button>)}
            </div>}
            {projects.isPending && <p className="cms-projects__notice" role="status">작품을 불러오는 중입니다.</p>}
            {projects.isError && <div className="cms-projects__notice" role="alert"><p>작품 목록을 불러오지 못했습니다.</p><button type="button" onClick={() => { void projects.refetch() }}>다시 불러오기 →</button></div>}
            {works.length > 0 && <ol className="cms-projects__list">
              {visible.map((work, index) => <li key={work.id}>
                <button type="button" aria-pressed={selected?.id === work.id} onClick={() => setSelectedId(work.id)}>
                  <span>{String(index + 1).padStart(2, '0')}</span><strong>{work.title}</strong><small>{work.categoryName || work.category || '프로젝트'}</small><ArrowUpRight size={18} aria-hidden="true" />
                </button>
              </li>)}
            </ol>}
            {!projects.isPending && works.length === 0 && <div className="cms-projects__empty"><span>COM’s / WEBSITE</span><h3>이 사이트도<br />부원들이 만들었습니다.</h3><p>등록된 작품 목록은 현재 비어 있습니다. 스터디에서 배운 것을 실제 서비스에 적용한 동아리 웹사이트부터 둘러보세요.</p><Link to="/">홈페이지 보기 <ArrowRight size={16} aria-hidden="true" /></Link></div>}
          </div>

          <article className="cms-projects__feature" aria-live="polite">
            <div className={`cms-projects__visual${image ? ' has-image' : ''}`}>
              {image ? <img src={image} alt={`${selected?.title} 화면`} /> : <div className="cms-projects__visual-type"><span>COM’s / MAKE</span><strong>{selected?.title || 'COM’s 웹사이트'}</strong><i aria-hidden="true">↗</i></div>}
              <span className="cms-projects__visual-caption">{selected ? 'SELECTED WORK' : 'MADE BY MEMBERS'} <b>{selected ? String(visible.indexOf(selected) + 1).padStart(2, '0') : '01'}</b></span>
            </div>
            <div className="cms-projects__feature-body">
              <span className="cms-projects__eyebrow">{selected ? selected.eyebrow || selected.categoryName || '부원 프로젝트' : 'COM’s 공식 웹사이트'}</span>
              <h2>{selected?.title || '지금 보고 있는 COM’s 웹사이트'}</h2>
              <p>{selected?.description || '부원들이 직접 제작한 동아리 웹사이트입니다. 학습 자료와 활동 기록, 부원들이 만든 결과물을 한곳에 모았습니다.'}</p>
              {selected?.madeBy && <p className="cms-projects__maker">제작자 {selected.madeBy}</p>}
              <div className="cms-projects__feature-actions">
                {selected ? <Link to={`/apps/${selected.id}`}>작품 자세히 보기 <ArrowRight size={17} aria-hidden="true" /></Link> : <Link to="/">사이트 살펴보기 <ArrowRight size={17} aria-hidden="true" /></Link>}
                {external && <a href={external} target="_blank" rel="noreferrer">결과물 열기 <ArrowUpRight size={16} aria-hidden="true" /></a>}
              </div>
            </div>
          </article>
        </section>

        <section className="cms-projects__scope" aria-labelledby="cms-projects-scope-title">
          <div><span>02 / WHAT WE BUILD</span><h2 id="cms-projects-scope-title">COM’s에서 만드는 것</h2></div>
          <ol>{projectsDetailOutputs.map((output, index) => <li key={output}><span>{String(index + 1).padStart(2, '0')}</span>{output}</li>)}</ol>
        </section>
        <nav className="cms-projects__next" aria-label="다음으로 이동"><Link to="/study">스터디 보기 <ArrowRight size={17} aria-hidden="true" /></Link><Link to="/recruit">지원하기 <ArrowRight size={17} aria-hidden="true" /></Link></nav>
      </div>
    </main>
  )
}
