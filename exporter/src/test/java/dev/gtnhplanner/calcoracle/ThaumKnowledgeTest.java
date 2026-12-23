package dev.gtnhplanner.calcoracle;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.Arrays;
import java.util.Collections;

import org.junit.jupiter.api.Test;

class ThaumKnowledgeTest {

    @Test
    void findsNamesStillUnknown() {
        assertEquals(
            Arrays.asList("Unknown Aspect", "\u00a77Unknown Aspect\u00a7r"),
            ThaumKnowledge.unknown(Arrays.asList("Aer", "Unknown Aspect", "\u00a7eIgnis\u00a7r", "\u00a77Unknown Aspect\u00a7r"), "Unknown Aspect"));
    }

    @Test
    void knownNamesPass() {
        assertEquals(Collections.<String>emptyList(), ThaumKnowledge.unknown(Arrays.asList("Aer", "Praecantatio"), "Unknown Aspect"));
    }
}
