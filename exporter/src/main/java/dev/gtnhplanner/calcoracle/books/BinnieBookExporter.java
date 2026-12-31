package dev.gtnhplanner.calcoracle.books;

import static dev.gtnhplanner.calcoracle.books.Reflect.call;
import static dev.gtnhplanner.calcoracle.books.Reflect.callStatic;
import static dev.gtnhplanner.calcoracle.books.Reflect.field;
import static dev.gtnhplanner.calcoracle.books.Reflect.safeCall;
import static dev.gtnhplanner.calcoracle.books.Reflect.staticField;

import java.io.File;
import java.nio.file.Files;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

import net.minecraft.item.ItemStack;
import net.minecraft.util.StatCollector;
import net.minecraftforge.common.util.ForgeDirection;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;

/**
 * Writes books/binnie/binnie.json: what Binnie's four databases (bees, trees, butterflies and moths, flowers) show of every
 * species, branch and mutation, read from the breeding systems the databases themselves use. Binnie's mods and Forestry are
 * LGPL, so their descriptions are in it.
 */
public final class BinnieBookExporter {

    public static final String FORMAT = "nh-quest-editor.binnie-export.v1";
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();
    /** Each database: its id here, the breeding system's field, and the type of the stack that shows a species. */
    private static final String[][] SYSTEMS = {
        { "bees", "beeBreedingSystem", "1" }, { "trees", "treeBreedingSystem", "0" }, { "moths", "mothBreedingSystem", "0" }, { "flowers", "flowerBreedingSystem", "0" } };

    private final File out;
    private final BookStacks stacks = new BookStacks();
    private final Set<String> warnings = new LinkedHashSet<String>();
    private final Map<String, Object> counts = new LinkedHashMap<String, Object>();

    public BinnieBookExporter(File booksDir) {
        this.out = new File(booksDir, "binnie");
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

    private Map<String, Object> write(long started) throws Exception {
        String version = BookStacks.modVersion("BinnieCore");
        if (version == null) throw new ThaumFiles.Problem("Binnie's mods are not loaded.");
        JsonObject root = new JsonObject();
        root.addProperty("format", FORMAT);
        root.addProperty("binnieVersion", version);
        root.addProperty("forestryVersion", BookStacks.modVersion("Forestry"));
        counts.put("binnieVersion", version);
        Object genetics = staticField("binnie.Binnie", "Genetics");
        for (String[] s : SYSTEMS) {
            try {
                root.add(s[0], system(s[0], field(genetics, s[1]), Integer.valueOf(s[2])));
            } catch (Exception | LinkageError e) {
                warnings.add(s[0] + ": " + ThaumFiles.reason(e));
            }
        }
        try {
            root.add("colours", colours(genetics));
        } catch (Exception | LinkageError e) {
            warnings.add("colours: " + ThaumFiles.reason(e));
        }
        try {
            root.add("planks", planks());
        } catch (Exception | LinkageError e) {
            warnings.add("planks: " + ThaumFiles.reason(e));
        }
        JsonArray warned = new JsonArray();
        for (String w : warnings) warned.add(new JsonPrimitive(w));
        root.add("warnings", warned);

        byte[] bytes = GSON.toJson(root).getBytes("UTF-8");
        if (!out.mkdirs() && !out.isDirectory()) throw new java.io.IOException("Could not create the output folder");
        Files.write(new File(out, "binnie.json").toPath(), bytes);
        counts.put("unresolvedItems", Integer.valueOf(stacks.unresolved));
        counts.put("warnings", Integer.valueOf(warnings.size()));
        counts.put("bytes", Integer.valueOf(bytes.length));
        counts.put("seconds", Long.valueOf((System.currentTimeMillis() - started) / 1000L));
        return counts;
    }

    private static String plain(Object text) {
        return text == null ? "" : String.valueOf(text).replaceAll("\u00a7.", "").trim();
    }

    /** A description, or null where the game has only its key. */
    private static String description(Object text) {
        String s = plain(text);
        return s.isEmpty() || s.matches("(\\w+\\.?)+") ? null : s;
    }

    private static String uid(Object allele) {
        return String.valueOf(safeCall(allele, "getUID"));
    }

    private void text(JsonObject o, String name, Object value) {
        String s = plain(value);
        if (!s.isEmpty() && !s.equals("null")) o.addProperty(name, s);
    }

    private JsonObject system(String id, Object system, Integer type) throws Exception {
        // Fills the system's own lists, as opening its database would.
        call(system, "calculateArrays");
        Object root = call(system, "getSpeciesRoot");
        Collection<?> all = (Collection<?>) call(system, "getAllSpecies");
        JsonArray species = new JsonArray(), branches = new JsonArray(), mutations = new JsonArray();
        for (Object s : all) {
            try {
                species.add(species(id, root, s, type));
            } catch (Exception | LinkageError e) {
                warnings.add(uid(s) + ": " + ThaumFiles.reason(e));
            }
        }
        for (Object b : (Iterable<?>) call(system, "getAllBranches")) branches.add(branch(b, all));
        for (Object m : (Iterable<?>) call(system, "getAllMutations")) {
            JsonObject o = new JsonObject();
            Object[] made = (Object[]) call(m, "getTemplate");
            o.addProperty("a", uid(call(m, "getAllele0")));
            o.addProperty("b", uid(call(m, "getAllele1")));
            o.addProperty("made", uid(made[0]));
            o.addProperty("chance", (Number) call(m, "getBaseChance"));
            Object needs = safeCall(m, "getSpecialConditions");
            if (needs instanceof Collection && !((Collection<?>) needs).isEmpty()) {
                JsonArray list = new JsonArray();
                for (Object n : (Collection<?>) needs) list.add(new JsonPrimitive(plain(n)));
                o.add("needs", list);
            }
            if (Boolean.TRUE.equals(safeCall(m, "isSecret"))) o.addProperty("secret", Boolean.TRUE);
            mutations.add(o);
        }
        JsonObject o = new JsonObject();
        text(o, "name", call(system, "getName"));
        o.add("species", species);
        o.add("branches", branches);
        o.add("mutations", mutations);
        counts.put(id, species.size() + " species, " + branches.size() + " branches, " + mutations.size() + " mutations");
        return o;
    }

    private JsonObject branch(Object b, Collection<?> all) throws Exception {
        JsonObject o = new JsonObject();
        o.addProperty("id", uid(b));
        text(o, "name", StatCollector.translateToLocal(String.valueOf(call(b, "getName"))));
        text(o, "scientific", call(b, "getScientific"));
        text(o, "text", description(call(b, "getDescription")));
        // From the widest group to this one.
        JsonArray levels = new JsonArray();
        String above = "";
        for (Object c = b; c != null; c = call(c, "getParent")) above = call(c, "getLevel") + "\t" + plain(call(c, "getScientific")) + (above.isEmpty() ? "" : "\n") + above;
        for (String line : above.split("\n")) {
            JsonArray level = new JsonArray();
            for (String part : line.split("\t", 2)) level.add(new JsonPrimitive(part));
            levels.add(level);
        }
        o.add("levels", levels);
        JsonArray members = new JsonArray();
        for (Object s : (Object[]) call(b, "getMemberSpecies")) if (all.contains(s)) members.add(new JsonPrimitive(uid(s)));
        o.add("species", members);
        return o;
    }

    private JsonObject species(String id, Object root, Object s, Integer type) throws Exception {
        Object[] template = (Object[]) call(root, "getTemplate", uid(s));
        Object individual = call(root, "templateAsIndividual", new Object[] { template }), genome = call(individual, "getGenome");
        JsonObject o = new JsonObject();
        o.addProperty("id", uid(s));
        o.addProperty("class", s.getClass().getName());
        text(o, "name", call(s, "getName"));
        text(o, "binomial", call(s, "getBinomial"));
        text(o, "by", call(s, "getAuthority"));
        text(o, "text", description(call(s, "getDescription")));
        Object branch = call(s, "getBranch");
        if (branch != null) o.addProperty("branch", uid(branch));
        o.addProperty("complexity", (Number) call(s, "getComplexity"));
        if (!Boolean.TRUE.equals(call(s, "isCounted"))) o.addProperty("secret", Boolean.TRUE);
        if (Boolean.TRUE.equals(call(s, "isDominant"))) o.addProperty("dominant", Boolean.TRUE);
        text(o, "temperature", call(call(s, "getTemperature"), "getName"));
        text(o, "humidity", call(call(s, "getHumidity"), "getName"));
        Object stack = call(root, "getMemberStack", individual, type);
        if (stack != null) o.add("item", stacks.item((ItemStack) stack));
        if (id.equals("bees")) bee(o, s, genome);
        if (id.equals("trees")) tree(o, s, genome);
        if (id.equals("flowers")) flower(o, root, s, genome);
        return o;
    }

    private void bee(JsonObject o, Object s, Object genome) throws Exception {
        String page = "binnie.extrabees.gui.database.PageSpeciesGenome";
        o.addProperty("speed", (Number) call(genome, "getSpeed"));
        text(o, "speedName", callStatic(page, "rateSpeed", call(genome, "getSpeed")));
        text(o, "lifespan", callStatic(page, "rateLifespan", call(genome, "getLifespan")));
        text(o, "flowering", callStatic(page, "rateFlowering", call(genome, "getFlowering")));
        o.addProperty("fertility", (Number) call(genome, "getFertility"));
        JsonArray area = new JsonArray();
        for (int n : (int[]) call(genome, "getTerritory")) area.add(new JsonPrimitive(Integer.valueOf(n)));
        o.add("territory", area);
        o.addProperty("active", Boolean.TRUE.equals(call(genome, "getNocturnal")) ? "always" : Boolean.TRUE.equals(call(s, "isNocturnal")) ? "night" : "day");
        o.addProperty("cave", (Boolean) call(genome, "getCaveDwelling"));
        o.addProperty("rain", (Boolean) call(genome, "getTolerantFlyer"));
        o.addProperty("temperatureTolerance", String.valueOf(call(genome, "getToleranceTemp")));
        o.addProperty("humidityTolerance", String.valueOf(call(genome, "getToleranceHumid")));
        Object flowers = call(genome, "getFlowerProvider");
        if (flowers != null) text(o, "flowers", call(flowers, "getDescription"));
        text(o, "effect", call(call(genome, "getEffect"), "getName"));
        o.add("products", chances(call(s, "getProductChances")));
        o.add("specialties", chances(call(s, "getSpecialtyChances")));
    }

    private JsonArray chances(Object map) {
        JsonArray list = new JsonArray();
        for (Map.Entry<?, ?> e : ((Map<?, ?>) map).entrySet()) {
            JsonObject o = stacks.item((ItemStack) e.getKey());
            o.addProperty("chance", (Number) e.getValue());
            list.add(o);
        }
        return list;
    }

    private void tree(JsonObject o, Object s, Object genome) throws Exception {
        text(o, "plant", call(s, "getPlantType"));
        text(o, "growth", call(call(genome, "getGrowthProvider"), "getDescription"));
        for (String[] n : new String[][] { { "height", "getHeight" }, { "saplings", "getFertility" }, { "yield", "getYield" }, { "sappiness", "getSappiness" },
            { "maturation", "getMaturationTime" }, { "girth", "getGirth" } }) o.addProperty(n[0], (Number) call(genome, n[1]));
        Object fruit = call(genome, "getFruitProvider");
        JsonArray fruits = new JsonArray(), bears = new JsonArray();
        for (Object f : (Object[]) call(fruit, "getProducts")) fruits.add(stacks.item((ItemStack) f));
        o.add("fruits", fruits);
        Object family = call(fruit, "getFamily");
        if (family != null) o.addProperty("family", uid(family));
        for (Object f : (Iterable<?>) call(s, "getSuitableFruit")) bears.add(new JsonPrimitive(uid(f)));
        o.add("bears", bears);
        try {
            Object world = staticField("binnie.extratrees.FakeWorld", "instance"), zero = Integer.valueOf(0);
            call(call(s, "getGenerator"), "setLogBlock", genome, world, zero, zero, zero, ForgeDirection.UP);
            Object log = call(world, "getWooLog");
            if (log != null && ((ItemStack) log).getItem() != null) {
                o.add("log", stacks.item((ItemStack) log));
                Object plank = callStatic("binnie.extratrees.machines.lumbermill.Lumbermill", "getPlankProduct", log);
                if (plank != null) o.add("plank", stacks.item((ItemStack) plank));
            }
        } catch (Exception | LinkageError e) {
            warnings.add("log of " + uid(s) + ": " + ThaumFiles.reason(e));
        }
    }

    private void flower(JsonObject o, Object root, Object s, Object genome) throws Exception {
        String helper = "binnie.genetics.genetics.AlleleHelper";
        text(o, "moisture", display(helper, call(s, "getMoisture")));
        text(o, "ph", display(helper, call(s, "getPH")));
        o.addProperty("fertility", (Number) call(genome, "getFertility"));
        // In days, as the database works it out.
        float days = ((Number) call(genome, "getLifespan")).floatValue() * 68.27f / ((Number) call(genome, "getAgeChance")).floatValue() / 24000.0f;
        o.addProperty("days", Double.valueOf(Math.round(days * 100.0) / 100.0));
        o.addProperty("sappiness", (Number) call(genome, "getSappiness"));
        JsonArray kinds = new JsonArray();
        for (Object i : (Iterable<?>) call(root, "getIndividualTemplates")) {
            if (call(call(i, "getGenome"), "getPrimary") == s) kinds.add(stacks.item((ItemStack) call(root, "getMemberStack", i, Integer.valueOf(0))));
        }
        o.add("varieties", kinds);
    }

    private static Object display(String helper, Object value) throws Exception {
        return callStatic(helper, "toDisplay", value);
    }

    private JsonObject colours(Object genetics) throws Exception {
        JsonObject o = new JsonObject();
        JsonArray list = new JsonArray(), mixes = new JsonArray();
        for (Object c : (Object[]) staticField("binnie.botany.genetics.EnumFlowerColor", "VALUES")) {
            JsonObject colour = new JsonObject();
            colour.addProperty("id", (Number) call(c, "getID"));
            text(colour, "name", call(c, "getName"));
            colour.addProperty("rgb", (Number) call(c, "getColor", Boolean.FALSE));
            list.add(colour);
        }
        for (Object m : (Iterable<?>) call(call(field(genetics, "flowerBreedingSystem"), "getSpeciesRoot"), "getColourMixes", Boolean.FALSE)) {
            JsonArray mix = new JsonArray();
            for (String c : new String[] { "getColor1", "getColor2", "getResult" }) mix.add(new JsonPrimitive((Number) call(call(m, c), "getID")));
            mix.add(new JsonPrimitive((Number) call(m, "getChance")));
            mixes.add(mix);
        }
        o.add("colours", list);
        o.add("mixes", mixes);
        counts.put("colours", list.size() + " colours, " + mixes.size() + " mixes");
        return o;
    }

    private JsonArray planks() throws Exception {
        JsonArray list = new JsonArray();
        for (Object p : (Iterable<?>) callStatic("binnie.extratrees.block.WoodManager", "getAllPlankTypes")) {
            Object stack = call(p, "getStack");
            String text = description(call(p, "getDescription"));
            if (stack == null || ((ItemStack) stack).getItem() == null || text == null) continue;
            JsonObject o = new JsonObject();
            o.add("item", stacks.item((ItemStack) stack));
            o.addProperty("text", text);
            list.add(o);
        }
        counts.put("planks", Integer.valueOf(list.size()));
        return list;
    }
}
