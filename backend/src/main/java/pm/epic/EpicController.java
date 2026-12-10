package pm.epic;

import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import pm.audit.AuditLogger;
import pm.audit.Changes;
import pm.common.ApiException;
import pm.common.RequireRole;
import pm.project.Project;
import pm.project.ProjectRepository;
import pm.task.TaskRepository;

import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

@RestController
public class EpicController {

    static final Pattern QUARTER_PATTERN = Pattern.compile("^\\d{4}-Q[1-4]$");

    private final EpicRepository epics;
    private final ProjectRepository projects;
    private final TaskRepository tasks;
    private final AuditLogger audit;

    public EpicController(EpicRepository epics, ProjectRepository projects, TaskRepository tasks,
                          AuditLogger audit) {
        this.audit = audit;
        this.epics = epics;
        this.projects = projects;
        this.tasks = tasks;
    }

    public record EpicView(Long id, Long projectId, String name, String description,
                           String quarter, String color, Epic.Status status) {
        static EpicView from(Epic e) {
            return new EpicView(e.getId(), e.getProjectId(), e.getName(), e.getDescription(),
                    e.getQuarter(), e.getColor(), e.getStatus());
        }
    }

    public record CreateEpicRequest(String name, String description, String quarter, String color) {
    }

    public record UpdateEpicRequest(String name, String description, String quarter, String color,
                                    Epic.Status status) {
    }

    /** 新建长期计划：管理员，或开放了“新建、修改长期计划”时的成员。 */
    @PostMapping("/api/t/{slug}/projects/{key}/epics")
    @RequireRole(orMemberWith = pm.tenantadmin.MemberPermission.EPIC_EDIT)
    @Transactional
    public EpicView create(@PathVariable String slug, @PathVariable String key,
                           @RequestBody CreateEpicRequest req) {
        if (req.name() == null || req.name().isBlank()) {
            throw ApiException.badRequest("VALIDATION", "name is required");
        }
        pm.common.FieldLimits.check(req.name(), pm.common.FieldLimits.EPIC_NAME, "Epic 名称");
        pm.common.FieldLimits.check(req.description(),
                pm.common.FieldLimits.EPIC_DESCRIPTION, "Epic 描述");
        validateQuarter(req.quarter());
        Project project = projects.findByKey(key).orElseThrow(ApiException::notFound);
        Epic epic = new Epic(project.getId(), req.name(), req.description(), req.quarter(), req.color());
        epics.save(epic);
        audit.log(project.getId(), AuditLogger.EPIC, "CREATED", epic.getId(), epic.getName(), null);
        return EpicView.from(epic);
    }

    @GetMapping("/api/t/{slug}/projects/{key}/epics")
    public List<EpicView> list(@PathVariable String slug, @PathVariable String key) {
        Project project = projects.findByKey(key).orElseThrow(ApiException::notFound);
        return epics.findByProjectIdOrderByIdAsc(project.getId()).stream()
                .map(EpicView::from).toList();
    }

    /** 修改长期计划：同上。 */
    @PatchMapping("/api/t/{slug}/projects/{key}/epics/{id}")
    @RequireRole(orMemberWith = pm.tenantadmin.MemberPermission.EPIC_EDIT)
    @Transactional
    public EpicView update(@PathVariable String slug, @PathVariable String key,
                           @PathVariable Long id, @RequestBody UpdateEpicRequest req) {
        Project project = projects.findByKey(key).orElseThrow(ApiException::notFound);
        Epic epic = epics.findByIdAndProjectId(id, project.getId()).orElseThrow(ApiException::notFound);
        String oldName = epic.getName();
        String oldDescription = epic.getDescription();
        String oldQuarter = epic.getQuarter();
        String oldColor = epic.getColor();
        Epic.Status oldStatus = epic.getStatus();
        if (req.name() != null) {
            if (req.name().isBlank()) {
                throw ApiException.badRequest("VALIDATION", "name must not be blank");
            }
            pm.common.FieldLimits.check(req.name(), pm.common.FieldLimits.EPIC_NAME, "Epic 名称");
            epic.setName(req.name());
        }
        if (req.description() != null) {
            pm.common.FieldLimits.check(req.description(),
                    pm.common.FieldLimits.EPIC_DESCRIPTION, "Epic 描述");
            epic.setDescription(req.description());
        }
        if (req.quarter() != null) {
            validateQuarter(req.quarter());
            epic.setQuarter(req.quarter());
        }
        if (req.color() != null) {
            epic.setColor(req.color());
        }
        if (req.status() != null) {
            epic.setStatus(req.status());
        }
        epics.save(epic);
        Changes changes = new Changes()
                .add("name", oldName, epic.getName())
                .addTouched("description", oldDescription, epic.getDescription())
                .add("quarter", oldQuarter, epic.getQuarter())
                .add("color", oldColor, epic.getColor())
                .add("status", oldStatus, epic.getStatus());
        if (!changes.isEmpty()) {
            audit.log(project.getId(), AuditLogger.EPIC, "UPDATED", epic.getId(), epic.getName(),
                    changes.toDetail());
        }
        return EpicView.from(epic);
    }

    /** 删除 Epic（仅 ADMIN）：其下任务不删除，仅解除关联（epic_id 置空）。 */
    @DeleteMapping("/api/t/{slug}/projects/{key}/epics/{id}")
    @RequireRole
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void delete(@PathVariable String slug, @PathVariable String key, @PathVariable Long id) {
        Project project = projects.findByKey(key).orElseThrow(ApiException::notFound);
        Epic epic = epics.findByIdAndProjectId(id, project.getId()).orElseThrow(ApiException::notFound);
        tasks.clearEpic(epic.getId());
        epics.delete(epic);
        audit.log(project.getId(), AuditLogger.EPIC, "DELETED", epic.getId(), epic.getName(), null);
    }

    static void validateQuarter(String quarter) {
        if (quarter != null && !QUARTER_PATTERN.matcher(quarter).matches()) {
            throw ApiException.badRequest("INVALID_QUARTER", "quarter must match yyyy-Q[1-4], e.g. 2026-Q3");
        }
    }
}
