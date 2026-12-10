package pm.sprint;

import pm.project.Project;
import pm.tenant.TenantEntity;

import java.time.LocalDate;

/** 纯 POJO（MyBatis 映射，SQL 见 mapper/SprintMapper.xml），表 sprints。 */
public class Sprint extends TenantEntity {

    public enum Status { PLANNED, ACTIVE, CLOSED }

    private Long id;

    private Long projectId;

    private String name;

    private Project.SprintLength length;

    private LocalDate startDate;

    private LocalDate endDate;

    private Status status = Status.PLANNED;

    /** 由自动排期创建：改项目周期时，未开始且没有任务的这类迭代会被重排。 */
    private boolean autoCreated;

    /** 手动创建人；null = 系统自动创建，或本字段上线前创建。 */
    private Long createdBy;

    protected Sprint() {
    }

    public Sprint(Long projectId, String name, Project.SprintLength length,
                  LocalDate startDate, LocalDate endDate) {
        this.projectId = projectId;
        this.name = name;
        this.length = length;
        this.startDate = startDate;
        this.endDate = endDate;
    }

    public Long getId() {
        return id;
    }

    public Long getProjectId() {
        return projectId;
    }

    public String getName() {
        return name;
    }

    public Project.SprintLength getLength() {
        return length;
    }

    public LocalDate getStartDate() {
        return startDate;
    }

    public LocalDate getEndDate() {
        return endDate;
    }

    public void setStartDate(LocalDate startDate) {
        this.startDate = startDate;
    }

    public void setEndDate(LocalDate endDate) {
        this.endDate = endDate;
    }

    public boolean isAutoCreated() {
        return autoCreated;
    }

    public void setAutoCreated(boolean autoCreated) {
        this.autoCreated = autoCreated;
    }

    public Long getCreatedBy() {
        return createdBy;
    }

    public void setCreatedBy(Long createdBy) {
        this.createdBy = createdBy;
    }

    public Status getStatus() {
        return status;
    }

    public void setStatus(Status status) {
        this.status = status;
    }
}
