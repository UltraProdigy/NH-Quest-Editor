package dev.gtnhplanner.calcoracle.books;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.File;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Every text here is made up. */
class LexicaRightsTest {

    static final byte[] PNG = { (byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 1, 2, 3 };
    static final byte[] NOTICE = "Made up by somebody.".getBytes(StandardCharsets.UTF_8);
    private static final String FORBIDDEN = "The made up wizard walks nine times around the old pond at night.";

    static final class FakeJars implements LexicaRights.Jars {

        final Map<String, Map<String, String>> langs = new HashMap<String, Map<String, String>>();
        final Map<String, byte[]> files = new HashMap<String, byte[]>();
        String elsewhere;

        FakeJars put(String mod, String... keysAndTexts) {
            Map<String, String> lang = langs.get(mod);
            if (lang == null) langs.put(mod, lang = new HashMap<String, String>());
            for (int i = 0; i < keysAndTexts.length; i += 2) lang.put(keysAndTexts[i], keysAndTexts[i + 1]);
            return this;
        }

        @Override
        public String version(String mod) {
            return langs.containsKey(mod) ? "1.0" : null;
        }

        @Override
        public Map<String, String> lang(String mod) throws Exception {
            if (langs.get(mod).isEmpty()) throw new ThaumFiles.Problem(mod + ": no lang file");
            return langs.get(mod);
        }

        @Override
        public boolean elsewhere(String key, Set<String> these) {
            return key.equals(elsewhere);
        }

        @Override
        public byte[] file(String mod, String path) {
            return files.get(mod + "/" + path);
        }
    }

    @TempDir
    Path dir;

    private final FakeJars jars = new FakeJars().put("Botania", "b.page", "A made up pond.", "b.both", "Both say this.")
        .put("MagicBees", "m.page", "Made up bees fly.", "b.both", "Both say this.").put("Thaumcraft", "t.page", FORBIDDEN);

    private static JsonObject json(String s) {
        return JsonParser.parseString(s.replace('\'', '"')).getAsJsonObject();
    }

    private static JsonObject add(LexicaRights rights, String key, String text) throws Exception {
        JsonObject o = ThaumFiles.textInfo(LexicaBook.TEXT, key, text, false);
        rights.add(o, key, text);
        o.remove("length");
        return o;
    }

    private File folder() {
        return new File(dir.toFile(), "lexica");
    }

    @Test
    void onlyTextsOfTheListedModsAreLetThrough() throws Exception {
        LexicaRights rights = new LexicaRights(jars);
        assertEquals(json("{'lang':'b.page','text':'A made up pond.'}"), add(rights, "b.page", "A made up pond."));
        assertEquals(json("{'lang':'m.page','text':'Made up bees fly.','by':'MagicBees'}"), add(rights, "m.page", "Made up bees fly."));
        assertEquals(json("{'lang':'b.page','text':'The pack says this.','edited':true}"), add(rights, "b.page", "The pack says this."));
        // Unknown, in two mods, Thaumcraft's key, Thaumcraft's words under Botania's key, and words without a key.
        assertEquals(json("{'lang':'x.page','withheld':true}"), add(rights, "x.page", "Whose is this?"));
        assertEquals(json("{'lang':'b.both','withheld':true}"), add(rights, "b.both", "Both say this."));
        assertEquals(json("{'lang':'t.page','withheld':true}"), add(rights, "t.page", "Something short."));
        assertTrue(add(rights, "b.page", "So: the MADE up&l wizard<br>walks nine times around, they say.").has("withheld"));
        assertEquals(json("{'literal':true,'withheld':true}"), add(rights, "Words where a key belongs", "Words where a key belongs"));
        assertEquals(json("{'literal':true}"), add(rights, " ", " "));
        // Another mod's text over Botania's key.
        jars.elsewhere = "b.page";
        assertTrue(add(rights, "b.page", "Another mod says this.").has("withheld"));
        assertEquals(json("{'lang':'b.page','text':'A made up pond.'}"), add(rights, "b.page", "A made up pond."));
        assertEquals(6, rights.withheld);
        assertEquals(1, rights.edited);
        assertEquals("{Botania=3, MagicBees=1}", rights.textsPerMod.toString());
        assertEquals("[Botania, MagicBees]", rights.sources().keySet().toString());
    }

    @Test
    void withoutThaumcraftsLangFileNothingIsWritten() {
        jars.langs.get("Thaumcraft").clear();
        assertThrows(ThaumFiles.Problem.class, () -> new LexicaRights(jars));
    }

    @Test
    void onlyListedPicturesAreCopiedUnchanged() throws Exception {
        jars.files.put("Botania/assets/botania/textures/gui/entries/flowers.png", PNG);
        jars.files.put("Botania/assets/botania/textures/gui/entries/baubles.png", PNG);
        LexicaRights rights = new LexicaRights(jars);
        JsonObject pictures = rights.pictures(Arrays.asList("botania:textures/gui/entries/flowers.png", "botania:textures/gui/entries/baubles.png"));
        assertEquals(json("{'botania:textures/gui/entries/flowers.png':'pictures/botania/gui/entries/flowers.png'}"), pictures);
        assertEquals(Collections.singletonMap("botania:textures/gui/entries/baubles.png", Integer.valueOf(1)), rights.picturesLeftOut);
        assertEquals(LexicaRights.PICTURES.size() - 1, rights.notes.size());
        rights.write(folder(), "lexica.json", new JsonObject(), NOTICE, Collections.<String>emptyList());
        assertArrayEquals(PNG, Files.readAllBytes(new File(folder(), "pictures/botania/gui/entries/flowers.png").toPath()));
        assertArrayEquals(NOTICE, Files.readAllBytes(new File(folder(), LexicaRights.NOTICE).toPath()));
        assertFalse(new File(folder(), "pictures/botania/gui/entries/baubles.png").exists());
    }

    @Test
    void whatIsNotAllowedIsFoundInTheOutput() throws Exception {
        List<String> read = Arrays.asList("A made up pond.", "Made up bees fly.");
        String[] bad = { "{'text':'A made up pond.'}", "{'lang':'b.page','text':'A made up lake.'}", "{'lang':'x.page','text':'A made up pond.'}",
            "{'lang':'m.page','text':'Made up bees fly.'}", "{'lang':'b.page','text':'A made up pond.','by':'MagicBees'}", "{'name':'A made up pond.'}",
            "{'caption':'Hm.'}", "{'name':'one<br>two'}", "{'name':'a b c d e f g h i'}", "{'name':'" + FORBIDDEN + "'}", "{'icon':'data:image/png;base64,x'}" };
        for (String leak : bad) {
            LexicaRights rights = new LexicaRights(jars);
            add(rights, "b.page", "A made up pond.");
            add(rights, "m.page", "Made up bees fly.");
            ThaumFiles.Problem problem = assertThrows(ThaumFiles.Problem.class, () -> rights.write(folder(), "lexica.json", json(leak), NOTICE, read), leak);
            assertFalse(problem.getMessage().contains("pond"), leak);
            assertFalse(folder().exists(), leak);
            rights.write(folder(), "lexica.json", json("{'a':[{'lang':'b.page','text':'A made up pond.'},{'lang':'m.page','text':'Made up bees fly.','by':'MagicBees'}]}"),
                NOTICE, read);
            BookFiles.deleteTree(folder());
        }
    }

    @Test
    void anyOtherFileIsFound() throws Exception {
        LexicaRights rights = new LexicaRights(jars);
        rights.write(folder(), "lexica.json", new JsonObject(), NOTICE, Collections.<String>emptyList());
        String[] names = { "pictures/botania/gui/entries/baubles.png", "pictures/thaumcraft/gui/book.png", "other.json", "pictures/botania/gui/lexicon.png", "NOTICE.txt" };
        String[] why = { "not a listed picture", "not a listed picture", "not a listed picture", "not a PNG", "not the notice" };
        for (int i = 0; i < names.length; i++) {
            File f = new File(folder(), names[i]);
            byte[] before = f.exists() ? Files.readAllBytes(f.toPath()) : null;
            f.getParentFile().mkdirs();
            Files.write(f.toPath(), i < 3 ? PNG : new byte[] { 1 });
            assertEquals(Collections.singletonList(names[i] + ": " + why[i]), rights.problems(folder(), "lexica.json", NOTICE, Collections.<String>emptyList()));
            if (before == null) f.delete();
            else Files.write(f.toPath(), before);
        }
    }

    @Test
    void theNoticeNamesEveryModAndPicture() throws Exception {
        String notice;
        try (InputStream in = LexicaRights.class.getResourceAsStream("/lexica-notice.txt")) {
            notice = new String(BookFiles.readAll(in), StandardCharsets.UTF_8);
        }
        for (LexicaRights.Mod mod : LexicaRights.MODS) for (String s : new String[] { mod.name, mod.author }) assertTrue(notice.contains(s), s);
        for (String picture : LexicaRights.PICTURES.keySet()) {
            String name = picture.substring(picture.lastIndexOf('/') + 1, picture.length() - 4);
            assertTrue(notice.matches("(?s).*\\b" + name + "\\b.*"), name);
        }
        assertEquals(33, LexicaRights.PICTURES.size());
    }
}
