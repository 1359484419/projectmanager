// 操作日志页：迭代 / 长期计划 / 项目 / 成员 / 团队设置的改动，谁在何时做了什么（全员可看）
import { useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { useAuditLogs, useProjects } from '../api/hooks'
import type { AuditLog } from '../api/types'
import { Avatar } from '../components/TaskCard'
import { SelectWrap, btnSecondary, cardStyle, pageTitleStyle, selStyle } from '../components/ui'
import { useT } from '../i18n'
import { useTenantAdmin } from '../state/useTenantAdmin'
import { auditActor, auditText } from '../utils/audit'

function formatTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function AuditRow({ log, projectKey }: { log: AuditLog; projectKey: string | null }) {
  const t = useT()
  const actor = auditActor(log, t)
  const viaTag = log.source === 'AGENT' ? t.viaAgent : log.source === 'MCP' ? t.viaMcp : null
  return (
    <div
      data-testid="audit-row"
      style={{
        display: 'flex',
        gap: 10,
        padding: '11px 14px',
        borderBottom: '1px solid var(--border-soft)',
        alignItems: 'flex-start',
      }}
    >
      <Avatar name={actor} size={24} />
      <div style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: 1.55 }}>
        <div style={{ color: 'var(--text)', overflowWrap: 'anywhere' }}>
          <b style={{ fontWeight: 600 }}>{actor}</b> {auditText(log, t)}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 2, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11.5, color: 'var(--faint)', fontFamily: 'var(--font-mono)' }}>
            {formatTime(log.at)}
          </span>
          {projectKey && <span style={{ fontSize: 11.5, color: 'var(--faint)' }}>{projectKey}</span>}
          {viaTag && (
            <span
              style={{
                fontSize: 10,
                fontFamily: 'var(--font-mono)',
                color: 'var(--accent)',
                border: '1px solid var(--accent)',
                borderRadius: 4,
                padding: '0 5px',
              }}
            >
              {viaTag}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

export default function AuditLogPage() {
  const { slug = '' } = useParams()
  const t = useT()
  const { data: projects } = useProjects(slug)
  const [projectKey, setProjectKey] = useState('')
  const { can, loaded } = useTenantAdmin(slug)
  const allowed = can('AUDIT_VIEW')
  // 管理员，或开放了“查看操作日志”的成员：权限加载完之前不请求，没有权限时回到概览
  const logs = useAuditLogs(slug, projectKey, allowed)
  const rows = logs.data?.pages.flat() ?? []
  const keyById = new Map((projects ?? []).map((p) => [p.id, p.key]))
  if (loaded && !allowed) return <Navigate to={`/t/${slug}/dashboard`} replace />

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
      <div style={{ padding: '20px 24px 6px', display: 'flex', alignItems: 'center', gap: 12, flex: 'none', flexWrap: 'wrap' }}>
        <h1 style={pageTitleStyle}>{t.audit.title}</h1>
        {projects && projects.length > 0 && (
          <SelectWrap chevronTop={9} style={{ width: 200 }}>
            <select
              aria-label={t.audit.allProjects}
              value={projectKey}
              onChange={(e) => setProjectKey(e.target.value)}
              style={selStyle}
            >
              <option value="">{t.audit.allProjects}</option>
              {projects.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.key} · {p.name}
                </option>
              ))}
            </select>
          </SelectWrap>
        )}
      </div>
      <div style={{ padding: '0 24px 12px', fontSize: 12.5, color: 'var(--faint)', flex: 'none' }}>{t.audit.hint}</div>

      <div className="page-scroll" style={{ flex: 1, overflowY: 'auto', padding: '0 24px 24px' }}>
        <div style={{ ...cardStyle, overflow: 'hidden' }}>
          {logs.isError ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--dim)', fontSize: 13 }}>
              {t.audit.loadFailed((logs.error as Error).message)}
            </div>
          ) : logs.isPending ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--faint)', fontSize: 13 }}>{t.audit.loading}</div>
          ) : rows.length === 0 ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--faint)', fontSize: 13 }}>{t.audit.empty}</div>
          ) : (
            rows.map((log) => (
              <AuditRow
                key={log.id}
                log={log}
                projectKey={!projectKey && log.projectId != null ? keyById.get(log.projectId) ?? null : null}
              />
            ))
          )}
        </div>
        {logs.hasNextPage && (
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
            <button
              type="button"
              style={btnSecondary}
              disabled={logs.isFetchingNextPage}
              onClick={() => logs.fetchNextPage()}
            >
              {logs.isFetchingNextPage ? t.audit.loading : t.audit.loadMore}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
