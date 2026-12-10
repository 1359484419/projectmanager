package pm.audit;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;

/** 字段变更收集：只记真正变了的字段，输出 {"changes": {字段: {from, to}}}。 */
public final class Changes {

    private final Map<String, Object> fields = new LinkedHashMap<>();

    public Changes add(String field, Object from, Object to) {
        if (!Objects.equals(from, to)) {
            Map<String, Object> pair = new LinkedHashMap<>();
            pair.put("from", from == null ? null : from.toString());
            pair.put("to", to == null ? null : to.toString());
            fields.put(field, pair);
        }
        return this;
    }

    /** 长文本只记“改过”，不存内容。 */
    public Changes addTouched(String field, Object from, Object to) {
        if (!Objects.equals(from, to)) {
            fields.put(field, Map.of());
        }
        return this;
    }

    public boolean isEmpty() {
        return fields.isEmpty();
    }

    public Map<String, Object> toDetail() {
        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("changes", fields);
        return detail;
    }
}
