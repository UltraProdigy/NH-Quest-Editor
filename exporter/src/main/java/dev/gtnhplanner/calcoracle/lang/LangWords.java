package dev.gtnhplanner.calcoracle.lang;

import java.util.regex.Pattern;

/** The lang keys of the words BetterQuesting, NEI and GregTech's NEI handlers draw on their screens; quest texts aren't. */
final class LangWords {

    private static final String[] PREFIXES = {"betterquesting.", "bq_standard.", "nei.", "GT5U.nei."};
    private static final String[] KEYS = {"gui.back", "gui.yes", "gui.no", "gui.done", "gui.cancel", "container.inventory", "container.crafting"};
    private static final Pattern QUEST = Pattern.compile("^betterquesting\\.quest(line)?\\..+\\.(name|desc)$");

    private LangWords() {}

    static boolean isWord(String key) {
        if (QUEST.matcher(key).matches()) return false;
        for (String k : KEYS) if (k.equals(key)) return true;
        for (String p : PREFIXES) if (key.startsWith(p)) return true;
        return false;
    }
}
