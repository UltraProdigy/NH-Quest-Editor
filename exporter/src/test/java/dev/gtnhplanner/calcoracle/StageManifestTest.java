package dev.gtnhplanner.calcoracle;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

class StageManifestTest {

    private static final long T = 1766016000000L; // 2025-12-18T00:00:00Z

    @Test
    void fullDailyRun() {
        Map<String, Long> marks = new LinkedHashMap<String, Long>();
        marks.put("dataStarted", Long.valueOf(T));
        Map<String, Object> m = StageManifest.build(
            Stages.parse("all", false), "nightly-2026-12-17", "", "gtnh-oracle-x.json", true, true, marks, T + 1000);
        assertEquals(StageManifest.FORMAT, m.get("format"));
        assertEquals(Arrays.asList("data", "items", "quests"), m.get("stages"));
        assertEquals(Boolean.TRUE, m.get("complete"));
        assertEquals(Arrays.asList("books", "structures"), m.get("notExported"));
        assertEquals("nightly-2026-12-17", m.get("build"));
        assertEquals("daily", m.get("kind"));
        assertNull(m.get("packVersion"));
        assertEquals("2025-12-18T00:00:01Z", m.get("finishedAt"));
        Map<?, ?> outputs = (Map<?, ?>) m.get("outputs");
        assertEquals(Arrays.asList("data", "items", "quests"), Arrays.asList(outputs.keySet().toArray()));
        assertEquals("records/gtnh-oracle-x.json", ((List<?>) outputs.get("data")).get(0));
        assertEquals(2, ((List<?>) outputs.get("items")).size());
        assertEquals("2025-12-18T00:00:00Z", ((Map<?, ?>) m.get("marks")).get("dataStarted"));
    }

    @Test
    void questsOnlyStableRun() {
        Map<String, Object> m = StageManifest.build(
            Stages.parse("quests", false), "2.9.1", "2.9.1", null, true, false,
            Collections.<String, Long>emptyMap(), T);
        assertEquals(Collections.singletonList("quests"), m.get("stages"));
        assertEquals(Boolean.FALSE, m.get("complete"));
        assertEquals("stable", m.get("kind"));
        assertEquals("2.9.1", m.get("packVersion"));
        Map<?, ?> outputs = (Map<?, ?>) m.get("outputs");
        assertFalse(outputs.containsKey("data"));
        assertFalse(outputs.containsKey("items"));
        Map<?, ?> quest = (Map<?, ?>) m.get("questIcons");
        assertEquals(Boolean.TRUE, quest.get("questList"));
        assertEquals(Boolean.FALSE, quest.get("movingItemStacks"));
    }

    @Test
    void itemsWithoutQuestsKeepTheMovingStacks() {
        Map<String, Object> m = StageManifest.build(
            Stages.parse("items", false), "t", "", "e.json", false, true, Collections.<String, Long>emptyMap(), T);
        assertEquals(Arrays.asList("data", "items"), m.get("stages"));
        assertEquals(Collections.singletonList("items"), m.get("requested"));
        List<?> items = (List<?>) ((Map<?, ?>) m.get("outputs")).get("items");
        assertTrue(items.get(1).toString().startsWith("icons/quest/"));
    }
}
