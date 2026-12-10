package pm.tenantadmin;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import pm.IntegrationTest;
import pm.TwoTenantsFixture;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 权限面板：管理员改成员角色、为“成员”开放操作；默认值等于收紧后的行为；改动都留痕。 */
@SuppressWarnings({"unchecked", "rawtypes"})
class MemberPermissionsTest extends IntegrationTest {

    @Autowired
    TestRestTemplate rest;

    TwoTenantsFixture fx;
    String base;
    String member;
    Long memberId;
    Object sprintId;
    Object epicId;

    @BeforeEach
    void setUp() {
        fx = new TwoTenantsFixture(rest);
        base = "/api/t/" + fx.slugA;
        member = fx.addMemberToA();
        memberId = ((List<Map>) fx.getList(fx.adminTokenA, base + "/members").getBody()).stream()
                .filter(m -> "MEMBER".equals(m.get("role"))).map(m -> ((Number) m.get("userId")).longValue())
                .findFirst().orElseThrow();
        fx.exchange(fx.adminTokenA, HttpMethod.POST, base + "/projects", Map.of("key", "PM", "name", "demo"));
        sprintId = ((List<Map>) fx.getList(fx.adminTokenA, base + "/projects/PM/sprints").getBody()).stream()
                .filter(s -> "ACTIVE".equals(s.get("status"))).findFirst().orElseThrow().get("id");
        epicId = fx.exchange(fx.adminTokenA, HttpMethod.POST, base + "/projects/PM/epics", Map.of("name", "E"))
                .getBody().get("id");
    }

    private int status(String token, HttpMethod m, String path, Object body) {
        return fx.exchange(token, m, base + path, body).getStatusCode().value();
    }

    private List<String> myPermissions(String token) {
        Map t = ((List<Map>) fx.getList(token, "/api/me/tenants").getBody()).stream()
                .filter(x -> fx.slugA.equals(x.get("slug"))).findFirst().orElseThrow();
        return (List<String>) t.get("permissions");
    }

    @Test
    void defaults_matchTightenedRules_andOnlyAdminCanConfigure() {
        assertThat(myPermissions(member)).containsExactly("CAPACITY_SELF");
        assertThat(myPermissions(fx.adminTokenA)).containsExactlyInAnyOrder(
                "SPRINT_CREATE", "EPIC_EDIT", "AUDIT_VIEW", "CAPACITY_SELF");
        assertThat(status(member, HttpMethod.POST, "/projects/PM/sprints", Map.of())).isEqualTo(403);
        assertThat(status(member, HttpMethod.POST, "/projects/PM/epics", Map.of("name", "x"))).isEqualTo(403);
        assertThat(status(member, HttpMethod.GET, "/audit-logs", null)).isEqualTo(403);
        assertThat(status(member, HttpMethod.PUT, "/sprints/" + sprintId + "/capacity/" + memberId,
                Map.of("capacity", 5))).isEqualTo(200);

        assertThat(status(member, HttpMethod.GET, "/member-permissions", null)).isEqualTo(403);
        assertThat(status(member, HttpMethod.PUT, "/member-permissions",
                Map.of("permissions", List.of("SPRINT_CREATE")))).isEqualTo(403);
        assertThat(status(member, HttpMethod.PATCH, "/members/" + memberId, Map.of("role", "ADMIN"))).isEqualTo(403);
        assertThat((List) fx.exchange(fx.adminTokenA, HttpMethod.GET, base + "/member-permissions", null)
                .getBody().get("permissions")).containsExactly("CAPACITY_SELF");
    }

    @Test
    void grantingAndRevoking_changesWhatMembersCanDo_andIsLogged() {
        ResponseEntity<Map> put = fx.exchange(fx.adminTokenA, HttpMethod.PUT, base + "/member-permissions",
                Map.of("permissions", List.of("SPRINT_CREATE", "EPIC_EDIT", "AUDIT_VIEW")));
        assertThat(put.getStatusCode().value()).isEqualTo(200);
        assertThat(myPermissions(member)).containsExactlyInAnyOrder("SPRINT_CREATE", "EPIC_EDIT", "AUDIT_VIEW");

        assertThat(status(member, HttpMethod.POST, "/projects/PM/sprints", Map.of("name", "成员建的"))).isEqualTo(200);
        assertThat(status(member, HttpMethod.PATCH, "/projects/PM/epics/" + epicId, Map.of("name", "改"))).isEqualTo(200);
        assertThat(status(member, HttpMethod.DELETE, "/projects/PM/epics/" + epicId, null)).isEqualTo(403);
        assertThat(status(member, HttpMethod.PUT, "/sprints/" + sprintId + "/capacity/" + memberId,
                Map.of("capacity", 5))).isEqualTo(403);
        assertThat(status(member, HttpMethod.POST, "/sprints/" + sprintId + "/close", null)).isEqualTo(403);

        List<Map> logs = fx.getList(member, base + "/audit-logs").getBody();
        Map changed = logs.stream().filter(l -> "PERMISSIONS_UPDATED".equals(l.get("action"))).findFirst().orElseThrow();
        assertThat((List) ((Map) changed.get("detail")).get("granted"))
                .containsExactly("AUDIT_VIEW", "EPIC_EDIT", "SPRINT_CREATE");
        assertThat((List) ((Map) changed.get("detail")).get("revoked")).containsExactly("CAPACITY_SELF");
        assertThat(logs).anyMatch(l -> "CREATED".equals(l.get("action")) && "成员建的".equals(l.get("targetName")));

        // 收回后立刻生效；重复提交相同设置不重复记日志
        fx.exchange(fx.adminTokenA, HttpMethod.PUT, base + "/member-permissions", Map.of("permissions", List.of()));
        fx.exchange(fx.adminTokenA, HttpMethod.PUT, base + "/member-permissions", Map.of("permissions", List.of()));
        assertThat(status(member, HttpMethod.POST, "/projects/PM/sprints", Map.of())).isEqualTo(403);
        assertThat(status(member, HttpMethod.GET, "/audit-logs", null)).isEqualTo(403);
        assertThat(myPermissions(member)).isEmpty();
        long changes = ((List<Map>) fx.getList(fx.adminTokenA, base + "/audit-logs").getBody()).stream()
                .filter(l -> "PERMISSIONS_UPDATED".equals(l.get("action"))).count();
        assertThat(changes).isEqualTo(2);
        // 其他租户不受影响
        assertThat((List) fx.exchange(fx.adminTokenB, HttpMethod.GET, "/api/t/" + fx.slugB + "/member-permissions", null)
                .getBody().get("permissions")).containsExactly("CAPACITY_SELF");
    }

    @Test
    void changeRole_promotesAndDemotes_butNotSelf_andIsLogged() {
        assertThat(status(fx.adminTokenA, HttpMethod.PATCH, "/members/" + memberId, Map.of("role", "ADMIN")))
                .isEqualTo(200);
        assertThat(status(member, HttpMethod.POST, "/sprints/" + sprintId + "/close", Map.of("unfinished", "BACKLOG")))
                .isEqualTo(200);

        ResponseEntity<Map> self = fx.exchange(member, HttpMethod.PATCH, base + "/members/" + memberId,
                Map.of("role", "MEMBER"));
        assertThat(self.getStatusCode().value()).isEqualTo(409);
        assertThat(self.getBody().get("code")).isEqualTo("CANNOT_CHANGE_SELF");
        assertThat(status(fx.adminTokenA, HttpMethod.PATCH, "/members/" + memberId, Map.of())).isEqualTo(400);
        assertThat(status(fx.adminTokenA, HttpMethod.PATCH, "/members/999999", Map.of("role", "ADMIN"))).isEqualTo(404);

        assertThat(status(fx.adminTokenA, HttpMethod.PATCH, "/members/" + memberId, Map.of("role", "MEMBER")))
                .isEqualTo(200);
        assertThat(status(member, HttpMethod.POST, "/projects/PM/sprints", Map.of())).isEqualTo(403);
        List<Map> roleLogs = ((List<Map>) fx.getList(fx.adminTokenA, base + "/audit-logs").getBody()).stream()
                .filter(l -> "ROLE_CHANGED".equals(l.get("action"))).toList();
        assertThat(roleLogs).hasSize(2);
        assertThat((Map) ((Map) ((Map) roleLogs.get(0).get("detail")).get("changes")).get("role"))
                .containsEntry("from", "ADMIN").containsEntry("to", "MEMBER");
    }
}
