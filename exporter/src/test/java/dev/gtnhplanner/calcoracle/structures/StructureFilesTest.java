package dev.gtnhplanner.calcoracle.structures;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Every block, item and structure here is made up. */
class StructureFilesTest {

    private static final Object CASING = new Object(), HATCH = new Object(), COIL = new Object();

    private static StructureFiles.Placed at(int x, int y, int z, String block, int meta, Object element) {
        return new StructureFiles.Placed(x, y, z, block, meta, block + (meta == 0 ? "" : "@" + meta), element);
    }

    /** A 3-wide ring of casings round the controller, one hatch, and a coil layer of the given meta above. */
    private static List<StructureFiles.Placed> furnace(int coilMeta, int height) {
        List<StructureFiles.Placed> out = new ArrayList<StructureFiles.Placed>();
        out.add(new StructureFiles.Placed(0, 0, 0, "mod:machine", 0, "mod:machine@1000", null));
        for (int x = -1; x <= 1; x++) {
            for (int z = 0; z <= 2; z++) {
                if (x == 0 && z == 0) continue;
                out.add(at(x, 0, z, x == 1 && z == 2 ? "mod:hatch" : "mod:casing", 0, x == 1 && z == 2 ? HATCH : CASING));
            }
        }
        for (int y = 1; y <= height; y++) out.add(at(0, y, 1, "mod:coil", coilMeta, COIL));
        return out;
    }

    private static Map<String, Integer> ch(String name, int v) {
        return Collections.singletonMap(name, Integer.valueOf(v));
    }

    @Test
    void blocksRoundTripWithNegativeCoordinatesAndNoElement() throws Exception {
        int[] values = {-1, 0, 2, 0, StructureFiles.NO_ELEMENT, 300, -200, 32767, 65535, 0};
        String b64 = StructureFiles.encode(values);
        assertArrayEquals(values, StructureFiles.decode(b64));
        assertEquals(values.length / 5 * StructureFiles.BLOCK_BYTES, java.util.Base64.getDecoder().decode(b64).length);
        assertThrows(StructureFiles.Problem.class, () -> StructureFiles.encode(new int[] {40000, 0, 0, 0, 0}));
        assertThrows(StructureFiles.Problem.class, () -> StructureFiles.encode(new int[] {0, 0, 0, -1, 0}));
    }

    @Test
    void shapesAreSortedAndIndexedInFirstUseOrder() throws Exception {
        List<StructureFiles.Placed> blocks = furnace(0, 2);
        Collections.reverse(blocks);
        StructureFiles.Assembled a = StructureFiles.assemble(Collections.singletonList(new StructureFiles.Shape(1, ch("x", 1), blocks)));
        int[] v = StructureFiles.decode(a.shapes.get(0).getAsJsonObject().get("blocks").getAsString());
        // y, then z, then x: the first block is the lowest, frontmost, leftmost one.
        assertArrayEquals(new int[] {-1, 0, 0}, Arrays.copyOfRange(v, 0, 3));
        assertEquals("mod:casing", a.palette.get(0).getAsJsonObject().get("block").getAsString());
        assertEquals("mod:machine@1000", a.palette.get(1).getAsJsonObject().get("item").getAsString());
        assertEquals(StructureFiles.NO_ELEMENT, v[5 + 4]);
        assertEquals(Arrays.asList(CASING, HATCH, COIL), a.elements);
        assertEquals(1, a.shapes.get(0).getAsJsonObject().getAsJsonObject("ch").get("x").getAsInt());
        assertEquals(blocks.size(), a.blocks);
    }

    @Test
    void anEqualShapeIsWrittenAsAReference() throws Exception {
        List<StructureFiles.Shape> shapes = new ArrayList<StructureFiles.Shape>();
        shapes.add(new StructureFiles.Shape(1, Collections.<String, Integer>emptyMap(), furnace(0, 2)));
        shapes.add(new StructureFiles.Shape(2, Collections.<String, Integer>emptyMap(), furnace(1, 2)));
        shapes.add(new StructureFiles.Shape(1, ch("height", 2), furnace(0, 2)));
        shapes.add(new StructureFiles.Shape(1, ch("height", 3), furnace(0, 3)));
        StructureFiles.Assembled a = StructureFiles.assemble(shapes);
        JsonArray s = a.shapes;
        assertTrue(s.get(0).getAsJsonObject().has("blocks"));
        assertEquals(0, s.get(2).getAsJsonObject().get("as").getAsInt());
        assertFalse(s.get(2).getAsJsonObject().has("blocks"));
        assertFalse(s.get(0).getAsJsonObject().has("ch"));
        // Two coils: meta 0 and 1.
        assertEquals(5, a.palette.size());
        assertEquals(furnace(0, 2).size(), a.shared);
    }

    @Test
    void aShapeHoldingAnEarlierOneIsWrittenAsItsChanges() throws Exception {
        List<StructureFiles.Shape> shapes = new ArrayList<StructureFiles.Shape>();
        shapes.add(new StructureFiles.Shape(1, Collections.<String, Integer>emptyMap(), furnace(0, 2)));
        shapes.add(new StructureFiles.Shape(2, Collections.<String, Integer>emptyMap(), furnace(1, 2)));
        shapes.add(new StructureFiles.Shape(1, ch("height", 3), furnace(0, 3)));
        shapes.add(new StructureFiles.Shape(1, ch("height", 4), furnace(0, 4)));
        shapes.add(new StructureFiles.Shape(1, ch("height", 1), furnace(1, 1)));
        StructureFiles.Assembled a = StructureFiles.assemble(shapes);
        JsonArray s = a.shapes;
        // Coil swap: two changed blocks against the first.
        assertEquals(0, s.get(1).getAsJsonObject().get("from").getAsInt());
        assertEquals(2, StructureFiles.decode(s.get(1).getAsJsonObject().get("set").getAsString()).length / 5);
        // One taller: one block added to the nearest.
        assertEquals(2, s.get(3).getAsJsonObject().get("from").getAsInt());
        assertEquals(1, StructureFiles.decode(s.get(3).getAsJsonObject().get("set").getAsString()).length / 5);
        // Smaller than every earlier one: written whole.
        assertTrue(s.get(4).getAsJsonObject().has("blocks"));
        assertEquals(furnace(0, 2).size() + 2 + 1 + 1 + furnace(1, 1).size(), a.blocks);
        for (int i = 0; i < shapes.size(); i++) {
            StructureFiles.Assembled alone = StructureFiles.assemble(Collections.singletonList(shapes.get(i)));
            int[] want = StructureFiles.decode(alone.shapes.get(0).getAsJsonObject().get("blocks").getAsString());
            int[] got = StructureFiles.blocksOf(s, i);
            assertEquals(want.length, got.length, "shape " + i);
            for (int j = 0; j < got.length; j += 5) {
                assertArrayEquals(Arrays.copyOfRange(want, j, j + 3), Arrays.copyOfRange(got, j, j + 3), "shape " + i);
                assertEquals(alone.palette.get(want[j + 3]), a.palette.get(got[j + 3]), "shape " + i);
            }
        }
    }

    @Test
    void elementsMappedToAnotherBecomeOne() throws Exception {
        StructureFiles.Shape s = new StructureFiles.Shape(1, Collections.<String, Integer>emptyMap(), furnace(0, 2));
        Map<Object, Object> canon = new java.util.IdentityHashMap<Object, Object>();
        canon.put(HATCH, CASING);
        StructureFiles.Assembled a = StructureFiles.assemble(Collections.singletonList(StructureFiles.withElements(s, canon)));
        assertEquals(Arrays.asList(CASING, COIL), a.elements);
        assertEquals(s.size(), StructureFiles.blocksOf(a.shapes, 0).length / 5);
    }

    @Test
    void buildsAreComparedByPositionsAndBlocks() {
        StructureFiles.Shape a = new StructureFiles.Shape(1, Collections.<String, Integer>emptyMap(), furnace(0, 2));
        StructureFiles.Shape coil = new StructureFiles.Shape(2, Collections.<String, Integer>emptyMap(), furnace(1, 2));
        StructureFiles.Shape taller = new StructureFiles.Shape(1, ch("height", 3), furnace(0, 3));
        assertTrue(StructureFiles.sameBuild(a, new StructureFiles.Shape(5, ch("c", 9), furnace(0, 2))));
        assertFalse(StructureFiles.sameBuild(a, coil));
        assertTrue(StructureFiles.samePositions(a, coil));
        assertFalse(StructureFiles.samePositions(a, taller));
    }

    @Test
    void hintsAreReadWithoutFormattingCodes() {
        Map<Integer, String> hints = StructureFiles.hints(new String[] {
            "\u00a76Hint 1 dot:\u00a7r Input Bus, Energy Hatch", "Some other line", "Hint 2 dot: ", "Hint 12 dot: Muffler Hatch", null});
        Map<Integer, String> want = new TreeMap<Integer, String>();
        want.put(Integer.valueOf(1), "Input Bus, Energy Hatch");
        want.put(Integer.valueOf(12), "Muffler Hatch");
        assertEquals(want, hints);
        assertTrue(StructureFiles.hints(null).isEmpty());
    }

    private static List<StructureFiles.Entry> entries() throws Exception {
        List<StructureFiles.Entry> out = new ArrayList<StructureFiles.Entry>();
        String[] ids = {"sl:mod.TileAltar", "gt:10", "gt:2", "gt:1000"};
        for (int i = 0; i < ids.length; i++) {
            StructureFiles.Assembled a = StructureFiles.assemble(
                Collections.singletonList(new StructureFiles.Shape(1, Collections.<String, Integer>emptyMap(), furnace(i % 2, 1 + i))));
            JsonObject o = new JsonObject();
            o.addProperty("tiers", Integer.valueOf(1));
            o.add("channels", new JsonObject());
            o.add("palette", a.palette);
            o.add("shapes", a.shapes);
            JsonArray elements = new JsonArray();
            for (int e = 0; e < a.elements.size(); e++) elements.add(new JsonObject());
            o.add("elements", elements);
            o.add("hints", new JsonObject());
            out.add(new StructureFiles.Entry(ids[i], "mod:machine@" + i, o));
        }
        return out;
    }

    private static Map<String, String> versions() {
        return Collections.singletonMap("structurelib", "9.9.9");
    }

    @Test
    void theSamePackGivesTheSameBytes(@TempDir File tmp) throws Exception {
        File one = new File(tmp, "one"), two = new File(tmp, "two");
        List<StructureFiles.Entry> e = entries();
        int[] written = StructureFiles.write(one, e, versions());
        Collections.reverse(e);
        StructureFiles.write(two, e, versions());
        assertEquals(5, written[0]);
        byte[] index = Files.readAllBytes(new File(one, "index.json").toPath());
        assertArrayEquals(index, Files.readAllBytes(new File(two, "index.json").toPath()));
        JsonObject o = JsonParser.parseString(new String(index, StandardCharsets.UTF_8)).getAsJsonObject();
        assertEquals(StructureFiles.FORMAT, o.get("format").getAsString());
        assertEquals("9.9.9", o.getAsJsonObject("versions").get("structurelib").getAsString());
        List<String> order = new ArrayList<String>();
        for (com.google.gson.JsonElement x : o.getAsJsonArray("structures")) {
            JsonObject s = x.getAsJsonObject();
            order.add(s.get("id").getAsString());
            byte[] b = Files.readAllBytes(new File(one, s.get("file").getAsString()).toPath());
            assertEquals(StructureFiles.fileName(b), s.get("file").getAsString());
            assertArrayEquals(b, Files.readAllBytes(new File(two, s.get("file").getAsString()).toPath()));
        }
        assertEquals(Arrays.asList("gt:2", "gt:10", "gt:1000", "sl:mod.TileAltar"), order);
        assertEquals(Collections.<String>emptyList(), StructureFiles.problems(one));
    }

    @Test
    void guideScenesAreListedApart(@TempDir File tmp) throws Exception {
        File dir = new File(tmp, "structures");
        List<StructureFiles.Entry> e = entries();
        StructureFiles.Entry first = e.get(0);
        e.add(new StructureFiles.Entry("guide:mod:a/b.snbt", null, first.content, null, "ab12"));
        StructureFiles.write(dir, e, versions());
        JsonObject o = JsonParser.parseString(new String(Files.readAllBytes(new File(dir, "index.json").toPath()), StandardCharsets.UTF_8)).getAsJsonObject();
        assertEquals(4, o.getAsJsonArray("structures").size());
        JsonObject scene = o.getAsJsonArray("scenes").get(0).getAsJsonObject();
        assertEquals("guide:mod:a/b.snbt", scene.get("id").getAsString());
        assertEquals("ab12", scene.get("sha1").getAsString());
        assertEquals(Collections.<String>emptyList(), StructureFiles.problems(dir));
    }

    @Test
    void guideBlockTagsBecomeItemKeys() {
        java.util.Set<String> keys = new java.util.TreeSet<String>();
        GuideScenes.blockTags("<Block id=\"gregtech:gt.blockcasings2:5\" /> <Block id=\"minecraft:furnace\" p:facing=\"north\"/> <Block id=\"Mod:Thing\" meta={3} />", keys);
        assertEquals(new java.util.TreeSet<String>(Arrays.asList("gregtech:gt.blockcasings2@5", "minecraft:furnace", "mod:thing@3")), keys);
    }

    @Test
    void writingEmptiesTheFolderFirst(@TempDir File tmp) throws Exception {
        File dir = new File(tmp, "structures");
        new File(dir, "s").mkdirs();
        Files.write(new File(dir, "s/old.json").toPath(), "{}".getBytes(StandardCharsets.UTF_8));
        StructureFiles.write(dir, entries(), versions());
        assertFalse(new File(dir, "s/old.json").exists());
        assertEquals(Collections.<String>emptyList(), StructureFiles.problems(dir));
    }

    @Test
    void twoStructuresWithOneNameAreRefused(@TempDir File tmp) throws Exception {
        List<StructureFiles.Entry> e = entries();
        e.add(e.get(0));
        assertThrows(StructureFiles.Problem.class, () -> StructureFiles.write(new File(tmp, "s"), e, versions()));
    }

    @Test
    void theCheckFindsBrokenOutput(@TempDir File tmp) throws Exception {
        File dir = new File(tmp, "structures");
        StructureFiles.write(dir, entries(), versions());
        File[] files = new File(dir, "s").listFiles();
        Arrays.sort(files);

        Files.write(new File(dir, "s/0000000000000000.json").toPath(), "{}".getBytes(StandardCharsets.UTF_8));
        Files.write(new File(dir, "notes.txt").toPath(), "x".getBytes(StandardCharsets.UTF_8));
        String text = new String(Files.readAllBytes(files[0].toPath()), StandardCharsets.UTF_8);
        JsonObject o = JsonParser.parseString(text).getAsJsonObject();
        o.add("palette", new JsonArray());
        Files.write(files[0].toPath(), StructureFiles.bytes(o));
        JsonObject refs = JsonParser.parseString(new String(Files.readAllBytes(files[1].toPath()), StandardCharsets.UTF_8)).getAsJsonObject();
        JsonObject forward = new JsonObject();
        forward.addProperty("tier", Integer.valueOf(2));
        forward.addProperty("from", Integer.valueOf(5));
        forward.addProperty("set", refs.getAsJsonArray("shapes").get(0).getAsJsonObject().get("blocks").getAsString());
        refs.getAsJsonArray("shapes").add(forward);
        JsonObject both = new JsonObject();
        both.addProperty("tier", Integer.valueOf(3));
        both.addProperty("as", Integer.valueOf(0));
        both.addProperty("blocks", "");
        refs.getAsJsonArray("shapes").add(both);
        Files.write(files[1].toPath(), StructureFiles.bytes(refs));
        List<String> problems = StructureFiles.problems(dir);
        assertTrue(problems.stream().anyMatch(p -> p.contains("shape 1 refers to 5")), problems.toString());
        assertTrue(problems.stream().anyMatch(p -> p.contains("shape 2 is not one of")), problems.toString());
        assertTrue(problems.stream().anyMatch(p -> p.contains("0000000000000000.json is not listed")), problems.toString());
        assertTrue(problems.stream().anyMatch(p -> p.contains("notes.txt doesn't belong")), problems.toString());
        assertTrue(problems.stream().anyMatch(p -> p.contains("doesn't match its bytes")), problems.toString());
        assertTrue(problems.stream().anyMatch(p -> p.contains("outside the palette")), problems.toString());

        Files.delete(new File(dir, "index.json").toPath());
        assertEquals(Collections.singletonList("index.json is missing or not JSON"), StructureFiles.problems(dir));
    }

    /** furnace() with a mesh per block: its block name, and "lit" for the coil at the given height. */
    private static List<StructureFiles.Placed> meshed(List<StructureFiles.Placed> blocks, int litAt) {
        List<StructureFiles.Placed> out = new ArrayList<StructureFiles.Placed>();
        for (StructureFiles.Placed p : blocks) {
            String mesh = p.y == litAt && p.block.equals("mod:coil") ? "lit" : p.block;
            out.add(new StructureFiles.Placed(p.x, p.y, p.z, p.block, p.meta, p.item, p.element, mesh));
        }
        return out;
    }

    @Test
    void meshesFollowTheShapesTheyBelongTo() throws Exception {
        List<StructureFiles.Shape> shapes = new ArrayList<StructureFiles.Shape>();
        shapes.add(new StructureFiles.Shape(1, Collections.<String, Integer>emptyMap(), meshed(furnace(0, 2), 2)));
        shapes.add(new StructureFiles.Shape(1, ch("height", 3), meshed(furnace(0, 3), 3)));
        shapes.add(new StructureFiles.Shape(1, ch("height", 2), meshed(furnace(0, 2), 2)));
        StructureFiles.Assembled a = StructureFiles.assemble(shapes);
        assertEquals(Arrays.asList("lit", "mod:casing", "mod:coil", "mod:hatch", "mod:machine"), a.meshes);
        JsonArray s = a.shapes;
        assertTrue(s.get(0).getAsJsonObject().has("mesh"));
        // Taller: the new top coil is lit and the one below no longer is; nothing else changed.
        assertEquals(0, s.get(1).getAsJsonObject().get("from").getAsInt());
        assertEquals(0, s.get(2).getAsJsonObject().get("as").getAsInt());
        assertEquals(16, java.util.Base64.getDecoder().decode(s.get(1).getAsJsonObject().get("meshSet").getAsString()).length);
        for (int i = 0; i < shapes.size(); i++) {
            int[] blocks = StructureFiles.blocksOf(s, i), mesh = StructureFiles.meshesOf(s, i);
            assertEquals(blocks.length / 5, mesh.length, "shape " + i);
            for (int k = 0; k < mesh.length; k++) {
                String block = a.palette.get(blocks[k * 5 + 3]).getAsJsonObject().get("block").getAsString();
                boolean lit = block.equals("mod:coil") && blocks[k * 5 + 1] == (i == 1 ? 3 : 2);
                assertEquals(lit ? "lit" : block, a.meshes.get(mesh[k]), "shape " + i + " block " + k);
            }
        }
        assertEquals(null, StructureFiles.meshesOf(StructureFiles.assemble(Collections.singletonList(
            new StructureFiles.Shape(1, Collections.<String, Integer>emptyMap(), furnace(0, 1)))).shapes, 0));
    }

    @Test
    void structuresWithGeometryCheckOut(@TempDir File tmp) throws Exception {
        MeshFiles.Shared shared = new MeshFiles.Shared();
        MeshFiles.Sprite sprite = MeshFiles.sprite("mod:casing", 1, 1, new int[][] { { 0xFF808080 } }, null, null);
        shared.sprite(sprite);
        MeshFiles.Mesh cube = new MeshFiles.Mesh(Collections.singletonList(new MeshFiles.Quad(
            new float[] { 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0 }, new float[8], new int[] { -1, -1, -1, -1 }, sprite.id, 0)));
        List<StructureFiles.Placed> blocks = new ArrayList<StructureFiles.Placed>();
        for (StructureFiles.Placed p : furnace(0, 2)) blocks.add(new StructureFiles.Placed(p.x, p.y, p.z, p.block, p.meta, p.item, p.element, cube.id));
        StructureFiles.Assembled a = StructureFiles.assemble(Collections.singletonList(new StructureFiles.Shape(1, Collections.<String, Integer>emptyMap(), blocks)));
        byte[] bundle = MeshFiles.bundle(Collections.singletonList(cube));
        JsonObject o = new JsonObject();
        o.add("palette", a.palette);
        o.add("shapes", a.shapes);
        o.addProperty("meshes", MeshFiles.bundleName(bundle));
        JsonArray elements = new JsonArray();
        for (int e = 0; e < a.elements.size(); e++) elements.add(new JsonObject());
        o.add("elements", elements);
        shared.item("mod:casing", cube);
        File dir = new File(tmp, "structures");
        StructureFiles.write(dir, Collections.singletonList(new StructureFiles.Entry("gt:1", "mod:machine", o, bundle)), versions(), shared);
        assertEquals(Collections.<String>emptyList(), StructureFiles.problems(dir));
        JsonObject index = JsonParser.parseString(new String(Files.readAllBytes(new File(dir, "index.json").toPath()), StandardCharsets.UTF_8)).getAsJsonObject();
        assertEquals("sprites.json", index.get("sprites").getAsString());
        assertTrue(new File(dir, MeshFiles.bundleName(bundle)).isFile());

        // A shape whose meshes don't cover its blocks is found.
        File file = new File(dir, index.getAsJsonArray("structures").get(0).getAsJsonObject().get("file").getAsString());
        JsonObject broken = JsonParser.parseString(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8)).getAsJsonObject();
        broken.getAsJsonArray("shapes").get(0).getAsJsonObject().addProperty("mesh", StructureFiles.encodeU16(new int[] { 0 }));
        Files.write(file.toPath(), StructureFiles.bytes(broken));
        List<String> problems = StructureFiles.problems(dir);
        assertTrue(problems.stream().anyMatch(p -> p.contains("no mesh for each block")), problems.toString());
    }

    @Test
    void idsSortGregTechByNumberFirst() {
        List<String> ids = new ArrayList<String>(Arrays.asList("sl:b", "gt:31", "sl:a", "gt:4", "gt:1000"));
        Collections.sort(ids, StructureFiles.IDS);
        assertEquals(Arrays.asList("gt:4", "gt:31", "gt:1000", "sl:a", "sl:b"), ids);
    }
}
