package pm.audit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import pm.IntegrationTest;
import pm.TwoTenantsFixture;
import pm.common.BizTime;
import pm.sprint.SprintRotationJob;
import pm.tenant.TenantContext;

import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 操作日志：迭代 / 长期计划 / 项目 / 成员 / 租户的操作都记下操作人，全员可查，租户隔离；
 * 以及两处排期修复：手动建迭代时重叠的空自动迭代让位；过了开始日没启动的空自动迭代不再启动。
 */
@SuppressWarnings({"unchecked", "rawtypes"})
class AuditLogTest extends IntegrationTest {

    @Autowired
    TestRestTemplate rest;
    @Autowired
    JdbcTemplate jdbc;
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

    private Map call(String token, HttpMethod m, String path, Object body) {
        ResponseEntity<Map> r = fx.exchange(token, m, base + path, body);
        assertThat(r.getStatusCode().is2xxSuccessful()).as("%s %s → %s", m, path, r.getBody()).isTrue();
        return r.getBody();
    }

    private Map call(HttpMethod m, String path, Object body) {
        return call(fx.adminTokenA, m, path, body);
    }

    private List<Map> logs(String token, String slug, String query) {
        return fx.getList(token, "/api/t/" + slug + "/audit-logs" + query).getBody();
    }

    private List<Map> sprints() {
        List<Map> list = fx.getList(fx.adminTokenA, base + "/projects/PM/sprints").getBody();
        return list.stream().sorted(Comparator.comparing((Map s) -> (String) s.get("startDate"))
                .thenComparing(s -> ((Number) s.get("id")).longValue())).toList();
    }

    private String adminName() {
        List<Map> members = fx.getList(fx.adminTokenA, base + "/members").getBody();
        return (String) members.stream().filter(m -> "ADMIN".equals(m.get("role"))).findFirst()
                .orElseThrow().get("displayName");
    }

    private Map find(List<Map> logs, String type, String action) {
        return logs.stream().filter(l -> type.equals(l.get("targetType")) && action.equals(l.get("action")))
                .findFirst().orElseThrow(() -> new AssertionError("缺少 " + type + "." + action + "：" + logs));
    }

    private static LocalDate d(Map sprint, String field) {
        return LocalDate.parse((String) sprint.get(field));
    }

    /** 迭代两两不重叠：includeActive=false 时只看计划中的（手动建的迭代允许与进行中的重叠，轮转时再顺延）。 */
    private void assertNoOverlap(boolean includeActive) {
        List<Map> open = sprints().stream().filter(s -> "PLANNED".equals(s.get("status"))
                || includeActive && "ACTIVE".equals(s.get("status"))).toList();
        for (int i = 1; i < open.size(); i++) {
            assertThat(d(open.get(i), "startDate")).as("%s 与 %s 重叠", open.get(i - 1), open.get(i))
                    .isAfter(d(open.get(i - 1), "endDate"));
        }
    }

    @Test
    void manualSprint_inAutoProject_recordsCreator_andOverlappingEmptyAutoSprintGivesWay() {
        call(HttpMethod.POST, "/projects", Map.of("key", "PM", "name", "demo"));
        Map second = sprints().get(1);
        assertThat(second.get("autoCreated")).isEqualTo(true);
        assertThat(second.get("createdByName")).isNull();

        // 线上事故复现：手动建一个与“迭代 2”重叠的迭代
        Map manual = call(HttpMethod.POST, "/projects/PM/sprints",
                Map.of("name", "设计稿", "startDate", d(second, "startDate").minusDays(2).toString()));

        List<Map> after = sprints();
        assertThat(after).noneMatch(s -> s.get("id").equals(second.get("id")));
        Map manualRow = after.stream().filter(s -> s.get("id").equals(manual.get("id"))).findFirst().orElseThrow();
        assertThat(manualRow.get("autoCreated")).isEqualTo(false);
        assertThat(manualRow.get("createdByName")).isEqualTo(adminName());
        assertNoOverlap(false);

        List<Map> logs = logs(fx.adminTokenA, fx.slugA, "?project=PM");
        Map created = find(logs, "SPRINT", "CREATED");
        assertThat(created.get("targetName")).isEqualTo("设计稿");
        assertThat(created.get("actorName")).isEqualTo(adminName());
        assertThat(created.get("source")).isEqualTo("WEB");
        Map removed = find(logs, "SPRINT", "AUTO_REMOVED");
        assertThat((Map) removed.get("detail")).containsEntry("reason", "OVERLAP_MANUAL")
                .containsEntry("because", "设计稿");
        assertThat((List) ((Map) removed.get("detail")).get("names")).containsExactly(second.get("name"));
        // 新建项目时自动排的迭代合成一条
        Map auto = logs.get(logs.size() - 1);
        assertThat(auto.get("action")).isIn("AUTO_CREATED", "STARTED", "CREATED");
        assertThat(logs).anyMatch(l -> "AUTO_CREATED".equals(l.get("action"))
                && ((List) ((Map) l.get("detail")).get("names")).size() > 5);

        // 当前迭代到期后轮转到手动迭代：它的开始日早于实际开始那天，要顺延，不能和上一个重叠
        Map first = after.get(0);
        jdbc.update("UPDATE sprints SET start_date = ?, end_date = ? WHERE id = ?",
                today.minusDays(20), today.minusDays(1), ((Number) first.get("id")).longValue());
        jdbc.update("UPDATE sprints SET start_date = ?, end_date = ? WHERE id = ?",
                today.minusDays(3), today.plusDays(10), ((Number) manual.get("id")).longValue());
        job.run();
        Map active = sprints().stream().filter(s -> "ACTIVE".equals(s.get("status"))).findFirst().orElseThrow();
        assertThat(active.get("id")).isEqualTo(manual.get("id"));
        assertThat(d(active, "startDate")).isEqualTo(today);
        assertNoOverlap(true);
    }

    @Test
    void rotation_skipsEmptyAutoSprintPastItsStart_andIsRecordedAsSystem() {
        call(HttpMethod.POST, "/projects", Map.of("key", "PM", "name", "demo"));
        List<Map> list = sprints();
        Map first = list.get(0);
        Map second = list.get(1);
        Map third = list.get(2);
        // 造出线上那种局面：当前迭代昨天就该结束，下一个自动迭代 5 天前就该开始、明天结束
        jdbc.update("UPDATE sprints SET start_date = ?, end_date = ? WHERE id = ?",
                today.minusDays(20), today.minusDays(1), ((Number) first.get("id")).longValue());
        jdbc.update("UPDATE sprints SET start_date = ?, end_date = ? WHERE id = ?",
                today.minusDays(5), today.plusDays(1), ((Number) second.get("id")).longValue());
        jdbc.update("UPDATE sprints SET start_date = ? WHERE id = ?",
                today.plusDays(2), ((Number) third.get("id")).longValue());

        job.run();

        List<Map> after = sprints();
        assertThat(after).noneMatch(s -> s.get("id").equals(second.get("id")));
        Map active = after.stream().filter(s -> "ACTIVE".equals(s.get("status"))).findFirst().orElseThrow();
        assertThat(active.get("id")).isEqualTo(third.get("id"));
        assertThat(d(active, "startDate")).isEqualTo(today);
        assertNoOverlap(true);

        List<Map> logs = logs(fx.adminTokenA, fx.slugA, "?project=PM");
        Map closed = find(logs, "SPRINT", "CLOSED");
        assertThat(closed.get("actorId")).isNull();
        assertThat(closed.get("source")).isEqualTo("SYSTEM");
        assertThat((Map) closed.get("detail")).containsEntry("automatic", true)
                .containsEntry("movedTo", third.get("name"));
        assertThat((Map) find(logs, "SPRINT", "AUTO_REMOVED").get("detail"))
                .containsEntry("reason", "MISSED_START");
        assertThat(find(logs, "SPRINT", "STARTED").get("targetName")).isEqualTo(third.get("name"));
    }

    @Test
    void managementActions_areLogged_visibleToMembers_andTenantIsolated() {
        String memberToken = fx.addMemberToA();
        call(HttpMethod.POST, "/projects", Map.of("key", "PM", "name", "demo", "autoRotate", false));
        call(HttpMethod.PATCH, "/projects/PM", Map.of("name", "改名后"));
        Map sprint = call(HttpMethod.POST, "/projects/PM/sprints", Map.of("name", "冲刺"));
        call(HttpMethod.POST, "/sprints/" + sprint.get("id") + "/start", null);
        call(HttpMethod.POST, "/sprints/" + sprint.get("id") + "/close", Map.of("unfinished", "BACKLOG"));
        Map epic = call(memberToken, HttpMethod.POST, "/projects/PM/epics", Map.of("name", "大目标"));
        call(memberToken, HttpMethod.PATCH, "/projects/PM/epics/" + epic.get("id"),
                Map.of("status", "DONE", "description", "长文本不入日志"));
        call(HttpMethod.DELETE, "/projects/PM/epics/" + epic.get("id"), null);
        call(HttpMethod.PATCH, "", Map.of("name", "新租户名"));

        List<Map> all = logs(memberToken, fx.slugA, "");
        String admin = adminName();
        assertThat(find(all, "PROJECT", "CREATED").get("actorName")).isEqualTo(admin);
        assertThat((Map) ((Map) find(all, "PROJECT", "UPDATED").get("detail")).get("changes"))
                .containsOnlyKeys("name");
        assertThat(find(all, "SPRINT", "STARTED").get("actorName")).isEqualTo(admin);
        assertThat((Map) find(all, "SPRINT", "CLOSED").get("detail")).containsEntry("automatic", false);
        Map epicUpdated = find(all, "EPIC", "UPDATED");
        assertThat(epicUpdated.get("actorName")).isNotEqualTo(admin).isNotNull();
        Map changes = (Map) ((Map) epicUpdated.get("detail")).get("changes");
        assertThat(changes).containsOnlyKeys("status", "description");
        assertThat((Map) changes.get("description")).isEmpty();
        assertThat(find(all, "EPIC", "DELETED").get("targetName")).isEqualTo("大目标");
        assertThat(find(all, "TENANT", "UPDATED").get("targetName")).isEqualTo("新租户名");
        Map joined = find(all, "MEMBER", "JOINED");
        assertThat((Map) joined.get("detail")).containsEntry("role", "MEMBER").containsEntry("invitedBy", admin);
        assertThat(find(all, "MEMBER", "INVITED").get("actorName")).isEqualTo(admin);

        // 移除成员也留痕；最新的在前，分页用 before
        Long memberId = ((Number) joined.get("targetId")).longValue();
        call(HttpMethod.DELETE, "/members/" + memberId, null);
        List<Map> latest = logs(fx.adminTokenA, fx.slugA, "?limit=1");
        assertThat(latest).hasSize(1);
        assertThat(latest.get(0)).containsEntry("targetType", "MEMBER").containsEntry("action", "REMOVED");
        List<Map> older = logs(fx.adminTokenA, fx.slugA, "?limit=100&before=" + latest.get(0).get("id"));
        assertThat(older).hasSize(all.size());

        // 租户 B 看不到 A 的任何记录；查不存在的项目 404
        assertThat(logs(fx.adminTokenB, fx.slugB, "")).noneMatch(l -> "改名后".equals(l.get("targetName"))
                || "大目标".equals(l.get("targetName")));
        assertThat(fx.exchange(fx.adminTokenB, HttpMethod.GET, "/api/t/" + fx.slugB + "/audit-logs?project=PM", null)
                .getStatusCode().value()).isEqualTo(404);
    }
}
