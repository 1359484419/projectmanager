package pm.tenantadmin;

import jakarta.validation.constraints.NotNull;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import pm.auth.CurrentUser;
import pm.common.RequireRole;
import pm.tenant.TenantContext;
import pm.user.User;
import pm.user.UserRepository;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

@RestController
@Validated
public class TenantAdminController {

    private final InviteService inviteService;
    private final MemberService memberService;
    private final MembershipRepository memberships;
    private final UserRepository users;
    private final TenantRepository tenants;
    private final pm.audit.AuditLogger audit;
    private final Permissions permissions;

    public TenantAdminController(InviteService inviteService, MemberService memberService,
                                 MembershipRepository memberships, UserRepository users,
                                 TenantRepository tenants, pm.audit.AuditLogger audit,
                                 Permissions permissions) {
        this.audit = audit;
        this.permissions = permissions;
        this.inviteService = inviteService;
        this.memberService = memberService;
        this.memberships = memberships;
        this.users = users;
        this.tenants = tenants;
    }

    public record CreateInviteRequest(@NotNull Membership.Role role) {
    }

    public record MemberView(Long userId, String displayName, String email,
                             Membership.Role role) {
    }

    /** 生成邀请链接（仅 ADMIN）。 */
    @PostMapping("/api/t/{slug}/invites")
    @RequireRole
    InviteService.InviteView createInvite(@PathVariable String slug,
                                          @RequestBody @Validated CreateInviteRequest req) {
        return inviteService.create(req.role(), CurrentUser.id());
    }

    /** 成员列表：任何成员可见（Admin 页与 assignee 下拉共用）。 */
    @GetMapping("/api/t/{slug}/members")
    @Transactional(readOnly = true)
    List<MemberView> members(@PathVariable String slug) {
        List<Membership> ms = memberships.findByTenantId(TenantContext.require());
        Map<Long, User> byId = users.findAllById(ms.stream().map(Membership::getUserId).toList())
                .stream().collect(Collectors.toMap(User::getId, Function.identity()));
        return ms.stream()
                .map(m -> {
                    User u = byId.get(m.getUserId());
                    return new MemberView(m.getUserId(),
                            u == null ? null : u.getDisplayName(),
                            u == null ? null : u.getEmail(), m.getRole());
                })
                .toList();
    }

    /** 移除成员：仅 ADMIN（MEMBER → 403）；约束与副作用见 MemberService.remove。 */
    @DeleteMapping("/api/t/{slug}/members/{userId}")
    @RequireRole
    void removeMember(@PathVariable String slug, @PathVariable Long userId) {
        memberService.remove(userId, CurrentUser.id());
    }

    public record UpdateTenantRequest(String name) {
    }

    public record ChangeRoleRequest(@NotNull(message = "角色不能为空") Membership.Role role) {
    }

    /** 成员权限：管理员为“成员”开放的操作。 */
    public record MemberPermissionsView(java.util.Set<MemberPermission> permissions) {
    }

    /** 改成员角色（仅 ADMIN）：约束见 MemberService.changeRole。 */
    @org.springframework.web.bind.annotation.PatchMapping("/api/t/{slug}/members/{userId}")
    @RequireRole
    MemberView changeRole(@PathVariable String slug, @PathVariable Long userId,
                          @RequestBody @Validated ChangeRoleRequest req) {
        Membership m = memberService.changeRole(userId, req.role(), CurrentUser.id());
        User u = users.findAllById(List.of(userId)).stream().findFirst().orElse(null);
        return new MemberView(userId, u == null ? null : u.getDisplayName(), u == null ? null : u.getEmail(),
                m.getRole());
    }

    @GetMapping("/api/t/{slug}/member-permissions")
    @RequireRole
    MemberPermissionsView memberPermissions(@PathVariable String slug) {
        return new MemberPermissionsView(permissions.memberPermissions(TenantContext.require()));
    }

    /** 整体替换“成员权限”（仅 ADMIN），改动记进操作日志。 */
    @org.springframework.web.bind.annotation.PutMapping("/api/t/{slug}/member-permissions")
    @RequireRole
    @Transactional
    MemberPermissionsView updateMemberPermissions(@PathVariable String slug,
                                                  @RequestBody MemberPermissionsView req) {
        Tenant tenant = tenants.findById(TenantContext.require()).orElseThrow(pm.common.ApiException::notFound);
        java.util.Set<MemberPermission> before = MemberPermission.parse(tenant.getMemberPermissions());
        java.util.Set<MemberPermission> after = java.util.EnumSet.noneOf(MemberPermission.class);
        if (req != null && req.permissions() != null) {
            req.permissions().stream().filter(java.util.Objects::nonNull).forEach(after::add);
        }
        if (!before.equals(after)) {
            tenant.setMemberPermissions(MemberPermission.format(after));
            tenants.save(tenant);
            java.util.Map<String, Object> detail = new java.util.LinkedHashMap<>();
            detail.put("granted", after.stream().filter(p -> !before.contains(p)).map(Enum::name).sorted().toList());
            detail.put("revoked", before.stream().filter(p -> !after.contains(p)).map(Enum::name).sorted().toList());
            audit.log(null, pm.audit.AuditLogger.TENANT, "PERMISSIONS_UPDATED", tenant.getId(), tenant.getName(),
                    detail);
        }
        return new MemberPermissionsView(after);
    }

    public record TenantView(String slug, String name) {
    }

    /** 改租户名：仅 ADMIN（MEMBER → 403，与其他管理动作一致）。slug 不可改。 */
    @org.springframework.web.bind.annotation.PatchMapping("/api/t/{slug}")
    @RequireRole
    @Transactional
    TenantView updateTenant(@PathVariable String slug, @RequestBody UpdateTenantRequest req) {
        if (TenantContext.requireRole() != Membership.Role.ADMIN) {
            throw pm.common.ApiException.forbiddenAdminOnly(); // 拦截器已挡，此处为纵深防御
        }
        Tenant tenant = tenants.findById(TenantContext.require())
                .orElseThrow(pm.common.ApiException::notFound);
        if (req.name() != null) {
            String name = req.name().strip();
            if (name.isBlank()) {
                throw pm.common.ApiException.badRequest("VALIDATION", "租户名不能为空");
            }
            pm.common.FieldLimits.check(name, pm.common.FieldLimits.TENANT_NAME, "租户名");
            String oldName = tenant.getName();
            tenant.setName(name);
            tenants.save(tenant); // MyBatis 无脏检查，显式保存
            pm.audit.Changes changes = new pm.audit.Changes().add("name", oldName, name);
            if (!changes.isEmpty()) {
                audit.log(null, pm.audit.AuditLogger.TENANT, "UPDATED", tenant.getId(), name,
                        changes.toDetail());
            }
        }
        return new TenantView(tenant.getSlug(), tenant.getName());
    }
}
