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
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * Which of the Lexica Botania's texts and pictures may be published, and the check of what was written. A text
 * is let through when its lang key is in the jar of exactly one mod below and it isn't Thaumcraft's; a picture
 * when it is listed. Where the pictures are from is in lexica-notice.txt, which goes with the export.
 */
final class LexicaRights {

    static final String NOTICE = "NOTICE.txt";
    static final String BOTANIA = "Botania";

    static final class Mod {

        final String id, name, author, license, licenseUrl, url;
        /** "owner/name" on GitHub of the source the pack's jar is built from. */
        final String repo;

        Mod(String id, String name, String author, String license, String licenseUrl, String url) {
            this(id, name, author, license, licenseUrl, url, LangFiles.repo(url));
        }

        Mod(String id, String name, String author, String license, String licenseUrl, String url, String repo) {
            this.id = id;
            this.name = name;
            this.author = author;
            this.license = license;
            this.licenseUrl = licenseUrl;
            this.url = url;
            this.repo = repo;
        }
    }

    /** The mods whose licenses allow this; read at the versions the pack ships. */
    static final List<Mod> MODS = Arrays.asList(
        new Mod(BOTANIA, "Botania", "Vazkii", "Botania License", "https://botaniamod.net/license.html", "https://botaniamod.net", "GTNewHorizons/Botania"),
        new Mod("botanichorizons", "Botanic Horizons", "Marcel \"(com)buster\" Sondaar", "CC BY-NC-SA 4.0",
            "https://creativecommons.org/licenses/by-nc-sa/4.0/", "https://github.com/GTNewHorizons/Botanic-horizons"),
        new Mod("MagicBees", "Magic Bees", "MysteriousAges", "WTFPL 2", "http://www.wtfpl.net/txt/copying/", "https://github.com/GTNewHorizons/MagicBees"),
        new Mod("ForbiddenMagic", "Forbidden Magic", "Spiteful Fox", "WTFPL 2", "http://www.wtfpl.net/txt/copying/",
            "https://github.com/GTNewHorizons/ForbiddenMagic"),
        new Mod("Avaritia", "Avaritia", "Spiteful Fox", "MIT License", "https://opensource.org/license/mit", "https://github.com/GTNewHorizons/Avaritia"));

    /** Texture name -> the mod whose jar it is copied from. */
    static final Map<String, String> PICTURES = new LinkedHashMap<String, String>();

    static {
        String gui = "botania:textures/gui/";
        for (String name : new String[] { "lexicon", "paper", "craftingOverlay", "manaInfusionOverlay", "petalOverlay", "terrasteelOverlay",
            "elvenTradeOverlay", "sheddingOverlay", "multiblockOverlay", "manaHud", "categories/alfhomancy", "categories/basics", "categories/baubles",
            "categories/devices", "categories/ender", "categories/functionalFlowers", "categories/generationFlowers", "categories/index",
            "categories/mana", "categories/misc", "categories/tools", "entries/apothecary", "entries/azulejos", "entries/banners",
            "entries/craftCrate", "entries/elvenGarde", "entries/flowers", "entries/hydroangeas", "entries/metamorphicStones", "entries/pureDaisy",
            "entries/unstableBlock" }) {
            PICTURES.put(gui + name + ".png", BOTANIA);
        }
        PICTURES.put("botanichorizons:textures/gui/mechanisation.png", "botanichorizons");
        PICTURES.put("avaritia:textures/gui/lexiconCraftingOverlay.png", "Avaritia");
    }

    /** What is in the mods' own jars, whatever a resource pack or the pack's configs put over it. */
    interface Jars {

        /** Null when the mod isn't loaded. */
        String version(String mod);

        /** The mod's English lang file; throws when the mod is loaded and has none. */
        Map<String, String> lang(String mod) throws Exception;

        /** Whether a mod that isn't one of these has the key as well. */
        boolean elsewhere(String key, Set<String> these) throws Exception;

        /** Null when the jar has no such file. */
        byte[] file(String mod, String path) throws Exception;

        /** Lang key -> {path of its English lang file in the jar, value as written}. */
        Map<String, String[]> files(String mod) throws Exception;

        /** The tag of the mod's source that the jar is built from. */
        String ref(String mod);
    }

    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();
    private static final String THAUMCRAFT = "Thaumcraft";
    /** Botania's texts share common phrases of up to 7 words with Thaumcraft's, none of 8. */
    private static final int SAME_WORDS = 8;
    private static final byte[] PNG = { (byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n' };

    private final Jars jars;
    private final Map<String, Map<String, String>> langs = new LinkedHashMap<String, Map<String, String>>();
    private final Set<String> thaumcraft = new HashSet<String>();
    /** Lang key -> the text let through. */
    private final Map<String, String> allowed = new HashMap<String, String>();
    private final Map<String, byte[]> files = new LinkedHashMap<String, byte[]>();
    private final Map<String, Map<String, String[]>> sources = new HashMap<String, Map<String, String[]>>();
    private final LangFiles langFiles = new LangFiles();
    /** Raw values written beside what was let through; keys and values of the texts withheld. */
    private final Set<String> allowedRaw = new HashSet<String>(), hidden = new HashSet<String>(), withheldRaw = new HashSet<String>();

    final Map<String, Integer> textsPerMod = new TreeMap<String, Integer>();
    final Map<String, Integer> picturesLeftOut = new TreeMap<String, Integer>();
    /** Per mod: texts and names that can be changed in its lang file. */
    final Map<String, Integer> editable = new TreeMap<String, Integer>(), editableNames = new TreeMap<String, Integer>();
    final List<String> notes = new ArrayList<String>();
    int withheld, edited, pictures;

    LexicaRights(Jars jars) throws Exception {
        this.jars = jars;
        for (Mod mod : MODS) {
            if (jars.version(mod.id) == null) continue;
            langs.put(mod.id, jars.lang(mod.id));
            sources.put(mod.id, jars.files(mod.id));
        }
        if (jars.version(THAUMCRAFT) != null) {
            Map<String, String> lang = jars.lang(THAUMCRAFT);
            langs.put(THAUMCRAFT, lang);
            for (String text : lang.values()) thaumcraft.addAll(runs(text));
        }
    }

    /** The mod below whose text the key is; null when that is none, several or Thaumcraft. */
    String owner(String key) {
        String owner = null;
        for (Map.Entry<String, Map<String, String>> e : langs.entrySet()) {
            if (!e.getValue().containsKey(key)) continue;
            if (owner != null || e.getKey().equals(THAUMCRAFT)) return null;
            owner = e.getKey();
        }
        return owner;
    }

    /** Adds "text", with "by" unless it is Botania's and "edited" when it isn't as in the mod's jar; or "withheld". */
    void add(JsonObject o, String key, String text) throws Exception {
        if (text.trim().isEmpty()) return;
        String owner = o.has("lang") ? owner(key) : null;
        boolean changed = owner != null && !text.equals(langs.get(owner).get(key));
        if (owner == null || likeThaumcraft(text) || (changed && jars.elsewhere(key, langs.keySet()))) {
            o.addProperty("withheld", Boolean.TRUE);
            if (o.has("lang")) {
                o.remove("lang");
                hidden.add(key);
                for (Map.Entry<String, Map<String, String>> e : langs.entrySet()) {
                    if (e.getValue().containsKey(key)) withheldRaw.add(e.getValue().get(key));
                    Map<String, String[]> f = sources.get(e.getKey());
                    if (f != null && f.containsKey(key)) withheldRaw.add(f.get(key)[1]);
                }
            }
            withheld++;
            return;
        }
        o.addProperty("text", text);
        by(o, key);
        if (changed) {
            o.addProperty("edited", Boolean.TRUE);
            edited++;
        } else if (where(o, owner, key, text, "file", "raw")) {
            ThaumFiles.count(editable, owner);
        }
        allowed.put(key, text);
        ThaumFiles.count(textsPerMod, owner);
    }

    /** An entry's name: where it is written, when its key is one allowed mod's and the game shows it as written. */
    void name(JsonObject o, String key, String name) {
        String owner = owner(key);
        if (owner != null && name.equals(langs.get(owner).get(key)) && where(o, owner, key, name, "nameFile", "nameRaw")) ThaumFiles.count(editableNames, owner);
    }

    private boolean where(JsonObject o, String owner, String key, String shown, String fileField, String rawField) {
        Map<String, String[]> f = sources.get(owner);
        String repo = null;
        for (Mod mod : MODS) if (mod.id.equals(owner)) repo = mod.repo;
        if (repo == null || f == null || !f.containsKey(key)) return false;
        String[] at = f.get(key);
        o.addProperty(fileField, Integer.valueOf(langFiles.add(owner, repo, at[0], jars.ref(owner))));
        if (!at[1].equals(shown)) {
            o.addProperty(rawField, at[1]);
            allowedRaw.add(at[1]);
        }
        return true;
    }

    /** The lang files that "file" and "nameFile" count in. */
    JsonArray langFiles() {
        return langFiles.json();
    }

    /** Says whose the key is, unless it is Botania's. */
    void by(JsonObject o, String key) {
        String owner = owner(key);
        if (owner != null && !owner.equals(BOTANIA)) o.addProperty("by", owner);
    }

    /** The mods above that are loaded: {id: {name, version, author, license, licenseUrl, url}}. */
    JsonObject sources() {
        JsonObject all = new JsonObject();
        for (Mod mod : MODS) {
            if (!langs.containsKey(mod.id)) continue;
            JsonObject o = new JsonObject();
            o.addProperty("name", mod.name);
            o.addProperty("version", jars.version(mod.id));
            o.addProperty("author", mod.author);
            o.addProperty("license", mod.license);
            o.addProperty("licenseUrl", mod.licenseUrl);
            o.addProperty("url", mod.url);
            all.add(mod.id, o);
        }
        return all;
    }

    /** Reads the listed pictures, {texture name: file}, and counts the ones named in the book that aren't listed. */
    JsonObject pictures(Collection<String> named) throws Exception {
        JsonObject o = new JsonObject();
        for (Map.Entry<String, String> e : PICTURES.entrySet()) {
            String name = e.getKey();
            byte[] bytes = langs.containsKey(e.getValue()) ? jars.file(e.getValue(), "assets/" + name.replace(':', '/')) : null;
            if (bytes == null) {
                notes.add(name + ": not found");
                continue;
            }
            files.put(pictureFile(name), bytes);
            o.addProperty(name, pictureFile(name));
            pictures++;
        }
        for (String name : named) if (!PICTURES.containsKey(name)) ThaumFiles.count(picturesLeftOut, name);
        return o;
    }

    static String pictureFile(String texture) {
        return "pictures/" + texture.replace(":textures/", "/");
    }

    /** Writes the book, its notice and the pictures; when the check finds anything, deletes the folder and throws. */
    int write(File dir, String name, JsonObject book, byte[] notice, Collection<String> texts) throws Exception {
        byte[] bytes = GSON.toJson(book).getBytes("UTF-8");
        files.put(name, bytes);
        files.put(NOTICE, notice);
        for (Map.Entry<String, byte[]> e : files.entrySet()) {
            File f = new File(dir, e.getKey());
            if (!f.getParentFile().mkdirs() && !f.getParentFile().isDirectory()) throw new IOException("Could not create the output folder");
            Files.write(f.toPath(), e.getValue());
        }
        List<String> problems = problems(dir, name, notice, texts);
        if (!problems.isEmpty()) {
            BookFiles.deleteTree(dir);
            throw new ThaumFiles.Problem("The output holds what must not be published, so it was deleted: "
                + String.join("; ", problems.subList(0, Math.min(5, problems.size()))));
        }
        return bytes.length;
    }

    /** Why the output can't be published, empty when it can. Says where, never what. */
    List<String> problems(File dir, String name, byte[] notice, Collection<String> texts) throws IOException {
        List<String> found = new ArrayList<String>();
        Set<String> listed = new HashSet<String>();
        for (String picture : PICTURES.keySet()) listed.add(pictureFile(picture));
        for (String file : list(dir, "", new ArrayList<String>())) {
            byte[] bytes = Files.readAllBytes(new File(dir, file).toPath());
            if (file.equals(name)) {
                JsonElement json;
                try {
                    json = JsonParser.parseString(new String(bytes, "UTF-8"));
                } catch (RuntimeException e) {
                    found.add(file + ": not JSON inside");
                    continue;
                }
                int count = json.isJsonObject() && json.getAsJsonObject().has("langFiles") ? langFiles(file, json.getAsJsonObject().get("langFiles"), found) : 0;
                Set<String> keys = new HashSet<String>(hidden);
                keys.removeAll(allowed.keySet());
                texts(file, json, keys, count, found);
                List<String> read = new ArrayList<String>(texts);
                read.addAll(withheldRaw);
                // What is left without the texts let through must hold no text at all.
                ThaumFiles.values(file, json, LexicaBook.TEXT, read, found);
            } else if (file.equals(NOTICE)) {
                if (!Arrays.equals(bytes, notice)) found.add(file + ": not the notice");
            } else if (!listed.contains(file)) {
                found.add(file + ": not a listed picture");
            } else if (bytes.length < PNG.length || !Arrays.equals(Arrays.copyOf(bytes, PNG.length), PNG)) {
                found.add(file + ": not a PNG");
            }
        }
        return found;
    }

    static List<String> list(File dir, String path, List<String> out) {
        File[] children = dir.listFiles();
        if (children == null) return out;
        Arrays.sort(children);
        for (File c : children) {
            if (c.isDirectory()) list(c, path + c.getName() + "/", out);
            else out.add(path + c.getName());
        }
        return out;
    }

    /** The table of lang files may only name the listed mods' repos; returns its size. */
    private int langFiles(String where, JsonElement e, List<String> found) {
        if (!e.isJsonArray()) {
            found.add(where + ".langFiles: not a list");
            return 0;
        }
        int i = 0;
        for (JsonElement x : e.getAsJsonArray()) {
            JsonObject o = x.isJsonObject() ? x.getAsJsonObject() : new JsonObject();
            String mod = BookFiles.string(o, "mod"), repo = BookFiles.string(o, "repo");
            boolean listed = false;
            for (Mod m : MODS) listed |= m.id.equals(mod) && m.repo != null && m.repo.equals(repo) && langs.containsKey(mod);
            if (!listed) found.add(where + ".langFiles[" + i + "]: not a file of a listed mod");
            i++;
        }
        return i;
    }

    /** Takes every "text" and raw value that was let through out of the tree; whatever stays is for the check of a book without text. */
    private void texts(String where, JsonElement e, Set<String> keys, int files, List<String> found) {
        if (e.isJsonArray()) {
            int i = 0;
            for (JsonElement x : e.getAsJsonArray()) texts(where + "[" + i++ + "]", x, keys, files, found);
        } else if (e.isJsonObject()) {
            JsonObject o = e.getAsJsonObject();
            String key = BookFiles.string(o, "lang"), text = BookFiles.string(o, "text");
            boolean let = false;
            if (text != null && key != null && text.equals(allowed.get(key))) {
                String owner = owner(key), by = o.has("by") ? BookFiles.string(o, "by") : BOTANIA;
                if (!String.valueOf(owner).equals(by)) found.add(where + ": a text without its mod's name");
                else {
                    o.remove("text");
                    let = true;
                }
            }
            for (String field : new String[] { "raw", "nameRaw" }) {
                if (!o.has(field)) continue;
                String raw = BookFiles.string(o, field);
                if (raw == null || !allowedRaw.contains(raw) || (field.equals("raw") && !let) || likeThaumcraft(raw)) found.add(where + ": a raw value not let through");
                else o.remove(field);
            }
            for (String field : new String[] { "file", "nameFile" }) {
                if (!o.has(field)) continue;
                JsonElement f = o.get(field);
                boolean number = f.isJsonPrimitive() && f.getAsJsonPrimitive().isNumber();
                if (!number || f.getAsInt() < 0 || f.getAsInt() >= files || (field.equals("file") && !let)) found.add(where + ": a lang file without its text");
            }
            for (Map.Entry<String, JsonElement> x : o.entrySet()) {
                if (keys.contains(x.getKey())) found.add(where + ": the key of a withheld text");
                String at = keys.contains(x.getKey()) ? "(key)" : ThaumFiles.words(x.getKey()) > 4 ? "(long key)" : x.getKey();
                texts(where + "." + at, x.getValue(), keys, files, found);
            }
        } else if (e.isJsonPrimitive() && e.getAsJsonPrimitive().isString()) {
            if (likeThaumcraft(e.getAsString())) found.add(where + ": words of Thaumcraft");
            if (keys.contains(e.getAsString())) found.add(where + ": the key of a withheld text");
        }
    }

    private boolean likeThaumcraft(String text) {
        for (String run : runs(text)) if (thaumcraft.contains(run)) return true;
        return false;
    }

    /** Every run of SAME_WORDS words, without codes, case and punctuation. */
    private static List<String> runs(String text) {
        List<String> words = new ArrayList<String>();
        String plain = text.replaceAll("<[^>]{1,40}>|(?i)[&\u00a7][0-9a-fk-or]", " ").toLowerCase(Locale.ROOT);
        for (String word : plain.split("[^\\p{L}\\p{N}']+")) if (!word.isEmpty()) words.add(word);
        List<String> out = new ArrayList<String>();
        for (int i = 0; i + SAME_WORDS <= words.size(); i++) out.add(String.join(" ", words.subList(i, i + SAME_WORDS)));
        return out;
    }

    /** The texture names in the categories and on the image pages. */
    static List<String> named(JsonArray categories, JsonArray entries) {
        List<String> out = new ArrayList<String>();
        for (JsonElement c : categories) if (c.getAsJsonObject().has("icon")) out.add(c.getAsJsonObject().get("icon").getAsString());
        for (JsonElement e : entries) {
            for (JsonElement p : e.getAsJsonObject().getAsJsonArray("pages")) {
                if (p.getAsJsonObject().has("texture")) out.add(p.getAsJsonObject().get("texture").getAsString());
            }
        }
        return out;
    }
}
