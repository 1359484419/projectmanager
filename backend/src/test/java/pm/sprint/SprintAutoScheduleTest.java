package pm.sprint;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import pm.IntegrationTest;
import pm.TwoTenantsFixture;
import pm.common.BizTime;
import pm.tenant.TenantContext;

import java.time.LocalDate;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 自动排期：新项目即开迭代 1 并排满未来 6 个月；到期/手动关闭后自动接续且未完成任务全部带走；
 * 关闭结果快照不受后续改动影响；改周期只重排自动创建的空迭代；autoRotate=false 完全不介入。
 */
@SuppressWarnings({"unchecked", "rawtypes"})
class SprintAutoScheduleTest extends IntegrationTest {

    @Autowired
    TestRestTemplate rest;
    @Autowired
    SprintRotationJob job;

    TwoTenantsFixture fx;
    String base;
    LocalDate today;

    @BeforeEach
    void setUp() {
        fx = new TwoTenantsFixture(rest);
        base = "/api/t/" + fx.slugA;
        today = BizTime.today();
    }

    @AfterEach
    void clear() {
        TenantContext.clear();
    }

    private Map call(HttpMethod m, String path, Object body) {
        ResponseEntity<Map> r = fx.exchange(fx.adminTokenA, m, base + path, body);
        assertThat(r.getStatusCode().is2xxSuccessful()).as("%s %s → %s", m, path, r.getBody()).isTrue();
        return r.getBody();
    }

    private void createProject(boolean auto) {
        call(HttpMethod.POST, "/projects", Map.of("key", "PM", "name", "demo", "autoRotate", auto));
    }

    /** 按开始日期升序的迭代列表。 */
    private List<Map> sprints() {
        List<Map> list = fx.getList(fx.adminTokenA, base + "/projects/PM/sprints").getBody();
        return list.stream().sorted(Comparator.comparing((Map s) -> (String) s.get("startDate"))
                .thenComparing(s -> ((Number) s.get("id")).longValue())).toList();
    }

    private Map active() {
        List<Map> a = sprints().stream().filter(s -> "ACTIVE".equals(s.get("status"))).toList();
        assertThat(a).hasSize(1);
        return a.get(0);
    }

    private Object task(String title, Object sprintId, String status) {
        Object id = call(HttpMethod.POST, "/projects/PM/tasks",
                Map.of("type", "TASK", "title", title, "points", 2)).get("id");
        Map<String, Object> patch = new HashMap<>();
        if (sprintId != null) patch.put("sprintId", sprintId);
        if (status != null) patch.put("status", status);
        if (!patch.isEmpty()) call(HttpMethod.PATCH, "/tasks/" + id, patch);
        return id;
    }

    private Object sprintOf(Object taskId) {
        return call(HttpMethod.PATCH, "/tasks/" + taskId, Map.of()).get("sprintId");
    }

    private static LocalDate d(Map s, String f) {
        return LocalDate.parse((String) s.get(f));
    }

    @Test
    void newProject_startsFirstSprint_andCoversSixMonthsContiguously() {
        call(HttpMethod.POST, "/projects", Map.of("key", "PM", "name", "demo")); // 缺省即自动

        List<Map> all = sprints();
        assertThat(all.get(0).get("name")).isEqualTo("迭代 1");
        assertThat(all.get(0).get("status")).isEqualTo("ACTIVE");
        assertThat(d(all.get(0), "startDate")).isEqualTo(today);
        assertThat(all.subList(1, all.size())).allMatch(s -> "PLANNED".equals(s.get("status")));
        for (int i = 1; i < all.size(); i++) {
            assertThat(d(all.get(i), "startDate")).isEqualTo(d(all.get(i - 1), "endDate").plusDays(1));
        }
        assertThat(d(all.get(all.size() - 1), "endDate")).isAfterOrEqualTo(today.plusMonths(6));
        assertThat(d(all.get(all.size() - 1), "startDate")).isBeforeOrEqualTo(today.plusMonths(6));

        job.run();
        assertThat(sprints()).hasSameSizeAs(all); // 幂等
    }

    @Test
    void autoRotateOff_neverCreatesSprints_untilTurnedOn() {
        createProject(false);
        job.run();
        assertThat(sprints()).isEmpty();

        call(HttpMethod.PATCH, "/projects/PM", Map.of("autoRotate", true));
        assertThat(active().get("name")).isEqualTo("迭代 1");
    }

    @Test
    void manualClose_movesAllUnfinishedToNext_startsItToday_andKeepsResult() {
        createProject(true);
        Map first = active();
        Map second = sprints().get(1);
        Object todo = task("待办的", first.get("id"), null);
        Object doing = task("进行中的", first.get("id"), "IN_PROGRESS");
        Object review = task("待验收的", first.get("id"), "COMPLETED");
        Object done = task("完成的", first.get("id"), "DONE");

        call(HttpMethod.POST, "/sprints/" + first.get("id") + "/close", null); // 缺省 = 移到下一个迭代

        Map now = active();
        assertThat(now.get("id")).isEqualTo(second.get("id"));       // 启动已排好的，不另建
        assertThat(d(now, "startDate")).isEqualTo(today);            // 提前到今天
        assertThat(now.get("endDate")).isEqualTo(second.get("endDate"));
        for (Object id : List.of(todo, doing, review)) {
            assertThat(sprintOf(id)).isEqualTo(now.get("id"));
        }
        assertThat(sprintOf(done)).isEqualTo(first.get("id"));

        // 关闭后再改/删任务，历史结果不变
        call(HttpMethod.PATCH, "/tasks/" + todo, Map.of("status", "DONE", "title", "改名了"));
        fx.exchange(fx.adminTokenA, HttpMethod.DELETE, base + "/tasks/" + doing, null);

        Map result = call(HttpMethod.GET, "/sprints/" + first.get("id") + "/result", null);
        assertThat(result.get("total")).isEqualTo(4);
        assertThat(result.get("done")).isEqualTo(1);
        assertThat(result.get("carried")).isEqualTo(3);
        assertThat(result.get("estimated")).isEqualTo(false);
        List<Map> rows = (List<Map>) result.get("tasks");
        assertThat(rows).extracting(r -> r.get("title"))
                .containsExactlyInAnyOrder("待办的", "进行中的", "待验收的", "完成的");
        assertThat(rows.stream().filter(r -> "待办的".equals(r.get("title"))).findFirst().orElseThrow())
                .containsEntry("status", "TODO").containsEntry("movedToName", now.get("name"));
    }

    @Test
    void manualClose_explicitBacklogIsHonoured_butNextStillStarts() {
        createProject(true);
        Map first = active();
        Object t = task("退回", first.get("id"), null);
        call(HttpMethod.POST, "/sprints/" + first.get("id") + "/close", Map.of("unfinished", "BACKLOG"));
        assertThat(sprintOf(t)).isNull();
        assertThat(active().get("id")).isNotEqualTo(first.get("id"));
    }

    @Test
    void expiredActive_rotatesIntoExistingPlanned_withoutDuplicate() {
        createProject(false);
        Map old = call(HttpMethod.POST, "/projects/PM/sprints",
                Map.of("length", "WEEK_1", "startDate", today.minusDays(7).toString()));
        call(HttpMethod.POST, "/sprints/" + old.get("id") + "/start", null);
        Map planned = call(HttpMethod.POST, "/projects/PM/sprints",
                Map.of("name", "手工排的", "length", "WEEK_2", "startDate", today.toString()));
        Object todo = task("带走", old.get("id"), "IN_PROGRESS");
        Map stale = call(HttpMethod.POST, "/projects/PM/sprints",
                Map.of("name", "早已过期", "length", "WEEK_1", "startDate", today.minusDays(60).toString()));

        call(HttpMethod.PATCH, "/projects/PM", Map.of("autoRotate", true));

        assertThat(active().get("id")).isEqualTo(planned.get("id"));
        assertThat(sprintOf(todo)).isEqualTo(planned.get("id"));
        Map staleNow = sprints().stream().filter(s -> s.get("id").equals(stale.get("id"))).findFirst().orElseThrow();
        assertThat(staleNow.get("status")).isEqualTo("PLANNED"); // 早已过期的计划迭代不启动
        Map result = call(HttpMethod.GET, "/sprints/" + old.get("id") + "/result", null);
        assertThat(result).containsEntry("total", 1).containsEntry("done", 0).containsEntry("carried", 1);
    }

    @Test
    void changingLength_reschedulesOnlyEmptyAutoSprints() {
        createProject(true);
        List<Map> before = sprints();
        Map third = before.get(2);
        Object t = task("占位", third.get("id"), null);
        Map manual = call(HttpMethod.POST, "/projects/PM/sprints", Map.of("name", "手工的", "length", "WEEK_2",
                "startDate", d(before.get(before.size() - 1), "endDate").plusDays(1).toString()));

        call(HttpMethod.PATCH, "/projects/PM", Map.of("defaultSprintLength", "MONTH_1"));

        List<Map> after = sprints();
        assertThat(after).extracting(s -> s.get("id"))
                .contains(before.get(0).get("id"), third.get("id"), manual.get("id"))
                .doesNotContain(before.get(4).get("id"));
        assertThat(sprintOf(t)).isEqualTo(third.get("id"));
        assertThat(after).anyMatch(s -> "MONTH_1".equals(s.get("length")));
        assertThat(after).extracting(s -> s.get("name")).doesNotHaveDuplicates();
        // 自动排期不得互相重叠
        for (int i = 1; i < after.size(); i++) {
            assertThat(d(after.get(i), "startDate")).isAfter(d(after.get(i - 1), "endDate"));
        }
    }

    @Test
    void progress_countsWholeProject_andSprintHistory_andIsTenantIsolated() {
        createProject(true);
        Map first = active();
        task("无计划待办", null, null);
        task("待验收", first.get("id"), "COMPLETED");
        task("完成", first.get("id"), "DONE");
        call(HttpMethod.POST, "/projects/PM/tasks", Map.of("type", "RECORD", "title", "私有记录"));
        call(HttpMethod.POST, "/sprints/" + first.get("id") + "/close", null);

        Map p = call(HttpMethod.GET, "/projects/PM/progress", null);
        Map counts = (Map) p.get("counts");
        assertThat(counts).containsEntry("TODO", 1).containsEntry("IN_PROGRESS", 0)
                .containsEntry("COMPLETED", 1).containsEntry("DONE", 1); // RECORD 不计入，待验收不算完成
        assertThat(p).containsEntry("total", 3).containsEntry("done", 1);
        assertThat(((Number) p.get("totalPoints")).doubleValue()).isEqualTo(6.0);
        assertThat((Map) p.get("unplanned")).containsEntry("total", 3).containsEntry("done", 1);
        List<Map> sp = (List<Map>) p.get("sprints");
        assertThat(sp.get(0)).containsEntry("status", "CLOSED").containsEntry("total", 2)
                .containsEntry("done", 1).containsEntry("carried", 1);
        assertThat(sp.get(1)).containsEntry("status", "ACTIVE").containsEntry("total", 1).containsEntry("done", 0);

        String other = "/api/t/" + fx.slugB;
        assertThat(fx.exchange(fx.adminTokenB, HttpMethod.GET, other + "/projects/PM/progress", null)
                .getStatusCode().value()).isEqualTo(404);
        assertThat(fx.exchange(fx.adminTokenB, HttpMethod.GET, other + "/sprints/" + first.get("id") + "/result", null)
                .getStatusCode().value()).isEqualTo(404);
    }

    @Test
    void projectWithResults_canBeDeleted() {
        createProject(true);
        Map first = active();
        task("x", first.get("id"), null);
        call(HttpMethod.POST, "/sprints/" + first.get("id") + "/close", null);
        assertThat(fx.exchange(fx.adminTokenA, HttpMethod.DELETE, base + "/projects/PM", null)
                .getStatusCode().value()).isEqualTo(204);
    }
}
