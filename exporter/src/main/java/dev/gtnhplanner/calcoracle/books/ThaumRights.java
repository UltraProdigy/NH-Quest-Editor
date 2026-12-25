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
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Pattern;

/**
 * Whose each text of the Thaumonomicon is, by the mods' own lang files, and the check of what was written. A text is
 * let through when exactly one mod of MODS wrote it and it is not like any text of another mod; of the others only
 * who withheld them is written. When in doubt, out.
 */
public final class ThaumRights {

    static final String THAUMCRAFT = "Thaumcraft";
    static final String UNKNOWN = "unknown";
    private static final String AUTOMAGY = "Automagy";
    /** GTNH's own mod, which carries texts of other addons under keys of its own. */
    private static final String CORE = "dreamcraft";
    private static final String GREGTECH = "gregtech";

    private static final String BY_NC_SA_3 = "https://creativecommons.org/licenses/by-nc-sa/3.0/";
    private static final String BY_NC_SA_4 = "https://creativecommons.org/licenses/by-nc-sa/4.0/";
    private static final String BY_SA_4 = "https://creativecommons.org/licenses/by-sa/4.0/";
    private static final String BY_4 = "https://creativecommons.org/licenses/by/4.0/";
    private static final String GPL = "https://www.gnu.org/licenses/gpl-3.0.html";
    private static final String LGPL = "https://www.gnu.org/licenses/lgpl-3.0.html";
    private static final String MIT = "https://opensource.org/license/mit";
    private static final String WTFPL = "http://www.wtfpl.net/txt/copying/";

    /** The mods whose licenses allow this, by mod id; read at the versions the pack ships. */
    static final List<LexicaRights.Mod> MODS = Arrays.asList(
        mod("ThaumicTinkerer", "Thaumic Tinkerer", "Vazkii", "CC BY-NC-SA 3.0", BY_NC_SA_3, "ThaumicTinkerer"),
        mod("ThaumicExploration", "Thaumic Exploration", "Flaxbeard", "CC BY-NC-SA 4.0", BY_NC_SA_4, "Thaumic_Exploration"),
        mod("botanichorizons", "Botanic Horizons", "Marcel \"(com)buster\" Sondaar", "CC BY-NC-SA 4.0", BY_NC_SA_4, "Botanic-horizons"),
        mod(CORE, "GT New Horizons Core Mod", "the GTNH team", "GPL-3.0", GPL, "NewHorizonsCoreMod"),
        mod("EMT", "Electro-Magic Tools", "Tombenpotter, fewizz and TheSilentium", "GPL-3.0", GPL, "Electro-Magic-Tools"),
        mod("thaumicinsurgence", "Thaumic Insurgence", "Alastor", "GPL-3.0", GPL, "ThaumicInsurgence"),
        mod("ThaumicHorizons", "Thaumic Horizons", "Kentington", "LGPL-3.0", LGPL, "ThaumicHorizons"),
        mod("WitchingGadgets", "Witching Gadgets", "BluSunrize", "LGPL-3.0", LGPL, "WitchingGadgets"),
        mod("gadomancy", "Gadomancy", "makeo and HellFirePvP", "LGPL-3.0", LGPL, "Gadomancy"),
        mod(GREGTECH, "GregTech 5 Unofficial", "the GregTech and GTNH teams", "LGPL-3.0", LGPL, "GT5-Unofficial"),
        mod("appliedenergistics2", "Thaumic Energistics", "Nividica", "MIT License, changes LGPL-3.0", MIT, "Applied-Energistics-2-NH"),
        mod("randomboubles", "Random Boubles", "its contributors", "LGPL-3.0", LGPL, "RandomBoubles"),
        mod("salisarcana", "Salis Arcana", "rndmorris", "LGPL-3.0", LGPL, "Salis-Arcana"),
        mod("alchgrate", "Alchemical Grate", "TechnicianLP", "LGPL-3.0", LGPL, "AlchemyGrate"),
        mod("SuperTic", "Super TiC", "Zokonius", "LGPL-3.0", LGPL, "Super-TiC"),
        mod("ThaumicMachina", "Thaumic Machina", "jcm2606", "MIT License, changes LGPL-3.0", MIT, "ThaumicMachina"),
        mod("thaumicboots", "Thaumic Boots", "Alastors", "MIT License", MIT, "ThaumicBoots"),
        mod("Avaritia", "Avaritia", "Spiteful Fox", "MIT License", MIT, "Avaritia"),
        mod("AWWayofTime", "Blood Magic", "WayofTime", "CC BY 4.0", BY_4, "BloodMagic"),
        mod("BloodArsenal", "Blood Arsenal", "Arcaratus", "CC BY 4.0", BY_4, "BloodArsenal"),
        mod("WarpTheory", "Warp Theory", "shukaro", "its own: free with attribution",
            "https://github.com/GTNewHorizons/WarpTheory#license", "WarpTheory"),
        mod("NodalMechanics", "Nodal Mechanics", "shukaro and AKA-Syenite", "its own: free with attribution",
            "https://github.com/GTNewHorizons/Nodal-Mechanics#license", "Nodal-Mechanics"),
        mod("thaumicbases", "Thaumic Bases", "Modbder and KryptonCaptain", "CC BY-SA 4.0", BY_SA_4, "ThaumicBases"),
        mod("ForbiddenMagic", "Forbidden Magic", "Spiteful Fox", "WTFPL 2", WTFPL, "ForbiddenMagic"),
        mod("MagicBees", "Magic Bees", "MysteriousAges", "WTFPL 2", WTFPL, "MagicBees"));

    /** The mods whose texts stay out, first the one whose text it is when several have it: id -> name. The 3D art keeps the same mods out. */
    public static final Map<String, String> LEFT_OUT = new LinkedHashMap<String, String>();

    static {
        LEFT_OUT.put(THAUMCRAFT, "Thaumcraft");
        LEFT_OUT.put(AUTOMAGY, "Automagy");
        LEFT_OUT.put("Railcraft", "Railcraft");
        LEFT_OUT.put("ExtraUtilities", "Extra Utilities");
        LEFT_OUT.put("TaintedMagic", "Tainted Magic");
    }

    private static LexicaRights.Mod mod(String id, String name, String author, String license, String licenseUrl, String repo) {
        return new LexicaRights.Mod(id, name, author, license, licenseUrl, "https://github.com/GTNewHorizons/" + repo);
    }

    /** GregTech registers these in code, so they are in no lang file. */
    private static final Pattern GREGTECH_KEYS = Pattern.compile("gt\\.research\\.page\\..+|KT\\.research\\..+|tc\\.research_text\\.(GT|ESSENTIA)_.+|research\\.ESSENTIA_.+\\.page\\..+");
    /** What addons put before a subtitle, in code or in the lang file: "[EMT] ", "[FM][BM] ". */
    private static final Pattern TAG = Pattern.compile("^((\\s|\u00a7.)*\\[[^\\[\\]]{1,30}\\])+(\\s|\u00a7.)*");
    /** Where the game puts a number or a name into a text. */
    private static final Pattern BLANKS = Pattern.compile("%(\\d+\\$)?[\\d.]*[dfs]");

    private static Words untagged(String text) {
        Words words = new Words(TAG.matcher(text).replaceFirst(""));
        return words.count == 0 ? new Words(text) : words;
    }

    /** A loaded mod's file: the mods in it with their versions, and its English texts. */
    static final class Jar {

        final Map<String, String> versions = new TreeMap<String, String>(String.CASE_INSENSITIVE_ORDER);
        /** Lang key -> its texts; two lang files of one jar may both have a key. */
        final Map<String, Set<String>> lang = new HashMap<String, Set<String>>();
        private String allowed, leftOut;
        private Corpus corpus;
        /** A text of the book, as its words -> the keys that have it. */
        private final Map<String, Set<String>> keys = new HashMap<String, Set<String>>();

        void put(String key, String text) {
            Set<String> texts = lang.get(key);
            if (texts == null) lang.put(key, texts = new HashSet<String>());
            texts.add(text);
        }
    }

    /** One text of the book, and where in the output it belongs. */
    private static final class Text {

        final JsonObject into;
        final String key, research, tab, text;
        final Words words;
        String by, withheld, why;

        Text(JsonObject into, String key, String research, String tab, String text) {
            this.into = into;
            this.key = key;
            this.research = research.toLowerCase(Locale.ROOT);
            this.tab = tab;
            this.text = text;
            this.words = untagged(text);
        }

        void out(String who, String why) {
            this.withheld = who;
            this.why = why;
            this.by = null;
        }
    }

    /** A text without codes, case and punctuation, and its runs of words. */
    private static final class Words {

        final int count;
        final String whole;
        final Set<String> three;
        final List<String> six, eight;

        Words(String text) {
            List<String> words = new ArrayList<String>();
            String plain = text.replaceAll("(?s)<IMG>.*?</IMG>|<[^>]{1,40}>|\u00a7.|\\\\n", " ").toLowerCase(Locale.ROOT);
            for (String word : plain.split("[^\\p{L}\\p{N}']+")) if (!word.isEmpty()) words.add(word);
            count = words.size();
            whole = String.join(" ", words);
            three = new HashSet<String>(runs(words, 3));
            six = runs(words, 6);
            eight = runs(words, 8);
        }

        private static List<String> runs(List<String> words, int n) {
            List<String> out = new ArrayList<String>();
            for (int i = 0; i + n <= words.size(); i++) out.add(String.join(" ", words.subList(i, i + n)));
            return out;
        }

        void addTo(Set<String> all) {
            all.add(whole);
            all.addAll(three);
            all.addAll(six);
            all.addAll(eight);
        }
    }

    /** Texts to compare others with. */
    private static final class Corpus {

        private final Set<String> whole = new HashSet<String>(), six = new HashSet<String>(), eight = new HashSet<String>();
        /** Run of three words -> the numbers of the texts with it. */
        private final Map<String, List<Integer>> three = new HashMap<String, List<Integer>>();
        private int texts;

        /** wanted: the only runs that are ever asked for. A text as a whole counts from `least` words on. */
        void add(Words t, Set<String> wanted, int least) {
            if (t.count >= least && wanted.contains(t.whole)) whole.add(t.whole);
            for (String run : t.six) if (wanted.contains(run)) six.add(run);
            for (String run : t.eight) if (wanted.contains(run)) eight.add(run);
            Integer number = Integer.valueOf(texts++);
            for (String run : t.three) {
                if (!wanted.contains(run)) continue;
                List<Integer> in = three.get(run);
                if (in == null) three.put(run, in = new ArrayList<Integer>());
                in.add(number);
            }
        }

        /** How much of a text is here: the share of its runs of six words. */
        double share(Words t) {
            if (t.six.isEmpty()) return whole.contains(t.whole) ? 1 : 0;
            int same = 0;
            for (String run : t.six) if (six.contains(run)) same++;
            return (double) same / t.six.size();
        }

        /** The same text, a sentence of it, a tenth of it, or a light rewrite of one of these texts; else null. Phrases many books have are shorter. */
        String like(Words t) {
            if (whole.contains(t.whole)) return "same text";
            for (String run : t.eight) if (eight.contains(run)) return "same sentence";
            if (share(t) >= 0.1) return "same phrases";
            if (t.three.size() < 6) return null;
            Map<Integer, Integer> shared = new HashMap<Integer, Integer>();
            int most = 0;
            for (String run : t.three) {
                List<Integer> in = three.get(run);
                if (in == null) continue;
                for (Integer number : in) {
                    Integer n = shared.get(number);
                    shared.put(number, n = Integer.valueOf(n == null ? 1 : n.intValue() + 1));
                    most = Math.max(most, n.intValue());
                }
            }
            return most >= 3 && most >= t.three.size() * 0.2 ? "rewritten" : null;
        }
    }

    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();

    private final List<Jar> jars;
    /** The jars whose texts stay out: those of LEFT_OUT in its order, then every one that isn't listed at all. */
    private final List<Jar> closed = new ArrayList<Jar>();
    private final List<Jar> open = new ArrayList<Jar>();
    private final List<Text> texts = new ArrayList<Text>();
    private final Set<String> wanted = new HashSet<String>();
    private Corpus withheldTexts;

    /** Counts for the summary: mod -> texts, and why texts were withheld. */
    final Map<String, Integer> written = new TreeMap<String, Integer>(), withheld = new TreeMap<String, Integer>(), reasons = new TreeMap<String, Integer>();
    /** Which mods that aren't listed have a text like one of the book. */
    final Map<String, Integer> unlisted = new TreeMap<String, Integer>();
    int blank;

    /** Throws when Thaumcraft's or a listed mod's texts are missing, as then nothing can be told apart. */
    ThaumRights(List<Jar> jars) throws ThaumFiles.Problem {
        this.jars = jars;
        for (Jar jar : jars) {
            for (String id : LEFT_OUT.keySet()) if (jar.leftOut == null && jar.versions.containsKey(id)) jar.leftOut = id;
            for (LexicaRights.Mod mod : MODS) if (jar.allowed == null && jar.versions.containsKey(mod.id)) jar.allowed = mod.id;
            if ((jar.leftOut != null || jar.allowed != null) && jar.lang.isEmpty()) {
                throw new ThaumFiles.Problem((jar.leftOut != null ? jar.leftOut : jar.allowed) + ": no English lang file in its jar");
            }
            if (jar.leftOut == null && jar.allowed != null) open.add(jar);
        }
        for (String id : LEFT_OUT.keySet()) for (Jar jar : jars) if (id.equals(jar.leftOut)) closed.add(jar);
        if (closed.isEmpty() || !THAUMCRAFT.equals(closed.get(0).leftOut)) throw new ThaumFiles.Problem("Thaumcraft's own texts were not found");
        for (Jar jar : jars) if (jar.leftOut == null && jar.allowed == null) closed.add(jar);
    }

    /** A text of the book. key: its lang key, or null when it has none or the key isn't known. */
    void add(JsonObject into, String key, String research, String tab, String text) {
        texts.add(new Text(into, ThaumFiles.isLangKey(key) ? key : null, research, tab, text));
    }

    /** Once all texts are added: puts into each either the text and its mod, or who withheld it. */
    void decide() {
        for (Text t : texts) t.words.addTo(wanted);
        for (Jar jar : jars) {
            jar.corpus = new Corpus();
            int least = jar.leftOut == null ? 5 : 3;
            for (Map.Entry<String, Set<String>> e : jar.lang.entrySet()) {
                for (String text : e.getValue()) {
                    Words words = untagged(text);
                    jar.corpus.add(words, wanted, least);
                    if (words.count == 0 || !wanted.contains(words.whole)) continue;
                    Set<String> keys = jar.keys.get(words.whole);
                    if (keys == null) jar.keys.put(words.whole, keys = new HashSet<String>());
                    keys.add(e.getKey());
                }
            }
        }
        withheldTexts = new Corpus();
        List<Text> in = new ArrayList<Text>();
        for (Text t : texts) {
            if (t.words.count == 0) continue;
            judge(t);
            if (t.withheld == null) in.add(t);
            else withheldTexts.add(t.words, wanted, 3);
        }
        // A text like a withheld one goes too, which can make another one like it.
        for (boolean more = true; more;) {
            more = false;
            List<Text> left = new ArrayList<Text>();
            for (Text t : in) {
                if (withheldTexts.like(t.words) == null) {
                    left.add(t);
                    continue;
                }
                t.out(UNKNOWN, "like a withheld text");
                withheldTexts.add(t.words, wanted, 3);
                more = true;
            }
            in = left;
        }
        for (Text t : texts) {
            for (String fact : new String[] { "literal", "keyUnknown", "length", "codes" }) t.into.remove(fact);
            if (t.withheld != null) {
                t.into.remove("lang");
                t.into.addProperty("withheld", t.withheld);
                ThaumFiles.count(withheld, t.withheld);
                ThaumFiles.count(reasons, t.why);
            } else if (t.by != null) {
                t.into.addProperty("text", t.text);
                t.into.addProperty("by", t.by);
                ThaumFiles.count(written, t.by);
            } else {
                t.into.remove("lang");
                blank++;
            }
        }
    }

    private void judge(Text t) {
        for (Jar jar : closed) {
            String why = t.key != null && jar.lang.containsKey(t.key) ? "its key" : jar.corpus.like(t.words);
            if (why == null) continue;
            if (jar.leftOut == null) ThaumFiles.count(unlisted, jar.versions.keySet().iterator().next());
            t.out(jar.leftOut == null ? UNKNOWN : jar.leftOut, why);
            return;
        }
        List<Jar> writers = t.key == null ? byText(t) : byKey(t);
        if (writers == null) return;
        if (writers.size() != 1) {
            boolean automagy = writers.isEmpty() && t.tab.equalsIgnoreCase(AUTOMAGY);
            t.out(automagy ? AUTOMAGY : UNKNOWN, automagy ? "its tab" : writers.isEmpty() ? "in no lang file" : "in two mods");
            return;
        }
        t.by = writers.get(0).allowed;
        if (!t.by.equals(CORE)) return;
        double most = 0.2;
        for (Jar jar : open) {
            if (jar.allowed.equals(CORE)) continue;
            double share = same(jar, t) ? 1 : jar.corpus.share(t.words);
            if (share < most) continue;
            most = share;
            t.by = jar.allowed;
        }
    }

    /** Whether a mod has exactly this text, under a key that names the research if it is so short that others may have it too. */
    private static boolean same(Jar jar, Text t) {
        return jar.keys.containsKey(t.words.whole) && (t.words.count >= 3 || named(jar, t));
    }

    private static boolean named(Jar jar, Text t) {
        for (String key : jar.keys.get(t.words.whole)) if (key.toLowerCase(Locale.ROOT).contains(t.research)) return true;
        return false;
    }

    /** Whether a text is one of these with its blanks filled in. */
    private static boolean filled(Set<String> texts, String text) {
        for (String s : texts) {
            StringBuilder like = new StringBuilder();
            for (String part : BLANKS.split(s, -1)) like.append(like.length() == 0 ? "" : "[\\w.,+-]{0,12}").append(Pattern.quote(part.replace("%%", "%")));
            if (Pattern.matches(like.toString(), text)) return true;
        }
        return false;
    }

    /** The mods that have the key with this text; null when that is settled here. */
    private List<Jar> byKey(Text t) {
        List<Jar> found = new ArrayList<Jar>();
        boolean known = false;
        for (Jar jar : open) {
            if (!jar.lang.containsKey(t.key)) continue;
            known = true;
            Set<String> keys = jar.keys.get(t.words.whole);
            if (keys != null && keys.contains(t.key) || filled(jar.lang.get(t.key), t.text)) found.add(jar);
        }
        if (known && found.isEmpty()) {
            t.out(UNKNOWN, "changed in the pack");
            return null;
        }
        if (!known && GREGTECH_KEYS.matcher(t.key).matches()) for (Jar jar : open) if (jar.allowed.equals(GREGTECH)) found.add(jar);
        return found;
    }

    /** The mods with exactly this text; those where its key names the research, if there are any. */
    private List<Jar> byText(Text t) {
        List<Jar> found = new ArrayList<Jar>(), named = new ArrayList<Jar>();
        for (Jar jar : open) {
            if (!jar.keys.containsKey(t.words.whole)) continue;
            found.add(jar);
            if (named(jar, t)) named.add(jar);
        }
        return named.isEmpty() ? found : named;
    }

    /** The mods whose texts are in the book: {id: {name, version, author, license, licenseUrl, url}}. */
    JsonObject sources() {
        JsonObject all = new JsonObject();
        for (LexicaRights.Mod mod : MODS) {
            if (!written.containsKey(mod.id)) continue;
            JsonObject o = new JsonObject();
            o.addProperty("name", mod.name);
            for (Jar jar : open) if (mod.id.equals(jar.allowed)) o.addProperty("version", jar.versions.get(mod.id));
            o.addProperty("author", mod.author);
            o.addProperty("license", mod.license);
            o.addProperty("licenseUrl", mod.licenseUrl);
            o.addProperty("url", mod.url);
            all.add(mod.id, o);
        }
        return all;
    }

    /** The names of the mods whose texts were withheld, by id. */
    JsonObject leftOut() {
        JsonObject all = new JsonObject();
        for (Map.Entry<String, String> e : LEFT_OUT.entrySet()) if (withheld.containsKey(e.getKey())) all.addProperty(e.getKey(), e.getValue());
        return all;
    }

    /** Writes the book and its notice; when the check finds anything, deletes the folder and throws. */
    int write(File dir, String name, JsonObject book, byte[] notice) throws Exception {
        byte[] bytes = GSON.toJson(book).getBytes("UTF-8");
        if (!dir.mkdirs() && !dir.isDirectory()) throw new IOException("Could not create the output folder");
        Files.write(new File(dir, name).toPath(), bytes);
        Files.write(new File(dir, LexicaRights.NOTICE).toPath(), notice);
        List<String> problems = problems(dir, name, notice);
        if (!problems.isEmpty()) {
            BookFiles.deleteTree(dir);
            throw new ThaumFiles.Problem("The output holds what must not be published, so it was deleted: "
                + String.join("; ", problems.subList(0, Math.min(5, problems.size()))));
        }
        return bytes.length;
    }

    /** Why the output can't be published, empty when it can. Says where, never what. */
    List<String> problems(File dir, String name, byte[] notice) throws IOException {
        List<String> found = new ArrayList<String>();
        for (String file : LexicaRights.list(dir, "", new ArrayList<String>())) {
            byte[] bytes = Files.readAllBytes(new File(dir, file).toPath());
            if (file.equals(LexicaRights.NOTICE)) {
                if (!Arrays.equals(bytes, notice)) found.add(file + ": not the notice");
                continue;
            }
            if (!file.equals(name)) {
                found.add(file + ": not a file of the book");
                continue;
            }
            JsonElement json;
            try {
                json = JsonParser.parseString(new String(bytes, "UTF-8"));
            } catch (RuntimeException e) {
                found.add(file + ": not JSON inside");
                continue;
            }
            Map<String, String> allowed = new HashMap<String, String>();
            Set<String> hidden = new HashSet<String>();
            Collection<String> read = new ArrayList<String>();
            for (Text t : texts) {
                read.add(t.text);
                if (t.by != null) allowed.put(t.text, t.by);
                else if (t.key != null) hidden.add(t.key);
            }
            for (Text t : texts) if (t.by != null && t.key != null) hidden.remove(t.key);
            texts(file, json, allowed, hidden, found);
            // What is left without the texts let through must hold no text at all.
            ThaumFiles.values(file, json, ThaumFiles.THAUM, read, found);
        }
        return found;
    }

    /** Takes every "text" that may be there out of the tree. */
    private void texts(String where, JsonElement e, Map<String, String> allowed, Set<String> hidden, List<String> found) {
        if (e.isJsonArray()) {
            int i = 0;
            for (JsonElement x : e.getAsJsonArray()) texts(where + "[" + i++ + "]", x, allowed, hidden, found);
        } else if (e.isJsonObject()) {
            JsonObject o = e.getAsJsonObject();
            String text = BookFiles.string(o, "text"), by = BookFiles.string(o, "by"), lang = BookFiles.string(o, "lang");
            if (lang != null && hidden.contains(lang)) found.add(where + ": the key of a withheld text");
            if (text != null && by != null && by.equals(allowed.get(text))) {
                if (o.has("withheld")) found.add(where + ": withheld and there");
                else if (closed(untagged(text))) found.add(where + ": like a withheld text");
                else o.remove("text");
            }
            for (Map.Entry<String, JsonElement> x : o.entrySet()) {
                texts(where + "." + (ThaumFiles.words(x.getKey()) > 4 ? "(long key)" : x.getKey()), x.getValue(), allowed, hidden, found);
            }
        }
    }

    private boolean closed(Words t) {
        if (withheldTexts.like(t) != null) return true;
        for (Jar jar : closed) if (jar.corpus.like(t) != null) return true;
        return false;
    }
}
