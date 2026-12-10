package pm.tenantadmin;

import java.time.Instant;

/** 租户。纯 POJO，由 MyBatis 映射（mapper/TenantMapper.xml）。tenants 全局表。 */
public class Tenant {

    private Long id;

    private String slug;

    private String name;

    private Instant createdAt;

    /** 为“成员”开放的操作，逗号分隔的 MemberPermission 代码。 */
    private String memberPermissions = "CAPACITY_SELF";

    protected Tenant() {
    }

    public Tenant(String slug, String name) {
        this.slug = slug;
        this.name = name;
    }

    public Long getId() {
        return id;
    }

    public String getSlug() {
        return slug;
    }

    public String getName() {
        return name;
    }

    public String getMemberPermissions() {
        return memberPermissions;
    }

    public void setMemberPermissions(String memberPermissions) {
        this.memberPermissions = memberPermissions;
    }

    public void setName(String name) {
        this.name = name;
    }
}
