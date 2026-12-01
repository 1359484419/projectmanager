package pm.task;

/** 子任务进度聚合行（MyBatis 结果映射：task_id → taskId）；nextTitle 为按 rank 排第一个未完成的子任务。 */
public class SubtaskCount {

    private Long taskId;
    private long total;
    private long done;
    private String nextTitle;

    public Long getTaskId() {
        return taskId;
    }

    public void setTaskId(Long taskId) {
        this.taskId = taskId;
    }

    public long getTotal() {
        return total;
    }

    public void setTotal(long total) {
        this.total = total;
    }

    public long getDone() {
        return done;
    }

    public void setDone(long done) {
        this.done = done;
    }

    public String getNextTitle() {
        return nextTitle;
    }

    public void setNextTitle(String nextTitle) {
        this.nextTitle = nextTitle;
    }
}
