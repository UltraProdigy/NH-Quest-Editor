package dev.gtnhplanner.calcoracle.lang;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class LangWordsTest {

    @Test
    void wordsAreTheScreensKeysButNotQuestTexts() {
        assertTrue(LangWords.isWord("bq_standard.task.retrieval"));
        assertTrue(LangWords.isWord("betterquesting.btn.claim"));
        assertTrue(LangWords.isWord("nei.recipe.shaped"));
        assertTrue(LangWords.isWord("GT5U.nei.display.total"));
        assertTrue(LangWords.isWord("gui.back"));
        assertFalse(LangWords.isWord("gui.backup"));
        assertFalse(LangWords.isWord("betterquesting.quest.AAAAAAAAAAAAAAAAAAAAAA.name"));
        assertFalse(LangWords.isWord("betterquesting.questline.AAAAAAAAAAAAAAAAAAAAAA.desc"));
        assertFalse(LangWords.isWord("GT5U.machines.tier"));
        assertFalse(LangWords.isWord("item.stone.name"));
    }
}
