package dev.gtnhplanner.calcoracle.books;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

class BookFilesTest {

    private static JsonObject json(String s) {
        return JsonParser.parseString(s.replace('\'', '"')).getAsJsonObject();
    }

    @Test
    void packInfoReadsTheUpdaterStamp() throws Exception {
        String mcmeta = "{'pack':{'description':'Guide'},'gtnh_resource_pack_updater':{'pack_version':'0.1.32','pack_game_version':'2.8.0'}}";
        Map<String, Object> info = BookFiles.packInfo(new ByteArrayInputStream(mcmeta.replace('\'', '"').getBytes(StandardCharsets.UTF_8)));
        assertEquals("0.1.32", info.get("version"));
        assertEquals("2.8.0", info.get("gameVersion"));
        assertEquals("Guide", info.get("description"));

        Map<String, Object> bare = BookFiles.packInfo(new ByteArrayInputStream("{}".getBytes(StandardCharsets.UTF_8)));
        assertNull(bare.get("version"));
        assertNull(bare.get("description"));
    }

    @Test
    void stripTreeDropsPositionsAndFrontMatter() {
        JsonObject tree = json("{'type':'root','position':{},'children':["
            + "{'type':'yaml','value':'title: x'},"
            + "{'type':'mdxJsxTextElement','position':{},'attributes':[{'name':'id','position':{},'value':{'value':'a','position':{}}}],'children':[]}"
            + "]}");
        BookFiles.stripTree(tree);
        assertEquals(json("{'type':'root','children':[{'type':'mdxJsxTextElement','attributes':[{'name':'id','value':{'value':'a'}}],'children':[]}]}"), tree);
    }

    @Test
    void attributesAndTags() {
        JsonObject tag = json("{'type':'mdxJsxFlowElement','attributes':[{'name':'id','value':'gregtech:x'},{'name':'n','value':{'value':'1+1'}},{'name':'flag','value':null}]}");
        assertTrue(BookFiles.isTag(tag));
        assertFalse(BookFiles.isTag(json("{'type':'paragraph'}")));
        assertEquals("gregtech:x", BookFiles.attr(tag, "id"));
        assertEquals("1+1", BookFiles.attr(tag, "n"));
        assertEquals("", BookFiles.attr(tag, "flag"));
        assertNull(BookFiles.attr(tag, "missing"));
    }

    @Test
    void firstHeadingIsPlainTextWithoutTags() {
        JsonObject tree = json("{'type':'root','children':[{'type':'paragraph','children':[{'type':'text','value':'intro'}]},"
            + "{'type':'heading','children':[{'type':'text','value':'Electric '},{'type':'strong','children':[{'type':'text','value':'Motor'}]}]},"
            + "{'type':'heading','children':[{'type':'text','value':'Second'}]}]}");
        assertEquals("Electric Motor", BookFiles.firstHeading(tree));
        assertNull(BookFiles.firstHeading(json("{'type':'root','children':[]}")));
    }

    @Test
    void formulasAreFoundAnywhereOnce() {
        JsonObject tree = json("{'type':'root','children':[{'type':'text','value':'It costs $5 or $$ x^2 $$, then $$x^2$$ and $$a\\nb$$.'},"
            + "{'type':'mdxJsxFlowElement','attributes':[{'name':'title','value':'Ratio ($$R$$)'},{'name':'n','value':{'value':'$1'}}]},"
            + "{'type':'text','value':'$$$$, $5 and $$open'}]}");
        assertEquals(Arrays.asList("x^2", "a\nb", "R"), new ArrayList<String>(BookFiles.formulas(tree)));
    }

    @Test
    void itemKeysMatchTheSite() {
        assertEquals("gregtech:gt.metaitem.01@32600", BookFiles.itemKey(" gregtech:gt.metaitem.01 ", 32600));
        assertEquals("minecraft:stone", BookFiles.itemKey("Minecraft:Stone", 0));
    }

    @Test
    void pageFilesStayInsideTheGuide() {
        assertEquals("pages/gtnh/machines/lv_motor.json", BookFiles.pageFile("gtnh", "machines/lv_motor"));
        assertEquals("pages/gtnh/a_b.json", BookFiles.pageFile("gtnh", "a b"));
        assertNull(BookFiles.pageFile("gtnh", "../secret"));
        assertNull(BookFiles.pageFile("gtnh", "a//b"));
    }

    @Test
    void assetsAreNamedByContent() {
        byte[] bytes = "png".getBytes(StandardCharsets.UTF_8);
        String sha1 = BookFiles.sha1(bytes);
        assertEquals(40, sha1.length());
        assertEquals("assets/" + sha1 + ".png", BookFiles.assetFile("gtnh:pics/Motor.PNG", bytes));
        assertEquals("assets/" + sha1, BookFiles.assetFile("noext", bytes));
        assertEquals("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", BookFiles.sha256(new byte[0]));
    }

    @Test
    void externalLinks() {
        assertTrue(BookFiles.isExternal("https://example.com"));
        assertTrue(BookFiles.isExternal("mailto:a@b"));
        assertTrue(BookFiles.isExternal("//cdn"));
        assertFalse(BookFiles.isExternal("machines/lv_motor.md"));
        assertFalse(BookFiles.isExternal("gtnh:index.md"));
    }

    @Test
    void frontMatterToJson() {
        Map<String, Object> fm = new LinkedHashMap<String, Object>();
        fm.put("title", "Motor");
        fm.put("position", Integer.valueOf(3));
        fm.put("hidden", Boolean.TRUE);
        fm.put("items", Arrays.asList("a", "b"));
        fm.put("none", null);
        assertEquals(json("{'title':'Motor','position':3,'hidden':true,'items':['a','b'],'none':null}"), BookFiles.toJson(fm));

        List<String> out = new ArrayList<String>();
        BookFiles.strings("x", out);
        BookFiles.strings(Arrays.asList("y", Integer.valueOf(1), Arrays.asList("z")), out);
        assertEquals(Arrays.asList("x", "y", "z"), out);
    }
}
