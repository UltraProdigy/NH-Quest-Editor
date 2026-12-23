package dev.gtnhplanner.calcoracle.books;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.google.gson.JsonParser;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Every text here is made up. */
class ThaumFilesTest {

    private static final String GOOD = "{'format':'x','research':[{'key':'MADEUP','name':'A Made Up Entry','about':{'lang':'tc.research_text.MADEUP','length':40},"
        + "'iconTexture':'somemod:textures/misc/icon.png','pages':[{'t':'text','lang':'tc.research_page.MADEUP.1','length':312,'codes':{'BR':2}},"
        + "{'t':'crucible','recipes':[{'type':'crucible','out':{'item':'somemod:thing@3','nbt':'{a:1}'},'aspects':{'aqua':3}}]}]}]}";

    @TempDir
    Path dir;

    private void file(String name, String body) throws Exception {
        Path f = dir.resolve("thaum").resolve(name);
        Files.createDirectories(f.getParent());
        Files.write(f, body.replace('\'', '"').getBytes(StandardCharsets.UTF_8));
    }

    private List<String> problems(boolean textAllowed, String... texts) throws Exception {
        return ThaumFiles.problems(new File(dir.toFile(), "thaum"), textAllowed, Arrays.asList(texts));
    }

    @Test
    void factsPassTheCheck() throws Exception {
        file("thaum.json", GOOD);
        assertEquals(Collections.emptyList(), problems(false, "One made up sentence about nothing at all.", "Short"));
    }

    @Test
    void aPictureFileFailsWhateverTheSwitch() throws Exception {
        file("thaum.json", GOOD);
        file("assets/0123.png", "not really a picture");
        assertEquals(Collections.singletonList("assets/0123.png: not a JSON file".replace('/', File.separatorChar)), problems(false));
        assertEquals(1, problems(true).size());
    }

    @Test
    void aPictureUnderAnotherNameFails() throws Exception {
        file("picture.json", "\u0089PNG\r\n");
        file("inside.json", "{'icon':'data:image/png;base64,iVBORw0KGgo='}");
        List<String> found = problems(true);
        assertTrue(found.contains("inside.json.icon: a picture in a string"), found.toString());
        assertTrue(found.stream().anyMatch(p -> p.startsWith("picture.json: ")), found.toString());
    }

    @Test
    void aTextFieldFailsOnlyWhileTheSwitchIsOff() throws Exception {
        file("thaum.json", "{'research':[{'pages':[{'t':'text','text':'Hm.'}]}]}");
        assertEquals(Collections.singletonList("thaum.json.research[0].pages[0]: a \"text\" field"), problems(false));
        assertEquals(Collections.emptyList(), problems(true));
        for (String name : new String[] { "description", "Caption", "lore" }) {
            file("thaum.json", "{'" + name + "':1}");
            assertEquals(1, problems(false).size(), name);
        }
    }

    @Test
    void textInAnyOtherFieldFailsToo() throws Exception {
        file("thaum.json", "{'name':'one<BR>two'}");
        assertEquals(1, problems(false).size());
        file("thaum.json", "{'name':'a b c d e f g h i'}");
        assertEquals(Collections.singletonList("thaum.json.name: a string of 9 words"), problems(false));
        file("thaum.json", "{'name':'a b c d e f g h'}");
        assertEquals(Collections.emptyList(), problems(false));
        // Shorter, but one of the texts read.
        file("thaum.json", "{'name':'x: this is the made up text.'}");
        List<String> found = problems(false, "this is the made up text.");
        assertEquals(Collections.singletonList("thaum.json.name: a text of the book"), found);
        // As a key, which the report must not repeat either.
        file("thaum.json", "{'a b c d e f g h i':1}");
        found = problems(false);
        assertEquals(Collections.singletonList("thaum.json > key: a string of 9 words"), found);
    }

    @Test
    void textsAreDescribedNotCopied() {
        String text = "Made<BR>up \u00a7lwords\u00a7r <IMG>a:b.png:0:0:1:1:1</IMG><BR>here";
        assertEquals(
            JsonParser.parseString("{\"lang\":\"tc.research_page.X.1\",\"length\":" + text.length()
                + ",\"codes\":{\"BR\":2,\"IMG\":1,\"\u00a7l\":1,\"\u00a7r\":1}}"),
            ThaumFiles.textInfo("tc.research_page.X.1", text, false));
        // Words where a lang key belongs aren't written out.
        assertEquals(JsonParser.parseString("{\"literal\":true,\"length\":8}"), ThaumFiles.textInfo("Made up.", "Made up.", false));
        assertEquals("Made up.", ThaumFiles.textInfo("a.b", "Made up.", true).get("text").getAsString());
        assertFalse(ThaumBookExporter.EXPORT_PAGE_TEXT);
    }

    @Test
    void langKeys() {
        assertTrue(ThaumFiles.isLangKey("tc.research_page.ALCHEMY.1"));
        assertTrue(ThaumFiles.isLangKey("Automagy.research_page.@X-Y.2a"));
        assertFalse(ThaumFiles.isLangKey("ERROR: NO PAGE"));
        assertFalse(ThaumFiles.isLangKey("Word"));
        assertFalse(ThaumFiles.isLangKey("Ends."));
        assertFalse(ThaumFiles.isLangKey(null));
    }

    @Test
    void reasonsNeverQuoteAnotherException() {
        String reason = ThaumFiles.reason(new java.util.concurrent.ExecutionException(new IllegalStateException("made up page words")));
        assertTrue(reason.startsWith("IllegalStateException at ThaumFilesTest.reasonsNeverQuoteAnotherException:"), reason);
        assertFalse(reason.contains("made up"));
        assertEquals("ours", ThaumFiles.reason(new ThaumFiles.Problem("ours")));
    }
}
