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
        assertEquals(Arrays.asList("data", "items", "quests", "books"), s.run());
        assertEquals(Arrays.asList("data", "items", "quests", "books", "structures"), s.requested());
        assertEquals(Collections.singletonList("structures"), s.notExported());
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
    void completeNeedsBooks() {
        assertFalse(Stages.parse("data,items,quests", false).complete());
        assertTrue(Stages.parse("items quests books", false).complete());
    }

    @Test
    void placeholderStagesRunNothing() {
        Stages s = Stages.parse("books,structures", false);
        assertEquals(Collections.singletonList("books"), s.run());
        assertEquals(Collections.singletonList("structures"), s.notExported());

        Stages none = Stages.parse("structures", false);
        assertTrue(none.run().isEmpty());
        assertEquals(Collections.singletonList("structures"), none.notExported());
        assertFalse(none.complete());
    }

    @Test
    void unknownOrEmptyListsAreRejected() {
        assertThrows(IllegalArgumentException.class, () -> Stages.parse("data,icons", false));
        assertThrows(IllegalArgumentException.class, () -> Stages.parse(" , ", false));
    }
}
