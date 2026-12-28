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
        assertEquals(Arrays.asList("data", "items", "quests", "books", "structures"), m.get("stages"));
        assertEquals(Boolean.TRUE, m.get("complete"));
        assertNull(m.get("pending"));
        assertNull(m.get("failed"));
        assertEquals(Collections.emptyList(), m.get("notExported"));
        assertEquals("nightly-2026-12-17", m.get("build"));
        assertEquals("daily", m.get("kind"));
        assertNull(m.get("packVersion"));
        assertEquals("2025-12-18T00:00:01Z", m.get("finishedAt"));
        Map<?, ?> outputs = (Map<?, ?>) m.get("outputs");
        assertEquals(Arrays.asList("data", "items", "quests", "books", "structures"), Arrays.asList(outputs.keySet().toArray()));
        assertEquals(Collections.singletonList("books/guide/"), outputs.get("books"));
        assertEquals(Collections.singletonList("structures/"), outputs.get("structures"));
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

    private static Map<String, Object> run(String stages, Map<String, String> failed, List<String> finished) {
        return StageManifest.build(
            Stages.parse(stages, false), "t", "", "e.json", true, true, Collections.<String, Long>emptyMap(), T, null, failed, finished);
    }

    @Test
    void stagesStillRunningArePendingWithoutOutputs() {
        Map<String, Object> m = run("all", Collections.<String, String>emptyMap(), Arrays.asList("data", "books"));
        assertEquals(Arrays.asList("data", "books"), m.get("stages"));
        assertEquals(Arrays.asList("items", "quests", "structures"), m.get("pending"));
        assertEquals(Boolean.FALSE, m.get("complete"));
        Map<?, ?> outputs = (Map<?, ?>) m.get("outputs");
        assertEquals(Arrays.asList("data", "books"), Arrays.asList(outputs.keySet().toArray()));
    }

    @Test
    void aFailedStageIsLeftOutAndTheRestStay() {
        Map<String, String> failed = new LinkedHashMap<String, String>();
        failed.put("books", "no guide pack");
        Map<String, Object> m = run("all", failed, null);
        assertEquals(Arrays.asList("data", "items", "quests", "structures"), m.get("stages"));
        assertEquals(Boolean.FALSE, m.get("complete"));
        assertNull(m.get("pending"));
        assertEquals(failed, m.get("failed"));
        assertFalse(((Map<?, ?>) m.get("outputs")).containsKey("books"));

        // A failed stage is never pending, even before the others finish.
        Map<String, Object> early = run("all", failed, Collections.singletonList("data"));
        assertEquals(Arrays.asList("items", "quests", "structures"), early.get("pending"));
    }

    @Test
    void failedPiecesKeepTheirStage() {
        Map<String, String> failed = new LinkedHashMap<String, String>();
        failed.put("items/item-icons", "3 failures, first: x");
        failed.put("books/pages", "1 failure, first: y");
        failed.put("structures/controllers", "2 controller(s) could not be built");
        Map<String, Object> m = run("all", failed, null);
        assertEquals(Arrays.asList("data", "items", "quests", "books", "structures"), m.get("stages"));
        assertEquals(Boolean.TRUE, m.get("complete"));
        assertEquals(failed, m.get("failed"));
    }

    @Test
    void booksInfoIsWrittenAsGiven() {
        Map<String, Object> books = new LinkedHashMap<String, Object>();
        books.put("pages", Integer.valueOf(614));
        Map<String, Object> m = StageManifest.build(
            Stages.parse("books", false), "t", "", null, false, false, Collections.<String, Long>emptyMap(), T, books,
            Collections.<String, String>emptyMap(), null);
        assertEquals(Collections.singletonList("books"), m.get("stages"));
        assertEquals(books, m.get("books"));
        Map<?, ?> outputs = (Map<?, ?>) m.get("outputs");
        assertEquals(Collections.singletonList("books"), Arrays.asList(outputs.keySet().toArray()));
    }

    @Test
    void theBooksThatWereWrittenAreItsOutputs() {
        Map<String, Object> books = new LinkedHashMap<String, Object>();
        books.put("done", Arrays.asList("thaum"));
        Map<String, String> failed = Collections.singletonMap("books/guide", "no guide pack");
        Map<String, Object> m = StageManifest.build(
            Stages.parse("books", false), "t", "", null, false, false, Collections.<String, Long>emptyMap(), T, books, failed, null);
        assertEquals(Collections.singletonList("books"), m.get("stages"));
        assertEquals(Collections.singletonList("books/thaum/"), ((Map<?, ?>) m.get("outputs")).get("books"));
        assertEquals(failed, m.get("failed"));

        books.put("done", Arrays.asList("guide", "thaum", "lexica"));
        m = StageManifest.build(
            Stages.parse("books", false), "t", "", null, false, false, Collections.<String, Long>emptyMap(), T, books,
            Collections.<String, String>emptyMap(), null);
        assertEquals(Arrays.asList("books/guide/", "books/thaum/", "books/lexica/"), ((Map<?, ?>) m.get("outputs")).get("books"));
    }

    @Test
    void aFailedStructuresStageLeavesTheOthers() {
        Map<String, String> failed = Collections.singletonMap("structures", "no structure could be built");
        Map<String, Object> m = run("all", failed, null);
        assertEquals(Arrays.asList("data", "items", "quests", "books"), m.get("stages"));
        assertEquals(Boolean.FALSE, m.get("complete"));
        assertFalse(((Map<?, ?>) m.get("outputs")).containsKey("structures"));
    }

    @Test
    void reasonsAreOneShortLine() {
        assertEquals("a b c", StageManifest.oneLine("  a\n\tb   c "));
        assertEquals("null", StageManifest.oneLine(null));
        String long_ = StageManifest.oneLine(new String(new char[400]).replace('\0', 'x'));
        assertEquals(300, long_.length());
        assertTrue(long_.endsWith("..."));
    }
}
