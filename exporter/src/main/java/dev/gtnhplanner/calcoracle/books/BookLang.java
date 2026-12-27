package dev.gtnhplanner.calcoracle.books;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * The Thaumonomicon's or Lexica's texts and names in this boot's language, matched to the en_US book of the same build:
 * a text only where the English book let one through (its "text", not withheld, not by a mod of ThaumRights.LEFT_OUT),
 * a name wherever the English book shows one. Paths: field names, and in lists the entry's "key" or else its index.
 */
public final class BookLang {

    public static final String FORMAT = "nhqe-book-lang-1";
    private static final String[] NAMES = { "name", "from" };
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();

    private final JsonObject texts = new JsonObject(), names = new JsonObject();
    private int same, notLetThrough, unmatched;

    public static JsonObject of(String book, String locale, JsonObject english, JsonObject live) {
        BookLang b = new BookLang();
        for (Map.Entry<String, JsonElement> e : live.entrySet()) {
            if (e.getKey().equals("warnings") || !english.has(e.getKey())) continue;
            b.walk(english.get(e.getKey()), e.getValue(), e.getKey());
        }
        JsonObject o = new JsonObject();
        o.addProperty("format", FORMAT);
        o.addProperty("book", book);
        o.addProperty("locale", locale);
        o.add("texts", b.texts);
        o.add("names", b.names);
        JsonObject counts = new JsonObject();
        counts.addProperty("texts", Integer.valueOf(b.texts.size()));
        counts.addProperty("names", Integer.valueOf(b.names.size()));
        counts.addProperty("sameAsEnglish", Integer.valueOf(b.same));
        counts.addProperty("notLetThrough", Integer.valueOf(b.notLetThrough));
        counts.addProperty("unmatched", Integer.valueOf(b.unmatched));
        o.add("counts", counts);
        return o;
    }

    private void walk(JsonElement en, JsonElement live, String path) {
        if (en.isJsonObject() && live.isJsonObject()) {
            JsonObject e = en.getAsJsonObject(), l = live.getAsJsonObject();
            String text = BookFiles.string(l, "text");
            if (text != null) {
                String shown = BookFiles.string(e, "text"), by = BookFiles.string(e, "by");
                String enKey = BookFiles.string(e, "lang"), liveKey = BookFiles.string(l, "lang");
                if (shown == null || e.has("withheld") || (by != null && ThaumRights.LEFT_OUT.containsKey(by))) notLetThrough++;
                else if (enKey != null && liveKey != null && !enKey.equals(liveKey)) unmatched++;
                else if (shown.equals(text)) same++;
                else texts.addProperty(path, text);
            }
            for (String field : NAMES) {
                String a = BookFiles.string(e, field), b = BookFiles.string(l, field);
                if (a != null && b != null && !a.equals(b)) names.addProperty(path + "/" + field, b);
            }
            for (Map.Entry<String, JsonElement> x : l.entrySet()) {
                if (x.getKey().equals("text") || !e.has(x.getKey())) continue;
                walk(e.get(x.getKey()), x.getValue(), path + "/" + x.getKey());
            }
        } else if (en.isJsonArray() && live.isJsonArray()) {
            JsonArray e = en.getAsJsonArray(), l = live.getAsJsonArray();
            Map<String, JsonElement> byKey = new HashMap<String, JsonElement>();
            for (JsonElement x : e) {
                String key = x.isJsonObject() ? BookFiles.string(x.getAsJsonObject(), "key") : null;
                if (key != null) byKey.put(key, x);
            }
            if (!byKey.isEmpty()) {
                for (JsonElement x : l) {
                    String key = x.isJsonObject() ? BookFiles.string(x.getAsJsonObject(), "key") : null;
                    if (key != null && byKey.containsKey(key)) walk(byKey.get(key), x, path + "/" + key);
                    else unmatched++;
                }
            } else if (e.size() == l.size()) {
                for (int i = 0; i < l.size(); i++) walk(e.get(i), l.get(i), path + "/" + i);
            } else {
                unmatched++;
            }
        }
    }

    public static JsonObject read(File file) throws IOException {
        return JsonParser.parseString(new String(Files.readAllBytes(file.toPath()), "UTF-8")).getAsJsonObject();
    }

    /** Writes it as <dir>/<book>.lang.json and returns its counts. */
    public static Map<String, Object> write(File dir, JsonObject lang, long started) throws IOException {
        if (!dir.mkdirs() && !dir.isDirectory()) throw new IOException("Could not create the output folder");
        byte[] bytes = GSON.toJson(lang).getBytes("UTF-8");
        Files.write(new File(dir, lang.get("book").getAsString() + ".lang.json").toPath(), bytes);
        Map<String, Object> info = new LinkedHashMap<String, Object>();
        info.put("locale", lang.get("locale").getAsString());
        for (Map.Entry<String, JsonElement> e : lang.getAsJsonObject("counts").entrySet()) info.put(e.getKey(), Integer.valueOf(e.getValue().getAsInt()));
        info.put("bytes", Integer.valueOf(bytes.length));
        info.put("seconds", Long.valueOf((System.currentTimeMillis() - started) / 1000L));
        return info;
    }

    public static String locale() {
        String code = net.minecraft.client.Minecraft.getMinecraft().gameSettings.language;
        return code == null ? "en_US" : code;
    }
}
