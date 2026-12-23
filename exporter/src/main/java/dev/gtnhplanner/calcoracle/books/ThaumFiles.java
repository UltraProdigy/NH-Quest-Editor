package dev.gtnhplanner.calcoracle.books;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The parts of the Thaumonomicon export that don't need the game, and the check of its output: the book's
 * pictures and page text belong to their authors and everything this repository publishes is public.
 */
public final class ThaumFiles {

    public static final String FORMAT = "nh-quest-editor.books.thaum.v1";

    private static final Pattern CODE = Pattern.compile("</?[A-Z]{2,10}>|\u00a7[0-9A-FK-ORa-fk-or]");
    private static final Set<String> TEXT_FIELDS = new HashSet<String>(
        Arrays.asList("text", "description", "desc", "caption", "content", "body", "lore", "summary", "source"));
    /** Research names have up to 6. */
    private static final int MAX_WORDS = 8;

    private ThaumFiles() {}

    /** A failure whose message is ours, so it can be logged; any other exception might quote a page. */
    public static final class Problem extends Exception {

        private static final long serialVersionUID = 1L;

        public Problem(String message) {
            super(message);
        }
    }

    /** What may be said of a failure in a public log: our own message, or the exception's class and where it came from. */
    public static String reason(Throwable t) {
        Throwable c = t;
        while ((c instanceof java.lang.reflect.InvocationTargetException || c instanceof java.util.concurrent.ExecutionException)
            && c.getCause() != null) {
            c = c.getCause();
        }
        if (c instanceof Problem) return c.getMessage();
        StringBuilder b = new StringBuilder(c.getClass().getSimpleName());
        StackTraceElement[] stack = c.getStackTrace();
        for (int i = 0; i < stack.length && i < 4; i++) {
            String type = stack[i].getClassName();
            b.append(i == 0 ? " at " : "<").append(type.substring(type.lastIndexOf('.') + 1)).append('.')
                .append(stack[i].getMethodName()).append(':').append(stack[i].getLineNumber());
        }
        return b.toString();
    }

    /** A lang key, not words written straight into the page (some addons do that). */
    public static boolean isLangKey(String key) {
        return key != null && key.length() <= 120 && key.matches("[A-Za-z0-9_.:@+\\-]*[._][A-Za-z0-9_.:@+\\-]+");
    }

    /** {lang | literal, length, codes[, text]} for a page's text; the text itself only when include is set. */
    public static JsonObject textInfo(String key, String text, boolean include) {
        JsonObject o = new JsonObject();
        if (isLangKey(key)) o.addProperty("lang", key);
        else o.addProperty("literal", Boolean.TRUE);
        o.addProperty("length", Integer.valueOf(text == null ? 0 : text.length()));
        JsonObject codes = new JsonObject();
        for (Map.Entry<String, Integer> e : codes(text).entrySet()) codes.addProperty(e.getKey(), e.getValue());
        if (!codes.entrySet().isEmpty()) o.add("codes", codes);
        if (include) o.addProperty("text", text);
        return o;
    }

    /** How often each formatting code is in a text: "BR", "IMG", "\u00a7l". Closing tags aren't counted. */
    public static Map<String, Integer> codes(String text) {
        Map<String, Integer> out = new TreeMap<String, Integer>();
        if (text == null) return out;
        Matcher m = CODE.matcher(text);
        while (m.find()) {
            String code = m.group();
            if (code.startsWith("</")) continue;
            count(out, code.startsWith("<") ? code.substring(1, code.length() - 1) : code.toLowerCase(Locale.ROOT));
        }
        return out;
    }

    public static void count(Map<String, Integer> counts, String name) {
        Integer n = counts.get(name);
        counts.put(name, Integer.valueOf(n == null ? 1 : n.intValue() + 1));
    }

    /**
     * Why the output can't be published, empty when it can: a file that isn't JSON, a picture inside one, and,
     * with textAllowed off, a text field, a page's codes, a string as long as a sentence or one holding any of
     * the texts read. Says where, never what.
     */
    public static List<String> problems(File dir, boolean textAllowed, Collection<String> texts) throws IOException {
        List<String> found = new ArrayList<String>();
        List<String> long_ = new ArrayList<String>();
        for (String t : texts) if (words(t) >= 5) long_.add(t);
        files(dir, dir, textAllowed, long_, found);
        return found;
    }

    private static void files(File root, File f, boolean textAllowed, List<String> texts, List<String> found) throws IOException {
        File[] children = f.listFiles();
        if (children != null) {
            Arrays.sort(children);
            for (File c : children) files(root, c, textAllowed, texts, found);
            return;
        }
        String name = f.getPath().substring(root.getPath().length() + 1);
        if (!name.endsWith(".json")) {
            found.add(name + ": not a JSON file");
            return;
        }
        JsonElement json;
        try {
            json = JsonParser.parseString(new String(Files.readAllBytes(f.toPath()), "UTF-8"));
        } catch (RuntimeException e) {
            found.add(name + ": not JSON inside");
            return;
        }
        if (!json.isJsonObject()) found.add(name + ": not a JSON object");
        values(name, json, textAllowed, texts, found);
    }

    private static void values(String where, JsonElement e, boolean textAllowed, List<String> texts, List<String> found) {
        if (found.size() >= 20) return;
        if (e.isJsonObject()) {
            for (Map.Entry<String, JsonElement> x : e.getAsJsonObject().entrySet()) {
                String key = x.getKey();
                if (!textAllowed && TEXT_FIELDS.contains(key.toLowerCase(Locale.ROOT))) found.add(where + ": a \"" + key + "\" field");
                String safe = key.length() <= 60 && words(key) <= 4 ? key : "(long key)";
                string(where + " > key", key, textAllowed, texts, found);
                values(where + "." + safe, x.getValue(), textAllowed, texts, found);
            }
        } else if (e.isJsonArray()) {
            int i = 0;
            for (JsonElement x : e.getAsJsonArray()) values(where + "[" + i++ + "]", x, textAllowed, texts, found);
        } else if (e.isJsonPrimitive() && e.getAsJsonPrimitive().isString()) {
            string(where, e.getAsString(), textAllowed, texts, found);
        }
    }

    private static void string(String where, String s, boolean textAllowed, List<String> texts, List<String> found) {
        if (s.contains("data:image") || s.contains("iVBORw0KGgo") || s.contains("\u0089PNG")) {
            found.add(where + ": a picture in a string");
        }
        if (textAllowed) return;
        if (s.contains("<BR>") || s.contains("<LINE>") || s.contains("<IMG>")) {
            found.add(where + ": page codes in a string");
            return;
        }
        int words = words(s);
        if (words > MAX_WORDS) {
            found.add(where + ": a string of " + words + " words");
        } else if (words >= 5) {
            for (String t : texts) {
                if (s.contains(t)) {
                    found.add(where + ": a text of the book");
                    return;
                }
            }
        }
    }

    static int words(String s) {
        String t = s == null ? "" : s.trim();
        return t.isEmpty() ? 0 : t.split("\\s+").length;
    }
}
