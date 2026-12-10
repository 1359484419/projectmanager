package pm.audit;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import pm.common.ApiException;
import pm.project.ProjectRepository;
import pm.user.UserRepository;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/** 操作日志：管理员可看；管理员开放了“查看操作日志”时成员也可看。 */
@RestController
public class AuditController {

    static final int MAX_LIMIT = 100;

    private final AuditLogRepository logs;
    private final ProjectRepository projects;
    private final UserRepository users;
    private final ObjectMapper json;

    public AuditController(AuditLogRepository logs, ProjectRepository projects, UserRepository users,
                           ObjectMapper json) {
        this.logs = logs;
        this.projects = projects;
        this.users = users;
        this.json = json;
    }

    /** actorName 为 null 且 actorId 为 null = 系统。 */
    public record AuditView(Long id, Instant at, Long actorId, String actorName, String source,
                            Long projectId, String targetType, String action, Long targetId,
                            String targetName, JsonNode detail) {
    }

    @GetMapping("/api/t/{slug}/audit-logs")
    @pm.common.RequireRole(orMemberWith = pm.tenantadmin.MemberPermission.AUDIT_VIEW)
    @Transactional(readOnly = true)
    public List<AuditView> list(@PathVariable String slug,
                                @RequestParam(required = false) String project,
                                @RequestParam(required = false) Long before,
                                @RequestParam(defaultValue = "50") int limit) {
        Long projectId = project == null || project.isBlank() ? null
                : projects.findByKey(project).orElseThrow(ApiException::notFound).getId();
        return views(logs.page(projectId, before, Math.max(1, Math.min(limit, MAX_LIMIT))));
    }

    List<AuditView> views(List<AuditLog> rows) {
        Map<Long, String> names = users.displayNames(rows.stream().map(AuditLog::getActorId).toList());
        return rows.stream().map(r -> new AuditView(r.getId(), r.getAt(), r.getActorId(),
                names.get(r.getActorId()), r.getSource(), r.getProjectId(), r.getTargetType(),
                r.getAction(), r.getTargetId(), r.getTargetName(), parse(r.getDetail()))).toList();
    }

    private JsonNode parse(String detail) {
        if (detail == null) {
            return null;
        }
        try {
            return json.readTree(detail);
        } catch (JsonProcessingException e) {
            return null;
        }
    }
}
