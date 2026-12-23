package dev.gtnhplanner.calcoracle.books;

import static dev.gtnhplanner.calcoracle.books.Reflect.call;
import static dev.gtnhplanner.calcoracle.books.Reflect.callStatic;
import static dev.gtnhplanner.calcoracle.books.Reflect.field;
import static dev.gtnhplanner.calcoracle.books.Reflect.safeCall;
import static dev.gtnhplanner.calcoracle.books.Reflect.staticField;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;

import cpw.mods.fml.common.Loader;
import cpw.mods.fml.common.ModContainer;
import net.minecraft.enchantment.Enchantment;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.item.crafting.IRecipe;
import net.minecraft.item.crafting.ShapedRecipes;
import net.minecraft.item.crafting.ShapelessRecipes;
import net.minecraft.nbt.NBTTagCompound;
import net.minecraft.util.StatCollector;
import net.minecraftforge.oredict.OreDictionary;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * The Thaumonomicon as Thaumcraft and its addons registered it: tabs, research, what is on each page with its
 * recipes, infusion enchantments and aspects, read from the live registry into one thaum.json.
 *
 * No pictures and no page text: textures are named, texts are described by lang key, length and codes.
 * ThaumFiles.problems checks that before anything counts as written. Runs on the client thread.
 */
public final class ThaumBookExporter {

    /** Off until the owner says the book's text may be published. */
    static final boolean EXPORT_PAGE_TEXT = false;

    private static final String API = "thaumcraft.api.";
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();
    private static final int MAX_WARNINGS = 200;
    private static final String[] FLAGS = { "Special", "Secondary", "Round", "Stub", "Virtual", "Concealed", "Hidden", "Lost", "AutoUnlock" };

    private final File out;
    private final JsonArray warnings = new JsonArray();
    private final List<String> texts = new ArrayList<String>();
    private final Map<Object, String> oreNames = new IdentityHashMap<Object, String>();
    private final Map<String, JsonElement> ores = new TreeMap<String, JsonElement>();
    private final Map<Object, Boolean> registered = new IdentityHashMap<Object, Boolean>();
    private final Map<Object, Integer> enchantmentIndex = new IdentityHashMap<Object, Integer>();
    private final JsonArray enchantments = new JsonArray();
    private final Map<String, Integer> pagesPerType = new TreeMap<String, Integer>();
    private final Map<String, Integer> recipesPerType = new TreeMap<String, Integer>();
    private final Map<String, Integer> entryClasses = new TreeMap<String, Integer>();
    private final Map<String, Integer> pageClasses = new TreeMap<String, Integer>();
    private final Map<String, Integer> unknownRecipes = new TreeMap<String, Integer>();
    private final Map<String, Integer> codes = new TreeMap<String, Integer>();
    private int pageCount, failedPages, failedEntries, unresolved, unregistered, missingRecipes, literalTexts, unnamed, textPages;
    private long textLength;

    public ThaumBookExporter(File booksDir) {
        this.out = new File(booksDir, "thaum");
    }

    /** Throws when Thaumcraft is missing, too much can't be read, or the output holds what must not leave the client. */
    public Map<String, Object> export() throws Exception {
        long started = System.currentTimeMillis();
        BookFiles.deleteTree(out);
        try {
            return write(started);
        } catch (Exception | LinkageError e) {
            BookFiles.deleteTree(out);
            throw e;
        }
    }

    private Map<String, Object> write(long started) throws Exception {
        String version = version("Thaumcraft");
        Object categories = staticField(API + "research.ResearchCategories", "researchCategories");
        if (version == null || !(categories instanceof Map)) throw new ThaumFiles.Problem("Thaumcraft is not loaded.");
        if (((Map<?, ?>) categories).isEmpty()) throw new ThaumFiles.Problem("Thaumcraft has no research tabs.");

        for (String name : OreDictionary.getOreNames()) oreNames.put(OreDictionary.getOres(name), name);
        for (Object recipe : (Collection<?>) callStatic(API + "ThaumcraftApi", "getCraftingRecipes")) {
            if (recipe == null) continue;
            registered.put(recipe, Boolean.TRUE);
            if (isA(recipe, "InfusionEnchantmentRecipe")) enchantment(recipe);
        }

        Map<String, List<String>> kills = kills();
        JsonArray tabs = new JsonArray();
        JsonArray research = new JsonArray();
        Map<String, Integer> perTab = new LinkedHashMap<String, Integer>();
        Map<Object, String> pageOwner = new IdentityHashMap<Object, String>();
        List<Object[]> copies = new ArrayList<Object[]>();
        Set<String> keys = new HashSet<String>();
        int entries = 0, textureIcons = 0, warped = 0, killEntries = 0;
        int tab = 0;
        for (Map.Entry<?, ?> category : ((Map<?, ?>) categories).entrySet()) {
            String tabKey = String.valueOf(category.getKey());
            Object list = category.getValue();
            Map<?, ?> items = (Map<?, ?>) field(list, "research");
            JsonObject t = new JsonObject();
            t.addProperty("key", tabKey);
            t.addProperty("name", name(String.valueOf(callStatic(API + "research.ResearchCategories", "getCategoryName", tabKey)), "tab " + tabKey));
            texture(t, "icon", field(list, "icon"));
            texture(t, "background", field(list, "background"));
            JsonArray bounds = new JsonArray();
            for (String side : new String[] { "minDisplayColumn", "minDisplayRow", "maxDisplayColumn", "maxDisplayRow" }) {
                bounds.add((Number) field(list, side));
            }
            t.add("bounds", bounds);
            tabs.add(t);
            int n = 0;
            if (items != null) {
                for (Object item : items.values()) {
                    if (item == null) continue;
                    try {
                        JsonObject o = entry(item, tab, kills);
                        Object original = original(item);
                        if (original != null) copies.add(new Object[] { o, item, original });
                        else pages(o, item, pageOwner);
                        research.add(o);
                        keys.add(o.get("key").getAsString());
                        n++;
                        if (o.has("iconTexture")) textureIcons++;
                        if (o.has("warp")) warped++;
                        if (o.has("triggers") && o.getAsJsonObject("triggers").has("kills")) killEntries++;
                    } catch (Exception | LinkageError e) {
                        failedEntries++;
                        warn(label(field(item, "key")) + ": " + ThaumFiles.reason(e));
                    }
                }
            }
            perTab.put(tabKey, Integer.valueOf(n));
            entries += n;
            tab++;
        }
        if (entries == 0) throw new ThaumFiles.Problem("No research could be read (" + failedEntries + " entries failed).");
        if (failedEntries * 2 > entries + failedEntries) {
            throw new ThaumFiles.Problem(failedEntries + " of " + (entries + failedEntries) + " research entries could not be read.");
        }

        // After every tab, so a copy can point at a tab that comes later.
        int copiesWithPages = 0;
        for (Object[] copy : copies) {
            JsonObject o = (JsonObject) copy[0];
            String original = String.valueOf(field(copy[2], "key"));
            boolean there = keys.contains(original);
            if (there) o.addProperty("sameAs", original);
            else warn(label(o.get("key").getAsString()) + ": copies missing " + label(original));
            if (!there || !samePages(pagesOf(copy[1]), pagesOf(copy[2]))) {
                // The original was removed, or got other pages after the copy was made.
                pages(o, copy[1], null);
                copiesWithPages++;
            }
        }
        if (failedPages * 2 > pageCount) throw new ThaumFiles.Problem(failedPages + " of " + pageCount + " pages could not be read.");

        JsonArray aspects = aspectTable();
        JsonObject oreTable = new JsonObject();
        for (Map.Entry<String, JsonElement> e : ores.entrySet()) oreTable.add(e.getKey(), e.getValue());

        JsonObject root = new JsonObject();
        root.addProperty("format", ThaumFiles.FORMAT);
        root.addProperty("thaumcraftVersion", version);
        root.addProperty("language", "en_us");
        root.addProperty("pageText", Boolean.valueOf(EXPORT_PAGE_TEXT));
        root.add("tabs", tabs);
        root.add("research", research);
        root.add("enchantments", enchantments);
        root.add("aspects", aspects);
        root.add("ores", oreTable);
        root.add("warnings", warnings);
        byte[] bytes = GSON.toJson(root).getBytes("UTF-8");
        if (!out.mkdirs() && !out.isDirectory()) throw new IOException("Could not create the output folder");
        Files.write(new File(out, "thaum.json").toPath(), bytes);

        List<String> problems = ThaumFiles.problems(out, EXPORT_PAGE_TEXT, texts);
        if (!problems.isEmpty()) {
            throw new ThaumFiles.Problem("The output holds what must not be published, so it was deleted: "
                + String.join("; ", problems.subList(0, Math.min(5, problems.size()))));
        }

        Map<String, Object> info = new LinkedHashMap<String, Object>();
        info.put("thaumcraftVersion", version);
        info.put("pageText", Boolean.valueOf(EXPORT_PAGE_TEXT));
        info.put("tabs", Integer.valueOf(perTab.size()));
        info.put("entries", Integer.valueOf(entries));
        info.put("entriesPerTab", perTab);
        info.put("pages", Integer.valueOf(pageCount));
        info.put("pagesPerType", pagesPerType);
        info.put("recipesPerType", recipesPerType);
        info.put("textPages", Integer.valueOf(textPages));
        info.put("textLength", Long.valueOf(textLength));
        info.put("textCodes", codes);
        info.put("literalTexts", Integer.valueOf(literalTexts));
        info.put("copies", Integer.valueOf(copies.size()));
        info.put("copiesWithOwnPages", Integer.valueOf(copiesWithPages));
        info.put("aspects", Integer.valueOf(aspects.size()));
        info.put("enchantments", Integer.valueOf(enchantments.size()));
        info.put("textureIcons", Integer.valueOf(textureIcons));
        info.put("warpedEntries", Integer.valueOf(warped));
        info.put("killClueEntries", Integer.valueOf(killEntries));
        info.put("ores", Integer.valueOf(ores.size()));
        info.put("unresolvedItems", Integer.valueOf(unresolved));
        info.put("unregisteredRecipes", Integer.valueOf(unregistered));
        info.put("missingRecipes", Integer.valueOf(missingRecipes));
        info.put("unnamed", Integer.valueOf(unnamed));
        info.put("entryClasses", entryClasses);
        info.put("pageClasses", pageClasses);
        info.put("unknownRecipes", unknownRecipes);
        info.put("failedEntries", Integer.valueOf(failedEntries));
        info.put("failedPages", Integer.valueOf(failedPages));
        info.put("warnings", Integer.valueOf(warnings.size()));
        info.put("bytes", Integer.valueOf(bytes.length));
        info.put("seconds", Long.valueOf((System.currentTimeMillis() - started) / 1000L));
        return info;
    }

    // ------------------------------------------------------------------------------------- research

    private JsonObject entry(Object item, int tab, Map<String, List<String>> kills) throws Exception {
        String key = String.valueOf(field(item, "key"));
        otherClass(entryClasses, item, API + "research.ResearchItem");
        JsonObject o = new JsonObject();
        o.addProperty("key", key);
        o.addProperty("tab", Integer.valueOf(tab));
        JsonArray at = new JsonArray();
        at.add((Number) field(item, "displayColumn"));
        at.add((Number) field(item, "displayRow"));
        o.add("at", at);
        o.addProperty("name", name(String.valueOf(call(item, "getName")), label(key)));
        // A copy's subtitle is its original's.
        if (original(item) == null) {
            String about = (String) safeCall(item, "getText");
            String lang = "tc.research_text." + key;
            if (!StatCollector.canTranslate(lang)) lang = "Automagy.research_text." + key;
            if (about != null && !about.isEmpty() && !ThaumFiles.isLangKey(about)) {
                boolean known = StatCollector.canTranslate(lang);
                JsonObject info = text(known ? lang : null, about);
                if (!known) {
                    // An addon's own key, which nothing here says.
                    info.remove("literal");
                    info.addProperty("keyUnknown", Boolean.TRUE);
                    literalTexts--;
                }
                o.add("about", info);
            }
        }
        Object icon = field(item, "icon_item");
        if (icon instanceof ItemStack) o.add("icon", item((ItemStack) icon));
        else texture(o, "iconTexture", field(item, "icon_resource"));
        strings(o, "parents", field(item, "parents"));
        strings(o, "hiddenParents", field(item, "parentsHidden"));
        strings(o, "siblings", field(item, "siblings"));
        JsonArray flags = new JsonArray();
        for (String flag : FLAGS) {
            // The field, as some addons' getters answer for the current player.
            Object on = field(item, "is" + flag);
            if (on == null) on = safeCall(item, "is" + flag);
            if (on == null) throw new ThaumFiles.Problem("no is" + flag);
            if (Boolean.TRUE.equals(on)) flags.add(new JsonPrimitive(flag.substring(0, 1).toLowerCase(Locale.ROOT) + flag.substring(1)));
        }
        if (flags.size() > 0) o.add("flags", flags);
        Object complexity = safeCall(item, "getComplexity");
        if (complexity instanceof Number) o.addProperty("complexity", (Number) complexity);
        JsonObject cost = aspects(field(item, "tags"));
        if (!cost.entrySet().isEmpty()) o.add("aspects", cost);
        Object warp = callStatic(API + "ThaumcraftApi", "getWarp", key);
        if (warp instanceof Number && ((Number) warp).intValue() != 0) o.addProperty("warp", (Number) warp);

        JsonObject triggers = new JsonObject();
        Object items = safeCall(item, "getItemTriggers");
        if (items instanceof Object[] && ((Object[]) items).length > 0) triggers.add("items", ingredients(Arrays.asList((Object[]) items)));
        strings(triggers, "entities", safeCall(item, "getEntityTriggers"));
        Object byAspect = safeCall(item, "getAspectTriggers");
        if (byAspect instanceof Object[] && ((Object[]) byAspect).length > 0) {
            JsonArray tags = new JsonArray();
            for (Object aspect : (Object[]) byAspect) if (aspect != null) tags.add(new JsonPrimitive(tag(aspect)));
            triggers.add("aspects", tags);
        }
        List<String> killed = kills.get(key);
        if (killed != null) strings(triggers, "kills", killed.toArray(new String[0]));
        if (!triggers.entrySet().isEmpty()) o.add("triggers", triggers);
        return o;
    }

    /** The research an addon's copy on another tab stands for (AE2, Thaumic Machina and Witching Gadgets each have a class). */
    private static Object original(Object item) throws ClassNotFoundException {
        Class<?> base = Class.forName(API + "research.ResearchItem");
        for (Class<?> c = item.getClass(); c != base && c != null; c = c.getSuperclass()) {
            for (java.lang.reflect.Field f : c.getDeclaredFields()) {
                if (!java.lang.reflect.Modifier.isStatic(f.getModifiers()) && base.isAssignableFrom(f.getType())) {
                    Object found = field(item, f.getName());
                    if (found != null && found != item) return found;
                }
            }
        }
        return null;
    }

    /** Automagy keeps what must be killed for a research in a map of its own: entity -> research. */
    private Map<String, List<String>> kills() {
        Map<String, List<String>> out = new TreeMap<String, List<String>>();
        Object clues = staticField("tuhljin.automagy.config.ModResearchItems", "cluesOnKill");
        if (clues instanceof Map) {
            for (Map.Entry<?, ?> e : ((Map<?, ?>) clues).entrySet()) {
                List<String> entities = out.get(String.valueOf(e.getValue()));
                if (entities == null) out.put(String.valueOf(e.getValue()), entities = new ArrayList<String>());
                entities.add(String.valueOf(e.getKey()));
            }
            for (List<String> entities : out.values()) Collections.sort(entities);
        } else {
            warn("Automagy's kill clues were not found");
        }
        return out;
    }

    // ------------------------------------------------------------------------------------- pages

    private static Object[] pagesOf(Object item) {
        Object pages = safeCall(item, "getPages");
        return pages instanceof Object[] ? (Object[]) pages : new Object[0];
    }

    private static boolean samePages(Object[] a, Object[] b) {
        if (a.length != b.length) return false;
        for (int i = 0; i < a.length; i++) if (a[i] != b[i]) return false;
        return true;
    }

    /** Adds the entry's pages. owner: whose each first page is, to notice copies without a field for the original. */
    private void pages(JsonObject o, Object item, Map<Object, String> owner) {
        Object[] pages = pagesOf(item);
        if (pages.length == 0) return;
        if (owner != null && pages[0] != null) {
            String first = owner.get(pages[0]);
            if (first == null) owner.put(pages[0], o.get("key").getAsString());
            else warn(label(o.get("key").getAsString()) + ": same first page as " + label(first));
        }
        JsonArray list = new JsonArray();
        for (int i = 0; i < pages.length; i++) {
            pageCount++;
            try {
                list.add(page(pages[i]));
            } catch (Exception | LinkageError e) {
                failedPages++;
                warn(label(o.get("key").getAsString()) + " page " + (i + 1) + ": " + ThaumFiles.reason(e));
                JsonObject failed = new JsonObject();
                failed.addProperty("t", "failed");
                list.add(failed);
            }
        }
        o.add("pages", list);
    }

    private JsonObject page(Object page) throws Exception {
        JsonObject o = new JsonObject();
        String type = String.valueOf(field(page, "type"));
        otherClass(pageClasses, page, API + "research.ResearchPage");
        String t = type.startsWith("TEXT") ? "text" : type.equals("INFUSION_ENCHANTMENT") ? "enchant"
            : type.equals("NORMAL_CRAFTING") ? "crafting" : type.toLowerCase(Locale.ROOT).replace("_crafting", "");
        ThaumFiles.count(pagesPerType, type);
        o.addProperty("t", t);
        Object recipe = field(page, "recipe");
        if (t.equals("text")) {
            Object needs = field(page, "research");
            if (needs != null) o.addProperty("needs", String.valueOf(needs));
            for (Map.Entry<String, JsonElement> e : pageText(page).entrySet()) o.add(e.getKey(), e.getValue());
            textPages++;
        } else if (t.equals("image")) {
            texture(o, "texture", field(page, "image"));
            if (field(page, "text") != null) o.add("label", pageText(page));
        } else if (t.equals("aspects")) {
            o.add("aspects", aspects(field(page, "aspects")));
        } else if (t.equals("compound")) {
            compound(o, recipe);
        } else if (t.equals("smelting")) {
            o.add("in", ingredient(recipe));
            o.add("out", ingredient(field(page, "recipeOutput")));
            ThaumFiles.count(recipesPerType, "smelting");
        } else {
            // An array is several recipes the page shows in turn.
            JsonArray recipes = new JsonArray();
            for (Object r : recipe instanceof Object[] ? (Object[]) recipe : new Object[] { recipe }) recipes.add(recipe(r));
            o.add("recipes", recipes);
        }
        return o;
    }

    private JsonObject pageText(Object page) {
        Object key = field(page, "text");
        Object text = safeCall(page, "getTranslatedText");
        return text(key == null ? null : String.valueOf(key), text == null ? "" : String.valueOf(text));
    }

    private JsonObject text(String key, String text) {
        // An untranslated key comes back as itself.
        if (!text.equals(key) || !ThaumFiles.isLangKey(key)) texts.add(text);
        textLength += text.length();
        JsonObject o = ThaumFiles.textInfo(key, text, EXPORT_PAGE_TEXT);
        if (o.has("literal")) literalTexts++;
        for (String code : ThaumFiles.codes(text).keySet()) ThaumFiles.count(codes, code);
        return o;
    }

    /** A multiblock: [aspects, width, height, depth, blocks], as Thaumcraft's own page code reads it. */
    private void compound(JsonObject o, Object recipe) {
        if (!(recipe instanceof List) || ((List<?>) recipe).size() < 5) {
            missingRecipes++;
            return;
        }
        List<?> list = (List<?>) recipe;
        o.add("aspects", aspects(list.get(0)));
        JsonArray size = new JsonArray();
        for (int i = 1; i <= 3; i++) size.add((Number) list.get(i));
        o.add("size", size);
        o.add("blocks", ingredients(list.get(4)));
        ThaumFiles.count(recipesPerType, "compound");
    }

    // ------------------------------------------------------------------------------------- recipes

    private JsonObject recipe(Object r) throws Exception {
        JsonObject o = new JsonObject();
        if (r == null) {
            missingRecipes++;
            o.addProperty("type", "missing");
            return o;
        }
        String type;
        if (isA(r, "InfusionEnchantmentRecipe")) {
            type = "enchant";
            Integer known = enchantmentIndex.get(r);
            o.addProperty("enchantment", known != null ? known : Integer.valueOf(enchantment(r)));
        } else if (isA(r, "CrucibleRecipe")) {
            type = "crucible";
            o.add("out", ingredient(either(r, "getRecipeOutput", "recipeOutput")));
            o.add("catalyst", ingredient(field(r, "catalyst")));
            o.add("aspects", aspects(field(r, "aspects")));
            research(o, field(r, "key"));
        } else if (isA(r, "InfusionRecipe")) {
            type = "infusion";
            Object output = either(r, "getRecipeOutput", "recipeOutput");
            if (output instanceof Object[] && ((Object[]) output).length == 2) {
                // Not a new item: a tag put on the one in the middle.
                JsonObject tag = new JsonObject();
                tag.addProperty("name", String.valueOf(((Object[]) output)[0]));
                tag.addProperty("value", String.valueOf(((Object[]) output)[1]));
                o.add("outTag", tag);
            } else {
                o.add("out", ingredient(output));
            }
            o.add("in", ingredient(either(r, "getRecipeInput", "recipeInput")));
            o.add("components", ingredients(either(r, "getComponents", "components")));
            o.add("aspects", aspects(either(r, "getAspects", "aspects")));
            o.addProperty("instability", (Number) either(r, "getInstability", "instability"));
            research(o, either(r, "getResearch", "research"));
        } else if (isA(r, "IArcaneRecipe")) {
            type = "arcane";
            o.add("out", ingredient(either(r, "getRecipeOutput", "output")));
            grid(o, r);
            o.add("aspects", aspects(either(r, "getAspects", "aspects")));
            research(o, either(r, "getResearch", "research"));
        } else if (r instanceof IRecipe) {
            type = "crafting";
            o.add("out", ingredient(((IRecipe) r).getRecipeOutput()));
            grid(o, r);
        } else {
            type = "unknown";
            o.addProperty("class", r.getClass().getName());
            ThaumFiles.count(unknownRecipes, r.getClass().getName());
        }
        o.addProperty("type", type);
        if (!registered.containsKey(r) && !type.equals("crafting") && !type.equals("unknown")) {
            unregistered++;
            o.addProperty("registered", Boolean.FALSE);
        }
        ThaumFiles.count(recipesPerType, type);
        return o;
    }

    private static void research(JsonObject o, Object key) {
        String s = key == null ? "" : String.valueOf(key);
        // One addon hides a recipe behind a sentence instead of a research key.
        if (ThaumFiles.words(s) > 4) o.addProperty("researchUnknown", Boolean.TRUE);
        else if (!s.isEmpty()) o.addProperty("research", s);
    }

    /** {size: [w, h], in: [...]} for a shaped recipe, {in: [...]} for a shapeless one. */
    private void grid(JsonObject o, Object r) {
        Object in, width = null, height = null;
        if (r instanceof ShapedRecipes) {
            in = ((ShapedRecipes) r).recipeItems;
            width = Integer.valueOf(((ShapedRecipes) r).recipeWidth);
            height = Integer.valueOf(((ShapedRecipes) r).recipeHeight);
        } else if (r instanceof ShapelessRecipes) {
            in = ((ShapelessRecipes) r).recipeItems;
        } else {
            in = either(r, "getInput", "input");
            width = field(r, "width");
            height = field(r, "height");
        }
        if (in instanceof Object[] && width instanceof Number && height instanceof Number) {
            JsonArray size = new JsonArray();
            size.add((Number) width);
            size.add((Number) height);
            o.add("size", size);
        }
        if (in instanceof Object[] || in instanceof List) {
            o.add("in", ingredients(in));
        } else {
            o.addProperty("class", r.getClass().getName());
            ThaumFiles.count(unknownRecipes, r.getClass().getName());
        }
    }

    /** Writes the infusion enchantment to the table and returns its number there. */
    private int enchantment(Object r) throws Exception {
        int index = enchantments.size();
        JsonObject o = new JsonObject();
        Enchantment e = (Enchantment) field(r, "enchantment");
        if (e != null) {
            o.addProperty("id", Integer.valueOf(e.effectId));
            o.addProperty("lang", e.getName());
            o.addProperty("name", StatCollector.translateToLocal(e.getName()));
            o.addProperty("maxLevel", Integer.valueOf(e.getMaxLevel()));
        }
        o.addProperty("xp", (Number) field(r, "recipeXP"));
        o.addProperty("instability", (Number) field(r, "instability"));
        o.add("aspects", aspects(field(r, "aspects")));
        o.add("components", ingredients(field(r, "components")));
        research(o, field(r, "research"));
        enchantments.add(o);
        enchantmentIndex.put(r, Integer.valueOf(index));
        return index;
    }

    // ------------------------------------------------------------------------------------- items, aspects

    private JsonArray ingredients(Object list) {
        JsonArray a = new JsonArray();
        if (list == null) return a;
        for (Object x : list instanceof Object[] ? Arrays.asList((Object[]) list) : (Collection<?>) list) a.add(ingredient(x));
        return a;
    }

    /** An item, {ore} for an ore dictionary list (its items are in the "ores" table), {any: [...]} for another list, null for an empty slot. */
    private JsonElement ingredient(Object x) {
        if (x == null) return JsonNull.INSTANCE;
        if (x instanceof ItemStack) return item((ItemStack) x);
        JsonObject o = new JsonObject();
        if (x instanceof String) return ore((String) x);
        if (x instanceof Item) return item(new ItemStack((Item) x));
        if (x instanceof net.minecraft.block.Block) return item(new ItemStack((net.minecraft.block.Block) x));
        Object items = x;
        if (!(x instanceof Collection) && !(x instanceof Object[])) {
            // AE2's and IC2's own ingredient classes.
            items = safeCall(x, "getItemStackSet");
            if (items == null) items = safeCall(x, "getInputs");
        }
        if (items instanceof Collection || items instanceof Object[]) {
            String ore = oreNames.get(items);
            if (ore != null) return ore(ore);
            o.add("any", ingredients(items));
            return o;
        }
        unresolved++;
        o.addProperty("unresolved", x.getClass().getName());
        return o;
    }

    private JsonObject ore(String name) {
        if (!ores.containsKey(name)) {
            ores.put(name, JsonNull.INSTANCE);
            JsonArray items = new JsonArray();
            for (ItemStack stack : OreDictionary.getOres(name)) items.add(item(stack));
            ores.put(name, items);
        }
        JsonObject o = new JsonObject();
        o.addProperty("ore", name);
        return o;
    }

    /** {item, n, nbt}: the site's item key (meta 32767 is any), the count unless 1, and the tag without lore. */
    private JsonElement item(ItemStack stack) {
        JsonObject o = new JsonObject();
        Object id = stack == null || stack.getItem() == null ? null : Item.itemRegistry.getNameForObject(stack.getItem());
        if (id == null) {
            unresolved++;
            o.addProperty("unresolved", stack == null ? "null" : "an item without a name");
            return o;
        }
        o.addProperty("item", BookFiles.itemKey(String.valueOf(id), stack.getItemDamage()));
        if (stack.stackSize != 1) o.addProperty("n", Integer.valueOf(stack.stackSize));
        if (stack.stackTagCompound != null) {
            NBTTagCompound tag = (NBTTagCompound) stack.stackTagCompound.copy();
            tag.removeTag("pages");
            if (tag.hasKey("display")) tag.getCompoundTag("display").removeTag("Lore");
            o.addProperty("nbt", tag.toString());
        }
        return o;
    }

    private JsonArray aspectTable() throws Exception {
        JsonArray out = new JsonArray();
        Object all = staticField(API + "aspects.Aspect", "aspects");
        if (!(all instanceof Map)) throw new ThaumFiles.Problem("The aspects were not found.");
        for (Object aspect : ((Map<?, ?>) all).values()) {
            if (aspect == null) continue;
            JsonObject o = new JsonObject();
            o.addProperty("tag", tag(aspect));
            o.addProperty("name", String.valueOf(call(aspect, "getName")));
            o.addProperty("color", String.format("#%06x", Integer.valueOf(((Number) call(aspect, "getColor")).intValue() & 0xFFFFFF)));
            Object parts = safeCall(aspect, "getComponents");
            if (parts instanceof Object[] && ((Object[]) parts).length > 0) {
                JsonArray tags = new JsonArray();
                for (Object part : (Object[]) parts) if (part != null) tags.add(new JsonPrimitive(tag(part)));
                o.add("parts", tags);
            }
            texture(o, "texture", safeCall(aspect, "getImage"));
            out.add(o);
        }
        return out;
    }

    private static String tag(Object aspect) {
        return String.valueOf(safeCall(aspect, "getTag"));
    }

    /** {tag: amount} in the list's own order. */
    private static JsonObject aspects(Object list) {
        JsonObject o = new JsonObject();
        Object[] all = list == null ? null : (Object[]) safeCall(list, "getAspects");
        if (all == null) return o;
        for (Object aspect : all) {
            if (aspect == null) continue;
            try {
                o.addProperty(tag(aspect), (Number) call(list, "getAmount", aspect));
            } catch (Exception e) {
                o.add(tag(aspect), JsonNull.INSTANCE);
            }
        }
        return o;
    }

    // ------------------------------------------------------------------------------------- small helpers

    private static boolean isA(Object o, String apiRecipe) throws ClassNotFoundException {
        return Class.forName(API + "crafting." + apiRecipe).isInstance(o);
    }

    private static Object either(Object o, String getter, String fieldName) {
        Object value = safeCall(o, getter);
        return value != null ? value : field(o, fieldName);
    }

    private static void otherClass(Map<String, Integer> counts, Object o, String usual) {
        String name = o.getClass().getName();
        if (!name.equals(usual)) ThaumFiles.count(counts, name);
    }

    /** A texture's name; the picture itself stays in the client. */
    private static void texture(JsonObject o, String name, Object location) {
        if (location != null) o.addProperty(name, String.valueOf(location));
    }

    private static void strings(JsonObject o, String name, Object values) {
        if (!(values instanceof Object[]) || ((Object[]) values).length == 0) return;
        JsonArray a = new JsonArray();
        for (Object v : (Object[]) values) if (v != null) a.add(new JsonPrimitive(String.valueOf(v)));
        o.add(name, a);
    }

    private String name(String name, String what) {
        if (ThaumFiles.isLangKey(name) && name.contains("research_")) {
            unnamed++;
            warn(what + ": no English name");
        }
        return name;
    }

    /** A research key for a warning, as one word: the check counts the words of every string. */
    private static String label(Object key) {
        return String.valueOf(key).replace(' ', '_');
    }

    private static String version(String modId) {
        for (ModContainer mod : Loader.instance().getModList()) {
            if (modId.equalsIgnoreCase(mod.getModId())) return mod.getVersion();
        }
        return null;
    }

    private void warn(String message) {
        if (warnings.size() < MAX_WARNINGS) warnings.add(new JsonPrimitive(message));
        else if (warnings.size() == MAX_WARNINGS) warnings.add(new JsonPrimitive("(more warnings left out)"));
    }
}
