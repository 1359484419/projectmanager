// 当前用户在某租户是否管理员（页面用；纯判断在 tenantRole.ts::canManageTenant）
import { useMyTenants } from '../api/hooks'
import { canManageTenant } from './tenantRole'

/** 列表未加载时 isAdmin=false（fail-closed）；loaded 用来区分“还在加载”和“确实不是管理员”。 */
export function useTenantAdmin(slug: string): { isAdmin: boolean; loaded: boolean } {
  const { data } = useMyTenants()
  return { isAdmin: canManageTenant(data?.find((x) => x.slug === slug)?.role), loaded: data !== undefined }
}
