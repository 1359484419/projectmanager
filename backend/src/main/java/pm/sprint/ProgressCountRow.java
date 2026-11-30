package pm.sprint;

import pm.task.Task;

import java.math.BigDecimal;

/** 项目进度聚合行：按 迭代 × 有无长期计划 × 状态 分组（不含 RECORD）。 */
public class ProgressCountRow {

    private Long sprintId;
    private boolean inEpic;
    private Task.Status status;
    private int cnt;
    private BigDecimal points;

    public Long getSprintId() {
        return sprintId;
    }

    public boolean isInEpic() {
        return inEpic;
    }

    public Task.Status getStatus() {
        return status;
    }

    public int getCnt() {
        return cnt;
    }

    public BigDecimal getPoints() {
        return points;
    }
}
