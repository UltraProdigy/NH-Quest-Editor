package dev.gtnhplanner.calcoracle.books;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.JsonPrimitive;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.security.MessageDigest;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** The parts of the books stage that don't need the game: pack info, page tree clean-up, names and paths. */
public final class BookFiles {

    public static final String FORMAT = "nh-quest-editor.books.guide.v1";
    /** Where the modpack's config release puts the newest GTNH-Guide-Pack, relative to the game folder. */
    public static final String PACK_ZIP = "config/guidenh/DefaultGuide.zip";

    /** As GuideNH's MarkdownLatexShorthand, which reads it only when it lays a page out. */
    private static final Pattern FORMULA = Pattern.compile("\\$\\$([^$]+?)\\$\\$");

    private BookFiles() {}

    /** pack_version and pack_game_version from the pack's pack.mcmeta (the pack's release stamps the version in). */
    public static Map<String, Object> packInfo(InputStream mcmeta) throws IOException {
        JsonElement root = JsonParser.parseReader(new InputStreamReader(mcmeta, "UTF-8"));
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        JsonObject updater = root.isJsonObject() ? object(root.getAsJsonObject(), "gtnh_resource_pack_updater") : null;
        out.put("version", updater == null ? null : string(updater, "pack_version"));
        out.put("gameVersion", updater == null ? null : string(updater, "pack_game_version"));
        JsonObject pack = root.isJsonObject() ? object(root.getAsJsonObject(), "pack") : null;
        out.put("description", pack == null ? null : string(pack, "description"));
        return out;
    }

    /** Drops source positions and the front matter node (written separately) from a page tree, in place. */
    public static JsonElement stripTree(JsonElement node) {
        if (node == null || !node.isJsonObject()) return node;
        JsonObject o = node.getAsJsonObject();
        o.remove("position");
        JsonElement children = o.get("children");
        if (children != null && children.isJsonArray()) {
            Iterator<JsonElement> it = children.getAsJsonArray().iterator();
            while (it.hasNext()) {
                JsonElement child = it.next();
                if (child.isJsonObject() && "yaml".equals(string(child.getAsJsonObject(), "type"))) {
                    it.remove();
                } else {
                    stripTree(child);
                }
            }
        }
        JsonElement attributes = o.get("attributes");
        if (attributes != null && attributes.isJsonArray()) {
            for (JsonElement a : attributes.getAsJsonArray()) {
                if (!a.isJsonObject()) continue;
                a.getAsJsonObject().remove("position");
                JsonElement v = a.getAsJsonObject().get("value");
                if (v != null && v.isJsonObject()) v.getAsJsonObject().remove("position");
            }
        }
        return node;
    }

    /** A tag's attribute as text: a string value, or an expression's source; null when absent. */
    public static String attr(JsonObject element, String name) {
        JsonElement attributes = element.get("attributes");
        if (attributes == null || !attributes.isJsonArray()) return null;
        for (JsonElement a : attributes.getAsJsonArray()) {
            if (!a.isJsonObject() || !name.equals(string(a.getAsJsonObject(), "name"))) continue;
            JsonElement v = a.getAsJsonObject().get("value");
            if (v == null || v.isJsonNull()) return "";
            if (v.isJsonPrimitive()) return v.getAsString();
            if (v.isJsonObject()) return string(v.getAsJsonObject(), "value");
        }
        return null;
    }

    /** True for MDX tag nodes (flow or inline). */
    public static boolean isTag(JsonObject node) {
        String type = string(node, "type");
        return "mdxJsxFlowElement".equals(type) || "mdxJsxTextElement".equals(type);
    }

    /** The plain text of the first heading, or null. */
    public static String firstHeading(JsonElement node) {
        if (node == null || !node.isJsonObject()) return null;
        JsonObject o = node.getAsJsonObject();
        if ("heading".equals(string(o, "type"))) {
            StringBuilder b = new StringBuilder();
            text(o, b);
            String t = b.toString().trim();
            return t.isEmpty() ? null : t;
        }
        JsonElement children = o.get("children");
        if (children == null || !children.isJsonArray()) return null;
        for (JsonElement c : children.getAsJsonArray()) {
            String t = firstHeading(c);
            if (t != null) return t;
        }
        return null;
    }

    private static void text(JsonObject o, StringBuilder b) {
        JsonElement value = o.get("value");
        if (value != null && value.isJsonPrimitive() && !isTag(o)) b.append(value.getAsString());
        JsonElement children = o.get("children");
        if (children == null || !children.isJsonArray()) return;
        for (JsonElement c : children.getAsJsonArray()) {
            if (c.isJsonObject()) text(c.getAsJsonObject(), b);
        }
    }

    /** The formulas written as $$...$$ in a page tree's texts, code and attributes, trimmed. */
    public static Set<String> formulas(JsonElement node) {
        Set<String> out = new LinkedHashSet<String>();
        formulas(node, out);
        return out;
    }

    private static void formulas(JsonElement node, Set<String> out) {
        if (node.isJsonObject()) {
            for (Map.Entry<String, JsonElement> e : node.getAsJsonObject().entrySet()) formulas(e.getValue(), out);
        } else if (node.isJsonArray()) {
            for (JsonElement e : node.getAsJsonArray()) formulas(e, out);
        } else if (node.isJsonPrimitive()) {
            Matcher m = FORMULA.matcher(node.getAsString());
            while (m.find()) {
                String formula = m.group(1).trim();
                if (!formula.isEmpty()) out.add(formula);
            }
        }
    }

    /** The site's item key: lower-case registry name, "@meta" unless 0 (as the NEI export's item ids). */
    public static String itemKey(String registryName, int meta) {
        String id = registryName.trim();
        int colon = id.indexOf(':');
        id = colon < 0 ? id.toLowerCase(Locale.ROOT)
            : id.substring(0, colon).toLowerCase(Locale.ROOT) + ":" + id.substring(colon + 1).toLowerCase(Locale.ROOT);
        return meta == 0 ? id : id + "@" + meta;
    }

    /** pages/<namespace>/<path>.json for a page id, with anything odd replaced; null for a path that climbs out. */
    public static String pageFile(String namespace, String path) {
        String p = (namespace + "/" + path).replace('\\', '/');
        for (String part : p.split("/")) {
            if (part.isEmpty() || part.equals(".") || part.equals("..")) return null;
        }
        return "pages/" + p.replaceAll("[^A-Za-z0-9._/-]", "_") + ".json";
    }

    /** A picture's file name: content hash plus the source's extension. */
    public static String assetFile(String sourcePath, byte[] bytes) {
        String name = sourcePath.substring(sourcePath.lastIndexOf('/') + 1);
        int dot = name.lastIndexOf('.');
        String ext = dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
        return "assets/" + sha1(bytes) + (ext.isEmpty() ? "" : "." + ext);
    }

    /** True for links that leave the guide (web addresses and the like). */
    public static boolean isExternal(String url) {
        return url.matches("^[a-zA-Z][a-zA-Z0-9+.-]*://.*") || url.startsWith("mailto:") || url.startsWith("//");
    }

    /** Front matter values (YAML maps, lists, scalars) as JSON; anything else as its text. */
    public static JsonElement toJson(Object value) {
        if (value == null) return JsonNull.INSTANCE;
        if (value instanceof String) return new JsonPrimitive((String) value);
        if (value instanceof Number) return new JsonPrimitive((Number) value);
        if (value instanceof Boolean) return new JsonPrimitive((Boolean) value);
        if (value instanceof Map) {
            JsonObject o = new JsonObject();
            for (Map.Entry<?, ?> e : ((Map<?, ?>) value).entrySet()) o.add(String.valueOf(e.getKey()), toJson(e.getValue()));
            return o;
        }
        if (value instanceof Iterable) {
            JsonArray a = new JsonArray();
            for (Object v : (Iterable<?>) value) a.add(toJson(v));
            return a;
        }
        if (value instanceof Object[]) {
            JsonArray a = new JsonArray();
            for (Object v : (Object[]) value) a.add(toJson(v));
            return a;
        }
        return new JsonPrimitive(String.valueOf(value));
    }

    /** Strings in a front matter value that is a string or a list of them. */
    public static void strings(Object value, List<String> out) {
        if (value instanceof String) {
            out.add((String) value);
        } else if (value instanceof Iterable) {
            for (Object v : (Iterable<?>) value) strings(v, out);
        }
    }

    public static String sha1(byte[] bytes) {
        return hex("SHA-1", bytes);
    }

    public static String sha256(byte[] bytes) {
        return hex("SHA-256", bytes);
    }

    /** A file of the exporter's own jar. */
    static byte[] resource(String name) throws IOException, ThaumFiles.Problem {
        try (InputStream in = BookFiles.class.getResourceAsStream("/" + name)) {
            if (in == null) throw new ThaumFiles.Problem(name + " is not in the exporter's jar.");
            return readAll(in);
        }
    }

    public static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toByteArray();
    }

    public static void writeJson(File f, Object value) throws IOException {
        File parent = f.getAbsoluteFile().getParentFile();
        if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IOException("Could not create " + parent);
        java.nio.file.Files.write(f.toPath(), new com.google.gson.GsonBuilder().setPrettyPrinting().disableHtmlEscaping().create()
            .toJson(value).getBytes("UTF-8"));
    }

    public static void deleteTree(File f) {
        File[] children = f.listFiles();
        if (children != null) {
            for (File c : children) deleteTree(c);
        }
        f.delete();
    }

    private static String hex(String algorithm, byte[] bytes) {
        try {
            StringBuilder b = new StringBuilder();
            for (byte x : MessageDigest.getInstance(algorithm).digest(bytes)) b.append(String.format("%02x", Byte.valueOf(x)));
            return b.toString();
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    private static JsonObject object(JsonObject o, String name) {
        JsonElement e = o.get(name);
        return e != null && e.isJsonObject() ? e.getAsJsonObject() : null;
    }

    static String string(JsonObject o, String name) {
        JsonElement e = o.get(name);
        return e != null && e.isJsonPrimitive() ? e.getAsString() : null;
    }
}
