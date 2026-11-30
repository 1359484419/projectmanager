package pm.sprint;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import pm.tenant.TenantContext;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

/** 迭代关闭结果快照。SQL 在 mapper/SprintResultMapper.xml，所有语句显式带 tenant_id。 */
@Mapper
public interface SprintResultRepository {

    /** 写一份快照（一个迭代只会关闭一次，主键冲突即视为程序错误）。 */
    default void save(Long sprintId, Instant closedAt, List<SprintResult.TaskRow> rows) {
        long tenantId = TenantContext.require();
        insertResultT(sprintId, closedAt, tenantId);
        if (!rows.isEmpty()) {
            insertTasksT(sprintId, rows, tenantId);
        }
    }

    default List<SprintResult.Summary> findSummariesByProjectId(Long projectId) {
        return findSummariesT(projectId, null, TenantContext.require());
    }

    default Optional<SprintResult.Summary> findSummary(Sprint sprint) {
        return findSummariesT(sprint.getProjectId(), sprint.getId(), TenantContext.require())
                .stream().findFirst();
    }

    default List<SprintResult.TaskRow> findTasks(Long sprintId) {
        return findTasksT(sprintId, TenantContext.require());
    }

    // ---- 以下为 XML 里的真正语句，Service 层不直接调用 ----

    void insertResultT(@Param("sprintId") Long sprintId, @Param("closedAt") Instant closedAt,
                       @Param("tenantId") long tenantId);

    void insertTasksT(@Param("sprintId") Long sprintId, @Param("rows") List<SprintResult.TaskRow> rows,
                      @Param("tenantId") long tenantId);

    List<SprintResult.Summary> findSummariesT(@Param("projectId") Long projectId,
                                              @Param("sprintId") Long sprintId,
                                              @Param("tenantId") long tenantId);

    List<SprintResult.TaskRow> findTasksT(@Param("sprintId") Long sprintId, @Param("tenantId") long tenantId);
}
