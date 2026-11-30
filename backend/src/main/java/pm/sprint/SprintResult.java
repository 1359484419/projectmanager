package pm.sprint;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/** 迭代结果视图与快照行（表 sprint_results / sprint_result_tasks）。 */
public final class SprintResult {

    private SprintResult() {
    }

    /** 快照主行 + 汇总（列表与进度接口共用）。 */
    public static class Summary {
        private Long sprintId;
        private Instant closedAt;
        private boolean estimated;
        private int total;
        private int done;
        private int carried;

        public Long getSprintId() {
            return sprintId;
        }

        public Instant getClosedAt() {
            return closedAt;
        }

        public boolean isEstimated() {
            return estimated;
        }

        public int getTotal() {
            return total;
        }

        public int getDone() {
            return done;
        }

        public int getCarried() {
            return carried;
        }
    }

    /** 关闭那一刻的单个任务。movedTo* 为空 = 留在本迭代（已完成）或退回待办。 */
    public static class TaskRow {
        private Long taskId;
        private int seq;
        private String type;
        private String title;
        private BigDecimal points;
        private String status;
        private Long movedToSprintId;
        private String movedToName;

        protected TaskRow() {
        }

        public TaskRow(pm.task.Task t, Sprint movedTo) {
            this.taskId = t.getId();
            this.seq = t.getSeq();
            this.type = t.getType().name();
            this.title = t.getTitle();
            this.points = t.getPoints();
            this.status = t.getStatus().name();
            this.movedToSprintId = movedTo == null ? null : movedTo.getId();
            this.movedToName = movedTo == null ? null : movedTo.getName();
        }

        public Long getTaskId() {
            return taskId;
        }

        public int getSeq() {
            return seq;
        }

        public String getType() {
            return type;
        }

        public String getTitle() {
            return title;
        }

        public BigDecimal getPoints() {
            return points;
        }

        public String getStatus() {
            return status;
        }

        public Long getMovedToSprintId() {
            return movedToSprintId;
        }

        public String getMovedToName() {
            return movedToName;
        }
    }

    /** estimated=true：由操作记录补出来的历史，或缺少快照只能取当前数据。 */
    public record View(Long sprintId, Instant closedAt, boolean estimated,
                       int total, int done, int carried, List<TaskRow> tasks) {
    }
}
