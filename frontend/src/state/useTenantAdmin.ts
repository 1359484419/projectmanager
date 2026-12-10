// 当前用户在某租户的角色与可配置权限（页面用；纯判断在 tenantRole.ts）
import { useMyTenants } from '../api/hooks'
import type { MemberPermission } from '../api/types'
import { canManageTenant } from './tenantRole'

/** 列表未加载时 isAdmin=false（fail-closed）；loaded 用来区分“还在加载”和“确实不是管理员”。 */
export function useTenantAdmin(slug: string): {
  isAdmin: boolean
  loaded: boolean
  can: (permission: MemberPermission) => boolean
} {
  const { data } = useMyTenants()
  const tenant = data?.find((x) => x.slug === slug)
  const isAdmin = canManageTenant(tenant?.role)
  const granted = tenant?.permissions ?? []
  return { isAdmin, loaded: data !== undefined, can: (p) => isAdmin || granted.includes(p) }
}
