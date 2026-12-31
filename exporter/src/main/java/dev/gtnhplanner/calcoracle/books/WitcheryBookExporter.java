package dev.gtnhplanner.calcoracle.books;

import static dev.gtnhplanner.calcoracle.books.Reflect.call;
import static dev.gtnhplanner.calcoracle.books.Reflect.callStatic;
import static dev.gtnhplanner.calcoracle.books.Reflect.field;
import static dev.gtnhplanner.calcoracle.books.Reflect.staticField;

import java.io.File;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import net.minecraft.block.Block;
import net.minecraft.entity.EntityList;
import net.minecraft.item.ItemStack;
import net.minecraft.world.biome.BiomeGenBase;
import net.minecraftforge.common.BiomeDictionary;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;

/**
 * Writes books/witchery/witchery.json: what Witchery's books list, as the game has it now, and how the pages of its two
 * newer books lead to each other. The mod is all rights reserved, so only names, recipes and page keys are written, never
 * its texts or pictures; the site has its own words for them.
 */
public final class WitcheryBookExporter {

    public static final String FORMAT = "nh-quest-editor.witchery-export.v1";
    private static final String AT = "com.emoniph.witchery.";
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();
    /** The herbology book's plants: the field of the block, its damage, and the name its page goes by. */
    private static final String[][] PLANTS = {
        { "CROP_BELLADONNA", "0", "belladonna" }, { "EMBER_MOSS", "0", "embermoss" }, { "GLINT_WEED", "0", "glintweed" },
        { "CROP_MANDRAKE", "0", "mandrake" }, { "CROP_SNOWBELL", "0", "snowbell" }, { "SPANISH_MOSS", "0", "spanishmoss" },
        { "BRAMBLE", "1", "wildbramble" }, { "BRAMBLE", "0", "enderbramble" }, { "VOID_BRAMBLE", "0", "voidbramble" },
        { "CROP_ARTICHOKE", "0", "artichoke" }, { "GRASSPER", "0", "grassper" }, { "CRITTER_SNARE", "0", "crittersnare" },
        { "BLOOD_ROSE", "0", "bloodrose" }, { "WISPY_COTTON", "0", "somniancotton" }, { "CROP_WOLFSBANE", "0", "wolfsbane" },
        { "CROP_GARLIC", "0", "garlic" }, { "SAPLING", "1", "alder" }, { "SAPLING", "2", "hawthorn" }, { "SAPLING", "0", "rowan" } };
    private static final Pattern TAG = Pattern.compile("\\[(h1|next|url|stack|template)([= ])([^\\]]*)\\]");

    private final File out;
    private final BookStacks stacks = new BookStacks();
    private final JsonArray warnings = new JsonArray();
    private final Map<String, Object> counts = new LinkedHashMap<String, Object>();

    public WitcheryBookExporter(File booksDir) {
        this.out = new File(booksDir, "witchery");
    }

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

    private interface Part {
        JsonArray read() throws Exception;
    }

    private Map<String, Object> write(long started) throws Exception {
        String version = BookStacks.modVersion("witchery");
        if (version == null) throw new ThaumFiles.Problem("Witchery is not loaded.");
        JsonObject root = new JsonObject();
        root.addProperty("format", FORMAT);
        root.addProperty("witcheryVersion", version);
        counts.put("witcheryVersion", version);
        add(root, "distilling", new Part() { @Override public JsonArray read() throws Exception { return distilling(); } });
        add(root, "rites", new Part() { @Override public JsonArray read() throws Exception { return rites(); } });
        add(root, "infusions", new Part() { @Override public JsonArray read() throws Exception { return infusions(); } });
        add(root, "burning", new Part() { @Override public JsonArray read() throws Exception { return burning(); } });
        add(root, "fetishes", new Part() { @Override public JsonArray read() throws Exception { return fetishes(); } });
        add(root, "symbols", new Part() { @Override public JsonArray read() throws Exception { return symbols(); } });
        add(root, "plants", new Part() { @Override public JsonArray read() throws Exception { return plants(); } });
        add(root, "biomes", new Part() { @Override public JsonArray read() { return biomes(); } });
        add(root, "brewItems", new Part() { @Override public JsonArray read() throws Exception { return brewItems(); } });
        add(root, "brewRecipes", new Part() { @Override public JsonArray read() throws Exception { return brewRecipes(); } });
        add(root, "pages", new Part() { @Override public JsonArray read() throws Exception { return pages(); } });
        root.add("ores", stacks.ores());
        root.add("warnings", warnings);

        byte[] bytes = GSON.toJson(root).getBytes("UTF-8");
        if (!out.mkdirs() && !out.isDirectory()) throw new java.io.IOException("Could not create the output folder");
        Files.write(new File(out, "witchery.json").toPath(), bytes);
        counts.put("unresolvedItems", Integer.valueOf(stacks.unresolved));
        counts.put("warnings", Integer.valueOf(warnings.size()));
        counts.put("bytes", Integer.valueOf(bytes.length));
        counts.put("seconds", Long.valueOf((System.currentTimeMillis() - started) / 1000L));
        return counts;
    }

    /** One part's failure costs only that part. */
    private void add(JsonObject root, String name, Part part) {
        JsonArray list = new JsonArray();
        try {
            list = part.read();
            if (list.size() == 0) warn(name + ": empty");
        } catch (Exception | LinkageError e) {
            warn(name + ": " + ThaumFiles.reason(e));
        }
        root.add(name, list);
        counts.put(name, Integer.valueOf(list.size()));
    }

    private void warn(String text) {
        warnings.add(new JsonPrimitive(text));
    }

    /** Only the first line, which is the name: what follows is the mod's text. */
    private static String nameOf(Object text) {
        return String.valueOf(text).split("[\\n|{]")[0].replaceAll("\u00a7.", "").trim();
    }

    private JsonArray items(Object[] all) {
        JsonArray a = new JsonArray();
        for (Object s : all) a.add(s == null ? JsonNull.INSTANCE : stacks.item((ItemStack) s));
        return a;
    }

    private JsonArray distilling() throws Exception {
        JsonArray list = new JsonArray();
        for (Object r : (Iterable<?>) field(callStatic(AT + "crafting.DistilleryRecipes", "instance"), "recipes")) {
            JsonObject o = new JsonObject();
            o.add("of", items((Object[]) field(r, "inputs")));
            o.addProperty("jars", (Number) field(r, "jars"));
            o.add("made", items((Object[]) field(r, "outputs")));
            list.add(o);
        }
        return list;
    }

    private JsonArray rites() throws Exception {
        JsonArray list = new JsonArray();
        for (Object r : (Iterable<?>) call(callStatic(AT + "ritual.RiteRegistry", "instance"), "getSortedRituals")) {
            if (!Boolean.TRUE.equals(call(r, "showInBook"))) continue;
            JsonObject o = new JsonObject();
            String key = String.valueOf(call(r, "getUnlocalizedName"));
            o.addProperty("key", key);
            o.addProperty("name", nameOf(call(r, "getLocalizedName")));
            JsonArray circles = new JsonArray();
            for (Object c : (Object[]) field(r, "circles")) {
                JsonObject circle = new JsonObject();
                circle.addProperty("glyphs", (Number) field(c, "requiredGlyphs"));
                circle.addProperty("ritual", (Number) field(c, "numRitualGlyphs"));
                circle.addProperty("otherwhere", (Number) field(c, "numOtherwhereGlyphs"));
                circle.addProperty("infernal", (Number) field(c, "numInfernalGlyphs"));
                circles.add(circle);
            }
            o.add("circles", circles);
            JsonArray needs = new JsonArray();
            offering(field(r, "initialSacrifice"), needs, key);
            o.add("needs", needs);
            JsonArray traits = new JsonArray();
            Object of = field(r, "traits");
            if (of != null) for (Object t : (Iterable<?>) of) traits.add(new JsonPrimitive(String.valueOf(t)));
            o.add("traits", traits);
            list.add(o);
        }
        return list;
    }

    private void offering(Object s, JsonArray into, String rite) {
        if (s == null) return;
        String type = s.getClass().getSimpleName();
        JsonObject o = new JsonObject();
        if (type.equals("SacrificeMultiple")) {
            for (Object x : (Object[]) field(s, "sacrifices")) offering(x, into, rite);
            return;
        } else if (type.equals("SacrificeItem") || type.equals("SacrificeOptionalItem")) {
            o.add("items", items((Object[]) field(s, "itemstacks")));
            if (type.equals("SacrificeOptionalItem")) o.addProperty("optional", Boolean.TRUE);
        } else if (type.equals("SacrificeLiving")) {
            o.addProperty("mob", String.valueOf(EntityList.classToStringMapping.get(field(s, "entityLivingClass"))));
        } else if (type.equals("SacrificePower")) {
            o.addProperty("power", (Number) field(s, "powerRequired"));
            o.addProperty("ticks", (Number) field(s, "powerFrequencyInTicks"));
        } else {
            warn(rite + ": a kind of offering this doesn't know (" + type + ")");
            return;
        }
        into.add(o);
    }

    private JsonArray infusions() throws Exception {
        JsonArray list = new JsonArray();
        for (Object r : (Iterable<?>) field(callStatic(AT + "crafting.KettleRecipes", "instance"), "recipes")) {
            if (!Boolean.TRUE.equals(field(r, "inBook"))) continue;
            JsonObject o = new JsonObject();
            o.add("of", items((Object[]) field(r, "inputs")));
            o.add("made", stacks.item((ItemStack) field(r, "output")));
            for (String n : new String[] { "power", "hatBonus", "familiarType", "dimension" }) o.addProperty(n, (Number) field(r, n));
            list.add(o);
        }
        return list;
    }

    private JsonArray burning() throws Exception {
        JsonArray list = new JsonArray();
        for (Object r : (Iterable<?>) field(callStatic(AT + "crafting.BrazierRecipes", "instance"), "recipes")) {
            if (!Boolean.TRUE.equals(field(r, "inBook"))) continue;
            JsonObject o = new JsonObject();
            o.addProperty("key", String.valueOf(field(r, "unlocalizedName")));
            o.add("of", items((Object[]) field(r, "items")));
            o.addProperty("ticks", (Number) field(r, "burnTicks"));
            Object power = Reflect.safeCall(r, "getNeedsPower");
            if (power instanceof Boolean) o.addProperty("power", (Boolean) power);
            list.add(o);
        }
        return list;
    }

    private JsonArray fetishes() throws Exception {
        JsonArray list = new JsonArray();
        for (Object e : (Iterable<?>) staticField(AT + "infusion.infusions.spirit.InfusedSpiritEffect", "effectList")) {
            if (e == null || !Boolean.TRUE.equals(call(e, "isInBook"))) continue;
            JsonObject o = new JsonObject();
            o.addProperty("key", String.valueOf(field(e, "unlocalizedName")));
            o.addProperty("name", nameOf(call(e, "getDisplayName")));
            for (String n : new String[] { "spirits", "spectres", "banshees", "poltergeists" }) o.addProperty(n, (Number) field(e, n));
            list.add(o);
        }
        return list;
    }

    private static JsonArray strokes(byte[] all) {
        JsonArray a = new JsonArray();
        for (byte b : all) a.add(new JsonPrimitive(Byte.valueOf(b)));
        return a;
    }

    private JsonArray symbols() throws Exception {
        Object registry = callStatic(AT + "infusion.infusions.symbols.EffectRegistry", "instance");
        Map<?, ?> all = (Map<?, ?>) field(registry, "effects"), levels = (Map<?, ?>) field(registry, "enhanced");
        JsonArray list = new JsonArray();
        for (Object e : (Iterable<?>) call(registry, "getEffects")) {
            JsonObject o = new JsonObject();
            o.addProperty("key", String.valueOf(field(e, "unlocalisedName")));
            o.addProperty("name", nameOf(call(e, "getLocalizedName")));
            o.addProperty("charge", (Number) field(e, "chargeCost"));
            o.addProperty("cooldown", (Number) field(e, "cooldownTicks"));
            o.addProperty("curse", (Boolean) call(e, "isCurse"));
            o.addProperty("visible", (Boolean) field(e, "isVisible"));
            Object own = field(e, "defaultStrokes");
            if (own != null) o.add("strokes", strokes((byte[]) own));
            // The stronger ways to draw it, by level.
            TreeMap<Integer, JsonArray> more = new TreeMap<Integer, JsonArray>();
            for (Map.Entry<?, ?> x : all.entrySet()) {
                Object level = levels.get(x.getKey());
                if (x.getValue() == e && level != null) more.put((Integer) level, strokes(((ByteBuffer) x.getKey()).array()));
            }
            JsonObject by = new JsonObject();
            for (Map.Entry<Integer, JsonArray> x : more.entrySet()) by.add(String.valueOf(x.getKey()), x.getValue());
            o.add("levels", by);
            list.add(o);
        }
        return list;
    }

    private JsonArray plants() throws Exception {
        Object blocks = staticField(AT + "Witchery", "Blocks");
        JsonArray list = new JsonArray();
        for (String[] p : PLANTS) {
            Object block = field(blocks, p[0]);
            if (!(block instanceof Block)) {
                warn("plant " + p[2] + ": no block");
                continue;
            }
            JsonObject o = new JsonObject();
            o.addProperty("key", p[2]);
            ItemStack stack = new ItemStack((Block) block, 1, Integer.parseInt(p[1]));
            // A crop's block has no item of its own.
            if (stack.getItem() == null) o.addProperty("name", nameOf(((Block) block).getLocalizedName()));
            else {
                o.addProperty("name", nameOf(stack.getDisplayName()));
                o.add("item", stacks.item(stack));
            }
            list.add(o);
        }
        return list;
    }

    private JsonArray biomes() {
        JsonArray list = new JsonArray();
        for (String type : new String[] { "FOREST", "PLAINS", "MOUNTAIN", "HILLS", "SWAMP", "WATER", "DESERT", "FROZEN", "JUNGLE", "WASTELAND", "BEACH", "MUSHROOM", "MAGICAL" }) {
            JsonObject o = new JsonObject();
            o.addProperty("key", type.toLowerCase());
            JsonArray names = new JsonArray();
            for (BiomeGenBase b : BiomeDictionary.getBiomesForType(BiomeDictionary.Type.valueOf(type))) names.add(new JsonPrimitive(String.valueOf(b.biomeName)));
            o.add("biomes", names);
            list.add(o);
        }
        return list;
    }

    private JsonArray brewItems() throws Exception {
        TreeMap<String, JsonObject> sorted = new TreeMap<String, JsonObject>();
        for (Object a : ((Map<?, ?>) field(staticField(AT + "brewing.WitcheryBrewRegistry", "INSTANCE"), "ingredients")).values()) {
            JsonObject o = new JsonObject();
            o.add("item", stacks.item((ItemStack) call(field(a, "ITEM_KEY"), "toStack")));
            Object power = field(a, "powerCost");
            if (power != null) o.addProperty("power", (Number) call(power, "getPower"));
            o.addProperty("kind", kindOf(a.getClass()));
            sorted.put(GSON.toJson(o), o);
        }
        JsonArray list = new JsonArray();
        for (JsonObject o : sorted.values()) list.add(o);
        return list;
    }

    /** Most are nameless classes: what they extend says what they are. */
    private static String kindOf(Class<?> c) {
        while (c.isAnonymousClass()) c = c.getSuperclass();
        return c.getSimpleName().replace("BrewAction", "").toLowerCase();
    }

    private JsonArray brewRecipes() throws Exception {
        JsonArray list = new JsonArray();
        for (Object a : (Iterable<?>) call(staticField(AT + "brewing.WitcheryBrewRegistry", "INSTANCE"), "getRecipes")) {
            Object power = field(a, "powerCost");
            for (Object r : (Iterable<?>) call(a, "getExpandedRecipes")) {
                JsonObject o = new JsonObject();
                o.add("made", stacks.item((ItemStack) field(r, "result")));
                o.add("of", items((Object[]) field(r, "ingredients")));
                if (power != null) o.addProperty("power", (Number) call(power, "getPower"));
                list.add(o);
            }
        }
        return list;
    }

    /** The two newer books: each page's key, heading, and what it links to and shows. Its text stays out. */
    private JsonArray pages() throws Exception {
        JsonArray list = new JsonArray();
        for (Map.Entry<String, String> e : new TreeMap<String, String>(new ModJars().lang("witchery")).entrySet()) {
            Matcher key = Pattern.compile("witchery:(cauldronbook|vampirebook)\\.(.+)").matcher(e.getKey());
            if (!key.matches() || e.getValue().contains("%s")) continue;
            JsonObject o = new JsonObject();
            o.addProperty("book", key.group(1));
            o.addProperty("key", key.group(2));
            JsonArray parts = new JsonArray();
            for (Matcher m = TAG.matcher(e.getValue()); m.find();) {
                String tag = m.group(1), value = m.group(3);
                if (tag.equals("h1")) {
                    o.addProperty("name", nameOf(value));
                    continue;
                }
                // "[url=page|place text]" and "[stack=item|damage text]": only what comes before the text.
                if (m.group(2).equals("=") && !tag.equals("template")) value = value.split(" ")[0];
                if (tag.equals("next")) o.addProperty("next", value);
                else {
                    JsonArray part = new JsonArray();
                    part.add(new JsonPrimitive(tag));
                    part.add(new JsonPrimitive(value));
                    parts.add(part);
                }
            }
            o.add("parts", parts);
            list.add(o);
        }
        return list;
    }
}
