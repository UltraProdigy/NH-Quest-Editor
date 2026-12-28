package dev.gtnhplanner.calcoracle.books;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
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
 * The parts of the Thaumonomicon export that don't need the game, and the check of a book's output, which the
 * Lexica Botania shares: the books' pictures and page text belong to their authors and everything this
 * repository publishes is public. What the authors allow is in LexicaRights and ThaumRights.
 */
public final class ThaumFiles {

    public static final String FORMAT = "nh-quest-editor.books.thaum.v1";

    /** What a book's page text looks like. */
    static final class Format {

        private final Pattern code;
        private final int textWords;
        private final String[] marks;

        /** code: a formatting code; textWords: from how many words on a text is looked for; marks: codes no other string has. */
        Format(String code, int textWords, String... marks) {
            this.code = Pattern.compile(code);
            this.textWords = textWords;
            this.marks = marks;
        }
    }

    static final Format THAUM = new Format("</?[A-Z]{2,10}>|\u00a7[0-9A-FK-ORa-fk-or]", 5, "<BR>", "<LINE>", "<IMG>");

    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();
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
        return textInfo(THAUM, key, text, include);
    }

    static JsonObject textInfo(Format format, String key, String text, boolean include) {
        JsonObject o = new JsonObject();
        if (isLangKey(key)) o.addProperty("lang", key);
        else o.addProperty("literal", Boolean.TRUE);
        o.addProperty("length", Integer.valueOf(text == null ? 0 : text.length()));
        JsonObject codes = new JsonObject();
        for (Map.Entry<String, Integer> e : codes(format, text).entrySet()) codes.addProperty(e.getKey(), e.getValue());
        if (!codes.entrySet().isEmpty()) o.add("codes", codes);
        if (include) o.addProperty("text", text);
        return o;
    }

    /** How often each formatting code is in a text: "BR", "IMG", "\u00a7l". Closing tags aren't counted. */
    public static Map<String, Integer> codes(String text) {
        return codes(THAUM, text);
    }

    static Map<String, Integer> codes(Format format, String text) {
        Map<String, Integer> out = new TreeMap<String, Integer>();
        if (text == null) return out;
        Matcher m = format.code.matcher(text);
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

    /** Writes a book's one file and returns its size; when the check finds anything, deletes the folder and throws. */
    static int write(File dir, String name, JsonObject book, Format format, boolean textAllowed, Collection<String> texts) throws IOException, Problem {
        byte[] bytes = GSON.toJson(book).getBytes("UTF-8");
        if (!dir.mkdirs() && !dir.isDirectory()) throw new IOException("Could not create the output folder");
        Files.write(new File(dir, name).toPath(), bytes);
        List<String> problems = problems(dir, format, textAllowed, texts);
        if (!problems.isEmpty()) {
            BookFiles.deleteTree(dir);
            throw new Problem("The output holds what must not be published, so it was deleted: "
                + String.join("; ", problems.subList(0, Math.min(5, problems.size()))));
        }
        return bytes.length;
    }

    /**
     * Why the output can't be published, empty when it can: a file that isn't JSON, a picture inside one, and,
     * with textAllowed off, a text field, a page's codes, a string as long as a sentence or one holding any of
     * the texts read. Says where, never what.
     */
    public static List<String> problems(File dir, boolean textAllowed, Collection<String> texts) throws IOException {
        return problems(dir, THAUM, textAllowed, texts);
    }

    static List<String> problems(File dir, Format format, boolean textAllowed, Collection<String> texts) throws IOException {
        List<String> found = new ArrayList<String>();
        List<String> long_ = new ArrayList<String>();
        for (String t : texts) if (words(t) >= format.textWords) long_.add(t);
        files(dir, dir, format, textAllowed, long_, found);
        return found;
    }

    private static void files(File root, File f, Format format, boolean textAllowed, List<String> texts, List<String> found) throws IOException {
        File[] children = f.listFiles();
        if (children != null) {
            Arrays.sort(children);
            for (File c : children) files(root, c, format, textAllowed, texts, found);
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
        values(name, json, format, textAllowed, texts, found);
    }

    /** The check of one file's content as if no text were allowed. */
    static void values(String where, JsonElement e, Format format, Collection<String> texts, List<String> found) {
        List<String> long_ = new ArrayList<String>();
        for (String t : texts) if (words(t) >= format.textWords) long_.add(t);
        values(where, e, format, false, long_, found);
    }

    private static void values(String where, JsonElement e, Format format, boolean textAllowed, List<String> texts, List<String> found) {
        if (found.size() >= 20) return;
        if (e.isJsonObject()) {
            for (Map.Entry<String, JsonElement> x : e.getAsJsonObject().entrySet()) {
                String key = x.getKey();
                if (!textAllowed && TEXT_FIELDS.contains(key.toLowerCase(Locale.ROOT))) found.add(where + ": a \"" + key + "\" field");
                String safe = key.length() <= 60 && words(key) <= 4 ? key : "(long key)";
                string(where + " > key", key, format, textAllowed, texts, found);
                values(where + "." + safe, x.getValue(), format, textAllowed, texts, found);
            }
        } else if (e.isJsonArray()) {
            int i = 0;
            for (JsonElement x : e.getAsJsonArray()) values(where + "[" + i++ + "]", x, format, textAllowed, texts, found);
        } else if (e.isJsonPrimitive() && e.getAsJsonPrimitive().isString()) {
            string(where, e.getAsString(), format, textAllowed, texts, found);
        }
    }

    private static void string(String where, String s, Format format, boolean textAllowed, List<String> texts, List<String> found) {
        if (s.contains("data:image") || s.contains("iVBORw0KGgo") || s.contains("\u0089PNG")) {
            found.add(where + ": a picture in a string");
        }
        if (textAllowed) return;
        for (String mark : format.marks) {
            if (s.contains(mark)) {
                found.add(where + ": page codes in a string");
                return;
            }
        }
        int words = words(s);
        if (words > MAX_WORDS) {
            found.add(where + ": a string of " + words + " words");
        } else if (words >= format.textWords) {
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
