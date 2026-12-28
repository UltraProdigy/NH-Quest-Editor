package dev.gtnhplanner.calcoracle;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Arrays;
import java.util.Collections;

import org.junit.jupiter.api.Test;

class StagesTest {

    @Test
    void allRunsEveryStageWithAnExporter() {
        Stages s = Stages.parse("all", false);
        assertEquals(Arrays.asList("data", "items", "quests", "books", "structures"), s.run());
        assertEquals(Arrays.asList("data", "items", "quests", "books", "structures"), s.requested());
        assertTrue(s.notExported().isEmpty());
        assertTrue(s.complete());
        assertTrue(s.namesIcons());
        assertFalse(s.dataAdded());
    }

    @Test
    void withoutStagesItFollowsRenderIcons() {
        Stages icons = Stages.parse(null, true);
        // Without stages the books stage never runs, so it isn't a full export.
        assertEquals(Arrays.asList("data", "items", "quests"), icons.run());
        assertFalse(icons.complete());
        assertTrue(icons.namesIcons());

        Stages plain = Stages.parse("  ", false);
        assertEquals(Collections.singletonList("data"), plain.run());
        assertFalse(plain.complete());
        assertFalse(plain.namesIcons());
    }

    @Test
    void dataOnlyStillNamesIcons() {
        Stages s = Stages.parse("data", false);
        assertEquals(Collections.singletonList("data"), s.run());
        assertTrue(s.namesIcons());
        assertFalse(s.complete());
    }

    @Test
    void itemsBringTheRecipeWalk() {
        Stages s = Stages.parse("items", false);
        assertEquals(Arrays.asList("data", "items"), s.run());
        assertEquals(Collections.singletonList("items"), s.requested());
        assertTrue(s.dataAdded());
        assertTrue(s.has(Stages.Stage.DATA));
    }

    @Test
    void questsAloneSkipTheRecipeWalk() {
        Stages s = Stages.parse("quests", true);
        assertEquals(Collections.singletonList("quests"), s.run());
        assertFalse(s.has(Stages.Stage.DATA));
        assertFalse(s.namesIcons());
    }

    @Test
    void namesAreTrimmedCaseFoldedAndDeduplicated() {
        Stages s = Stages.parse(" Quests, DATA  quests,,", false);
        assertEquals(Arrays.asList("data", "quests"), s.run());
        assertEquals("data,quests", s.toString());
    }

    @Test
    void booksRunAloneWithoutTheRecipeWalk() {
        Stages s = Stages.parse("books", false);
        assertEquals(Collections.singletonList("books"), s.run());
        assertTrue(s.has(Stages.Stage.BOOKS));
        assertFalse(s.has(Stages.Stage.DATA));
        assertFalse(s.dataAdded());
        assertFalse(s.complete());
    }

    @Test
    void completeNeedsBooksAndStructures() {
        assertFalse(Stages.parse("data,items,quests", false).complete());
        assertFalse(Stages.parse("items quests books", false).complete());
        assertTrue(Stages.parse("items quests books structures", false).complete());
    }

    @Test
    void structuresRunAlone() {
        Stages s = Stages.parse("structures", false);
        assertEquals(Collections.singletonList("structures"), s.run());
        assertTrue(s.has(Stages.Stage.STRUCTURES));
        assertFalse(s.has(Stages.Stage.DATA));
        assertTrue(s.notExported().isEmpty());
        assertFalse(s.complete());
    }

    @Test
    void langRunsOnlyWhenNamed() {
        Stages s = Stages.parse("lang", false);
        assertEquals(Collections.singletonList("lang"), s.run());
        assertFalse(s.complete());
        assertFalse(Stages.parse("all", false).has(Stages.Stage.LANG));
        Stages both = Stages.parse("all lang", false);
        assertTrue(both.has(Stages.Stage.LANG));
        assertTrue(both.complete());
    }

    @Test
    void unknownOrEmptyListsAreRejected() {
        assertThrows(IllegalArgumentException.class, () -> Stages.parse("data,icons", false));
        assertThrows(IllegalArgumentException.class, () -> Stages.parse(" , ", false));
    }
}
