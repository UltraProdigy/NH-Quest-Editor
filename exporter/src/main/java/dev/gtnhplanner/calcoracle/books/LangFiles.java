package dev.gtnhplanner.calcoracle.books;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Where a book's texts live upstream: the lang file in the mod's repo at the tag the pack ships. */
final class LangFiles {

    /** A jar's lang file sits here in the GTNH repos. */
    static final String RESOURCES = "src/main/resources/";
    private static final Pattern VERSION = Pattern.compile("-(\\d+(?:\\.\\d+)+[\\w.+-]*?)\\.jar$");
    private static final Pattern GITHUB = Pattern.compile("^https://github\\.com/([\\w.-]+/[\\w.-]+)$");

    private final Map<String, Integer> index = new LinkedHashMap<String, Integer>();
    private final JsonArray files = new JsonArray();

    /** Each key's path in the jar and its value as written, the last one where a key is there twice. */
    static void read(InputStream in, String path, Map<String, String[]> into) throws IOException {
        String text = new String(BookFiles.readAll(in), StandardCharsets.UTF_8);
        if (text.startsWith("\ufeff")) text = text.substring(1);
        for (String line : text.split("\n", -1)) {
            if (line.endsWith("\r")) line = line.substring(0, line.length() - 1);
            int eq = line.indexOf('=');
            if (line.isEmpty() || line.charAt(0) == '#' || eq < 1) continue;
            into.put(line.substring(0, eq), new String[] { path, line.substring(eq + 1) });
        }
    }

    /** The tag of the version in a jar's name ("Mod-1.2.3-GTNH.jar"), else the mod's own version. */
    static String ref(String jarName, String version) {
        Matcher m = VERSION.matcher(jarName == null ? "" : jarName);
        return m.find() ? m.group(1).replaceFirst("^1\\.7\\.10-(?=\\d)", "") : version;
    }

    /** "owner/name" of a GitHub address; null for any other. */
    static String repo(String url) {
        Matcher m = GITHUB.matcher(url == null ? "" : url);
        return m.matches() ? m.group(1) : null;
    }

    /** The number of the file in the table, added on first use. */
    int add(String mod, String repo, String jarPath, String ref) {
        String path = RESOURCES + jarPath;
        String id = repo + "|" + path + "|" + ref;
        Integer n = index.get(id);
        if (n != null) return n.intValue();
        JsonObject o = new JsonObject();
        o.addProperty("mod", mod);
        o.addProperty("repo", repo);
        o.addProperty("path", path);
        o.addProperty("ref", ref);
        files.add(o);
        index.put(id, Integer.valueOf(files.size() - 1));
        return files.size() - 1;
    }

    /** [{mod, repo, path, ref}], in the order first used. */
    JsonArray json() {
        return files;
    }
}
