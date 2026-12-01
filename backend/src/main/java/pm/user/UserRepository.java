package pm.user;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

/**
 * MyBatis Mapper（原 JpaRepository）。SQL 在 resources/mapper/UserMapper.xml。
 * 对 Service 层暴露的方法签名与原 JpaRepository 完全一致。
 * users 是全局表，无租户条件。
 */
@Mapper
public interface UserRepository {

    Optional<User> findByEmail(String email);

    Optional<User> findById(Long id);

    /** 与 JpaRepository.findAllById 签名一致；空集合直接返回，避免 SQL IN ()。 */
    default List<User> findAllById(Iterable<Long> ids) {
        List<Long> list = new ArrayList<>();
        ids.forEach(list::add);
        if (list.isEmpty()) {
            return List.of();
        }
        return findAllByIdList(list);
    }

    /**
     * 批量查显示名（id → 姓名）：忽略 null，去重后只查一次。已退出团队的人仍能查到，历史内容才能一直显示原名。
     * 只能传本租户数据里出现的用户 id。返回 HashMap，允许 get(null)（系统操作没有操作人）。
     */
    default Map<Long, String> displayNames(Collection<Long> ids) {
        Map<Long, String> names = new HashMap<>();
        findAllById(ids.stream().filter(Objects::nonNull).distinct().toList())
                .forEach(u -> names.put(u.getId(), u.getDisplayName()));
        return names;
    }

    /** 与 JpaRepository.save 语义一致：id 为 null 走 INSERT（回填 id），否则全字段 UPDATE。 */
    default User save(User user) {
        if (user.getId() == null) {
            insert(user);
        } else {
            update(user);
        }
        return user;
    }

    // ---- 以下为 XML 里的真正语句，Service 层不直接调用 ----

    List<User> findAllByIdList(@Param("ids") List<Long> ids);

    void insert(User user);

    int update(User user);
}
