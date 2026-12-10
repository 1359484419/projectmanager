package pm.tenantadmin;

import org.springframework.stereotype.Component;
import pm.common.ApiException;
import pm.tenant.TenantContext;

import java.util.EnumSet;
import java.util.Set;

/** 当前请求者在当前租户能不能做某件事：管理员总是可以；成员看租户的成员权限设置。 */
@Component
public class Permissions {

    private final TenantRepository tenants;

    public Permissions(TenantRepository tenants) {
        this.tenants = tenants;
    }

    /** 租户为“成员”开放的操作。 */
    public Set<MemberPermission> memberPermissions(long tenantId) {
        return tenants.findById(tenantId).map(t -> MemberPermission.parse(t.getMemberPermissions()))
                .orElse(EnumSet.noneOf(MemberPermission.class));
    }

    /** 某角色在某租户实际拥有的操作。 */
    public Set<MemberPermission> effective(long tenantId, Membership.Role role) {
        return role == Membership.Role.ADMIN ? EnumSet.allOf(MemberPermission.class) : memberPermissions(tenantId);
    }

    public boolean allows(MemberPermission permission) {
        return effective(TenantContext.require(), TenantContext.requireRole()).contains(permission);
    }

    public void require(MemberPermission permission) {
        if (!allows(permission)) {
            throw ApiException.forbiddenAdminOnly();
        }
    }
}
