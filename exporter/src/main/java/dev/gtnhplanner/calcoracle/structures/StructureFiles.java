package dev.gtnhplanner.calcoracle.structures;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.File;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The parts of the structures stage that don't need the game: how built shapes become files, and the check of those files.
 * Output: index.json and s/&lt;sha1 of the bytes, 16 hex&gt;.json, the same bytes for the same pack.
 */
public final class StructureFiles {

    public static final String FORMAT = "nh-quest-editor.structures.v1";
    /** Element index of a block no structure element visited (the controller, mostly). */
    public static final int NO_ELEMENT = 0xFFFF;
    /** Bytes per block in "blocks": x, y, z as int16, palette and element as uint16, little-endian. */
    public static final int BLOCK_BYTES = 10;

    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();
    private static final Pattern HINT = Pattern.compile("Hint (\\d+) dot:\\s*(.*)");
    private static final Pattern CODES = Pattern.compile("\u00a7.");

    private StructureFiles() {}

    /** A failure whose message is ours. */
    public static final class Problem extends Exception {

        private static final long serialVersionUID = 1L;

        public Problem(String message) {
            super(message);
        }
    }

    /** One placed block, relative to the controller. element is the structure element that visited it, or null. */
    public static final class Placed {

        final int x, y, z;
        final String block;
        final int meta;
        final String item;
        final Object element;

        public Placed(int x, int y, int z, String block, int meta, String item, Object element) {
            this.x = x;
            this.y = y;
            this.z = z;
            this.block = block;
            this.meta = meta;
            this.item = item;
            this.element = element;
        }

        String paletteKey() {
            return block + "\u0000" + meta + "\u0000" + item;
        }
    }

    static final Comparator<Placed> ORDER = new Comparator<Placed>() {

        @Override
        public int compare(Placed a, Placed b) {
            if (a.y != b.y) return a.y < b.y ? -1 : 1;
            if (a.z != b.z) return a.z < b.z ? -1 : 1;
            return a.x == b.x ? 0 : a.x < b.x ? -1 : 1;
        }
    };

    /** One build: the master tier, the channels set apart from it, and its blocks. */
    public static final class Shape {

        final int tier;
        final Map<String, Integer> ch;
        final List<Placed> blocks;

        public Shape(int tier, Map<String, Integer> ch, List<Placed> blocks) {
            this.tier = tier;
            this.ch = new TreeMap<String, Integer>(ch);
            this.blocks = new ArrayList<Placed>(blocks);
            Collections.sort(this.blocks, ORDER);
        }

        public int size() {
            return blocks.size();
        }
    }

    /** The shape with each element that canon maps replaced by what it maps to. */
    public static Shape withElements(Shape s, Map<Object, Object> canon) {
        List<Placed> out = new ArrayList<Placed>(s.blocks.size());
        for (Placed p : s.blocks) {
            Object e = p.element == null ? null : canon.get(p.element);
            out.add(e == null ? p : new Placed(p.x, p.y, p.z, p.block, p.meta, p.item, e));
        }
        return new Shape(s.tier, s.ch, out);
    }

    /** Same positions and the same block at each. */
    public static boolean sameBuild(Shape a, Shape b) {
        if (a.blocks.size() != b.blocks.size()) return false;
        for (int i = 0; i < a.blocks.size(); i++) {
            Placed p = a.blocks.get(i), q = b.blocks.get(i);
            if (ORDER.compare(p, q) != 0 || !p.paletteKey().equals(q.paletteKey())) return false;
        }
        return true;
    }

    public static boolean samePositions(Shape a, Shape b) {
        if (a.blocks.size() != b.blocks.size()) return false;
        for (int i = 0; i < a.blocks.size(); i++) {
            if (ORDER.compare(a.blocks.get(i), b.blocks.get(i)) != 0) return false;
        }
        return true;
    }

    /** Palette, shapes and the elements in the order their indices refer to. */
    public static final class Assembled {

        public final JsonArray palette = new JsonArray();
        public final JsonArray shapes = new JsonArray();
        public final List<Object> elements = new ArrayList<Object>();
        /** Blocks written, and blocks of shapes written as a reference to an equal one. */
        public int blocks, shared;
    }

    /**
     * Palette and element indices in the order the shapes first use them. A shape equal to an earlier one (same
     * positions, blocks and elements) is written as {"as": its index}; one that holds every position of an earlier
     * one as {"from": that index, "set": the blocks added or changed}, when that is shorter.
     */
    public static Assembled assemble(List<Shape> shapes) throws Problem {
        Assembled out = new Assembled();
        Map<String, Integer> palette = new LinkedHashMap<String, Integer>();
        Map<Object, Integer> elements = new IdentityHashMap<Object, Integer>();
        Map<String, Integer> seen = new LinkedHashMap<String, Integer>();
        List<Map<Long, Integer>> written = new ArrayList<Map<Long, Integer>>();
        for (Shape s : shapes) {
            int[] values = new int[s.blocks.size() * 5];
            int i = 0;
            for (Placed p : s.blocks) {
                Integer pi = palette.get(p.paletteKey());
                if (pi == null) {
                    pi = Integer.valueOf(palette.size());
                    palette.put(p.paletteKey(), pi);
                    JsonObject e = new JsonObject();
                    if (p.item != null) e.addProperty("item", p.item);
                    e.addProperty("block", p.block);
                    e.addProperty("meta", Integer.valueOf(p.meta));
                    out.palette.add(e);
                }
                int ei = NO_ELEMENT;
                if (p.element != null) {
                    Integer known = elements.get(p.element);
                    if (known == null) {
                        known = Integer.valueOf(out.elements.size());
                        elements.put(p.element, known);
                        out.elements.add(p.element);
                    }
                    ei = known.intValue();
                }
                values[i++] = p.x;
                values[i++] = p.y;
                values[i++] = p.z;
                values[i++] = pi.intValue();
                values[i++] = ei;
            }
            if (palette.size() > 0xFFFF || out.elements.size() >= NO_ELEMENT) throw new Problem("more blocks or elements than fit");
            String blocks = encode(values);
            JsonObject o = new JsonObject();
            o.addProperty("tier", Integer.valueOf(s.tier));
            if (!s.ch.isEmpty()) {
                JsonObject ch = new JsonObject();
                for (Map.Entry<String, Integer> e : s.ch.entrySet()) ch.addProperty(e.getKey(), e.getValue());
                o.add("ch", ch);
            }
            Integer same = seen.get(blocks);
            if (same != null) {
                o.addProperty("as", same);
                out.shared += s.blocks.size();
                written.add(null);
            } else {
                seen.put(blocks, Integer.valueOf(out.shapes.size()));
                Map<Long, Integer> mine = blockMap(values);
                int best = -1, bestCount = s.blocks.size();
                for (int k = 0; k < written.size(); k++) {
                    Map<Long, Integer> base = written.get(k);
                    if (base == null || base.size() > mine.size()) continue;
                    int changed = changes(mine, base, bestCount);
                    if (changed < bestCount) {
                        best = k;
                        bestCount = changed;
                    }
                }
                if (best >= 0) {
                    int[] set = new int[bestCount * 5];
                    Map<Long, Integer> base = written.get(best);
                    int j = 0;
                    for (int v = 0; v < values.length; v += 5) {
                        Integer was = base.get(Long.valueOf(position(values[v], values[v + 1], values[v + 2])));
                        if (was != null && was.intValue() == (values[v + 3] << 16 | values[v + 4])) continue;
                        System.arraycopy(values, v, set, j, 5);
                        j += 5;
                    }
                    o.addProperty("from", Integer.valueOf(best));
                    o.addProperty("set", encode(set));
                    out.blocks += bestCount;
                } else {
                    o.addProperty("blocks", blocks);
                    out.blocks += s.blocks.size();
                }
                written.add(mine);
            }
            out.shapes.add(o);
        }
        return out;
    }

    private static long position(int x, int y, int z) {
        return ((long) (x & 0xFFFF) << 32) | ((long) (y & 0xFFFF) << 16) | (z & 0xFFFF);
    }

    private static Map<Long, Integer> blockMap(int[] values) {
        Map<Long, Integer> m = new HashMap<Long, Integer>(values.length / 5 * 2);
        for (int v = 0; v < values.length; v += 5) m.put(Long.valueOf(position(values[v], values[v + 1], values[v + 2])), Integer.valueOf(values[v + 3] << 16 | values[v + 4]));
        return m;
    }

    /** Blocks of mine that base lacks or holds otherwise; limit if base has a position mine lacks or the count gets there. */
    private static int changes(Map<Long, Integer> mine, Map<Long, Integer> base, int limit) {
        int changed = mine.size() - base.size();
        if (changed >= limit) return limit;
        for (Map.Entry<Long, Integer> e : base.entrySet()) {
            Integer m = mine.get(e.getKey());
            if (m == null) return limit;
            if (!m.equals(e.getValue()) && ++changed >= limit) return limit;
        }
        return changed;
    }

    /** The blocks of shape i (x, y, z, palette, element each) in y, z, x order, following "as" and "from". */
    public static int[] blocksOf(JsonArray shapes, int i) {
        JsonObject s = shapes.get(i).getAsJsonObject();
        if (s.has("as")) return blocksOf(shapes, checkedEarlier(s.get("as").getAsInt(), i));
        if (s.has("blocks")) return decode(s.get("blocks").getAsString());
        int[] base = blocksOf(shapes, checkedEarlier(s.get("from").getAsInt(), i));
        int[] set = decode(s.get("set").getAsString());
        Map<Long, int[]> all = new TreeMap<Long, int[]>();
        for (int[] values : new int[][] {base, set}) {
            for (int v = 0; v < values.length; v += 5) {
                long key = ((long) (values[v + 1] + 32768) << 32) | ((long) (values[v + 2] + 32768) << 16) | (values[v] + 32768);
                all.put(Long.valueOf(key), Arrays.copyOfRange(values, v, v + 5));
            }
        }
        int[] out = new int[all.size() * 5];
        int j = 0;
        for (int[] b : all.values()) {
            System.arraycopy(b, 0, out, j, 5);
            j += 5;
        }
        return out;
    }

    private static int checkedEarlier(int ref, int i) {
        if (ref < 0 || ref >= i) throw new IllegalArgumentException("shape " + i + " refers to " + ref);
        return ref;
    }

    /** n x 5 values (x, y, z, palette, element) as base64 of little-endian int16, int16, int16, uint16, uint16. */
    public static String encode(int[] values) throws Problem {
        if (values.length % 5 != 0) throw new IllegalArgumentException("not whole blocks");
        ByteBuffer b = ByteBuffer.allocate(values.length * 2).order(ByteOrder.LITTLE_ENDIAN);
        for (int i = 0; i < values.length; i++) {
            int v = values[i];
            boolean signed = i % 5 < 3;
            if (signed ? v < Short.MIN_VALUE || v > Short.MAX_VALUE : v < 0 || v > 0xFFFF) throw new Problem("a block is too far from the controller");
            b.putShort((short) v);
        }
        return Base64.getEncoder().encodeToString(b.array());
    }

    public static int[] decode(String blocks) {
        byte[] bytes = Base64.getDecoder().decode(blocks);
        if (bytes.length % BLOCK_BYTES != 0) throw new IllegalArgumentException("not whole blocks");
        ByteBuffer b = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        int[] out = new int[bytes.length / 2];
        for (int i = 0; i < out.length; i++) {
            short v = b.getShort();
            out[i] = i % 5 < 3 ? v : v & 0xFFFF;
        }
        return out;
    }

    /** One structure's index entry and file content. */
    public static final class Entry {

        final String id, item;
        final JsonObject content;

        public Entry(String id, String item, JsonObject content) {
            this.id = id;
            this.item = item;
            this.content = content;
        }
    }

    /** GregTech's ids by number, then the rest by name. */
    static final Comparator<String> IDS = new Comparator<String>() {

        @Override
        public int compare(String a, String b) {
            int ca = a.indexOf(':'), cb = b.indexOf(':');
            String pa = a.substring(0, ca + 1), pb = b.substring(0, cb + 1);
            if (!pa.equals(pb)) return pa.equals("gt:") ? -1 : pb.equals("gt:") ? 1 : pa.compareTo(pb);
            String ra = a.substring(ca + 1), rb = b.substring(cb + 1);
            if (ra.matches("\\d{1,9}") && rb.matches("\\d{1,9}")) return Integer.compare(Integer.parseInt(ra), Integer.parseInt(rb));
            return ra.compareTo(rb);
        }
    };

    public static byte[] bytes(JsonElement e) {
        return (GSON.toJson(e) + "\n").getBytes(StandardCharsets.UTF_8);
    }

    public static String fileName(byte[] bytes) {
        return "s/" + sha1(bytes).substring(0, 16) + ".json";
    }

    /** Writes index.json and the structure files into dir (emptied first); returns the files and bytes written. */
    public static int[] write(File dir, List<Entry> entries, Map<String, String> versions) throws IOException, Problem {
        deleteTree(dir);
        File s = new File(dir, "s");
        if (!s.mkdirs()) throw new IOException("cannot create " + s);
        List<Entry> sorted = new ArrayList<Entry>(entries);
        Collections.sort(sorted, new Comparator<Entry>() {

            @Override
            public int compare(Entry a, Entry b) {
                return IDS.compare(a.id, b.id);
            }
        });
        JsonArray list = new JsonArray();
        Set<String> ids = new HashSet<String>();
        long total = 0;
        int files = 0;
        Set<String> written = new HashSet<String>();
        for (Entry e : sorted) {
            if (!ids.add(e.id)) throw new Problem("two structures are named " + e.id);
            byte[] b = bytes(e.content);
            String name = fileName(b);
            if (written.add(name)) {
                Files.write(new File(dir, name).toPath(), b);
                total += b.length;
                files++;
            }
            JsonObject o = new JsonObject();
            o.addProperty("id", e.id);
            if (e.item != null) o.addProperty("item", e.item);
            o.addProperty("file", name);
            list.add(o);
        }
        JsonObject index = new JsonObject();
        index.addProperty("format", FORMAT);
        JsonObject v = new JsonObject();
        for (Map.Entry<String, String> e : new TreeMap<String, String>(versions).entrySet()) v.addProperty(e.getKey(), e.getValue());
        index.add("versions", v);
        index.add("structures", list);
        byte[] b = bytes(index);
        Files.write(new File(dir, "index.json").toPath(), b);
        return new int[] {files + 1, (int) Math.min(Integer.MAX_VALUE, total + b.length)};
    }

    /** What is wrong with a written structures folder; empty when nothing is. */
    public static List<String> problems(File dir) {
        List<String> out = new ArrayList<String>();
        File indexFile = new File(dir, "index.json");
        JsonObject index;
        try {
            index = JsonParser.parseString(new String(Files.readAllBytes(indexFile.toPath()), StandardCharsets.UTF_8)).getAsJsonObject();
        } catch (Exception e) {
            out.add("index.json is missing or not JSON");
            return out;
        }
        if (!index.has("format") || !FORMAT.equals(index.get("format").getAsString())) out.add("index.json has the wrong format");
        Set<String> listed = new HashSet<String>();
        JsonArray list = index.has("structures") && index.get("structures").isJsonArray() ? index.getAsJsonArray("structures") : new JsonArray();
        if (list.size() == 0) out.add("index.json lists no structure");
        for (JsonElement el : list) {
            JsonObject entry = el.getAsJsonObject();
            String id = entry.has("id") ? entry.get("id").getAsString() : "?";
            String name = entry.has("file") ? entry.get("file").getAsString() : "";
            if (!name.matches("s/[0-9a-f]{16}\\.json")) {
                out.add(id + ": odd file name " + name);
                continue;
            }
            listed.add(name);
            byte[] b;
            try {
                b = Files.readAllBytes(new File(dir, name).toPath());
            } catch (IOException e) {
                out.add(id + ": " + name + " is missing");
                continue;
            }
            if (!fileName(b).equals(name)) out.add(id + ": " + name + " doesn't match its bytes");
            try {
                structureProblems(id, JsonParser.parseString(new String(b, StandardCharsets.UTF_8)).getAsJsonObject(), out);
            } catch (Exception e) {
                out.add(id + ": " + name + " is not a structure (" + e.getClass().getSimpleName() + ")");
            }
        }
        File[] files = new File(dir, "s").listFiles();
        for (File f : files == null ? new File[0] : files) {
            if (!listed.contains("s/" + f.getName())) out.add("s/" + f.getName() + " is not listed");
        }
        File[] top = dir.listFiles();
        for (File f : top == null ? new File[0] : top) {
            if (!f.getName().equals("index.json") && !f.getName().equals("s")) out.add(f.getName() + " doesn't belong in the folder");
        }
        return out;
    }

    private static void structureProblems(String id, JsonObject o, List<String> out) {
        int palette = o.getAsJsonArray("palette").size();
        int elements = o.getAsJsonArray("elements").size();
        JsonArray shapes = o.getAsJsonArray("shapes");
        if (shapes.size() == 0) out.add(id + ": no shape");
        for (int i = 0; i < shapes.size(); i++) {
            JsonObject s = shapes.get(i).getAsJsonObject();
            int forms = (s.has("as") ? 1 : 0) + (s.has("blocks") ? 1 : 0) + (s.has("from") || s.has("set") ? 1 : 0);
            if (forms != 1 || s.has("from") != s.has("set")) {
                out.add(id + ": shape " + i + " is not one of blocks, as or from");
                continue;
            }
            int[] v;
            try {
                v = blocksOf(shapes, i);
            } catch (IllegalArgumentException | IndexOutOfBoundsException e) {
                out.add(id + ": " + e.getMessage());
                continue;
            }
            if (s.has("as") && shapes.get(s.get("as").getAsInt()).getAsJsonObject().has("as")) out.add(id + ": shape " + i + " refers to a reference");
            if (s.has("set") && decode(s.get("set").getAsString()).length == 0) out.add(id + ": shape " + i + " changes nothing");
            if (v.length == 0) out.add(id + ": shape " + i + " is empty");
            for (int j = 0; j < v.length; j += 5) {
                if (v[j + 3] >= palette || (v[j + 4] != NO_ELEMENT && v[j + 4] >= elements)) {
                    out.add(id + ": shape " + i + " has a block outside the palette or elements");
                    break;
                }
            }
        }
    }

    /** "Hint N dot: ..." lines of a structure description, as BlockRenderer6343 reads them, without formatting codes. */
    public static Map<Integer, String> hints(String[] description) {
        Map<Integer, String> out = new TreeMap<Integer, String>();
        if (description == null) return out;
        for (String line : description) {
            if (line == null) continue;
            Matcher m = HINT.matcher(CODES.matcher(line).replaceAll(""));
            if (m.find() && !m.group(2).trim().isEmpty()) out.put(Integer.valueOf(m.group(1)), m.group(2).trim());
        }
        return out;
    }

    static void deleteTree(File f) {
        File[] children = f.listFiles();
        if (children != null) {
            for (File c : children) deleteTree(c);
        }
        f.delete();
    }

    static String sha1(byte[] bytes) {
        try {
            StringBuilder b = new StringBuilder();
            for (byte x : MessageDigest.getInstance("SHA-1").digest(bytes)) b.append(String.format("%02x", Byte.valueOf(x)));
            return b.toString();
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }
}
