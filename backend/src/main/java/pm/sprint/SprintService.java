package pm.sprint;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import pm.audit.AuditLogger;
import pm.common.ApiException;
import pm.common.RequestSource;
import pm.project.Project;
import pm.project.ProjectRepository;
import pm.task.Activity;
import pm.task.Task;
import pm.task.TaskRepository;
import pm.task.TaskService;

import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Sprint 生命周期：创建、启动（ACTIVE 唯一）、关闭（先存结果快照再移走未完成任务）、
 * 自动排期 ensureSchedule（新建项目 / 改项目设置 / 每日 job 共用，幂等）。
 * 「未完成」= 状态不是 DONE（界面「已完成」），待验收也会带到下一个迭代。
 */
@Service
public class SprintService {

    /** 自动排期覆盖的范围：从今天起 6 个月。 */
    static final int HORIZON_MONTHS = 6;

    /** 两个迭代之间空出至少这么多天才补一个迭代；更短的空档由下一个迭代提前开始来填。 */
    static final int MIN_GAP_DAYS = 7;

    private static final Pattern AUTO_NAME = Pattern.compile("^迭代 (\\d{1,6})$");

    private final SprintRepository sprints;
    private final ProjectRepository projects;
    private final TaskRepository tasks;
    private final TaskService taskService;
    private final CapacityOverrideRepository capacityOverrides;
    private final SprintResultRepository results;
    private final AuditLogger audit;

    public SprintService(SprintRepository sprints, ProjectRepository projects,
                         TaskRepository tasks, TaskService taskService,
                         CapacityOverrideRepository capacityOverrides,
                         SprintResultRepository results, AuditLogger audit) {
        this.audit = audit;
        this.sprints = sprints;
        this.projects = projects;
        this.tasks = tasks;
        this.taskService = taskService;
        this.capacityOverrides = capacityOverrides;
        this.results = results;
    }

    public record SprintView(Long id, Long projectId, String name, Project.SprintLength length,
                             LocalDate startDate, LocalDate endDate, Sprint.Status status) {
        public static SprintView from(Sprint s) {
            return new SprintView(s.getId(), s.getProjectId(), s.getName(), s.getLength(),
                    s.getStartDate(), s.getEndDate(), s.getStatus());
        }
    }

    public record CreateSprintRequest(String name, Project.SprintLength length, LocalDate startDate) {
    }

    /** NEXT（缺省）= 移到下一个迭代；自动轮转关闭且没有已计划的迭代时退回待办。 */
    public enum UnfinishedOption { NEXT, BACKLOG, MOVE }

    public record CloseSprintRequest(UnfinishedOption unfinished, Long targetSprintId) {
    }

    // ---------- 命令 ----------

    @Transactional
    public SprintView create(String projectKey, CreateSprintRequest req) {
        // 锁项目行串行分配 Sprint 序号命名
        Project project = projects.findByKeyForUpdate(projectKey).orElseThrow(ApiException::notFound);
        Sprint sprint = newSprint(project,
                req == null ? null : req.name(),
                req == null || req.length() == null ? project.getDefaultSprintLength() : req.length(),
                req == null || req.startDate() == null ? pm.common.BizTime.today() : req.startDate());
        audit.log(project.getId(), AuditLogger.SPRINT, "CREATED", sprint.getId(), sprint.getName(),
                dates(sprint));
        if (project.isAutoRotate()) {
            // 自动排期的项目：日期重叠的空自动迭代给手动建的让位，空出来的日子由排期补齐
            removeAuto(project, sprints.findRemovableAuto(project.getId(), sprint.getStartDate(),
                    sprint.getEndDate(), null), "OVERLAP_MANUAL", sprint.getName());
            ensureSchedule(project, pm.common.BizTime.today());
        }
        return SprintView.from(sprint);
    }

    @Transactional
    public SprintView start(Long sprintId) {
        Sprint sprint = requireById(sprintId);
        if (sprint.getStatus() != Sprint.Status.PLANNED) {
            throw ApiException.conflict("SPRINT_NOT_PLANNED", "only a PLANNED sprint can be started");
        }
        sprints.findByProjectIdAndStatus(sprint.getProjectId(), Sprint.Status.ACTIVE)
                .ifPresent(active -> {
                    throw ApiException.conflict("ACTIVE_SPRINT_EXISTS",
                            "已有进行中的迭代「" + active.getName() + "」，请先关闭");
                });
        sprint.setStatus(Sprint.Status.ACTIVE);
        sprints.save(sprint); // MyBatis 无 JPA 脏检查，显式落库
        audit.log(sprint.getProjectId(), AuditLogger.SPRINT, "STARTED", sprint.getId(), sprint.getName(),
                dates(sprint));
        return SprintView.from(sprint);
    }

    /**
     * 手动关闭：存结果快照 → 未完成任务按选项移走；项目开着自动轮转时，立即启动下一个迭代
     * （从今天开始，原定结束日不变）并补足排期。
     */
    @Transactional
    public SprintView close(Long sprintId, CloseSprintRequest req, Long actor) {
        Project project = lock(requireById(sprintId).getProjectId());
        Sprint sprint = requireById(sprintId); // 拿到锁后重读，防与每日轮转并发
        if (sprint.getStatus() != Sprint.Status.ACTIVE) {
            throw ApiException.conflict("SPRINT_NOT_ACTIVE", "only an ACTIVE sprint can be closed");
        }
        UnfinishedOption option = req == null || req.unfinished() == null
                ? UnfinishedOption.NEXT : req.unfinished();
        Sprint target = null;
        if (option == UnfinishedOption.MOVE) {
            if (req.targetSprintId() == null) {
                throw ApiException.badRequest("VALIDATION", "targetSprintId is required for MOVE");
            }
            target = requireById(req.targetSprintId());
            if (target.getId().equals(sprint.getId())) {
                throw ApiException.badRequest("VALIDATION", "target sprint must differ from the closing one");
            }
        }

        LocalDate today = pm.common.BizTime.today();
        LocalDate plannedEnd = sprint.getEndDate();
        sprint.setStatus(Sprint.Status.CLOSED);
        if (project.isAutoRotate() && today.isBefore(plannedEnd)) {
            // 提前关闭：实际结束日 = 今天（未到开始日就关闭的，不早于开始日）
            sprint.setEndDate(today.isBefore(sprint.getStartDate()) ? sprint.getStartDate() : today);
        }
        sprints.save(sprint); // 先落 CLOSED 再启动下一个，避免 one_active_sprint 冲突

        List<Sprint> created = new ArrayList<>();
        Sprint next = null;
        if (project.isAutoRotate()) {
            LocalDate from = today.isAfter(plannedEnd) ? plannedEnd.plusDays(1) : today;
            next = activateNext(project, from, plannedEnd.plusDays(1), created);
        } else if (option == UnfinishedOption.NEXT) {
            next = upcoming(project, today).stream().findFirst().orElse(null);
        }
        if (option == UnfinishedOption.NEXT) {
            target = next;
        }
        int moved = settle(sprint, target, actor, RequestSource.current());
        logClosed(sprint, target, moved, false);
        if (next != null && project.isAutoRotate()) {
            logStarted(next);
        }
        logAutoCreated(project, created);
        if (project.isAutoRotate()) {
            ensureSchedule(project, today);
        }
        return SprintView.from(sprint);
    }

    /**
     * 自动排期（幂等）：轮转所有已过期的 ACTIVE → 没有 ACTIVE 就启动一个 → 把排期补到今天起 6 个月。
     * 只处理 autoRotate=true 的项目；早已过期的 PLANNED 不启动也不改动。返回本次轮转的次数。
     */
    @Transactional
    public int ensureSchedule(Project ref, LocalDate today) {
        Project project = lock(ref.getId());
        if (!project.isAutoRotate()) {
            return 0;
        }
        int rounds = 0;
        List<Sprint> created = new ArrayList<>();
        while (rotate(project, today, created).isPresent()) {
            rounds++;
        }
        Sprint active = sprints.findByProjectIdAndStatus(project.getId(), Sprint.Status.ACTIVE)
                .orElseGet(() -> logStarted(activateNext(project, today, today, created)));
        fillHorizon(project, active, today, created);
        logAutoCreated(project, created);
        return rounds;
    }

    /** 项目默认周期变更后：删掉可重排的自动迭代，再按新周期补齐。 */
    @Transactional
    public void reschedule(Project ref, LocalDate today) {
        Project project = lock(ref.getId());
        if (!project.isAutoRotate()) {
            return;
        }
        int removed = sprints.deleteReschedulable(project.getId(), today);
        if (removed > 0) {
            audit.log(project.getId(), AuditLogger.SPRINT, "AUTO_REMOVED", null, null,
                    Map.of("count", removed, "reason", "LENGTH_CHANGED"));
        }
        ensureSchedule(project, today);
    }

    /**
     * 单次轮转：ACTIVE 已过期（end_date < today）则关闭并存快照 → 启动下一个（优先用已计划的）
     * → 未完成任务移入。返回新 ACTIVE；没有过期 ACTIVE 返回 empty（幂等）。
     */
    @Transactional
    public Optional<Sprint> rotate(Project project, LocalDate today) {
        List<Sprint> created = new ArrayList<>();
        Optional<Sprint> next = rotate(project, today, created);
        logAutoCreated(project, created);
        return next;
    }

    private Optional<Sprint> rotate(Project project, LocalDate today, List<Sprint> created) {
        Optional<Sprint> activeOpt =
                sprints.findByProjectIdAndStatus(project.getId(), Sprint.Status.ACTIVE);
        if (activeOpt.isEmpty() || !activeOpt.get().getEndDate().isBefore(today)) {
            return Optional.empty();
        }
        Sprint old = activeOpt.get();
        old.setStatus(Sprint.Status.CLOSED);
        sprints.save(old); // 先落 CLOSED 再启动下一个，避免 one_active_sprint 部分唯一索引冲突
        LocalDate from = old.getEndDate().plusDays(1);
        Sprint next = activateNext(project, from, from, created);
        int moved = settle(old, next, null, Activity.Source.WEB);
        logClosed(old, next, moved, true);
        logStarted(next);
        return Optional.of(next);
    }

    /**
     * 删除 Sprint：ACTIVE 不可删（须先 close）；其下未完成/已完成任务一律移回 Backlog，
     * 容量覆盖一并清掉，最后删 Sprint 行。
     */
    @Transactional
    public void delete(Long sprintId, Long actor) {
        Sprint sprint = requireById(sprintId);
        if (sprint.getStatus() == Sprint.Status.ACTIVE) {
            throw ApiException.conflict("SPRINT_ACTIVE_CANNOT_DELETE",
                    "an ACTIVE sprint must be closed before it can be deleted");
        }
        List<Task> moved = tasks.findBySprintIdOrderByRankAsc(sprint.getId());
        for (Task task : moved) {
            taskService.changeSprint(task, null, actor, RequestSource.current());
        }
        capacityOverrides.deleteBySprintIdIn(List.of(sprint.getId()));
        sprints.delete(sprint);
        Map<String, Object> detail = dates(sprint);
        detail.put("tasksToBacklog", moved.size());
        audit.log(sprint.getProjectId(), AuditLogger.SPRINT, "DELETED", sprint.getId(), sprint.getName(), detail);
    }

    // ---------- 查询 ----------

    public Sprint requireById(Long sprintId) {
        return sprints.findOneById(sprintId).orElseThrow(ApiException::notFound);
    }

    @Transactional(readOnly = true)
    public List<Sprint> listByProject(String projectKey) {
        Project project = projects.findByKey(projectKey).orElseThrow(ApiException::notFound);
        return sprints.findByProjectIdOrderByIdDesc(project.getId());
    }

    /** 迭代结果：已关闭读快照；未关闭（或缺快照，标 estimated）读当前任务。 */
    @Transactional(readOnly = true)
    public SprintResult.View result(Long sprintId) {
        Sprint sprint = requireById(sprintId);
        Optional<SprintResult.Summary> snap = results.findSummary(sprint);
        if (snap.isPresent()) {
            SprintResult.Summary s = snap.get();
            return new SprintResult.View(sprintId, s.getClosedAt(), s.isEstimated(),
                    s.getTotal(), s.getDone(), s.getCarried(), results.findTasks(sprintId));
        }
        List<Task> live = tasks.findBySprintIdOrderByRankAsc(sprintId);
        int done = (int) live.stream().filter(t -> t.getStatus() == Task.Status.DONE).count();
        return new SprintResult.View(sprintId, null, sprint.getStatus() == Sprint.Status.CLOSED,
                live.size(), done, 0, live.stream().map(t -> new SprintResult.TaskRow(t, null)).toList());
    }

    // ---------- 内部 ----------

    /** 锁项目行：关闭、轮转、排期、命名在同一项目内串行。 */
    private Project lock(Long projectId) {
        Project project = projects.findOneById(projectId).orElseThrow(ApiException::notFound);
        return projects.findByKeyForUpdate(project.getKey()).orElseThrow(ApiException::notFound);
    }

    /** 尚未结束的 PLANNED，按开始日期升序。 */
    private List<Sprint> upcoming(Project project, LocalDate from) {
        return sprints.findByProjectIdOrderByIdDesc(project.getId()).stream()
                .filter(s -> s.getStatus() == Sprint.Status.PLANNED && !s.getEndDate().isBefore(from))
                .sorted(Comparator.comparing(Sprint::getStartDate).thenComparing(Sprint::getId))
                .toList();
    }

    /**
     * 启动下一个迭代。startFrom = 新迭代应从哪天开始；scheduleFrom = 原排期的衔接日（提前关闭时晚于 startFrom）。
     * 已计划的迭代紧接 scheduleFrom（空档 < 7 天）就用它，必要时把开始日提前；否则新建一个填到它之前。
     */
    private Sprint activateNext(Project project, LocalDate startFrom, LocalDate scheduleFrom,
                                List<Sprint> created) {
        // 过了开始日还没启动的空自动迭代不再启动（否则可能只剩一两天），删掉后由后面的迭代提前开始
        removeAuto(project, sprints.findRemovableAuto(project.getId(), startFrom, startFrom, startFrom),
                "MISSED_START", null);
        Sprint planned = upcoming(project, startFrom).stream().findFirst().orElse(null);
        Sprint next;
        if (planned != null
                && ChronoUnit.DAYS.between(scheduleFrom, planned.getStartDate()) < MIN_GAP_DAYS) {
            next = planned;
            // 开始日对齐到实际开始那天：晚了就提前，早了（手动建的迭代开始日已过）就顺延
            next.setStartDate(startFrom);
        } else {
            next = autoSprint(project, startFrom, planned, created);
        }
        next.setStatus(Sprint.Status.ACTIVE);
        Sprint started = sprints.save(next);
        // 与新开始的迭代日期重叠的空自动迭代让位（它已是 ACTIVE，查询本身不会命中它）
        removeAuto(project, sprints.findRemovableAuto(project.getId(), started.getStartDate(),
                started.getEndDate(), null), "OVERLAP_ACTIVE", started.getName());
        return started;
    }

    /** 删除让位的自动迭代（调用方已保证它们未开始、没有任务和容量设置），并留一条记录。 */
    private void removeAuto(Project project, List<Sprint> removable, String reason, String because) {
        if (removable.isEmpty()) {
            return;
        }
        removable.forEach(sprints::delete);
        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("names", removable.stream().map(Sprint::getName).toList());
        detail.put("reason", reason);
        if (because != null) {
            detail.put("because", because);
        }
        audit.log(project.getId(), AuditLogger.SPRINT, "AUTO_REMOVED", null, null, detail);
    }

    private Sprint logStarted(Sprint sprint) {
        audit.log(sprint.getProjectId(), AuditLogger.SPRINT, "STARTED", sprint.getId(), sprint.getName(),
                dates(sprint));
        return sprint;
    }

    private void logClosed(Sprint closed, Sprint target, int moved, boolean automatic) {
        Map<String, Object> detail = dates(closed);
        detail.put("unfinished", moved);
        detail.put("movedTo", target == null ? null : target.getName());
        detail.put("automatic", automatic);
        audit.log(closed.getProjectId(), AuditLogger.SPRINT, "CLOSED", closed.getId(), closed.getName(), detail);
    }

    /** 自动排期新建的迭代合成一条记录（新建项目时一次会建十几个）。 */
    private void logAutoCreated(Project project, List<Sprint> created) {
        if (created.isEmpty()) {
            return;
        }
        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("names", created.stream().map(Sprint::getName).toList());
        detail.put("startDate", created.get(0).getStartDate().toString());
        detail.put("endDate", created.get(created.size() - 1).getEndDate().toString());
        audit.log(project.getId(), AuditLogger.SPRINT, "AUTO_CREATED", null, null, detail);
        created.clear();
    }

    private static Map<String, Object> dates(Sprint sprint) {
        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("startDate", sprint.getStartDate().toString());
        detail.put("endDate", sprint.getEndDate().toString());
        return detail;
    }

    /** 从 ACTIVE 之后开始补齐空档，直到覆盖今天起 6 个月。 */
    private void fillHorizon(Project project, Sprint active, LocalDate today, List<Sprint> created) {
        LocalDate horizon = today.plusMonths(HORIZON_MONTHS);
        LocalDate cursor = active.getEndDate().plusDays(1);
        for (Sprint planned : upcoming(project, cursor)) {
            while (!cursor.isAfter(horizon)
                    && ChronoUnit.DAYS.between(cursor, planned.getStartDate()) >= MIN_GAP_DAYS) {
                cursor = autoSprint(project, cursor, planned, created).getEndDate().plusDays(1);
            }
            if (!planned.getEndDate().isBefore(cursor)) {
                cursor = planned.getEndDate().plusDays(1);
            }
        }
        while (!cursor.isAfter(horizon)) {
            cursor = autoSprint(project, cursor, null, created).getEndDate().plusDays(1);
        }
    }

    /** 自动创建一个迭代：按项目默认周期，且不越过 before 的开始日。 */
    private Sprint autoSprint(Project project, LocalDate start, Sprint before, List<Sprint> created) {
        Project.SprintLength length = project.getDefaultSprintLength();
        LocalDate end = endDateOf(start, length);
        if (before != null && before.getStartDate().isAfter(start) && !end.isBefore(before.getStartDate())) {
            end = before.getStartDate().minusDays(1);
        }
        Sprint sprint = new Sprint(project.getId(), nextName(project), length, start, end);
        sprint.setAutoCreated(true);
        sprints.save(sprint);
        created.add(sprint);
        return sprint;
    }

    /** 关闭收尾：先存快照（此刻的状态），再把未完成任务移到 target（null = 待办）。 */
    private int settle(Sprint closed, Sprint target, Long actor, Activity.Source source) {
        List<Task> all = tasks.findBySprintIdOrderByRankAsc(closed.getId());
        results.save(closed.getId(), Instant.now(), all.stream()
                .map(t -> new SprintResult.TaskRow(t, t.getStatus() == Task.Status.DONE ? null : target))
                .toList());
        int moved = 0;
        for (Task task : all) {
            if (task.getStatus() != Task.Status.DONE) {
                taskService.changeSprint(task, target == null ? null : target.getId(), actor, source);
                moved++;
            }
        }
        return moved;
    }

    /** 「迭代 N」：N 取数量与已有最大序号的较大者 + 1，删除或重排后也不会重名。 */
    private String nextName(Project project) {
        List<Sprint> all = sprints.findByProjectIdOrderByIdDesc(project.getId());
        int max = all.size();
        for (Sprint s : all) {
            Matcher m = AUTO_NAME.matcher(s.getName());
            if (m.matches()) {
                max = Math.max(max, Integer.parseInt(m.group(1)));
            }
        }
        return "迭代 " + (max + 1);
    }

    private Sprint newSprint(Project project, String name, Project.SprintLength length, LocalDate start) {
        String finalName = (name == null || name.isBlank())
                ? nextName(project)
                : name;
        Sprint sprint = new Sprint(project.getId(), finalName, length, start, endDateOf(start, length));
        sprint.setCreatedBy(AuditLogger.currentActor());
        return sprints.save(sprint);
    }

    static LocalDate endDateOf(LocalDate start, Project.SprintLength length) {
        return switch (length) {
            case WEEK_1 -> start.plusDays(6);
            case WEEK_2 -> start.plusDays(13);
            case MONTH_1 -> start.plusMonths(1).minusDays(1);
        };
    }
}
