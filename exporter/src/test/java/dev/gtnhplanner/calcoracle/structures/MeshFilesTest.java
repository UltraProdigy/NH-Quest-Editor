package dev.gtnhplanner.calcoracle.structures;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.awt.image.BufferedImage;
import java.io.File;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import dev.gtnhplanner.calcoracle.books.ThaumRights;

/** Every quad, sprite and pixel here is made up. */
class MeshFilesTest {

    /** The top face of a full block, wound as the game winds it (counter-clockwise seen from above). */
    private static MeshFiles.Quad top(String sprite, int rgba) {
        return new MeshFiles.Quad(new float[] { 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0 }, new float[] { 0, 0, 0, 1, 1, 1, 1, 0 },
            new int[] { rgba, rgba, rgba, rgba }, sprite, 0);
    }

    private static int[] pixels(int n, int argb) {
        int[] p = new int[n];
        Arrays.fill(p, argb);
        return p;
    }

    @Test
    void facesAreFoundFromPositionsAndWinding() {
        assertEquals(2, top(null, -1).face);
        // The same square wound the other way faces into the block: no face to cull by.
        assertEquals(0, new MeshFiles.Quad(new float[] { 0, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1 }, new float[8], new int[4], null, 0).face);
        // Bottom, wound counter-clockwise seen from below.
        assertEquals(1, new MeshFiles.Quad(new float[] { 0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1 }, new float[8], new int[4], null, 0).face);
        // West side; and one inset a little lies on no face.
        assertEquals(5, new MeshFiles.Quad(new float[] { 0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0 }, new float[8], new int[4], null, 0).face);
        assertEquals(0, new MeshFiles.Quad(new float[] { 0.1f, 0, 0, 0.1f, 0, 1, 0.1f, 1, 1, 0.1f, 1, 0 }, new float[8], new int[4], null, 0).face);
    }

    @Test
    void farPositionsAndStrayUvsAreClampedAndNoted() {
        MeshFiles.Quad q = new MeshFiles.Quad(new float[] { 40, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 }, new float[] { 1.5f, 0, 0, 0, 0, 0, 0, 0 }, new int[4], null, 0);
        assertTrue(q.clamped);
        assertEquals(Short.MAX_VALUE, q.xyz[0]);
        assertEquals(65535, q.uv[0]);
        assertFalse(top(null, -1).clamped);
    }

    @Test
    void equalQuadsGiveEqualMeshes() {
        MeshFiles.Mesh a = new MeshFiles.Mesh(Collections.singletonList(top("00112233445566aa", 0xFFFFFFFF)));
        MeshFiles.Mesh b = new MeshFiles.Mesh(Collections.singletonList(top("00112233445566aa", 0xFFFFFFFF)));
        MeshFiles.Mesh c = new MeshFiles.Mesh(Collections.singletonList(top("00112233445566aa", 0xCCCCCCFF)));
        assertEquals(a.id, b.id);
        assertNotEquals(a.id, c.id);
        assertTrue(a.id.matches("[0-9a-f]{16}"));
    }

    @Test
    void aBundleHoldsItsSpritesAndQuadsAsDocumented() throws Exception {
        MeshFiles.Mesh one = new MeshFiles.Mesh(Arrays.asList(top("00112233445566aa", 0x11223344), top(null, -1)));
        MeshFiles.Mesh two = new MeshFiles.Mesh(Collections.singletonList(top("ffeeddccbbaa9988", -1)));
        byte[] b = MeshFiles.bundle(Arrays.asList(one, two));
        assertEquals(8 + 2 * 8 + 2 * 4 + 3 * MeshFiles.QUAD_BYTES, b.length);
        MeshFiles.Read r = MeshFiles.read(b);
        assertEquals(Arrays.asList("00112233445566aa", "ffeeddccbbaa9988"), r.sprites);
        assertArrayEquals(new int[] { 2, 1 }, r.quads);
        assertEquals(0, r.badSprites);
        ByteBuffer bb = ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN);
        int q = 8 + 16 + 8;
        assertEquals(0, bb.getShort(q));
        assertEquals(2, bb.get(q + 2));
        // First corner: 0, 1024, 0, uv 0, 0, colour bytes r, g, b, a.
        assertEquals(1024, bb.getShort(q + 4 + 2));
        assertEquals(0x11, b[q + 4 + 10]);
        assertEquals(0x44, b[q + 4 + 13]);
        assertEquals(MeshFiles.NONE, bb.getShort(q + MeshFiles.QUAD_BYTES) & 0xFFFF);
        assertTrue(MeshFiles.bundleName(b).matches("meshes/[0-9a-f]{16}\\.bin"));
        assertThrows(IllegalArgumentException.class, () -> MeshFiles.read(Arrays.copyOf(b, b.length - 1)));
    }

    @Test
    void theMeanColourWeighsByAlpha() {
        int[] p = { 0xFFFF0000, 0x00FFFFFF, 0xFF0000FF, 0x80000000 };
        int avg = MeshFiles.average(p);
        // Red and blue fully, black half: the invisible white counts for nothing.
        assertEquals(255 * 255 / 638 * 0x10001, avg >>> 8);
        assertEquals((255 + 255 + 128) / 4, avg & 255);
        assertEquals(0, MeshFiles.average(new int[] { 0, 0x00FF0000 }));
    }

    @Test
    void artOfKeptOutModsAndUnknownFilesIsWithheld() {
        assertEquals("Thaumcraft", MeshFiles.withheld("thaumcraft:crystal", Collections.<String>emptySet(), null));
        assertEquals("Thaumcraft", MeshFiles.withheld("somemod:crystal", new HashSet<String>(Arrays.asList("somemod", "thaumcraft")), null));
        assertEquals("Tainted Magic", MeshFiles.withheld("TaintedMagic:block", Collections.singleton("taintedmagic"), null));
        assertEquals("Automagy", MeshFiles.withheld("somemod:copy", Collections.singleton("somemod"), "Automagy"));
        assertEquals(MeshFiles.UNKNOWN, MeshFiles.withheld("somemod:generated", Collections.<String>emptySet(), null));
        assertNull(MeshFiles.withheld("somemod:casing", Collections.singleton("somemod"), null));
        assertNull(MeshFiles.withheld("stone", Collections.<String>emptySet(), null));
    }

    @Test
    void everyModTheThaumonomiconLeavesOutKeepsItsArtOut() {
        assertEquals(ThaumRights.LEFT_OUT.size(), MeshFiles.KEPT_OUT.size());
        for (Map.Entry<String, String> e : ThaumRights.LEFT_OUT.entrySet()) {
            String id = e.getKey().toLowerCase(Locale.ROOT);
            assertEquals(e.getValue(), MeshFiles.withheld(id + ":block", Collections.singleton(id), null));
            assertEquals(e.getValue(), MeshFiles.withheld(id + ":block", Collections.<String>emptySet(), null));
            assertEquals(e.getValue(), MeshFiles.withheld("somemod:block", Collections.singleton(id), null));
        }
        assertEquals("Extra Utilities", MeshFiles.withheld("extrautils:spike_base_diamond", Collections.singleton("extrautilities"), null));
        assertEquals("Extra Utilities", MeshFiles.withheld("extrautils:spike_side_diamond", Collections.<String>emptySet(), null));
        assertEquals("Railcraft", MeshFiles.withheld("railcraft:firebox", Collections.<String>emptySet(), null));
    }

    @Test
    void aWithheldSpriteKeepsNoPixels() {
        MeshFiles.Sprite s = MeshFiles.sprite("thaumcraft:crystal", 2, 2, new int[][] { pixels(4, 0xFF336699) }, null, "Thaumcraft");
        assertNull(s.frames);
        assertEquals(0x336699FF, s.avg);
        assertEquals("Thaumcraft", MeshFiles.spriteJson(s).get("withheld").getAsString());
        assertFalse(MeshFiles.spriteJson(s).has("sheet"));
        // The same pixels under another name are the same sprite; withheld once, withheld for good.
        MeshFiles.Shared shared = new MeshFiles.Shared();
        MeshFiles.Sprite open = MeshFiles.sprite("somemod:copy", 2, 2, new int[][] { pixels(4, 0xFF336699) }, null, null);
        shared.sprite(open);
        shared.sprite(s);
        assertEquals(s.id, open.id);
        assertEquals("Thaumcraft", shared.sprites.get(s.id).withheld);
        assertNull(shared.sprites.get(s.id).frames);
    }

    @Test
    void spritesArePackedInOrderOnShelves() {
        List<MeshFiles.Sprite> order = new ArrayList<MeshFiles.Sprite>();
        for (int i = 0; i < 40; i++) order.add(MeshFiles.sprite("m:s" + i, 16, 16, new int[][] { pixels(256, 0xFF000000 | i) }, null, null));
        order.add(MeshFiles.sprite("m:big", 1024, 16, new int[][] { pixels(1024 * 16, -1) }, null, null));
        order.add(MeshFiles.sprite("m:kept", 16, 16, new int[][] { pixels(256, -2) }, null, "Thaumcraft"));
        List<int[]> sheets = MeshFiles.pack(order);
        assertEquals(2, sheets.size());
        assertEquals(16, order.get(1).x);
        assertEquals(0, order.get(32).x);
        assertEquals(16, order.get(32).y);
        assertArrayEquals(new int[] { 512, 32 }, sheets.get(0));
        assertEquals(1, order.get(40).sheet);
        assertArrayEquals(new int[] { 1024, 16 }, sheets.get(1));
        assertEquals(-1, order.get(41).sheet);
    }

    @Test
    void aTallStripFoldsIntoColumns() {
        int[][] frames = new int[64][];
        int[][] anim = new int[64][];
        for (int i = 0; i < 64; i++) {
            frames[i] = pixels(256, 0xFF00FF00 | i);
            anim[i] = new int[] { i, 2 };
        }
        MeshFiles.Sprite strip = MeshFiles.sprite("m:water", 16, 16, frames, anim, null);
        // 64 frames of 16 px are 1024 px tall: two columns of 32.
        assertArrayEquals(new int[] { 32, 512 }, MeshFiles.pack(Collections.singletonList(strip)).get(0));
        JsonObject j = MeshFiles.spriteJson(strip);
        assertEquals(2, j.get("cols").getAsInt());
        assertEquals(2, j.get("ticks").getAsInt());
        assertEquals(64, j.get("frames").getAsInt());
        anim[1] = new int[] { 5, 9 };
        assertEquals(9, MeshFiles.spriteJson(MeshFiles.sprite("m:water", 16, 16, frames, anim, null)).getAsJsonArray("anim").get(1).getAsJsonArray().get(1).getAsInt());
    }

    @Test
    void writtenGeometryChecksOutAndHoldsNoWithheldPixels(@TempDir File tmp) throws Exception {
        MeshFiles.Shared shared = new MeshFiles.Shared();
        MeshFiles.Sprite open = MeshFiles.sprite("m:casing", 2, 2, new int[][] { pixels(4, 0xFF102030) }, null, null);
        MeshFiles.Sprite kept = MeshFiles.sprite("thaumcraft:jar", 2, 2, new int[][] { pixels(4, 0xFF405060) }, null, "Thaumcraft");
        shared.sprite(open);
        shared.sprite(kept);
        MeshFiles.Mesh a = new MeshFiles.Mesh(Collections.singletonList(top(open.id, -1)));
        MeshFiles.Mesh b = new MeshFiles.Mesh(Collections.singletonList(top(kept.id, -1)));
        shared.item("m:casing", a);
        shared.item("thaumcraft:jar", b);
        byte[] bundle = MeshFiles.bundle(Collections.singletonList(a));
        File dir = new File(tmp, "structures");
        dir.mkdirs();
        long[] written = MeshFiles.write(dir, Collections.singletonList(bundle), shared);
        assertTrue(written[0] >= 5);
        List<String> problems = new ArrayList<String>();
        MeshFiles.problems(dir, Collections.singletonMap(MeshFiles.bundleName(bundle), Integer.valueOf(1)), problems);
        assertEquals(Collections.<String>emptyList(), problems);
        JsonObject sprites = JsonParser.parseString(new String(Files.readAllBytes(new File(dir, "sprites.json").toPath()), StandardCharsets.UTF_8)).getAsJsonObject();
        assertEquals(1, sprites.getAsJsonArray("sheets").size());
        assertEquals("Thaumcraft", sprites.getAsJsonObject("sprites").getAsJsonObject(kept.id).get("withheld").getAsString());
        BufferedImage sheet = ImageIO.read(new File(dir, sprites.getAsJsonArray("sheets").get(0).getAsString()));
        assertEquals(2, sheet.getWidth());
        for (int y = 0; y < sheet.getHeight(); y++) {
            for (int x = 0; x < sheet.getWidth(); x++) assertEquals(0xFF102030, sheet.getRGB(x, y));
        }
        JsonObject items = JsonParser.parseString(new String(Files.readAllBytes(new File(dir, "items.json").toPath()), StandardCharsets.UTF_8)).getAsJsonObject();
        assertEquals(2, items.getAsJsonObject("items").size());

        File again = new File(tmp, "again");
        again.mkdirs();
        MeshFiles.write(again, Collections.singletonList(bundle), shared);
        for (String f : new String[] { "sprites.json", "items.json" }) {
            assertArrayEquals(Files.readAllBytes(new File(dir, f).toPath()), Files.readAllBytes(new File(again, f).toPath()));
        }

        Files.write(new File(dir, "meshes/0000000000000000.bin").toPath(), new byte[] { 1 });
        new File(dir, sprites.getAsJsonArray("sheets").get(0).getAsString()).delete();
        problems.clear();
        MeshFiles.problems(dir, Collections.singletonMap("meshes/1111111111111111.bin", Integer.valueOf(1)), problems);
        assertTrue(problems.stream().anyMatch(p -> p.contains("0000000000000000.bin is not listed")), problems.toString());
        assertTrue(problems.stream().anyMatch(p -> p.contains("1111111111111111.bin is missing")), problems.toString());
        assertTrue(problems.stream().anyMatch(p -> p.contains(".png is missing")), problems.toString());
    }
}
