package dev.gtnhplanner.calcoracle.books;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import org.junit.jupiter.api.Test;

class BookLangTest {

    private static JsonObject json(String s) {
        return JsonParser.parseString(s.replace('\'', '"')).getAsJsonObject();
    }

    /** As the en_US boot wrote it: Thaumcraft's page withheld, an addon's let through. */
    private static final String THAUM_EN = "{'tabs': [{'key': 'BASICS', 'name': 'Basic Information'}],"
        + " 'research': ["
        + "  {'key': 'ASPECTS', 'name': 'Aspects', 'about': {'withheld': 'Thaumcraft'},"
        + "   'pages': [{'type': 'text', 'withheld': 'Thaumcraft'}, {'type': 'text', 'withheld': 'unknown'}]},"
        + "  {'key': 'TT_FOCUS', 'name': 'Focus', 'about': {'lang': 'tc.research_text.TT_FOCUS', 'text': 'A focus', 'by': 'ThaumicTinkerer'},"
        + "   'pages': [{'type': 'text', 'lang': 'tt.p0', 'text': 'Hello there', 'by': 'ThaumicTinkerer'},"
        + "    {'type': 'text', 'lang': 'tt.p1', 'text': 'Same', 'by': 'ThaumicTinkerer'},"
        + "    {'type': 'text', 'text': 'Odd', 'by': 'Thaumcraft'}]},"
        + "  {'key': 'SHORT', 'name': 'Short', 'pages': [{'type': 'text', 'lang': 'a', 'text': 'One', 'by': 'EMT'}]}"
        + " ], 'warnings': ['x']}";

    /** What another language's boot reads, every text kept in its node. */
    private static final String THAUM_ZH = "{'tabs': [{'key': 'BASICS', 'name': '基础信息'}],"
        + " 'research': ["
        + "  {'key': 'SHORT', 'name': 'Short', 'pages': [{'type': 'text', 'lang': 'a', 'text': '一'}, {'type': 'text', 'lang': 'b', 'text': '二'}]},"
        + "  {'key': 'ASPECTS', 'name': '要素', 'about': {'lang': 'tc.research_text.ASPECTS', 'text': '神秘时代的文本'},"
        + "   'pages': [{'type': 'text', 'lang': 'tc.p0', 'text': '神秘时代的页'}, {'type': 'text', 'literal': true, 'text': '未知的页'}]},"
        + "  {'key': 'TT_FOCUS', 'name': '法杖核心', 'about': {'lang': 'tc.research_text.TT_FOCUS', 'text': '一个核心'},"
        + "   'pages': [{'type': 'text', 'lang': 'tt.p0', 'text': '你好'},"
        + "    {'type': 'text', 'lang': 'tt.p1', 'text': 'Same'},"
        + "    {'type': 'text', 'literal': true, 'text': '奇怪'}]},"
        + "  {'key': 'NEW', 'name': '新', 'about': {'lang': 'x', 'text': '新的'}}"
        + " ], 'warnings': ['神秘时代的文本']}";

    @Test
    void aKeptOutModsTranslatedTextNeverGetsOut() {
        JsonObject out = BookLang.of("thaum", "zh_CN", json(THAUM_EN), json(THAUM_ZH));
        JsonObject texts = out.getAsJsonObject("texts");
        assertEquals(2, texts.size(), texts.toString());
        assertEquals("一个核心", texts.get("research/TT_FOCUS/about").getAsString());
        assertEquals("你好", texts.get("research/TT_FOCUS/pages/0").getAsString());
        String all = out.toString();
        for (String kept : new String[] { "神秘时代的文本", "神秘时代的页", "未知的页", "奇怪", "新的", "一", "二" }) {
            assertFalse(all.contains("\"" + kept + "\""), kept);
        }
        JsonObject names = out.getAsJsonObject("names");
        assertEquals("基础信息", names.get("tabs/BASICS/name").getAsString());
        assertEquals("要素", names.get("research/ASPECTS/name").getAsString());
        assertEquals("法杖核心", names.get("research/TT_FOCUS/name").getAsString());
        assertFalse(names.has("research/NEW/name"));
        JsonObject counts = out.getAsJsonObject("counts");
        assertEquals(1, counts.get("sameAsEnglish").getAsInt());
        assertEquals(4, counts.get("notLetThrough").getAsInt());
    }

    @Test
    void lexicaTextsGoOnlyWhereEnglishShowsThem() {
        JsonObject en = json("{'categories': [{'key': 'botania.category.basics', 'name': 'Basics'}],"
            + " 'entries': [{'key': 'botania.entry.flowers', 'name': 'Flowers', 'tagline': {'lang': 'botania.tagline.flowers', 'text': 'Pretty'},"
            + "  'pages': [{'t': 'text', 'lang': 'botania.page.flowers0', 'text': 'Flowers grow'}, {'t': 'text', 'withheld': true}]}]}");
        JsonObject zh = json("{'categories': [{'key': 'botania.category.basics', 'name': '基础'}],"
            + " 'entries': [{'key': 'botania.entry.flowers', 'name': '花', 'tagline': {'lang': 'botania.tagline.flowers', 'text': '漂亮'},"
            + "  'pages': [{'t': 'text', 'lang': 'botania.page.flowers0', 'text': '花会长'}, {'t': 'text', 'lang': 'thaumcraft.x', 'text': '神秘'}]}]}");
        JsonObject out = BookLang.of("lexica", "zh_CN", en, zh);
        JsonObject texts = out.getAsJsonObject("texts");
        assertEquals(2, texts.size());
        assertEquals("漂亮", texts.get("entries/botania.entry.flowers/tagline").getAsString());
        assertEquals("花会长", texts.get("entries/botania.entry.flowers/pages/0").getAsString());
        assertFalse(out.toString().contains("神秘"));
        assertEquals("花", out.getAsJsonObject("names").get("entries/botania.entry.flowers/name").getAsString());
    }
}
