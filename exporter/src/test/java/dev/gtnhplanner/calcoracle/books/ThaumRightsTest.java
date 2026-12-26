package dev.gtnhplanner.calcoracle.books;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Every text here is made up. */
class ThaumRightsTest {

    private static final byte[] NOTICE = "Made up by somebody.".getBytes(StandardCharsets.UTF_8);
    private static final String WIZARD = "The made up wizard walks nine times around the old pond at night while counting every frog aloud.";
    private static final String KETTLE = "Kettles made of quartz hum a quiet tune<BR>whenever somebody bakes bread nearby.";
    private static final String LANTERN = "Seven green lanterns guide lost bakers home through thick morning fog.";

    @TempDir
    Path dir;

    private final List<ThaumRights.Jar> jars = new ArrayList<ThaumRights.Jar>();
    private ThaumRights rights;

    private ThaumRights.Jar jar(String mod, String... keysAndTexts) {
        ThaumRights.Jar jar = new ThaumRights.Jar();
        jar.versions.put(mod, "1.0");
        for (int i = 0; i < keysAndTexts.length; i += 2) jar.put(keysAndTexts[i], keysAndTexts[i + 1]);
        jars.add(jar);
        return jar;
    }

    @BeforeEach
    void mods() throws Exception {
        jar("Strange", "strange.page", "Purple hats sing.", "strange.other", "An unlisted mod wrote these eleven words about its own garden gnomes.");
        jar("ThaumicTinkerer", "tt.page", KETTLE, "tt.both", "Both of them claim this sentence.");
        jar("EMT", "emt.text.TEAPOT", "Sparks for tea", "emt.both", "Same words, two mods.");
        jar("dreamcraft", "core.page", LANTERN, "core.copy", KETTLE, "tt.both", "Both of them claim this sentence.", "core.both", "Same words, two mods.");
        jar("gregtech", "gt.block", "Machine");
        jar("Automagy", "Automagy.page", "Hourglasses drip upwards on Tuesdays.");
        jar("Thaumcraft", "tc.page", WIZARD);
        rights = new ThaumRights(jars);
    }

    private static JsonObject json(String s) {
        return JsonParser.parseString(s.replace('\'', '"')).getAsJsonObject();
    }

    /** As the exporter adds a page; what is left of it once all is decided. */
    private JsonObject page(String key, String research, String tab, String text) {
        JsonObject o = ThaumFiles.textInfo(key, text, false);
        o.addProperty("t", "text");
        rights.add(o, key, research, tab, text);
        return o;
    }

    private JsonObject page(String key, String text) {
        return page(key, "MADEUP", "TAB", text);
    }

    private void withheld(String by, JsonObject o) {
        assertEquals(json("{'t':'text','withheld':'" + by + "'}"), o);
    }

    @Test
    void aTextOfOneListedModIsWrittenWithItsMod() throws Exception {
        JsonObject kettle = page("tt.page", KETTLE), lantern = page("core.page", LANTERN), blank = page("tc.picture", "<IMG>made:up.png:0:0:9:9:1</IMG>");
        rights.decide();
        assertEquals(KETTLE, kettle.get("text").getAsString());
        assertEquals("ThaumicTinkerer", kettle.get("by").getAsString());
        assertEquals("[by, lang, t, text]", new java.util.TreeSet<String>(kettle.keySet()).toString());
        assertEquals("dreamcraft", lantern.get("by").getAsString());
        assertEquals(json("{'t':'text'}"), blank);
        assertEquals("[ThaumicTinkerer, dreamcraft]", rights.sources().keySet().toString());
        assertEquals("{ThaumicTinkerer=1, dreamcraft=1}", rights.written.toString());
        assertEquals(1, rights.blank);
    }

    @Test
    void theCoremodsCopyIsCreditedToTheFirstAuthor() {
        JsonObject copy = page("core.copy", KETTLE);
        rights.decide();
        assertEquals("ThaumicTinkerer", copy.get("by").getAsString());
    }

    @Test
    void thaumcraftsWordsStayOutUnderAnyKey() {
        JsonObject own = page("tc.page", WIZARD), changed = page("tc.page", "The pack says something else here.");
        JsonObject copied = page("core.page", "First: " + WIZARD), sentence = page("tt.page", "Walks nine times around the OLD pond, \u00a7lat\u00a7r night. " + LANTERN);
        JsonObject rewritten = page("core.page", "The made up wizard walks four times around the old pond at dusk while counting every toad aloud.");
        rights.decide();
        for (JsonObject o : new JsonObject[] { own, changed, copied, sentence, rewritten }) withheld("Thaumcraft", o);
        assertEquals("{its key=2, rewritten=1, same sentence=2}", rights.reasons.toString());
        assertEquals("{\"Thaumcraft\":\"Thaumcraft\"}", rights.leftOut().toString());
    }

    @Test
    void unlistedModsAndLeftOutOnesStayOut() {
        JsonObject key = page("strange.page", "Purple hats sing."), copied = page("tt.page", "An unlisted mod wrote these eleven words about its own garden gnomes.");
        JsonObject automagy = page("Automagy.page", "Hourglasses drip upwards on Tuesdays."), inCode = page(null, "CLOCK", "AUTOMAGY", "Written straight into the code.");
        rights.decide();
        withheld("unknown", key);
        withheld("unknown", copied);
        withheld("Automagy", automagy);
        withheld("Automagy", inCode);
        assertEquals("{Strange=2}", rights.unlisted.toString());
    }

    @Test
    void aKeyInTwoModsOrWithAnotherTextIsNobodys() {
        JsonObject both = page("tt.both", "Both of them claim this sentence."), changed = page("tt.page", "A script of the pack put this here.");
        JsonObject nowhere = page("x.page", "Whose is this?");
        rights.decide();
        for (JsonObject o : new JsonObject[] { both, changed, nowhere }) withheld("unknown", o);
        assertEquals("{changed in the pack=1, in no lang file=1, in two mods=1}", rights.reasons.toString());
    }

    @Test
    void aTextWithoutAKeyIsFoundByItsWords() {
        JsonObject tagged = page(null, "TEAPOT", "TAB", "\u00a75[EMT]\u00a7r Sparks for tea"), named = page("Machine", "BLOCK", "TAB", "Machine");
        JsonObject two = page(null, "Same words, two mods."), none = page("Nobody wrote this down.", "Nobody wrote this down.");
        rights.decide();
        assertEquals("EMT", tagged.get("by").getAsString());
        assertTrue(tagged.get("text").getAsString().contains("[EMT]"));
        assertEquals("gregtech", named.get("by").getAsString());
        withheld("unknown", two);
        withheld("unknown", none);
    }

    @Test
    void tagsAndFilledBlanksDontHideTheWriter() {
        jars.get(2).put("emt.text.SPOON", "[EMT] Stir!");
        jars.get(2).put("emt.page.SPOON", "Holds %d drops at 50%% heat (%1$s).");
        jars.get(2).put("emt.text.LADLE", "[EMT] Whisk!");
        jars.get(3).put("core.text.LADLE", "Whisk!");
        JsonObject tagged = page(null, "SPOON", "TAB", "\u00a75[EMT]\u00a7r Stir!"), twice = page(null, "TEAPOT", "TAB", "[EMT][TT] Sparks for tea");
        JsonObject copied = page("core.text.LADLE", "LADLE", "TAB", "[EMT] Whisk!"), filled = page("emt.page.SPOON", "Holds 250 drops at 50% heat (tea).");
        JsonObject other = page("emt.page.SPOON", "Holds 250 drops.");
        JsonObject closed = page(null, "CLOCK", "TAB", "[EMT][TC] Hourglasses drip upwards on Tuesdays.");
        rights.decide();
        for (JsonObject o : new JsonObject[] { tagged, twice, copied, filled }) assertEquals("EMT", o.get("by").getAsString());
        assertEquals("Holds 250 drops at 50% heat (tea).", filled.get("text").getAsString());
        withheld("unknown", other);
        withheld("Automagy", closed);
    }

    @Test
    void gregtechsKeysInCodeAreItsOwnButTested() {
        JsonObject own = page("gt.research.page.1.MADEUP", "Boil the made up ore twice."), copied = page("tc.research_text.GT_MADEUP", WIZARD);
        rights.decide();
        assertEquals("gregtech", own.get("by").getAsString());
        withheld("Thaumcraft", copied);
    }

    @Test
    void whatRepeatsAWithheldTextGoesToo() {
        JsonObject first = page("x.page", "Nobody knows who wrote these few lines about velvet boots.");
        jars.get(1).put("tt.note", "A note: nobody knows who wrote these few lines about velvet boots. Bring an umbrella to the annual cheese parade.");
        jars.get(1).put("tt.next", "Remember, bring an umbrella to the annual cheese parade.");
        JsonObject second = page("tt.note", "A note: nobody knows who wrote these few lines about velvet boots. Bring an umbrella to the annual cheese parade.");
        JsonObject third = page("tt.next", "Remember, bring an umbrella to the annual cheese parade.");
        rights.decide();
        for (JsonObject o : new JsonObject[] { first, second, third }) withheld("unknown", o);
    }

    @Test
    void withoutThaumcraftOrAListedModsTextsNothingIsDecided() throws Exception {
        ThaumRights.Jar empty = jar("WarpTheory");
        ThaumFiles.Problem problem = assertThrows(ThaumFiles.Problem.class, () -> new ThaumRights(jars));
        assertTrue(problem.getMessage().startsWith("WarpTheory: "), problem.getMessage());
        jars.remove(empty);
        jars.remove(jars.size() - 1);
        assertThrows(ThaumFiles.Problem.class, () -> new ThaumRights(jars));
        File broken = dir.resolve("broken.jar").toFile();
        Files.write(broken.toPath(), new byte[] { 1, 2, 3 });
        problem = assertThrows(ThaumFiles.Problem.class, () -> ModJars.read(broken, "SomeMod", new ThaumRights.Jar()));
        assertTrue(problem.getMessage().startsWith("SomeMod: its jar could not be read"), problem.getMessage());
    }

    @Test
    void whatIsNotAllowedIsFoundInTheOutput() throws Exception {
        File folder = dir.resolve("thaum").toFile();
        page("tt.page", KETTLE);
        page("tc.page", WIZARD);
        page("x.page", "Whose is this short text here?");
        rights.decide();
        String good = "{'t':'text','lang':'tt.page','text':'" + KETTLE + "','by':'ThaumicTinkerer'}";
        String[] bad = { "{'text':'" + KETTLE + "'}", "{'text':'" + KETTLE + "','by':'EMT'}", "{'text':'" + WIZARD + "','by':'Thaumcraft'}",
            "{'text':'Whose is this short text here?','by':'unknown'}", "{'lang':'tc.page'}", "{'name':'" + WIZARD + "'}", "{'name':'one<BR>two'}",
            "{'name':'Whose is this short text here?'}", "{'text':'" + KETTLE + "','by':'ThaumicTinkerer','withheld':'unknown'}" };
        for (String leak : bad) {
            ThaumFiles.Problem problem = assertThrows(ThaumFiles.Problem.class,
                () -> rights.write(folder, "thaum.json", json("{'research':[{'pages':[" + good + "," + leak + "]}]}"), NOTICE), leak);
            assertFalse(problem.getMessage().contains("wizard") || problem.getMessage().contains("Whose"), leak);
            assertFalse(folder.exists(), leak);
        }
        rights.write(folder, "thaum.json", json("{'research':[{'pages':[" + good + ",{'t':'text','withheld':'Thaumcraft'}]}]}"), NOTICE);
        assertEquals(Collections.emptyList(), rights.problems(folder, "thaum.json", NOTICE));
        Files.write(new File(folder, "other.json").toPath(), "{}".getBytes(StandardCharsets.UTF_8));
        Files.write(new File(folder, "NOTICE.txt").toPath(), new byte[] { 1 });
        assertEquals(Arrays.asList("NOTICE.txt: not the notice", "other.json: not a file of the book"), rights.problems(folder, "thaum.json", NOTICE));
    }

    @Test
    void onlyTextsLetThroughSayWhereTheyAreWritten() throws Exception {
        ThaumRights.Jar tt = jars.get(1);
        tt.name = "ThaumicTinkerer-2.0.1-GTNH.jar";
        String path = "assets/ttinkerer/lang/en_US.lang", raw = "Copper kettles whistle<IMG>made:up.png:0:0:9:9:1</IMG> a song for every passing baker.";
        tt.put(path, "tt.raw", raw);
        tt.put(path, "tc.research_name.KETTLE", "Kettle");
        jars.get(6).put("tc.research_name.WIZARD", "Wizard");
        JsonObject kettle = page("tt.raw", "Copper kettles whistle a song for every passing baker."), code = page("gt.research.page.1.MADEUP", "Boil the made up ore twice.");
        JsonObject wizard = page("tc.page", WIZARD), automagy = page("Automagy.page", "Hourglasses drip sideways.");
        JsonObject named = new JsonObject(), other = new JsonObject(), untranslated = new JsonObject();
        named.addProperty("name", "Kettle");
        other.addProperty("name", "Wizard");
        untranslated.addProperty("name", "tc.research_name.NONE");
        rights.name(named, "tc.research_name.KETTLE", "Kettle");
        rights.name(other, "tc.research_name.WIZARD", "Wizard");
        rights.name(untranslated, "tc.research_name.NONE", "tc.research_name.NONE");
        rights.decide();
        assertEquals(json("{'t':'text','lang':'tt.raw','text':'Copper kettles whistle a song for every passing baker.','by':'ThaumicTinkerer','file':0,'raw':'" + raw + "'}"), kettle);
        assertTrue(code.get("code").getAsBoolean());
        assertFalse(code.has("file"));
        withheld("Thaumcraft", wizard);
        withheld("Automagy", automagy);
        assertEquals(json("{'name':'Kettle','nameLang':'tc.research_name.KETTLE','nameFile':0}"), named);
        assertEquals(json("{'name':'Wizard'}"), other);
        assertEquals(JsonParser.parseString("[{\"mod\":\"ThaumicTinkerer\",\"repo\":\"GTNewHorizons/ThaumicTinkerer\",\"path\":\"src/main/resources/" + path
            + "\",\"ref\":\"2.0.1-GTNH\"}]"), rights.langFiles());
        assertEquals("{ThaumicTinkerer=1}", rights.editable.toString());
        assertEquals("{gregtech=1}", rights.inCode.toString());

        JsonObject research = new JsonObject();
        com.google.gson.JsonArray pages = new com.google.gson.JsonArray();
        for (JsonObject o : new JsonObject[] { kettle, code, wizard, automagy }) pages.add(o);
        research.add("pages", pages);
        research.add("named", named);
        research.add("other", other);
        research.add("untranslated", untranslated);
        String good = "{'langFiles':" + rights.langFiles() + ",'research':[" + research + "]}";
        File folder = dir.resolve("thaum").toFile();
        rights.write(folder, "thaum.json", JsonParser.parseString(good).getAsJsonObject(), NOTICE);
        assertEquals(Collections.emptyList(), rights.problems(folder, "thaum.json", NOTICE));
        String[] bad = { "{'t':'text','withheld':'Thaumcraft','raw':'" + WIZARD + "'}", "{'t':'text','withheld':'Thaumcraft','lang':'tc.page'}",
            "{'name':'Wizard','nameLang':'tc.research_name.WIZARD'}", "{'t':'text','withheld':'unknown','file':0}", "{'list':['Automagy.page']}",
            "{'tc.page':1}", "{'raw':'" + raw + "'}", "{'name':'Hourglasses drip upwards on Tuesdays.'}", "{'name':'Kettle','nameRaw':'Wizard'}" };
        for (String leak : bad) {
            JsonObject root = JsonParser.parseString(good.replace('\'', '"')).getAsJsonObject();
            root.getAsJsonArray("research").add(json(leak));
            ThaumFiles.Problem problem = assertThrows(ThaumFiles.Problem.class, () -> rights.write(folder, "thaum.json", root, NOTICE), leak);
            assertFalse(problem.getMessage().contains("wizard") || problem.getMessage().contains("tc.page") || problem.getMessage().contains("Hourglasses"), leak);
            assertFalse(folder.exists(), leak);
        }
        JsonObject root = JsonParser.parseString(good.replace('\'', '"')).getAsJsonObject();
        root.getAsJsonArray("langFiles").add(json("{'mod':'Thaumcraft','repo':'GTNewHorizons/Thaumcraft','path':'p','ref':'1'}"));
        assertThrows(ThaumFiles.Problem.class, () -> rights.write(folder, "thaum.json", root, NOTICE));
    }

    @Test
    void theNoticeNamesEveryMod() throws Exception {
        String notice = new String(BookFiles.resource("thaum-notice.txt"), StandardCharsets.UTF_8);
        for (LexicaRights.Mod mod : ThaumRights.MODS) {
            for (String s : new String[] { mod.name, mod.author, mod.licenseUrl, mod.url }) assertTrue(notice.contains(s), s);
        }
        for (String name : ThaumRights.LEFT_OUT.values()) assertTrue(notice.contains(name), name);
    }
}
