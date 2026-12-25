package dev.gtnhplanner.calcoracle.structures;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.IOException;
import java.nio.BufferUnderflowException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

import javax.imageio.ImageIO;

import dev.gtnhplanner.calcoracle.books.ThaumRights;

/**
 * The geometry of the structures stage without the game: captured quads, meshes and their bundles, sprites and their
 * sheets, items.json, sprites.json and their check.
 *
 * meshes/&lt;sha1 16&gt;.bin, little-endian: "NHM1", u16 sprites, u16 meshes, per sprite 8 bytes (its id), per mesh u32 quads,
 * then every mesh's quads in turn, 60 bytes each: u16 sprite (0xFFFF none), u8 face it lies on (0 none, 1-6 down, up, north,
 * south, west, east), u8 pass (1 translucent), 4 x {int16 x, y, z in 1/1024 block from the block's corner, u16 u, v across
 * the sprite's first frame, u8 r, g, b, a with the game's face shading}.
 */
public final class MeshFiles {

    public static final int UNIT = 1024;
    public static final int NONE = 0xFFFF;
    public static final int QUAD_BYTES = 60;
    public static final int SHEET = 512;
    static final String UNKNOWN = "unknown";
    /** Mods whose art stays out, the Thaumonomicon's ThaumRights.LEFT_OUT: lower-case id -> name. */
    static final Map<String, String> KEPT_OUT = new LinkedHashMap<String, String>();
    /** Sprite namespaces that aren't their mod's id: namespace -> lower-case id. */
    static final Map<String, String> DOMAINS = new LinkedHashMap<String, String>();
    private static final byte[] MAGIC = { 'N', 'H', 'M', '1' };
    private static final int ITEM_BUNDLE_BYTES = 128 * 1024;
    private static final int[][] FACES = { { 5, 6 }, { 1, 2 }, { 3, 4 } };

    static {
        for (Map.Entry<String, String> e : ThaumRights.LEFT_OUT.entrySet()) KEPT_OUT.put(e.getKey().toLowerCase(Locale.ROOT), e.getValue());
        DOMAINS.put("extrautils", "extrautilities");
    }

    private MeshFiles() {}

    /** One quad: triangles come as a quad with the last corner twice. */
    public static final class Quad {

        final short[] xyz = new short[12];
        final int[] uv = new int[8];
        final int[] rgba = new int[4];
        final String sprite;
        final int face, pass;
        boolean clamped;

        /** xyz from the block's corner, uv across the sprite (0-1), rgba as 0xRRGGBBAA; sprite is an id or null. */
        public Quad(float[] xyz, float[] uv, int[] rgba, String sprite, int pass) {
            for (int i = 0; i < 12; i++) {
                float f = xyz[i] * UNIT;
                if (!(f >= Short.MIN_VALUE && f <= Short.MAX_VALUE)) {
                    clamped = true;
                    f = f > 0 ? Short.MAX_VALUE : Short.MIN_VALUE;
                }
                this.xyz[i] = (short) Math.round(f);
            }
            for (int i = 0; i < 8; i++) {
                float f = uv[i];
                if (!(f >= -0.01f && f <= 1.01f)) clamped = true;
                this.uv[i] = Math.round(Math.max(0f, Math.min(1f, f == f ? f : 0f)) * 65535f);
            }
            System.arraycopy(rgba, 0, this.rgba, 0, 4);
            this.sprite = sprite;
            this.pass = pass;
            this.face = face(this.xyz);
        }

        /** The same quad seen from behind. */
        Quad reversed() {
            float[] p = new float[12], t = new float[8];
            int[] c = new int[4];
            for (int k = 0; k < 4; k++) {
                int r = 3 - k;
                for (int i = 0; i < 3; i++) p[k * 3 + i] = xyz[r * 3 + i] / (float) UNIT;
                for (int i = 0; i < 2; i++) t[k * 2 + i] = uv[r * 2 + i] / 65535f;
                c[k] = rgba[r];
            }
            return new Quad(p, t, c, sprite, pass);
        }
    }

    /** The block face a quad lies on and faces out of, 1-6; 0 when it lies on none. */
    static int face(short[] p) {
        for (int axis = 0; axis < 3; axis++) {
            for (int side = 0; side < 2; side++) {
                boolean on = true;
                for (int v = 0; v < 4 && on; v++) on = p[v * 3 + axis] == side * UNIT;
                if (!on) continue;
                int b = (axis + 1) % 3, c = (axis + 2) % 3;
                long n = 0;
                for (int i = 0; i < 4; i++) {
                    int j = (i + 1) % 4;
                    n += (long) (p[i * 3 + b] - p[j * 3 + b]) * (p[i * 3 + c] + p[j * 3 + c]);
                }
                if (side == 0 ? n < 0 : n > 0) return FACES[axis][side];
            }
        }
        return 0;
    }

    /** A block's quads; equal quads in the same order give the same id. */
    public static final class Mesh {

        final List<Quad> quads;
        final String id;

        public Mesh(List<Quad> quads) {
            this.quads = new ArrayList<Quad>(quads);
            try {
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                DataOutputStream out = new DataOutputStream(bytes);
                out.writeInt(quads.size());
                for (Quad q : quads) {
                    out.writeUTF(q.sprite == null ? "" : q.sprite);
                    out.writeByte(q.face);
                    out.writeByte(q.pass);
                    for (short s : q.xyz) out.writeShort(s);
                    for (int u : q.uv) out.writeShort(u);
                    for (int c : q.rgba) out.writeInt(c);
                }
                this.id = StructureFiles.sha1(bytes.toByteArray()).substring(0, 16);
            } catch (IOException e) {
                throw new IllegalStateException(e);
            }
        }

        public int size() {
            return quads.size();
        }
    }

    /** The bundle of these meshes, in this order. */
    public static byte[] bundle(List<Mesh> meshes) throws StructureFiles.Problem {
        Map<String, Integer> sprites = new LinkedHashMap<String, Integer>();
        int quads = 0;
        for (Mesh m : meshes) {
            quads += m.quads.size();
            for (Quad q : m.quads) {
                if (q.sprite != null && !sprites.containsKey(q.sprite)) sprites.put(q.sprite, Integer.valueOf(sprites.size()));
            }
        }
        if (sprites.size() >= NONE || meshes.size() > 0xFFFF) throw new StructureFiles.Problem("too many sprites or meshes in one bundle");
        ByteBuffer b = ByteBuffer.allocate(8 + 8 * sprites.size() + 4 * meshes.size() + QUAD_BYTES * quads).order(ByteOrder.LITTLE_ENDIAN);
        b.put(MAGIC);
        b.putShort((short) sprites.size());
        b.putShort((short) meshes.size());
        for (String id : sprites.keySet()) b.put(idBytes(id));
        for (Mesh m : meshes) b.putInt(m.quads.size());
        for (Mesh m : meshes) {
            for (Quad q : m.quads) {
                b.putShort((short) (q.sprite == null ? NONE : sprites.get(q.sprite).intValue()));
                b.put((byte) q.face);
                b.put((byte) q.pass);
                for (int v = 0; v < 4; v++) {
                    for (int k = 0; k < 3; k++) b.putShort(q.xyz[v * 3 + k]);
                    b.putShort((short) q.uv[v * 2]);
                    b.putShort((short) q.uv[v * 2 + 1]);
                    b.putInt(Integer.reverseBytes(q.rgba[v]));
                }
            }
        }
        return b.array();
    }

    public static String bundleName(byte[] bundle) {
        return "meshes/" + StructureFiles.sha1(bundle).substring(0, 16) + ".bin";
    }

    /** A bundle read back: its sprite ids and the quads of each mesh. */
    public static final class Read {

        public final List<String> sprites = new ArrayList<String>();
        public int[] quads;
        public int badSprites;
    }

    public static Read read(byte[] bytes) {
        try {
            ByteBuffer b = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
            for (byte m : MAGIC) if (b.get() != m) throw new IllegalArgumentException("not a mesh bundle");
            Read r = new Read();
            int sprites = b.getShort() & 0xFFFF, meshes = b.getShort() & 0xFFFF;
            for (int i = 0; i < sprites; i++) {
                byte[] id = new byte[8];
                b.get(id);
                r.sprites.add(hex(id));
            }
            r.quads = new int[meshes];
            long total = 0;
            for (int i = 0; i < meshes; i++) total += r.quads[i] = b.getInt();
            if (total < 0 || b.remaining() != total * QUAD_BYTES) throw new IllegalArgumentException("its quads don't fill it");
            for (long q = 0; q < total; q++) {
                int s = b.getShort() & 0xFFFF;
                int face = b.get();
                if ((s != NONE && s >= sprites) || face < 0 || face > 6) r.badSprites++;
                b.position(b.position() + QUAD_BYTES - 3);
            }
            return r;
        } catch (BufferUnderflowException e) {
            throw new IllegalArgumentException("cut short");
        }
    }

    // ------------------------------------------------------------------------------------- sprites

    /** A sprite: its first frame's mean colour, and its frames unless it is withheld. */
    public static final class Sprite {

        final String id, name;
        final int w, h, avg;
        final int[][] anim;
        int[][] frames;
        String withheld;
        int sheet = -1, x, y, cols = 1;

        Sprite(String id, String name, int w, int h, int avg, int[][] frames, int[][] anim) {
            this.id = id;
            this.name = name;
            this.w = w;
            this.h = h;
            this.avg = avg;
            this.frames = frames;
            this.anim = anim;
        }

        /** Keeps only what can be written of a withheld sprite. */
        void withhold(String by) {
            if (withheld == null) withheld = by;
            frames = null;
        }
    }

    /** frames: ARGB, w x h each; anim: {frame, ticks} per step, or null when still. */
    public static Sprite sprite(String name, int w, int h, int[][] frames, int[][] anim, String withheld) {
        try {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            DataOutputStream out = new DataOutputStream(bytes);
            out.writeInt(w);
            out.writeInt(h);
            out.writeInt(frames.length);
            for (int[] f : frames) for (int v : f) out.writeInt(normal(v));
            if (anim != null) for (int[] a : anim) {
                out.writeInt(a[0]);
                out.writeInt(a[1]);
            }
            Sprite s = new Sprite(StructureFiles.sha1(bytes.toByteArray()).substring(0, 16), name, w, h, average(frames[0]), frames, anim);
            if (withheld != null) s.withhold(withheld);
            return s;
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Invisible pixels as one value, whatever colour they carry. */
    static int normal(int argb) {
        return (argb >>> 24) == 0 ? 0 : argb;
    }

    /** 0xRRGGBBAA: colour weighted by alpha, alpha the plain mean. */
    static int average(int[] argb) {
        long r = 0, g = 0, b = 0, a = 0;
        for (int v : argb) {
            int al = v >>> 24;
            a += al;
            r += (long) ((v >> 16) & 255) * al;
            g += (long) ((v >> 8) & 255) * al;
            b += (long) (v & 255) * al;
        }
        if (a == 0) return 0;
        int n = Math.max(1, argb.length);
        return (int) (r / a) << 24 | (int) (g / a) << 16 | (int) (b / a) << 8 | (int) (a / n);
    }

    /**
     * Who keeps a sprite's art out, or null: one of KEPT_OUT by its namespace, by a jar of theirs that has its file, or
     * because it is the same picture as one of theirs (like); unknown when no jar has the file. Mods are lower-case ids.
     */
    static String withheld(String spriteName, Set<String> modsWithFile, String like) {
        int colon = spriteName.indexOf(':');
        String domain = colon < 0 ? "minecraft" : spriteName.substring(0, colon).toLowerCase(Locale.ROOT);
        String byDomain = KEPT_OUT.get(DOMAINS.containsKey(domain) ? DOMAINS.get(domain) : domain);
        if (byDomain != null) return byDomain;
        for (Map.Entry<String, String> e : KEPT_OUT.entrySet()) if (modsWithFile.contains(e.getKey())) return e.getValue();
        if (like != null) return like;
        if (modsWithFile.isEmpty() && !domain.equals("minecraft")) return UNKNOWN;
        return null;
    }

    /** Places each sprite that isn't withheld on a sheet, in this order; returns the sheets' sizes. */
    static List<int[]> pack(List<Sprite> order) {
        List<int[]> sheets = new ArrayList<int[]>();
        int x = 0, y = 0, shelf = 0;
        boolean full = true;
        for (Sprite s : order) {
            if (s.withheld != null || s.frames == null) continue;
            int n = s.frames.length;
            int cols = 1;
            while (s.h * ((n + cols - 1) / cols) > SHEET && s.w * (cols + 1) <= SHEET) cols++;
            int sw = s.w * cols, sh = s.h * ((n + cols - 1) / cols);
            s.cols = cols;
            if (sw > SHEET || sh > SHEET) {
                sheets.add(new int[] { sw, sh });
                s.sheet = sheets.size() - 1;
                s.x = 0;
                s.y = 0;
                full = true;
                continue;
            }
            if (!full && x + sw > SHEET) {
                y += shelf;
                x = 0;
                shelf = 0;
            }
            if (full || y + sh > SHEET) {
                sheets.add(new int[] { 0, 0 });
                x = y = shelf = 0;
                full = false;
            }
            int[] size = sheets.get(sheets.size() - 1);
            s.sheet = sheets.size() - 1;
            s.x = x;
            s.y = y;
            size[0] = Math.max(size[0], x + sw);
            size[1] = Math.max(size[1], y + sh);
            x += sw;
            shelf = Math.max(shelf, sh);
        }
        return sheets;
    }

    // ------------------------------------------------------------------------------------- writing

    /** What the structures share: the items' meshes and every sprite. */
    public static final class Shared {

        final Map<String, Mesh> items = new TreeMap<String, Mesh>();
        final Map<String, Sprite> sprites = new HashMap<String, Sprite>();

        public void item(String key, Mesh mesh) {
            items.put(key, mesh);
        }

        public void sprite(Sprite s) {
            Sprite known = sprites.get(s.id);
            if (known == null) sprites.put(s.id, s);
            else if (s.withheld != null) known.withhold(s.withheld);
        }
    }

    /** Item bundles of about ITEM_BUNDLE_BYTES, items in key order: [bundle bytes...] and items.json. */
    static List<byte[]> itemBundles(Shared shared, JsonObject itemsJson) throws StructureFiles.Problem {
        List<byte[]> out = new ArrayList<byte[]>();
        JsonObject items = new JsonObject();
        List<Mesh> current = new ArrayList<Mesh>();
        Map<String, Integer> index = new HashMap<String, Integer>();
        List<String> pending = new ArrayList<String>();
        int bytes = 0;
        List<Map.Entry<String, Mesh>> all = new ArrayList<Map.Entry<String, Mesh>>(shared.items.entrySet());
        for (int i = 0; i <= all.size(); i++) {
            Map.Entry<String, Mesh> e = i < all.size() ? all.get(i) : null;
            if (e == null || (bytes > ITEM_BUNDLE_BYTES && !index.containsKey(e.getValue().id))) {
                if (!current.isEmpty()) {
                    out.add(bundle(current));
                    for (String key : pending) {
                        JsonArray at = new JsonArray();
                        at.add(Integer.valueOf(out.size() - 1));
                        at.add(index.get(shared.items.get(key).id));
                        items.add(key, at);
                    }
                }
                current = new ArrayList<Mesh>();
                index.clear();
                pending.clear();
                bytes = 0;
                if (e == null) break;
            }
            Mesh m = e.getValue();
            if (!index.containsKey(m.id)) {
                index.put(m.id, Integer.valueOf(current.size()));
                current.add(m);
                bytes += m.quads.size() * QUAD_BYTES;
            }
            pending.add(e.getKey());
        }
        JsonArray names = new JsonArray();
        for (byte[] b : out) names.add(bundleName(b));
        itemsJson.add("bundles", names);
        itemsJson.add("items", items);
        return out;
    }

    /**
     * Writes the bundles, items.json, the sheets and sprites.json into dir; bundles: every structure's, in index order.
     * Sprites go on sheets in the order the bundles first use them. Returns {files, bytes}.
     */
    static long[] write(File dir, List<byte[]> bundles, Shared shared) throws IOException, StructureFiles.Problem {
        File meshDir = new File(dir, "meshes"), spriteDir = new File(dir, "sprites");
        if (!meshDir.mkdirs() || !spriteDir.mkdirs()) throw new IOException("cannot create " + meshDir + " or " + spriteDir);
        long files = 0, total = 0;
        JsonObject itemsJson = new JsonObject();
        List<byte[]> all = new ArrayList<byte[]>(bundles);
        all.addAll(itemBundles(shared, itemsJson));
        Set<String> written = new HashSet<String>();
        List<Sprite> order = new ArrayList<Sprite>();
        Set<String> seen = new HashSet<String>();
        for (byte[] b : all) {
            String name = bundleName(b);
            if (written.add(name)) {
                Files.write(new File(dir, name).toPath(), b);
                files++;
                total += b.length;
            }
            for (String id : read(b).sprites) {
                Sprite s = shared.sprites.get(id);
                if (s == null) throw new StructureFiles.Problem("a mesh uses sprite " + id + ", which wasn't kept");
                if (seen.add(id)) order.add(s);
            }
        }
        byte[] items = StructureFiles.bytes(itemsJson);
        Files.write(new File(dir, "items.json").toPath(), items);
        total += items.length;
        files++;

        List<int[]> sizes = pack(order);
        JsonArray sheetNames = new JsonArray();
        for (int k = 0; k < sizes.size(); k++) {
            int[] size = sizes.get(k);
            BufferedImage image = new BufferedImage(size[0], size[1], BufferedImage.TYPE_INT_ARGB);
            for (Sprite s : order) {
                if (s.sheet != k) continue;
                for (int f = 0; f < s.frames.length; f++) {
                    image.setRGB(s.x + (f % s.cols) * s.w, s.y + (f / s.cols) * s.h, s.w, s.h, s.frames[f], 0, s.w);
                }
            }
            ByteArrayOutputStream png = new ByteArrayOutputStream();
            if (!ImageIO.write(image, "png", png)) throw new IOException("no PNG writer");
            byte[] b = png.toByteArray();
            String name = "sprites/" + StructureFiles.sha1(b).substring(0, 16) + ".png";
            Files.write(new File(dir, name).toPath(), b);
            sheetNames.add(name);
            files++;
            total += b.length;
        }
        JsonObject list = new JsonObject();
        Map<String, Sprite> sorted = new TreeMap<String, Sprite>();
        for (Sprite s : order) sorted.put(s.id, s);
        for (Sprite s : sorted.values()) list.add(s.id, spriteJson(s));
        JsonObject spritesJson = new JsonObject();
        spritesJson.add("sheets", sheetNames);
        spritesJson.add("sprites", list);
        byte[] b = StructureFiles.bytes(spritesJson);
        Files.write(new File(dir, "sprites.json").toPath(), b);
        return new long[] { files + 1, total + b.length };
    }

    static JsonObject spriteJson(Sprite s) {
        JsonObject o = new JsonObject();
        o.addProperty("name", s.name);
        o.addProperty("w", Integer.valueOf(s.w));
        o.addProperty("h", Integer.valueOf(s.h));
        o.addProperty("avg", String.format("%08x", Integer.valueOf(s.avg)));
        if (s.anim != null) {
            boolean plain = true;
            for (int i = 0; i < s.anim.length; i++) plain &= s.anim[i][0] == i && s.anim[i][1] == s.anim[0][1];
            if (plain) {
                o.addProperty("ticks", Integer.valueOf(s.anim[0][1]));
            } else {
                JsonArray a = new JsonArray();
                for (int[] step : s.anim) {
                    JsonArray p = new JsonArray();
                    p.add(Integer.valueOf(step[0]));
                    p.add(Integer.valueOf(step[1]));
                    a.add(p);
                }
                o.add("anim", a);
            }
        }
        if (s.withheld != null) {
            o.addProperty("withheld", s.withheld);
            return o;
        }
        if (s.frames.length > 1) o.addProperty("frames", Integer.valueOf(s.frames.length));
        if (s.cols > 1) o.addProperty("cols", Integer.valueOf(s.cols));
        o.addProperty("sheet", Integer.valueOf(s.sheet));
        o.addProperty("x", Integer.valueOf(s.x));
        o.addProperty("y", Integer.valueOf(s.y));
        return o;
    }

    // ------------------------------------------------------------------------------------- the check

    /** Problems of meshes/, sprites/, items.json and sprites.json; used: the bundles the structures name, with their mesh counts as found. */
    static void problems(File dir, Map<String, Integer> used, List<String> out) {
        JsonObject sprites, items;
        try {
            sprites = JsonParser.parseString(new String(Files.readAllBytes(new File(dir, "sprites.json").toPath()), StandardCharsets.UTF_8)).getAsJsonObject();
            items = JsonParser.parseString(new String(Files.readAllBytes(new File(dir, "items.json").toPath()), StandardCharsets.UTF_8)).getAsJsonObject();
        } catch (Exception e) {
            out.add("sprites.json or items.json is missing or not JSON");
            return;
        }
        Set<String> listed = new HashSet<String>();
        JsonArray sheets = sprites.getAsJsonArray("sheets");
        for (JsonElement s : sheets) {
            String name = s.getAsString();
            listed.add(name);
            try {
                byte[] b = Files.readAllBytes(new File(dir, name).toPath());
                if (!name.equals("sprites/" + StructureFiles.sha1(b).substring(0, 16) + ".png")) out.add(name + " doesn't match its bytes");
            } catch (IOException e) {
                out.add(name + " is missing");
            }
        }
        JsonObject list = sprites.getAsJsonObject("sprites");
        for (Map.Entry<String, JsonElement> e : list.entrySet()) {
            JsonObject s = e.getValue().getAsJsonObject();
            if (s.has("withheld") == s.has("sheet")) out.add("sprite " + e.getKey() + " is both or neither withheld and on a sheet");
            if (s.has("sheet") && s.get("sheet").getAsInt() >= sheets.size()) out.add("sprite " + e.getKey() + " is on a sheet that isn't listed");
        }
        Map<String, Integer> bundles = new HashMap<String, Integer>(used);
        JsonArray itemBundles = items.getAsJsonArray("bundles");
        for (Map.Entry<String, JsonElement> e : items.getAsJsonObject("items").entrySet()) {
            JsonArray at = e.getValue().getAsJsonArray();
            int b = at.get(0).getAsInt();
            if (b >= itemBundles.size()) {
                out.add("item " + e.getKey() + " is in a bundle that isn't listed");
                continue;
            }
            String name = itemBundles.get(b).getAsString();
            Integer most = bundles.get(name);
            bundles.put(name, Integer.valueOf(Math.max(most == null ? 0 : most.intValue(), at.get(1).getAsInt() + 1)));
        }
        for (Map.Entry<String, Integer> e : bundles.entrySet()) {
            String name = e.getKey();
            listed.add(name);
            if (!name.matches("meshes/[0-9a-f]{16}\\.bin")) {
                out.add("odd bundle name " + name);
                continue;
            }
            byte[] b;
            try {
                b = Files.readAllBytes(new File(dir, name).toPath());
            } catch (IOException x) {
                out.add(name + " is missing");
                continue;
            }
            if (!bundleName(b).equals(name)) out.add(name + " doesn't match its bytes");
            try {
                Read r = read(b);
                if (r.quads.length < e.getValue().intValue()) out.add(name + " has fewer meshes than are used");
                if (r.badSprites > 0) out.add(name + " has a quad with a sprite or face outside the table");
                for (String id : r.sprites) if (!list.has(id)) out.add(name + " uses sprite " + id + ", which sprites.json lacks");
            } catch (IllegalArgumentException x) {
                out.add(name + " is not a bundle (" + x.getMessage() + ")");
            }
        }
        for (String sub : new String[] { "meshes", "sprites" }) {
            File[] files = new File(dir, sub).listFiles();
            for (File f : files == null ? new File[0] : files) {
                if (!listed.contains(sub + "/" + f.getName())) out.add(sub + "/" + f.getName() + " is not listed");
            }
        }
    }

    static byte[] idBytes(String id) {
        byte[] b = new byte[8];
        for (int i = 0; i < 8; i++) b[i] = (byte) Integer.parseInt(id.substring(i * 2, i * 2 + 2), 16);
        return b;
    }

    static String hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format("%02x", Byte.valueOf(x)));
        return s.toString();
    }

    /** Lower-case ids of the mods in a collection. */
    static Set<String> lower(Collection<String> ids) {
        Set<String> out = new HashSet<String>();
        for (String id : ids) out.add(id.toLowerCase(Locale.ROOT));
        return out;
    }
}
