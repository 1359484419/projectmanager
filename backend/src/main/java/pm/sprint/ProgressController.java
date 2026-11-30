package pm.sprint;

import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import pm.common.ApiException;
import pm.project.Project;
import pm.project.ProjectRepository;
import pm.task.Task;
import pm.task.TaskRepository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.function.Predicate;
import java.util.stream.Collectors;

/**
 * 项目进度（路线图页）：全项目任务四态计数 + 每个迭代的完成情况。
 * 完成只认 DONE（界面「已完成」），COMPLETED（「待验收」）单独计数；RECORD 不计入。
 * 已关闭迭代读关闭快照，其余读当前任务。
 */
@RestController
public class ProgressController {

    private final ProjectRepository projects;
    private final SprintRepository sprints;
    private final SprintResultRepository results;
    private final TaskRepository tasks;

    public ProgressController(ProjectRepository projects, SprintRepository sprints,
                              SprintResultRepository results, TaskRepository tasks) {
        this.projects = projects;
        this.sprints = sprints;
        this.results = results;
        this.tasks = tasks;
    }

    public record Tally(int total, int done) {
    }

    public record SprintProgress(Long id, String name, LocalDate startDate, LocalDate endDate,
                                 Sprint.Status status, int total, int done, int carried, boolean estimated) {
    }

    /** unplanned = 没有归入任何长期计划的任务。sprints 按开始日期升序。 */
    public record ProgressView(Map<Task.Status, Integer> counts, int total, int done,
                               BigDecimal totalPoints, BigDecimal donePoints,
                               Tally unplanned, List<SprintProgress> sprints) {
    }

    @GetMapping("/api/t/{slug}/projects/{key}/progress")
    @Transactional(readOnly = true)
    public ProgressView progress(@PathVariable String slug, @PathVariable String key) {
        Project project = projects.findByKey(key).orElseThrow(ApiException::notFound);
        List<ProgressCountRow> rows = tasks.countProgress(project.getId());
        Map<Long, SprintResult.Summary> closed = results.findSummariesByProjectId(project.getId()).stream()
                .collect(Collectors.toMap(SprintResult.Summary::getSprintId, s -> s));

        Map<Task.Status, Integer> counts = new EnumMap<>(Task.Status.class);
        for (Task.Status s : Task.Status.values()) {
            counts.put(s, sum(rows, r -> r.getStatus() == s));
        }
        Tally all = tally(rows, r -> true);
        List<SprintProgress> sprintViews = sprints.findByProjectIdOrderByIdDesc(project.getId()).stream()
                .sorted(Comparator.comparing(Sprint::getStartDate).thenComparing(Sprint::getId))
                .map(s -> toView(s, closed.get(s.getId()), rows))
                .toList();
        return new ProgressView(counts, all.total(), all.done(), points(rows, r -> true),
                points(rows, r -> r.getStatus() == Task.Status.DONE),
                tally(rows, r -> !r.isInEpic()), sprintViews);
    }

    private static SprintProgress toView(Sprint s, SprintResult.Summary snap, List<ProgressCountRow> rows) {
        if (snap != null) {
            return new SprintProgress(s.getId(), s.getName(), s.getStartDate(), s.getEndDate(), s.getStatus(),
                    snap.getTotal(), snap.getDone(), snap.getCarried(), snap.isEstimated());
        }
        Tally live = tally(rows, r -> s.getId().equals(r.getSprintId()));
        return new SprintProgress(s.getId(), s.getName(), s.getStartDate(), s.getEndDate(), s.getStatus(),
                live.total(), live.done(), 0, s.getStatus() == Sprint.Status.CLOSED);
    }

    private static Tally tally(List<ProgressCountRow> rows, Predicate<ProgressCountRow> p) {
        return new Tally(sum(rows, p), sum(rows, p.and(r -> r.getStatus() == Task.Status.DONE)));
    }

    private static int sum(List<ProgressCountRow> rows, Predicate<ProgressCountRow> p) {
        return rows.stream().filter(p).mapToInt(ProgressCountRow::getCnt).sum();
    }

    private static BigDecimal points(List<ProgressCountRow> rows, Predicate<ProgressCountRow> p) {
        return rows.stream().filter(p).map(ProgressCountRow::getPoints).reduce(BigDecimal.ZERO, BigDecimal::add);
    }
}
