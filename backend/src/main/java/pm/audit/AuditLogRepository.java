package pm.audit;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import pm.tenant.TenantContext;

import java.util.List;

/** audit_logs 租户表：查询一律带 tenant_id（SQL 在 mapper/AuditLogMapper.xml）。 */
@Mapper
public interface AuditLogRepository {

    /** 最新在前；projectId 为空 = 全租户；beforeId 为空 = 从最新开始。 */
    default List<AuditLog> page(Long projectId, Long beforeId, int limit) {
        return pageT(TenantContext.require(), projectId, beforeId, limit);
    }

    /** 项目内某个对象的记录（如某个迭代的全部操作），最新在前。 */
    default List<AuditLog> ofTarget(String targetType, Long targetId) {
        return ofTargetT(TenantContext.require(), targetType, targetId);
    }

    // ---- XML 语句，只给 AuditLogger / 上面的 default 方法用 ----

    void insert(@Param("a") AuditLog log);

    List<AuditLog> pageT(@Param("tenantId") long tenantId, @Param("projectId") Long projectId,
                         @Param("beforeId") Long beforeId, @Param("limit") int limit);

    List<AuditLog> ofTargetT(@Param("tenantId") long tenantId, @Param("targetType") String targetType,
                             @Param("targetId") Long targetId);
}
