// 租户管理（仅 ADMIN）：成员列表、生成邀请链接（复制）、项目默认 Sprint 周期与 auto_rotate 开关。
// 数据：GET /api/t/{slug}/members、POST /api/t/{slug}/invites、
//       GET /api/t/{slug}/projects、PATCH /api/t/{slug}/projects/{key}。
// 角色来自 /api/me/tenants：MEMBER 只看到只读成员列表（无邀请/移出/租户名/项目设置），
// 后端角色不足返回 403 FORBIDDEN（中文 message），toast 直接展示。
// 视觉真源：docs/design/mock/markup.html（ADMIN 节）+ logic.jsx（rotateToggle）。
import { apiErrorMessage } from '../api/errors'
import { useState } from 'react'
import { useParams, Navigate } from 'react-router-dom'
import {
  useCreateInvite,
  useCreateProject,
  useDeleteProject,
  useMembers,
  useMyTenants,
  useProjects,
  useChangeMemberRole,
  useMemberPermissions,
  useRemoveMember,
  useRenameTenant,
  useUpdateMemberPermissions,
  useUpdateProject,
} from '../api/hooks'
import { ApiError, currentUserId } from '../api/client'
import { canManageTenant } from '../state/tenantRole'
import {
  ConfirmDialog,
  Icon,
  SelectWrap,
  cardStyle,
  inputStyle,
  pageTitleStyle,
  selStyle,
  useToast,
} from '../components/ui'
import { Avatar } from '../components/TaskCard'
import { useI18n, useT } from '../i18n'
import { MEMBER_PERMISSIONS } from '../api/types'
import type { Invite, Member, MemberPermission, Project, Role, SprintLength } from '../api/types'

/** 移出成员 409 错误码 → i18n 提示 */
function removeMemberErr(t: { cannotRemoveSelf: string; cannotRemoveLastAdmin: string }): Record<string, string> {
  return { CANNOT_REMOVE_SELF: t.cannotRemoveSelf, LAST_ADMIN: t.cannotRemoveLastAdmin }
}

function sprintLengths(t: { sprintLength1w: string; sprintLength2w: string; sprintLength1m: string }) {
  return [
    { value: 'WEEK_1' as SprintLength, label: t.sprintLength1w },
    { value: 'WEEK_2' as SprintLength, label: t.sprintLength2w },
    { value: 'MONTH_1' as SprintLength, label: t.sprintLength1m },
  ]
}

/** 卡片内小节标题（13px/600） */
const sectionTitleStyle: React.CSSProperties = { fontSize: 13, fontWeight: 600 }

/** 角色胶囊（设计稿成员行右侧 pill） */
function RolePill({ role }: { role: Role }) {
  const t = useT()
  return (
    <span
      style={{
        fontSize: 11,
        color: 'var(--dim)',
        background: 'var(--card-2)',
        border: '1px solid var(--border-soft)',
        borderRadius: 20,
        padding: '2px 10px',
        whiteSpace: 'nowrap',
      }}
    >
      {role === 'ADMIN' ? t.roleAdmin : t.roleMember}
    </span>
  )
}

/** 滑动开关（照搬 logic.jsx rotateToggle：40x23 胶囊 + 17px 白色圆钮） */
function RotateToggle({ on, disabled, onToggle }: { on: boolean; disabled?: boolean; onToggle: () => void }) {
  return (
    <span
      role="switch"
      aria-checked={on}
      onClick={() => {
        if (!disabled) onToggle()
      }}
      style={{
        width: 40,
        height: 23,
        borderRadius: 12,
        background: on ? 'var(--accent)' : 'var(--card-2)',
        border: `1px solid ${on ? 'var(--accent)' : 'var(--border)'}`,
        display: 'inline-flex',
        alignItems: 'center',
        padding: 2,
        transition: '.15s',
        justifyContent: on ? 'flex-end' : 'flex-start',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.6 : 1,
        flex: 'none',
        boxSizing: 'border-box',
      }}
    >
      <span
        style={{
          width: 17,
          height: 17,
          borderRadius: '50%',
          background: '#fff',
          boxShadow: '0 1px 2px rgba(0,0,0,.3)',
        }}
      />
    </span>
  )
}

/** 成员行 skeleton（.sk shimmer） */
function MemberSkeleton() {
  return (
    <div style={{ padding: '6px 8px' }}>
      {[0, 1, 2].map((i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 11, height: 44, padding: '0 8px' }}>
          <span className="sk" style={{ width: 28, height: 28, borderRadius: '50%', flex: 'none' }} />
          <span className="sk" style={{ width: 70, height: 12 }} />
          <span className="sk" style={{ flex: 1, maxWidth: 220, height: 12 }} />
          <span className="sk" style={{ width: 56, height: 18, borderRadius: 20 }} />
        </div>
      ))}
    </div>
  )
}

/** 成员卡片：标题栏 + 生成邀请链接 + 成员列表；readOnly（MEMBER）时不显示邀请与移出控件 */
function MembersCard({ slug, readOnly }: { slug: string; readOnly?: boolean }) {
  const { locale } = useI18n()
  const dateLocale = locale === 'zh' ? 'zh-CN' : 'en-US'
  const toast = useToast()
  const t = useT()
  const members = useMembers(slug)
  const createInvite = useCreateInvite(slug)
  const removeMember = useRemoveMember(slug)
  const changeRole = useChangeMemberRole(slug)
  const [invite, setInvite] = useState<Invite | null>(null)
  const [role, setRole] = useState<Role>('MEMBER')
  const [removeTarget, setRemoveTarget] = useState<Member | null>(null)
  const me = currentUserId()

  function handleRoleChange(m: Member, role: Role) {
    if (role === m.role || changeRole.isPending) return
    changeRole.mutate(
      { userId: m.userId, role },
      {
        onSuccess: () => toast.show(t.roleChanged(m.displayName, role === 'ADMIN' ? t.roleAdmin : t.roleMember)),
        onError: (err) => {
          const known: Record<string, string> = { CANNOT_CHANGE_SELF: t.cannotChangeOwnRole, LAST_ADMIN: t.cannotDemoteLastAdmin }
          toast.show(
            err instanceof ApiError && err.status === 409 && known[err.code]
              ? known[err.code]
              : t.roleChangeFailed(apiErrorMessage(err, t)),
            'info',
          )
        },
      },
    )
  }

  function confirmRemove() {
    if (!removeTarget || removeMember.isPending) return
    const target = removeTarget
    removeMember.mutate(target.userId, {
      onSuccess: () => {
        setRemoveTarget(null)
        toast.show(t.memberRemoved(target.displayName))
      },
      onError: (err) => {
        setRemoveTarget(null)
        const errMap = removeMemberErr(t)
        const msg =
          err instanceof ApiError && err.status === 409 && errMap[err.code]
            ? errMap[err.code]
            : t.removeFailed(apiErrorMessage(err, t))
        toast.show(msg, 'info')
      },
    })
  }

  // 后端返回 url 优先；否则用 token 拼前端 accept-invite 链接
  const inviteUrl = invite
    ? invite.url || `${window.location.origin}/accept-invite?token=${invite.token}`
    : ''

  function handleGenerate() {
    if (createInvite.isPending) return
    createInvite.mutate(
      { role },
      {
        onSuccess: (data) => setInvite(data),
        onError: (err) => toast.show(t.inviteGenerateFailed(apiErrorMessage(err, t)), 'info'),
      },
    )
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteUrl)
      toast.show(t.inviteCopied)
    } catch {
      // clipboard API 不可用（如非 https）时退化为 prompt
      window.prompt(t.manualCopy, inviteUrl)
    }
  }

  const denied =
    members.isError && members.error instanceof ApiError && (members.error.status === 404 || members.error.status === 403)

  return (
    <div style={{ ...cardStyle, marginBottom: 16, overflow: 'hidden' }}>
      {/* 标题栏 */}
      <div
        style={{
          padding: '13px 16px',
          borderBottom: '1px solid var(--border-soft)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <span style={sectionTitleStyle}>{t.members}</span>
        <span style={{ flex: 1 }} />
        {!readOnly && (<>
        {/* 角色选择（真实 API 需要 role 参数，设计稿之外的最小补充） */}
        <SelectWrap chevronTop={8} style={{ width: 104 }}>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
            aria-label={t.inviteRole}
            style={{ ...selStyle, height: 28, fontSize: 12 }}
          >
            <option value="MEMBER">{t.roleMember}</option>
            <option value="ADMIN">{t.roleAdmin}</option>
          </select>
        </SelectWrap>
        <button
          type="button"
          onClick={handleGenerate}
          className="hover-card"
          style={{
            height: 28,
            padding: '0 12px',
            borderRadius: 6,
            border: '1px solid var(--border)',
            background: 'transparent',
            color: 'var(--text)',
            fontSize: 12,
            cursor: 'pointer',
            opacity: createInvite.isPending ? 0.6 : 1,
          }}
        >
          {createInvite.isPending ? t.generatingInvite : t.generateInvite}
        </button>
        </>)}
      </div>

      {/* 邀请链接展示条 */}
      {invite && (
        <div
          style={{
            margin: '12px 16px 0',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            background: 'var(--accent-soft)',
            border: '1px solid var(--accent)',
            borderRadius: 8,
            padding: '9px 12px',
          }}
        >
          <span
            title={inviteUrl}
            style={{
              flex: 1,
              fontFamily: 'var(--font-mono)',
              fontSize: 11.5,
              color: 'var(--text)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {inviteUrl}
          </span>
          <span style={{ fontSize: 11, color: 'var(--faint)', flex: 'none' }}>
            {t.inviteValidUntil(new Date(invite.expiresAt).toLocaleString(dateLocale))}
          </span>
          <button
            type="button"
            onClick={copyInvite}
            className="btn-primary"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              height: 26,
              padding: '0 10px',
              borderRadius: 6,
              border: 'none',
              background: 'var(--accent)',
              color: '#fff',
              fontSize: 11.5,
              cursor: 'pointer',
              flex: 'none',
            }}
          >
            <Icon name="copy" size={12} />
            {t.copy}
          </button>
        </div>
      )}

      {/* 成员列表 */}
      {members.isLoading && <MemberSkeleton />}
      {members.isError && (
        <div style={{ padding: '18px 16px', fontSize: 12.5, color: denied ? 'var(--faint)' : 'var(--type-bug)' }}>
          {denied ? t.noPermissionMembers : t.projectsLoadFailed(apiErrorMessage(members.error, t))}
        </div>
      )}
      {members.data && members.data.length === 0 && (
        <div style={{ padding: '18px 16px', fontSize: 12.5, color: 'var(--faint)' }}>{t.noMembers}</div>
      )}
      {members.data && members.data.length > 0 && (
        <div style={{ padding: '6px 8px' }}>
          {members.data.map((m) => (
            <div
              key={m.userId}
              style={{ display: 'flex', alignItems: 'center', gap: 11, height: 44, padding: '0 8px' }}
            >
              <Avatar name={m.displayName} size={28} />
              <span style={{ fontSize: 13, minWidth: 70 }}>{m.displayName}</span>
              <span
                style={{
                  fontSize: 12.5,
                  color: 'var(--dim)',
                  flex: 1,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {m.email}
              </span>
              {!readOnly && m.userId !== me ? (
                <SelectWrap chevronTop={7} style={{ width: 92, flex: 'none' }}>
                  <select
                    value={m.role}
                    disabled={changeRole.isPending}
                    onChange={(e) => handleRoleChange(m, e.target.value as Role)}
                    aria-label={t.roleSelectAria(m.displayName)}
                    style={{ ...selStyle, height: 26, fontSize: 11.5 }}
                  >
                    <option value="MEMBER">{t.roleMember}</option>
                    <option value="ADMIN">{t.roleAdmin}</option>
                  </select>
                </SelectWrap>
              ) : (
                <RolePill role={m.role} />
              )}
              {!readOnly && m.userId !== me && (
                <button
                  type="button"
                  onClick={() => setRemoveTarget(m)}
                  disabled={removeMember.isPending}
                  className="hover-card"
                  aria-label={t.removeMemberAria(m.displayName)}
                  style={{
                    height: 26,
                    padding: '0 10px',
                    borderRadius: 6,
                    border: '1px solid var(--border)',
                    background: 'transparent',
                    color: 'var(--type-bug)',
                    fontSize: 11.5,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flex: 'none',
                    opacity: removeMember.isPending ? 0.6 : 1,
                  }}
                >
                  {t.removeMember}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <ConfirmDialog
        open={removeTarget != null}
        title={t.removeMemberConfirm(removeTarget?.displayName ?? '')}
        message={<>{t.removeMemberHint1}<br/>{t.removeMemberHint2}</>}
        actionLabel={t.removeMember}
        danger
        onConfirm={confirmRemove}
        onCancel={() => setRemoveTarget(null)}
      />
    </div>
  )
}

/** 成员权限：管理员勾选“成员”也能做的事，勾选即保存（对所有“成员”生效，管理员总是全部可以） */
function MemberPermissionsCard({ slug }: { slug: string }) {
  const t = useT()
  const toast = useToast()
  const perms = useMemberPermissions(slug)
  const update = useUpdateMemberPermissions(slug)
  const granted = perms.data?.permissions ?? []

  function toggle(p: MemberPermission, on: boolean) {
    if (update.isPending) return
    const next = on ? [...granted, p] : granted.filter((x) => x !== p)
    update.mutate(next, {
      onSuccess: () => toast.show(t.memberPermissionsSaved),
      onError: (err) => toast.show(t.memberPermissionsSaveFailed(apiErrorMessage(err, t)), 'info'),
    })
  }

  return (
    <div style={{ ...cardStyle, marginBottom: 16, overflow: 'hidden' }} data-testid="member-permissions">
      <div style={{ padding: '13px 16px', borderBottom: '1px solid var(--border-soft)' }}>
        <span style={sectionTitleStyle}>{t.memberPermissionsTitle}</span>
        <div style={{ fontSize: 12, color: 'var(--faint)', marginTop: 4 }}>{t.memberPermissionsHint}</div>
      </div>
      {perms.isError ? (
        <div style={{ padding: '14px 16px', fontSize: 12.5, color: 'var(--type-bug)' }}>
          {t.memberPermissionsLoadFailed(apiErrorMessage(perms.error, t))}
        </div>
      ) : (
        <div style={{ padding: '6px 16px 10px' }}>
          {MEMBER_PERMISSIONS.map((p) => (
            <label
              key={p}
              style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '8px 0', cursor: 'pointer' }}
            >
              <input
                type="checkbox"
                checked={granted.includes(p)}
                disabled={!perms.data || update.isPending}
                onChange={(e) => toggle(p, e.target.checked)}
                style={{ marginTop: 2, accentColor: 'var(--accent)' }}
              />
              <span>
                <span style={{ fontSize: 13 }}>{t.memberPermissionLabels[p]}</span>
                <span style={{ display: 'block', fontSize: 11.5, color: 'var(--faint)', marginTop: 2 }}>
                  {t.memberPermissionDescs[p]}
                </span>
              </span>
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

/** 单个项目的 Sprint 设置块（每个项目独立 mutation，hooks 按 key 绑定） */
function ProjectSettingsBlock({ slug, project, showDivider }: { slug: string; project: Project; showDivider: boolean }) {
  const toast = useToast()
  const t = useT()
  const update = useUpdateProject(slug, project.key)
  const deleteProject = useDeleteProject(slug)
  const [confirmDelete, setConfirmDelete] = useState(false)

  function save(patch: { defaultSprintLength?: SprintLength; autoRotate?: boolean }) {
    update.mutate(patch, {
      onSuccess: () => toast.show(t.projectSettingsSaved),
      onError: (err) => toast.show(t.saveFailed(apiErrorMessage(err, t)), 'info'),
    })
  }

  function confirmDeleteProject() {
    if (deleteProject.isPending) return
    deleteProject.mutate(project.key, {
      onSuccess: () => {
        setConfirmDelete(false)
        toast.show(t.projectDeleted)
      },
      onError: (err) => {
        setConfirmDelete(false)
        toast.show(t.deleteProjectFailed(apiErrorMessage(err, t)), 'info')
      },
    })
  }

  return (
    <div style={{ borderTop: showDivider ? '1px solid var(--border-soft)' : 'none', paddingTop: showDivider ? 14 : 0, marginTop: showDivider ? 14 : 0 }}>
      {/* 项目名行（右侧：删除项目，红色 ghost，参考「移出租户」按钮） */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 600, color: 'var(--accent)' }}>
          {project.key}
        </span>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{project.name}</span>
        <span style={{ flex: 1 }} />
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          disabled={deleteProject.isPending}
          className="hover-card"
          aria-label={`${t.deleteProject} ${project.key}`}
          style={{
            height: 26,
            padding: '0 10px',
            borderRadius: 6,
            border: '1px solid var(--border)',
            background: 'transparent',
            color: 'var(--type-bug)',
            fontSize: 11.5,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            flex: 'none',
            opacity: deleteProject.isPending ? 0.6 : 1,
          }}
        >
          {t.deleteProject}
        </button>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        title={t.deleteProjectConfirm(project.key)}
        message={t.deleteProjectWarning}
        actionLabel={t.deleteProject}
        danger
        onConfirm={confirmDeleteProject}
        onCancel={() => setConfirmDelete(false)}
      />
      {/* 默认 Sprint 周期 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
        <span style={{ fontSize: 13, flex: 1 }}>
          {t.defaultSprintLength}
          <div style={{ fontSize: 11.5, color: 'var(--faint)' }}>{t.defaultSprintLengthHint}</div>
        </span>
        <SelectWrap chevronTop={9} style={{ width: 108 }}>
          <select
            value={project.defaultSprintLength}
            disabled={update.isPending}
            onChange={(e) => save({ defaultSprintLength: e.target.value as SprintLength })}
            aria-label={`${project.key} ${t.defaultSprintLength}`}
            style={{ ...selStyle, padding: '0 28px 0 11px' }}
          >
            {sprintLengths(t).map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </SelectWrap>
      </div>
      {/* Sprint 自动轮转 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ fontSize: 13, flex: 1 }}>
          {t.sprintAutoRotate}
          <div style={{ fontSize: 11.5, color: 'var(--faint)' }}>{t.sprintAutoRotateHint}</div>
        </span>
        <RotateToggle
          on={project.autoRotate}
          disabled={update.isPending}
          onToggle={() => save({ autoRotate: !project.autoRotate })}
        />
      </div>
    </div>
  )
}

/** 新建项目表单：key（2-6 大写字母）+ 名称 */
function CreateProjectForm({ slug }: { slug: string }) {
  const toast = useToast()
  const t = useT()
  const [key, setKey] = useState('')
  const [name, setName] = useState('')
  const createProject = useCreateProject(slug)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!key.trim() || !name.trim() || createProject.isPending) return
    createProject.mutate(
      { key: key.trim().toUpperCase(), name: name.trim() },
      {
        onSuccess: () => {
          setKey('')
          setName('')
          toast.show(t.projectCreated)
        },
        onError: (err) => toast.show(t.createFailed(apiErrorMessage(err, t)), 'info'),
      },
    )
  }

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
      <input
        value={key}
        onChange={(e) => setKey(e.target.value.toUpperCase())}
        placeholder={t.projectKeyPlaceholder}
        aria-label={t.projectKeyAria}
        pattern="[A-Z]{2,6}"
        title={t.projectKeyHint}
        required
        style={{ ...inputStyle, width: 110, fontFamily: 'var(--font-mono)', fontSize: 12.5 }}
      />
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={t.projectNamePlaceholder}
        aria-label={t.projectNameAria}
        required
        style={{ ...inputStyle, flex: 1, minWidth: 180 }}
      />
      <button
        type="submit"
        disabled={createProject.isPending}
        className="btn-primary"
        style={{
          height: 30,
          padding: '0 12px',
          borderRadius: 7,
          border: 'none',
          background: 'var(--accent)',
          color: '#fff',
          fontSize: 12.5,
          fontWeight: 600,
          cursor: 'pointer',
          opacity: createProject.isPending ? 0.6 : 1,
        }}
      >
        {createProject.isPending ? t.creating : t.newProject}
      </button>
    </form>
  )
}

/** 项目设置卡片 */
function ProjectsCard({ slug }: { slug: string }) {
  const t = useT()
  const projects = useProjects(slug)
  return (
    <div style={{ ...cardStyle, padding: 16 }}>
      <div style={{ ...sectionTitleStyle, marginBottom: 14 }}>{t.projectSettings}</div>
      <CreateProjectForm slug={slug} />
      {projects.isLoading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span className="sk" style={{ width: '55%', height: 14 }} />
          <span className="sk" style={{ width: '80%', height: 30 }} />
          <span className="sk" style={{ width: '80%', height: 30 }} />
        </div>
      )}
      {projects.isError && (
        <div style={{ fontSize: 12.5, color: 'var(--type-bug)' }}>{t.projectsLoadFailed(apiErrorMessage(projects.error, t))}</div>
      )}
      {projects.data && projects.data.length === 0 && (
        <div
          style={{
            border: '1px dashed var(--border-strong)',
            borderRadius: 9,
            padding: 20,
            textAlign: 'center',
            fontSize: 12.5,
            color: 'var(--faint)',
          }}
        >
          {t.noProjectsAdmin}
        </div>
      )}
      {projects.data?.map((p, i) => (
        <ProjectSettingsBlock key={p.id} slug={slug} project={p} showDivider={i > 0} />
      ))}
    </div>
  )
}

/** 租户名设置卡（仅 ADMIN 可改；改后顶栏同步） */
function TenantNameCard({ slug }: { slug: string }) {
  const toast = useToast()
  const t = useT()
  const tenants = useMyTenants()
  const current = tenants.data?.find((tn) => tn.slug === slug)
  const [name, setName] = useState('')
  const [dirty, setDirty] = useState(false)
  const value = dirty ? name : (current?.name ?? '')
  const rename = useRenameTenant(slug)

  function save() {
    const v = value.trim()
    if (!v || v === current?.name || rename.isPending) return
    rename.mutate(v, {
      onSuccess: () => {
        setDirty(false)
        toast.show(t.tenantNameSaved)
      },
      onError: (err) => toast.show(t.saveFailed(apiErrorMessage(err, t)), 'info'),
    })
  }

  return (
    <div style={{ ...cardStyle, marginBottom: 16, padding: '14px 16px' }}>
      <span style={{ fontSize: 13, fontWeight: 600, display: 'block', marginBottom: 10 }}>{t.tenantNameLabel}</span>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          value={value}
          onChange={(e) => {
            setDirty(true)
            setName(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save()
          }}
          placeholder={t.tenantNamePlaceholder}
          maxLength={80}
          style={{ ...inputStyle, maxWidth: 320 }}
        />
        <button
          type="button"
          onClick={save}
          disabled={!value.trim() || value.trim() === current?.name || rename.isPending}
          className="btn-primary"
          style={{
            height: 32,
            padding: '0 16px',
            borderRadius: 7,
            border: 'none',
            background: 'var(--accent)',
            color: '#fff',
            fontSize: 12.5,
            fontWeight: 600,
            cursor: 'pointer',
            opacity: !value.trim() || value.trim() === current?.name || rename.isPending ? 0.5 : 1,
          }}
        >
          {rename.isPending ? t.saving : t.save}
        </button>
      </div>
      <p style={{ fontSize: 11.5, color: 'var(--faint)', margin: '8px 0 0' }}>
        {t.tenantSlugNote(slug)}
      </p>
    </div>
  )
}

export default function TenantAdmin() {
  const { slug = '' } = useParams<{ slug: string }>()
  const t = useT()
  const tenants = useMyTenants()
  const role = tenants.data?.find((tn) => tn.slug === slug)?.role
  // 角色未知（列表加载中）按 MEMBER 渲染（fail-closed），加载完成后再显示管理控件
  const admin = canManageTenant(role)
  // 只给管理员：成员从地址栏打开时回到概览
  if (tenants.data && !admin) return <Navigate to={`/t/${slug}/dashboard`} replace />
  return (
    <div className="page-scroll" style={{ flex: 1, overflowY: 'auto', padding: '20px 24px 40px' }}>
      <div style={{ maxWidth: 820 }}>
        <h1 style={{ ...pageTitleStyle, margin: '0 0 18px' }}>{t.tenantAdmin}</h1>
        {admin ? (
          <>
            <TenantNameCard slug={slug} />
            <MembersCard slug={slug} />
            <MemberPermissionsCard slug={slug} />
            <ProjectsCard slug={slug} />
          </>
        ) : (
          <>
            {tenants.data && (
              <p style={{ fontSize: 12.5, color: 'var(--dim)', margin: '0 0 14px' }}>{t.memberReadOnlyHint}</p>
            )}
            <MembersCard slug={slug} readOnly />
          </>
        )}
      </div>
    </div>
  )
}
