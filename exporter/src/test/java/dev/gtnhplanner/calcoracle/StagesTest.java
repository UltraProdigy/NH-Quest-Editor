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
        assertEquals(Arrays.asList("data", "items", "quests"), s.run());
        assertEquals(Arrays.asList("data", "items", "quests", "books", "structures"), s.requested());
        assertEquals(Arrays.asList("books", "structures"), s.notExported());
        assertTrue(s.complete());
        assertTrue(s.namesIcons());
        assertFalse(s.dataAdded());
    }

    @Test
    void withoutStagesItFollowsRenderIcons() {
        Stages icons = Stages.parse(null, true);
        assertEquals(Arrays.asList("data", "items", "quests"), icons.run());
        assertTrue(icons.complete());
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
    void placeholderStagesRunNothing() {
        Stages s = Stages.parse("books,structures", false);
        assertTrue(s.run().isEmpty());
        assertEquals(Arrays.asList("books", "structures"), s.notExported());
        assertFalse(s.complete());
    }

    @Test
    void unknownOrEmptyListsAreRejected() {
        assertThrows(IllegalArgumentException.class, () -> Stages.parse("data,icons", false));
        assertThrows(IllegalArgumentException.class, () -> Stages.parse(" , ", false));
    }
}
