package pm.audit;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestContextHolder;
import pm.common.RequestSource;
import pm.tenant.TenantContext;

import java.util.Map;

/**
 * 管理操作留痕的唯一入口（harness：业务代码不直接写 audit_logs）。
 * 操作人取当前登录用户；没有登录用户（定时任务）记为系统，来源 SYSTEM。
 * detail 是给页面渲染用的结构化字段（键名稳定，界面按 action 翻译），不放敏感信息。
 */
@Component
public class AuditLogger {

    public static final String SPRINT = "SPRINT";
    public static final String EPIC = "EPIC";
    public static final String PROJECT = "PROJECT";
    public static final String MEMBER = "MEMBER";
    public static final String TENANT = "TENANT";

    private final AuditLogRepository logs;
    private final ObjectMapper json;

    public AuditLogger(AuditLogRepository logs, ObjectMapper json) {
        this.logs = logs;
        this.json = json;
    }

    /** 租户内操作：租户取 TenantContext，操作人取当前登录用户。 */
    public void log(Long projectId, String targetType, String action, Long targetId, String targetName,
                    Map<String, ?> detail) {
        Long actor = currentActor();
        logAs(TenantContext.require(), actor, projectId, targetType, action, targetId, targetName, detail);
    }

    /** 没有租户上下文的场景（如接受邀请）显式给出租户和操作人。 */
    public void logAs(long tenantId, Long actorId, Long projectId, String targetType, String action,
                      Long targetId, String targetName, Map<String, ?> detail) {
        logs.insert(new AuditLog(tenantId, projectId, actorId, source(actorId), targetType, action,
                targetId, targetName, toJson(detail)));
    }

    /** 当前登录用户 id；定时任务等无登录上下文返回 null（= 系统）。 */
    public static Long currentActor() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        return auth != null && auth.getPrincipal() instanceof Long id ? id : null;
    }

    private static String source(Long actorId) {
        if (actorId == null && RequestContextHolder.getRequestAttributes() == null) {
            return "SYSTEM";
        }
        return RequestSource.current().name();
    }

    private String toJson(Map<String, ?> detail) {
        if (detail == null || detail.isEmpty()) {
            return null;
        }
        try {
            return json.writeValueAsString(detail);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("audit detail not serializable", e);
        }
    }
}
