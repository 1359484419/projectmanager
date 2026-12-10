package pm.audit;

import java.time.Instant;

/** 表 audit_logs 的一行（只增不改）。detail 为 JSON 文本。 */
public class AuditLog {

    private Long id;
    private Long tenantId;
    private Long projectId;
    private Long actorId;
    private String source;
    private String targetType;
    private String action;
    private Long targetId;
    private String targetName;
    private String detail;
    private Instant at;

    protected AuditLog() {
    }

    AuditLog(Long tenantId, Long projectId, Long actorId, String source, String targetType,
             String action, Long targetId, String targetName, String detail) {
        this.tenantId = tenantId;
        this.projectId = projectId;
        this.actorId = actorId;
        this.source = source;
        this.targetType = targetType;
        this.action = action;
        this.targetId = targetId;
        this.targetName = targetName;
        this.detail = detail;
        this.at = Instant.now();
    }

    public Long getId() { return id; }
    public Long getTenantId() { return tenantId; }
    public Long getProjectId() { return projectId; }
    public Long getActorId() { return actorId; }
    public String getSource() { return source; }
    public String getTargetType() { return targetType; }
    public String getAction() { return action; }
    public Long getTargetId() { return targetId; }
    public String getTargetName() { return targetName; }
    public String getDetail() { return detail; }
    public Instant getAt() { return at; }
}
