package pm.task;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import pm.tenant.TenantContext;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * MyBatis Mapper（原 JpaRepository）。SQL 在 resources/mapper/TaskMapper.xml。
 * 对 Service 层暴露的方法签名与原 JpaRepository 完全一致。
 * tasks 是租户表：所有语句显式带 tenant_id = TenantContext.require()（原靠 Hibernate tenantFilter）。
 * 乐观锁：UPDATE 带 version 条件并自增，0 行命中 → 409 CONFLICT（原 @Version 语义）。
 */
@Mapper
public interface TaskRepository {

    default Optional<Task> findOneById(Long id) {
        return findOneByIdT(id, TenantContext.require());
    }

    /** 与原 JpaRepository.findById 等价；此处同样带租户条件（比 em.find 更严格）。 */
    default Optional<Task> findById(Long id) {
        return findOneById(id);
    }

    default Optional<Task> findByProjectIdAndSeq(Long projectId, int seq) {
        return findByProjectIdAndSeqT(projectId, seq, TenantContext.require());
    }

    default List<Task> findByProjectIdAndSprintIdIsNullOrderByRankAsc(Long projectId) {
        return findBacklogT(projectId, TenantContext.require());
    }

    default List<Task> findBySprintIdOrderByRankAsc(Long sprintId) {
        return findBySprintIdT(sprintId, TenantContext.require());
    }

    default List<Task> findByEpicIdInOrderByRankAsc(java.util.Collection<Long> epicIds) {
        List<Long> list = new ArrayList<>(epicIds);
        if (list.isEmpty()) {
            return List.of();
        }
        return findByEpicIdInT(list, TenantContext.require());
    }

    default List<Task> findByAssigneeIdAndStatusNot(Long assigneeId, Task.Status status) {
        return findByAssigneeIdAndStatusNotT(assigneeId, status, TenantContext.require());
    }

    /**
     * 关键词搜索（标题/描述，大小写不敏感）；% _ \ 转义后 ESCAPE，防用户输入当通配符。
     * 原签名的 Pageable 是 Spring Data 类型，随 data-jpa 移除改为显式 limit/offset。
     */
    default List<Task> search(String q, int limit, int offset, Long userId) {
        String escaped = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
        return searchT("%" + escaped + "%", limit, offset, userId, TenantContext.require());
    }

    /** 项目进度聚合（不含 RECORD）。 */
    default List<pm.sprint.ProgressCountRow> countProgress(Long projectId) {
        return countProgressT(projectId, TenantContext.require());
    }

    default int maxSeq(Long projectId) {
        return maxSeqT(projectId, TenantContext.require());
    }

    default Optional<String> maxRank(Long projectId) {
        return maxRankT(projectId, TenantContext.require());
    }

    /** 与 JpaRepository.findAllById 签名一致；空集合直接返回，避免 SQL IN ()。 */
    default List<Task> findAllById(Iterable<Long> ids) {
        List<Long> list = new ArrayList<>();
        ids.forEach(list::add);
        if (list.isEmpty()) {
            return List.of();
        }
        return findAllByIdListT(list, TenantContext.require());
    }

    /**
     * 与 JpaRepository.save 语义一致：id 为 null 走 INSERT（回填 id，version 由 DB DEFAULT 0），
     * 否则带 version 条件的全字段 UPDATE；0 行命中 = 并发冲突 →
     * 抛 OptimisticLockingFailureException（与原 Hibernate @Version 异常类型一致，
     * 当前事务回滚，由 GlobalExceptionHandler 统一映射 409 CONFLICT，报文不变）。
     */
    default Task save(Task task) {
        if (task.getId() == null) {
            Long tenantId = task.getTenantId() != null ? task.getTenantId() : TenantContext.require();
            if (task.getUpdatedAt() == null) {
                task.setUpdatedAt(task.getCreatedAt());
            }
            insert(task, tenantId);
        } else {
            task.setUpdatedAt(java.time.Instant.now()); // 任何写路径都推进 updated_at
            int rows = update(task, TenantContext.require());
            if (rows == 0) {
                throw new org.springframework.dao.OptimisticLockingFailureException(
                        "task " + task.getId() + " was updated concurrently (stale version "
                                + task.getVersion() + ")");
            }
            task.setVersion(task.getVersion() + 1); // 与 DB 同步，事务内再次 save 不误判冲突
        }
        return task;
    }

    default void delete(Task task) {
        deleteByIdT(task.getId(), TenantContext.require());
    }

    /** 项目级联删除用：项目下全部任务 id。 */
    default List<Long> findIdsByProjectId(Long projectId) {
        return findIdsByProjectIdT(projectId, TenantContext.require());
    }

    /** 项目级联删除用：删项目下全部任务。 */
    default void deleteByProjectId(Long projectId) {
        deleteByProjectIdT(projectId, TenantContext.require());
    }

    /** Epic 删除用：把挂在该 Epic 下的任务全部解除关联（epic_id 置空，任务保留）。 */
    default void clearEpic(Long epicId) {
        clearEpicT(epicId, TenantContext.require());
    }

    /** 记录模块：项目内 RECORD 列表（新的在前）。 */
    default List<Task> findRecords(Long projectId, Long userId) {
        return findRecordsT(projectId, userId, TenantContext.require());
    }

    /** 到期未关闭的提醒（当前用户创建的记录，跨项目）。 */
    default List<DueRecordRow> findDueRecords(Long userId, java.time.Instant now) {
        return findDueRecordsT(userId, now, TenantContext.require());
    }

    /** 关闭提醒（幂等；独立字段直写，不与乐观锁编辑冲突）。只命中 userId 自己创建的记录，他人 0 行。 */
    default int dismissReminder(Long id, Long userId) {
        return dismissReminderT(id, userId, TenantContext.require());
    }

    /** 子任务增删改时推进主任务 updated_at（日报取数用；不动 version，不与编辑冲突）。 */
    default void touchUpdatedAt(Long taskId) {
        touchUpdatedAtT(taskId, TenantContext.require());
    }

    // ---- 以下为 XML 里的真正语句，Service 层不直接调用 ----

    Optional<Task> findOneByIdT(@Param("id") Long id, @Param("tenantId") long tenantId);

    Optional<Task> findByProjectIdAndSeqT(@Param("projectId") Long projectId, @Param("seq") int seq,
                                          @Param("tenantId") long tenantId);

    List<Task> findBacklogT(@Param("projectId") Long projectId, @Param("tenantId") long tenantId);

    List<Task> findBySprintIdT(@Param("sprintId") Long sprintId, @Param("tenantId") long tenantId);

    List<Task> findByEpicIdInT(@Param("epicIds") List<Long> epicIds, @Param("tenantId") long tenantId);

    List<Task> findByAssigneeIdAndStatusNotT(@Param("assigneeId") Long assigneeId,
                                             @Param("status") Task.Status status,
                                             @Param("tenantId") long tenantId);

    List<Task> searchT(@Param("pattern") String pattern, @Param("limit") int limit,
                       @Param("offset") int offset, @Param("userId") Long userId,
                       @Param("tenantId") long tenantId);

    List<pm.sprint.ProgressCountRow> countProgressT(@Param("projectId") Long projectId,
                                                    @Param("tenantId") long tenantId);

    int maxSeqT(@Param("projectId") Long projectId, @Param("tenantId") long tenantId);

    Optional<String> maxRankT(@Param("projectId") Long projectId, @Param("tenantId") long tenantId);

    List<Task> findAllByIdListT(@Param("ids") List<Long> ids, @Param("tenantId") long tenantId);

    void insert(@Param("t") Task task, @Param("tenantId") long tenantId);

    int update(@Param("t") Task task, @Param("tenantId") long tenantId);

    void deleteByIdT(@Param("id") Long id, @Param("tenantId") long tenantId);

    List<Long> findIdsByProjectIdT(@Param("projectId") Long projectId, @Param("tenantId") long tenantId);

    void deleteByProjectIdT(@Param("projectId") Long projectId, @Param("tenantId") long tenantId);

    void clearEpicT(@Param("epicId") Long epicId, @Param("tenantId") long tenantId);

    List<Task> findRecordsT(@Param("projectId") Long projectId, @Param("userId") Long userId,
                            @Param("tenantId") long tenantId);

    List<DueRecordRow> findDueRecordsT(@Param("userId") Long userId, @Param("now") java.time.Instant now,
                                       @Param("tenantId") long tenantId);

    int dismissReminderT(@Param("id") Long id, @Param("userId") Long userId, @Param("tenantId") long tenantId);

    void touchUpdatedAtT(@Param("id") Long id, @Param("tenantId") long tenantId);
}
