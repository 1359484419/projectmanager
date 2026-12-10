package pm.tenantadmin;

import java.util.Arrays;
import java.util.EnumSet;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 管理员可以开放给“成员”的操作（管理员本身总是全部拥有）。
 * 存在 tenants.member_permissions（逗号分隔），未知代码忽略，方便以后增减。
 */
public enum MemberPermission {
    /** 新建迭代 */
    SPRINT_CREATE,
    /** 新建、修改长期计划（删除仍只给管理员） */
    EPIC_EDIT,
    /** 查看操作日志 */
    AUDIT_VIEW,
    /** 修改自己在迭代里的容量 */
    CAPACITY_SELF;

    public static Set<MemberPermission> parse(String stored) {
        Set<MemberPermission> set = EnumSet.noneOf(MemberPermission.class);
        if (stored == null || stored.isBlank()) {
            return set;
        }
        for (String code : stored.split(",")) {
            Arrays.stream(values()).filter(p -> p.name().equals(code.strip())).findFirst().ifPresent(set::add);
        }
        return set;
    }

    public static String format(Set<MemberPermission> set) {
        return set.stream().sorted().map(Enum::name).collect(Collectors.joining(","));
    }
}
