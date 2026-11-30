package pm.sprint;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import pm.project.Project;
import pm.project.ProjectRepository;
import pm.tenant.TenantContext;
import pm.tenantadmin.Membership;

import java.time.LocalDate;

/**
 * 迭代自动排期 harness（每日 00:05 + 应用启动后补跑一次）：遍历 auto_rotate=true 的项目，
 * 逐个调 SprintService.ensureSchedule（轮转过期迭代、补开当前迭代、排满未来 6 个月）。
 *
 * 幂等：排期完整时不写库。停机补跑：逐周期轮转到当前，每轮都留下关闭快照。
 * 失败隔离：每个项目一个事务 + try/catch，单项目异常不影响其余项目。
 * 调度线程无 HTTP 上下文：逐项目手动设 TenantContext，处理完清理。
 */
@Component
public class SprintRotationJob {

    private static final Logger log = LoggerFactory.getLogger(SprintRotationJob.class);

    private final ProjectRepository projects;
    private final SprintService sprintService;

    public SprintRotationJob(ProjectRepository projects, SprintService sprintService) {
        this.projects = projects;
        this.sprintService = sprintService;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void onStartup() {
        run();
    }

    @Scheduled(cron = "0 5 0 * * *", zone = "Asia/Shanghai")
    public void run() {
        LocalDate today = pm.common.BizTime.today();
        for (Project project : projects.findByAutoRotateTrue()) {
            try {
                TenantContext.set(project.getTenantId(), Membership.Role.ADMIN);
                int rounds = sprintService.ensureSchedule(project, today);
                if (rounds > 0) {
                    log.info("项目 {} 自动轮转 {} 个周期", project.getKey(), rounds);
                }
            } catch (Exception e) {
                log.error("项目 {} 自动排期失败，跳过", project.getKey(), e);
            } finally {
                TenantContext.clear();
            }
        }
    }
}
