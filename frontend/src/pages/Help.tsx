// 帮助：使用指南，一章一个地址（/t/:slug/help/:section），章节列表在左侧栏。
// 正文是随代码构建的静态 HTML（src/help/chapters），不含任何用户输入，所以可以直接渲染。
import { Link, Navigate, useParams } from 'react-router-dom'
import { pageTitleStyle } from '../components/ui'
import { helpNeighbors, isHelpSection } from '../help/sections'
import { useI18n } from '../i18n'
import '../help/help.css'

const chapters = import.meta.glob<string>('../help/chapters/*.html', {
  query: '?raw',
  import: 'default',
  eager: true,
})

export default function Help() {
  const { slug = '', section } = useParams<{ slug: string; section: string }>()
  const { t, locale } = useI18n()
  if (!isHelpSection(section)) return <Navigate to={`/t/${slug}/help/intro`} replace />
  const { prev, next } = helpNeighbors(section)

  return (
    // key：换章节时重建滚动容器，回到顶部
    <div key={section} className="page-scroll" style={{ flex: 1, overflowY: 'auto', padding: '20px 24px 40px' }}>
      <article className="help-guide" lang="zh-CN">
        <h1 style={{ ...pageTitleStyle, margin: '0 0 14px' }}>{t.helpSections[section]}</h1>
        {locale === 'en' && <p className="help-note">{t.helpChineseOnly}</p>}
        <div dangerouslySetInnerHTML={{ __html: chapters[`../help/chapters/${section}.html`] }} />
        <nav className="help-pager" aria-label={t.navHelp}>
          {prev && <Link to={`/t/${slug}/help/${prev}`}>← {t.helpSections[prev]}</Link>}
          <span style={{ flex: 1 }} />
          {next && <Link to={`/t/${slug}/help/${next}`}>{t.helpSections[next]} →</Link>}
        </nav>
      </article>
    </div>
  )
}
