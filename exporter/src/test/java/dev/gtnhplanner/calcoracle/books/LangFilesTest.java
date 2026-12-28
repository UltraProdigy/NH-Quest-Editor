package dev.gtnhplanner.calcoracle.books;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

import org.junit.jupiter.api.Test;

class LangFilesTest {

    @Test
    void readsValuesAsWrittenTheLastOneWinning() throws Exception {
        String lang = "\ufeff# made up\r\na.b=One %d=two\r\n\r\nbad line\r\na.c=<IMG>x</IMG>Three\na.b=Four\n=no key";
        Map<String, String[]> out = new HashMap<String, String[]>();
        LangFiles.read(new ByteArrayInputStream(lang.getBytes(StandardCharsets.UTF_8)), "assets/x/lang/en_US.lang", out);
        assertEquals(2, out.size());
        assertArrayEquals(new String[] { "assets/x/lang/en_US.lang", "Four" }, out.get("a.b"));
        assertEquals("<IMG>x</IMG>Three", out.get("a.c")[1]);
    }

    @Test
    void theTagIsTheJarsVersion() {
        assertEquals("0.3.1-GTNH", LangFiles.ref("ThaumicMachina-0.3.1-GTNH.jar", "0.2.1"));
        assertEquals("1.0.32", LangFiles.ref("Applied-Energistics-2-NH-1.0.32.jar", "x"));
        assertEquals("2.0.1", LangFiles.ref("Avaritia-1.7.10-2.0.1.jar", "2.0.1"));
        assertEquals("5.09.55.104", LangFiles.ref("gregtech-5.09.55.104.jar", "x"));
        assertEquals("1.2", LangFiles.ref("nameless.jar", "1.2"));
        assertEquals("GTNewHorizons/Some-Mod", LangFiles.repo("https://github.com/GTNewHorizons/Some-Mod"));
        assertNull(LangFiles.repo("https://botaniamod.net"));
    }

    @Test
    void eachFileIsListedOnce() {
        LangFiles files = new LangFiles();
        assertEquals(0, files.add("a", "o/a", "assets/a/lang/en_US.lang", "1"));
        assertEquals(1, files.add("b", "o/b", "assets/b/lang/en_US.lang", "1"));
        assertEquals(0, files.add("a", "o/a", "assets/a/lang/en_US.lang", "1"));
        assertEquals("src/main/resources/assets/b/lang/en_US.lang", files.json().get(1).getAsJsonObject().get("path").getAsString());
    }
}
