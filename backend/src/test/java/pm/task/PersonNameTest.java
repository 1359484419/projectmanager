package pm.task;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import pm.IntegrationTest;
import pm.TwoTenantsFixture;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 评论和变更历史直接带姓名：成员退出团队后仍显示原名；系统操作没有操作人，姓名为 null。 */
@SuppressWarnings({"unchecked", "rawtypes"})
class PersonNameTest extends IntegrationTest {

    @Autowired
    TestRestTemplate rest;
    @Autowired
    JdbcTemplate jdbc;

    TwoTenantsFixture fx;
    String base;
    long taskId;

    @BeforeEach
    void setUp() {
        fx = new TwoTenantsFixture(rest);
        base = "/api/t/" + fx.slugA;
        fx.exchange(fx.adminTokenA, HttpMethod.POST, base + "/projects",
                Map.of("key", "PM", "name", "项目", "autoRotate", false));
        taskId = id(fx.exchange(fx.adminTokenA, HttpMethod.POST, base + "/projects/PM/tasks",
                Map.of("type", "TASK", "title", "带评论的任务")));
    }

    @Test
    void comments_showEachAuthorsName_evenAfterMemberRemoved() {
        String member = fx.addMemberToA();
        Map me = member("MEMBER");
        String memberName = (String) me.get("displayName");
        String adminName = (String) member("ADMIN").get("displayName");
        assertThat(memberName).isNotBlank().isNotEqualTo(adminName);

        // 发表后立即返回的那条也带姓名
        assertThat(comment(member, "成员的评论").get("authorName")).isEqualTo(memberName);
        comment(fx.adminTokenA, "管理员的评论");
        comment(member, "成员又评论了一次");
        assertThat(names("/comments", "authorName")).containsExactly(memberName, adminName, memberName);

        fx.exchange(fx.adminTokenA, HttpMethod.DELETE, base + "/members/" + me.get("userId"), null);
        assertThat(fx.getList(fx.adminTokenA, base + "/members").getBody()).hasSize(1);
        assertThat(names("/comments", "authorName")).containsExactly(memberName, adminName, memberName);
    }

    @Test
    void activities_showActorName_andNullForSystem() {
        String adminName = (String) member("ADMIN").get("displayName");
        fx.exchange(fx.adminTokenA, HttpMethod.PATCH, base + "/tasks/" + taskId, Map.of("status", "IN_PROGRESS"));
        fx.exchange(fx.adminTokenA, HttpMethod.PATCH, base + "/tasks/" + taskId, Map.of("status", "COMPLETED"));
        assertThat(names("/activities", "actorName")).isNotEmpty().containsOnly(adminName);

        // 一条系统操作（actor 为空）与有操作人的混在一起
        jdbc.update("update activities set actor_id = null where id = (select max(id) from activities where task_id = ?)", taskId);
        List<String> mixed = names("/activities", "actorName");
        assertThat(mixed.get(0)).isNull();
        assertThat(mixed.subList(1, mixed.size())).isNotEmpty().containsOnly(adminName);

        // 全是系统操作：没有任何 id 可查，也不能报错
        jdbc.update("update activities set actor_id = null where task_id = ?", taskId);
        assertThat(names("/activities", "actorName")).isNotEmpty().containsOnlyNulls();
    }

    private Map member(String role) {
        return ((List<Map>) (List) fx.getList(fx.adminTokenA, base + "/members").getBody()).stream()
                .filter(m -> role.equals(m.get("role"))).findFirst().orElseThrow();
    }

    private Map comment(String token, String body) {
        ResponseEntity<Map> r = fx.exchange(token, HttpMethod.POST, base + "/tasks/" + taskId + "/comments",
                Map.of("body", body));
        assertThat(r.getStatusCode().value()).isEqualTo(200);
        return r.getBody();
    }

    private List<String> names(String path, String field) {
        ResponseEntity<List> r = fx.getList(fx.adminTokenA, base + "/tasks/" + taskId + path);
        assertThat(r.getStatusCode().value()).isEqualTo(200);
        return ((List<Map>) (List) r.getBody()).stream().map(m -> {
            assertThat(m).containsKey(field);
            return (String) m.get(field);
        }).toList();
    }

    private static long id(ResponseEntity<Map> r) {
        assertThat(r.getStatusCode().value()).isEqualTo(200);
        return ((Number) r.getBody().get("id")).longValue();
    }
}
