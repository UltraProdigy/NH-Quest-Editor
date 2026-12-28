package dev.gtnhplanner.calcoracle.books;

import static dev.gtnhplanner.calcoracle.books.Reflect.call;
import static dev.gtnhplanner.calcoracle.books.Reflect.field;
import static dev.gtnhplanner.calcoracle.books.Reflect.safeCall;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;

import java.lang.reflect.Constructor;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * Turns the Lexica Botania's categories, entries and pages into JSON. What needs the game is behind Game, so
 * the tests can run it on made-up objects. Page classes are told apart by name, their own or a parent's.
 */
final class LexicaBook {

    static final String FORMAT = "nh-quest-editor.books.lexica.v1";
    /** Taglines and captions are short, so texts are looked for from 3 words on. */
    static final ThaumFiles.Format TEXT = new ThaumFiles.Format("(?i)<br>|[&\u00a7][0-9a-fk-or]", 3, "<br>", "<BR>");

    /** Page class -> "t". Those in RECIPES show recipes; the others are text with something more. */
    private static final Map<String, String> PAGES = new HashMap<String, String>();
    private static final Set<String> RECIPES = new HashSet<String>(
        Arrays.asList("petal", "rune", "mana", "elven", "brew", "crafting", "extreme"));

    static {
        PAGES.put("PageText", "text");
        PAGES.put("PageLoreText", "lore");
        PAGES.put("PageTutorial", "tutorial");
        PAGES.put("PageGuide", "guide");
        PAGES.put("PageImage", "image");
        PAGES.put("PageEntity", "entity");
        PAGES.put("PageShedding", "shedding");
        PAGES.put("PageMultiblock", "multiblock");
        PAGES.put("PageTerrasteel", "terrasteel");
        PAGES.put("PagePetalRecipe", "petal");
        PAGES.put("PageRuneRecipe", "rune");
        PAGES.put("PageManaInfusionRecipe", "mana");
        PAGES.put("PageElvenRecipe", "elven");
        PAGES.put("PageBrew", "brew");
        PAGES.put("PageCraftingRecipe", "crafting");
        // Avaritia's 9x9 grid.
        PAGES.put("PageLudicrousRecipe", "extreme");
    }

    interface Game {

        /** The key itself when it has no translation. */
        String translate(String key);

        JsonElement ingredient(Object x);

        JsonArray ingredients(Object list);

        /** Adds "out", "in" and "size". */
        void crafting(JsonObject o, Object recipe) throws Exception;

        /** What the brew can be put in: [{in, out, mana}]. */
        JsonArray brewContainers(Object recipe) throws Exception;

        JsonObject terrasteel() throws Exception;

        String entity(Class<?> type);

        /** A multiblock component: {at:[x,y,z], block, meta}. */
        JsonObject component(Object component) throws Exception;

        /** The items that lead to the entry: [{item, page}]. */
        JsonArray itemsOf(Object entry);

        /** The game's recipes of a type; null when they weren't found. */
        Collection<?> live(String type);

        /** Those of them that make the same thing. */
        Collection<?> similar(String type, Object recipe);
    }

    private final Game game;
    /** Null when no text is to be written. */
    private final LexicaRights rights;
    private final List<String> read = new ArrayList<String>();
    private final List<String> names = new ArrayList<String>();
    private final Map<String, Map<Object, Boolean>> live = new HashMap<String, Map<Object, Boolean>>();

    final JsonArray warnings = new JsonArray();
    final Map<String, Integer> entriesPerCategory = new LinkedHashMap<String, Integer>();
    final Map<String, Integer> entriesPerType = new TreeMap<String, Integer>();
    final Map<String, Integer> addonEntries = new TreeMap<String, Integer>();
    final Map<String, Integer> pagesPerType = new TreeMap<String, Integer>();
    final Map<String, Integer> recipesPerType = new TreeMap<String, Integer>();
    final Map<String, Integer> deadPerType = new TreeMap<String, Integer>();
    final Map<String, Integer> entryClasses = new TreeMap<String, Integer>();
    final Map<String, Integer> pageClasses = new TreeMap<String, Integer>();
    final Map<String, Integer> codes = new TreeMap<String, Integer>();
    int entries, pages, texts, taglines, missingTexts, literalTexts, unnamed, hidden, emptyPages, unknownPages, readded, orphans;
    int failedEntries, failedPages, failedRecipes;
    long textLength;
    /** Puts each text into its node, for BookLang; never written as it is. */
    boolean keepText;

    LexicaBook(Game game, LexicaRights rights) {
        this.game = game;
        this.rights = rights;
    }

    void warn(String message) {
        if (warnings.size() < 200) warnings.add(new JsonPrimitive(message));
        else if (warnings.size() == 200) warnings.add(new JsonPrimitive("(more warnings left out)"));
    }

    /** {format, pageText, categories, entries}, both in the book's order; all: BotaniaAPI's list of every entry. */
    JsonObject build(Collection<?> categories, Collection<?> all) throws Exception {
        JsonArray cats = new JsonArray();
        JsonArray list = new JsonArray();
        Set<String> keys = new HashSet<String>();
        Map<Object, Boolean> seen = new IdentityHashMap<Object, Boolean>();
        for (Object category : sorted(categories)) {
            String key = String.valueOf(call(category, "getUnlocalizedName"));
            JsonObject c = new JsonObject();
            c.addProperty("key", key);
            c.addProperty("name", name(key));
            Object icon = call(category, "getIcon");
            // A texture's name, as on image pages; LexicaRights has the pictures.
            if (icon != null) c.addProperty("icon", String.valueOf(icon));
            c.addProperty("priority", (Number) call(category, "getSortingPriority"));
            int n = 0;
            for (Object entry : sorted((Collection<?>) field(category, "entries"))) {
                seen.put(entry, Boolean.TRUE);
                try {
                    JsonObject o = entry(entry, cats.size());
                    if (!keys.add(o.get("key").getAsString())) warn(label(o.get("key").getAsString()) + ": used twice");
                    list.add(o);
                    n++;
                } catch (Exception | LinkageError e) {
                    failedEntries++;
                    warn(label(safeCall(entry, "getUnlocalizedName")) + ": " + ThaumFiles.reason(e));
                }
            }
            entriesPerCategory.put(key, Integer.valueOf(n));
            entries += n;
            cats.add(c);
        }
        for (Object entry : all) {
            if (seen.containsKey(entry)) continue;
            orphans++;
            warn(label(safeCall(entry, "getUnlocalizedName")) + ": in no category");
        }
        if (entries == 0) throw new ThaumFiles.Problem("No entry could be read (" + failedEntries + " entries failed).");
        if (failedEntries * 2 > entries + failedEntries) {
            throw new ThaumFiles.Problem(failedEntries + " of " + (entries + failedEntries) + " entries could not be read.");
        }
        if (failedPages * 2 > pages) throw new ThaumFiles.Problem(failedPages + " of " + pages + " pages could not be read.");
        JsonObject root = new JsonObject();
        root.addProperty("format", FORMAT);
        root.addProperty("pageText", Boolean.valueOf(rights != null));
        root.add("categories", cats);
        root.add("entries", list);
        return root;
    }

    /** The texts read, for the check of the output; without those that are also part of a name, which may be shown. */
    List<String> textsRead() {
        List<String> out = new ArrayList<String>();
        for (String text : read) {
            boolean shown = false;
            for (String name : names) shown |= name.contains(text);
            if (!shown) out.add(text);
        }
        return out;
    }

    @SuppressWarnings({ "unchecked", "rawtypes" })
    private List<Object> sorted(Collection<?> list) {
        List<Object> copy = new ArrayList<Object>(list);
        try {
            Collections.sort((List) copy);
            return copy;
        } catch (RuntimeException e) {
            // Botania's welcome entry says it is before everything, itself included.
            warn("sorting: " + ThaumFiles.reason(e));
            return new ArrayList<Object>(list);
        }
    }

    // ------------------------------------------------------------------------------------- entries

    private JsonObject entry(Object entry, int category) throws Exception {
        // Always the getters: Botania's and the addons' entries put their prefix on in them.
        String key = String.valueOf(call(entry, "getUnlocalizedName"));
        JsonObject o = new JsonObject();
        o.addProperty("key", key);
        o.addProperty("cat", Integer.valueOf(category));
        o.addProperty("name", name(key));
        if (rights != null) {
            rights.by(o, key);
            rights.name(o, key, o.get("name").getAsString());
        }
        Object tagline = call(entry, "getTagline");
        if (tagline != null) {
            JsonObject text = text(String.valueOf(tagline));
            if (!text.has("missing")) taglines++;
            o.add("tagline", text);
        }
        Object icon = call(entry, "getIcon");
        if (icon != null) o.add("icon", game.ingredient(icon));
        String type = String.valueOf(field(call(entry, "getKnowledgeType"), "id"));
        o.addProperty("type", type);
        if (Boolean.TRUE.equals(call(entry, "isPriority"))) o.addProperty("first", Boolean.TRUE);
        if (Boolean.FALSE.equals(safeCall(entry, "isVisible"))) {
            o.addProperty("hidden", Boolean.TRUE);
            hidden++;
        }
        Object subtitle = safeCall(entry, "getSubtitle");
        if (subtitle != null) {
            // The addon's name, or "[One x Two x Three]"; anything longer is text.
            String from = game.translate(String.valueOf(subtitle));
            if (ThaumFiles.words(from) > (from.matches("\\[.* x .*\\]") ? 8 : 4)) from = "?";
            o.addProperty("from", from);
            ThaumFiles.count(addonEntries, from);
        }
        JsonArray items = game.itemsOf(entry);
        if (items != null && items.size() > 0) o.add("items", items);
        JsonArray extra = game.ingredients(field(entry, "extraDisplayedRecipes"));
        if (extra.size() > 0) o.add("extra", extra);

        JsonArray list = new JsonArray();
        int number = 0;
        for (Object page : (Collection<?>) field(entry, "pages")) {
            number++;
            pages++;
            try {
                list.add(page(page, label(key) + " page " + number));
            } catch (Exception | LinkageError e) {
                failedPages++;
                warn(label(key) + " page " + number + ": " + ThaumFiles.reason(e));
                JsonObject failed = new JsonObject();
                failed.addProperty("t", "failed");
                list.add(failed);
            }
        }
        o.add("pages", list);
        ThaumFiles.count(entriesPerType, type);
        ThaumFiles.count(entryClasses, entry.getClass().getName());
        return o;
    }

    // ------------------------------------------------------------------------------------- pages

    private JsonObject page(Object page, String where) throws Exception {
        String t = kind(page.getClass());
        if (t == null || !PAGES.containsKey(page.getClass().getSimpleName())) ThaumFiles.count(pageClasses, page.getClass().getName());
        JsonObject o = new JsonObject();
        o.addProperty("t", t == null ? "unknown" : t);
        if (t == null) {
            unknownPages++;
            o.addProperty("class", page.getClass().getName());
        }
        for (Map.Entry<String, JsonElement> e : pageText(call(page, "getUnlocalizedName")).entrySet()) o.add(e.getKey(), e.getValue());
        if (t == null) {
            // Its text's key is all that can be said of it.
        } else if (t.equals("image")) {
            o.addProperty("texture", String.valueOf(field(page, "resource")));
        } else if (t.equals("entity") || t.equals("shedding")) {
            Object maker = field(page, "entityConstructor");
            if (maker instanceof Constructor) o.addProperty("entity", game.entity(((Constructor<?>) maker).getDeclaringClass()));
            if (t.equals("shedding")) o.add("item", game.ingredient(field(page, "shedStack")));
        } else if (t.equals("multiblock")) {
            Object multiblock = field(page, "mb");
            JsonArray size = new JsonArray();
            for (String side : new String[] { "getXSize", "getYSize", "getZSize" }) size.add((Number) call(multiblock, side));
            o.add("size", size);
            o.add("blocks", game.ingredients(field(multiblock, "materials")));
            JsonArray parts = new JsonArray();
            Object components = field(multiblock, "components");
            if (components instanceof Collection) {
                for (Object c : (Collection<?>) components) parts.add(game.component(c));
            }
            o.add("components", parts);
        } else if (t.equals("terrasteel")) {
            JsonArray recipes = new JsonArray();
            recipes.add(game.terrasteel());
            o.add("recipes", recipes);
            ThaumFiles.count(recipesPerType, t);
        } else if (RECIPES.contains(t)) {
            if (t.equals("brew")) o.add("top", pageText(safeCall(page, "getSecondUnlocalizedName")));
            o.add("recipes", recipes(t, page, where));
        }
        ThaumFiles.count(pagesPerType, t == null ? "unknown" : t);
        return o;
    }

    private static String kind(Class<?> type) {
        for (Class<?> c = type; c != null; c = c.getSuperclass()) {
            String t = PAGES.get(c.getSimpleName());
            if (t != null) return t;
        }
        return null;
    }

    private JsonObject pageText(Object key) throws Exception {
        JsonObject o = text(key == null ? null : String.valueOf(key));
        if (!o.has("missing")) texts++;
        return o;
    }

    /** {lang | literal, length, codes} and what LexicaRights.add says; {lang, missing} when nothing is behind the key. */
    private JsonObject text(String key) throws Exception {
        String text = key == null ? null : game.translate(key);
        if (text == null || (text.equals(key) && ThaumFiles.isLangKey(key))) {
            JsonObject o = new JsonObject();
            if (key != null) o.addProperty("lang", key);
            o.addProperty("missing", Boolean.TRUE);
            missingTexts++;
            return o;
        }
        read.add(text);
        textLength += text.length();
        JsonObject o = ThaumFiles.textInfo(TEXT, key, text, keepText);
        if (rights != null) rights.add(o, key, text);
        if (o.has("literal")) literalTexts++;
        for (String code : ThaumFiles.codes(TEXT, text).keySet()) ThaumFiles.count(codes, code);
        return o;
    }

    private String name(String key) {
        String name = game.translate(key);
        if (name.equals(key)) {
            unnamed++;
            warn(label(key) + ": no English name");
        }
        names.add(name);
        return name;
    }

    // ------------------------------------------------------------------------------------- recipes

    /** Several recipes on a page are shown in turn. */
    private JsonArray recipes(String type, Object page, String where) {
        Object all = field(page, "recipes");
        if (all == null) all = field(page, "recipe");
        JsonArray list = new JsonArray();
        for (Object recipe : all instanceof Collection ? (Collection<?>) all : Collections.singletonList(all)) {
            if (recipe == null) continue;
            try {
                JsonObject o = recipe(type, recipe);
                if (!alive(type, recipe, o)) {
                    o.addProperty("registered", Boolean.FALSE);
                    ThaumFiles.count(deadPerType, type);
                }
                list.add(o);
                ThaumFiles.count(recipesPerType, type);
            } catch (Exception | LinkageError e) {
                failedRecipes++;
                warn(where + " recipe: " + ThaumFiles.reason(e));
            }
        }
        if (list.size() == 0) emptyPages++;
        return list;
    }

    private JsonObject recipe(String type, Object r) throws Exception {
        JsonObject o = new JsonObject();
        if (type.equals("crafting") || type.equals("extreme")) {
            game.crafting(o, r);
            return o;
        }
        if (type.equals("brew")) {
            Object brew = call(r, "getBrew");
            o.addProperty("brew", String.valueOf(call(brew, "getKey")));
            o.addProperty("name", name(String.valueOf(call(brew, "getUnlocalizedName"))));
            o.add("in", game.ingredients(call(r, "getInputs")));
            o.addProperty("mana", (Number) call(r, "getManaUsage"));
            o.add("containers", game.brewContainers(r));
            return o;
        }
        o.add("out", game.ingredient(call(r, "getOutput")));
        if (type.equals("mana")) {
            JsonArray in = new JsonArray();
            in.add(game.ingredient(call(r, "getInput")));
            o.add("in", in);
            o.addProperty("mana", (Number) call(r, "getManaToConsume"));
            if (Boolean.TRUE.equals(call(r, "isAlchemy"))) o.addProperty("with", "alchemy");
            else if (Boolean.TRUE.equals(call(r, "isConjuration"))) o.addProperty("with", "conjuration");
        } else {
            o.add("in", game.ingredients(call(r, "getInputs")));
            if (type.equals("rune")) o.addProperty("mana", (Number) call(r, "getManaUsage"));
        }
        return o;
    }

    /** In the game's list, itself or as an equal recipe the pack put in its place. */
    private boolean alive(String type, Object recipe, JsonObject written) throws Exception {
        Map<Object, Boolean> known = live.get(type);
        if (known == null) {
            known = new IdentityHashMap<Object, Boolean>();
            Collection<?> all = game.live(type);
            if (all == null) warn(type + ": live recipes not found");
            else for (Object x : all) known.put(x, Boolean.TRUE);
            live.put(type, known);
        }
        if (known.isEmpty() && game.live(type) == null) return true;
        if (known.containsKey(recipe)) return true;
        for (Object x : game.similar(type, recipe)) {
            if (written.equals(recipe(type, x))) {
                readded++;
                return true;
            }
        }
        return false;
    }

    /** A key for a warning, as one word: the check counts the words of every string. */
    private static String label(Object key) {
        return String.valueOf(key).replace(' ', '_');
    }
}
