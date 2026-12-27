package dev.gtnhplanner.calcoracle.books;

import static dev.gtnhplanner.calcoracle.books.Reflect.call;
import static dev.gtnhplanner.calcoracle.books.Reflect.callStatic;
import static dev.gtnhplanner.calcoracle.books.Reflect.field;
import static dev.gtnhplanner.calcoracle.books.Reflect.safeCall;
import static dev.gtnhplanner.calcoracle.books.Reflect.staticField;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;

import net.minecraft.entity.EntityList;
import net.minecraft.init.Blocks;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.item.crafting.CraftingManager;
import net.minecraft.item.crafting.IRecipe;
import net.minecraft.util.StatCollector;

import java.io.File;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The Lexica Botania as Botania and its addons registered it, with every recipe on its pages written out,
 * since NEI's data has no mana: read from the live registry in a loaded world into one lexica.json.
 *
 * Texts and pictures only as far as LexicaRights lets them through; the rest is named, texts by lang key,
 * length and codes. The output is checked before anything counts as written. Runs on the client thread.
 */
public final class LexicaBookExporter implements LexicaBook.Game {

    /** Off writes neither texts (taglines included) nor pictures. */
    static final boolean EXPORT_PAGE_TEXT = true;

    private static final String API = "vazkii.botania.api.";
    private static final String BLOCKS = "vazkii.botania.common.block.ModBlocks";
    /** What each kind of recipe is made in: a field of ModBlocks. */
    private static final String[][] STATIONS = { { "petal", "altar" }, { "rune", "runeAltar" }, { "mana", "pool" }, { "alchemy", "alchemyCatalyst" },
        { "conjuration", "conjurationCatalyst" }, { "elven", "alfPortal" }, { "brew", "brewery" }, { "terrasteel", "terraPlate" } };

    private final File out;
    /** As ThaumBookExporter's. */
    private final File english;
    private final BookStacks stacks = new BookStacks();
    private LexicaRights rights;
    private LexicaBook book;
    private final Map<String, Collection<?>> live = new HashMap<String, Collection<?>>();
    private final Map<Object, JsonArray> items = new IdentityHashMap<Object, JsonArray>();
    private int itemCount, mappings, mappingsWithoutItem;

    public LexicaBookExporter(File booksDir) {
        this(booksDir, null);
    }

    public LexicaBookExporter(File booksDir, File english) {
        this.out = new File(booksDir, "lexica");
        this.english = english;
    }

    /** Throws when Botania is missing, too much can't be read, or the output holds what must not leave the client. */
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
        String version = BookStacks.modVersion("Botania");
        if (version == null) throw new ThaumFiles.Problem("Botania is not loaded.");
        if (EXPORT_PAGE_TEXT && english == null) rights = new LexicaRights(new ModJars());
        book = new LexicaBook(this, rights);
        book.keepText = english != null;
        Collection<?> categories = (Collection<?>) callStatic(API + "BotaniaAPI", "getAllCategories");
        Collection<?> entries = (Collection<?>) callStatic(API + "BotaniaAPI", "getAllEntries");
        if (categories.isEmpty()) throw new ThaumFiles.Problem("Botania has no categories.");

        live.put("petal", list(staticField(API + "BotaniaAPI", "petalRecipes")));
        live.put("rune", list(staticField(API + "BotaniaAPI", "runeAltarRecipes")));
        live.put("mana", list(staticField(API + "BotaniaAPI", "manaInfusionRecipes")));
        live.put("elven", list(staticField(API + "BotaniaAPI", "elvenTradeRecipes")));
        live.put("brew", list(staticField(API + "BotaniaAPI", "brewRecipes")));
        live.put("crafting", CraftingManager.getInstance().getRecipeList());
        try {
            live.put("extreme", list(call(callStatic("fox.spiteful.avaritia.crafting.ExtremeCraftingManager", "getInstance"), "getRecipeList")));
        } catch (Exception | LinkageError e) {
            book.warn("Avaritia: " + ThaumFiles.reason(e));
        }
        try {
            findItems();
        } catch (Exception | LinkageError e) {
            book.warn("items: " + ThaumFiles.reason(e));
        }

        JsonObject built = book.build(categories, entries);
        JsonArray start = start();
        JsonObject root = new JsonObject();
        root.add("format", built.get("format"));
        root.addProperty("botaniaVersion", version);
        root.addProperty("language", "en_us");
        root.add("pageText", built.get("pageText"));
        if (rights != null) {
            root.add("sources", rights.sources());
            root.add("pictures", rights.pictures(LexicaRights.named(built.getAsJsonArray("categories"), built.getAsJsonArray("entries"))));
            root.add("langFiles", rights.langFiles());
            for (String note : rights.notes) book.warn(note);
        }
        root.add("categories", built.get("categories"));
        root.add("start", start);
        root.add("stations", stations());
        root.add("entries", built.get("entries"));
        JsonObject ores = stacks.ores();
        root.add("ores", ores);
        root.add("warnings", book.warnings);
        if (english != null) return BookLang.write(out, BookLang.of("lexica", BookLang.locale(), BookLang.read(english), root), started);
        int bytes = rights == null ? ThaumFiles.write(out, "lexica.json", root, LexicaBook.TEXT, false, book.textsRead())
            : rights.write(out, "lexica.json", root, BookFiles.resource("lexica-notice.txt"), book.textsRead());

        Map<String, Object> info = new LinkedHashMap<String, Object>();
        info.put("botaniaVersion", version);
        info.put("pageText", Boolean.valueOf(EXPORT_PAGE_TEXT));
        info.put("categories", Integer.valueOf(categories.size()));
        info.put("entries", Integer.valueOf(book.entries));
        info.put("entriesPerCategory", book.entriesPerCategory);
        info.put("entriesPerType", book.entriesPerType);
        info.put("addonEntries", book.addonEntries);
        info.put("hiddenEntries", Integer.valueOf(book.hidden));
        info.put("startEntries", Integer.valueOf(start.size()));
        info.put("pages", Integer.valueOf(book.pages));
        info.put("pagesPerType", book.pagesPerType);
        info.put("recipesPerType", book.recipesPerType);
        info.put("deadPerType", book.deadPerType);
        info.put("readdedRecipes", Integer.valueOf(book.readded));
        info.put("pagesWithoutRecipe", Integer.valueOf(book.emptyPages));
        info.put("texts", Integer.valueOf(book.texts));
        info.put("taglines", Integer.valueOf(book.taglines));
        info.put("textLength", Long.valueOf(book.textLength));
        info.put("textCodes", book.codes);
        info.put("missingTexts", Integer.valueOf(book.missingTexts));
        info.put("literalTexts", Integer.valueOf(book.literalTexts));
        if (rights != null) {
            info.put("textsPerMod", rights.textsPerMod);
            info.put("withheldTexts", Integer.valueOf(rights.withheld));
            info.put("editedTexts", Integer.valueOf(rights.edited));
            info.put("editablePerMod", rights.editable);
            info.put("editableNamesPerMod", rights.editableNames);
            info.put("langFiles", Integer.valueOf(rights.langFiles().size()));
            info.put("pictures", Integer.valueOf(rights.pictures));
            info.put("picturesLeftOut", rights.picturesLeftOut);
        }
        info.put("items", Integer.valueOf(itemCount));
        info.put("mappings", Integer.valueOf(mappings));
        info.put("mappingsWithoutItem", Integer.valueOf(mappingsWithoutItem));
        info.put("ores", Integer.valueOf(ores.entrySet().size()));
        info.put("unresolvedItems", Integer.valueOf(stacks.unresolved));
        info.put("unnamed", Integer.valueOf(book.unnamed));
        info.put("entriesInNoCategory", Integer.valueOf(book.orphans));
        info.put("entryClasses", book.entryClasses);
        info.put("pageClasses", book.pageClasses);
        info.put("unknownPages", Integer.valueOf(book.unknownPages));
        info.put("unknownRecipes", stacks.unknownRecipes);
        info.put("failedEntries", Integer.valueOf(book.failedEntries));
        info.put("failedPages", Integer.valueOf(book.failedPages));
        info.put("failedRecipes", Integer.valueOf(book.failedRecipes));
        info.put("warnings", Integer.valueOf(book.warnings.size()));
        info.put("bytes", Integer.valueOf(bytes));
        info.put("seconds", Long.valueOf((System.currentTimeMillis() - started) / 1000L));
        return info;
    }

    private static Collection<?> list(Object found) {
        return found instanceof Collection ? (Collection<?>) found : null;
    }

    /** Botania keeps the way from an item to its entry by name only, so every item is asked for its name. */
    private void findItems() throws Exception {
        String type = API + "lexicon.LexiconRecipeMappings";
        Map<?, ?> all = (Map<?, ?>) staticField(type, "mappings");
        if (all == null) throw new ThaumFiles.Problem("no item mappings");
        mappings = all.size();
        Method name = Class.forName(type).getMethod("stackToString", ItemStack.class);
        Set<Object> found = new HashSet<Object>();
        Set<String> written = new HashSet<String>();
        for (Object o : Item.itemRegistry) {
            List<ItemStack> variants = new ArrayList<ItemStack>();
            try {
                ((Item) o).getSubItems((Item) o, null, variants);
            } catch (Throwable t) {
                // The mod's own problem; its variants so far still count.
            }
            for (ItemStack stack : variants) {
                Object key;
                try {
                    key = name.invoke(null, stack);
                } catch (Throwable t) {
                    continue;
                }
                Object data = all.get(key);
                if (data == null) continue;
                found.add(key);
                Object entry = field(data, "entry");
                JsonObject item = stacks.item(stack);
                item.remove("n");
                item.addProperty("page", (Number) field(data, "page"));
                if (!written.add(System.identityHashCode(entry) + " " + item)) continue;
                JsonArray list = items.get(entry);
                if (list == null) items.put(entry, list = new JsonArray());
                list.add(item);
                itemCount++;
            }
        }
        mappingsWithoutItem = mappings - found.size();
    }

    /** The entries of the book's tutorial, in its order. */
    private JsonArray start() {
        JsonArray keys = new JsonArray();
        try {
            String type = "vazkii.botania.client.gui.lexicon.GuiLexicon";
            callStatic(type, "startTutorial");
            Collection<?> tutorial = (Collection<?>) staticField(type, "tutorial");
            for (Object entry : tutorial) keys.add(new JsonPrimitive(String.valueOf(call(entry, "getUnlocalizedName"))));
            tutorial.clear();
        } catch (Exception | LinkageError e) {
            book.warn("tutorial: " + ThaumFiles.reason(e));
        }
        return keys;
    }

    private JsonObject stations() {
        JsonObject o = new JsonObject();
        for (String[] station : STATIONS) {
            Object block = staticField(BLOCKS, station[1]);
            if (block == null) book.warn("station " + station[0] + ": not found");
            else o.add(station[0], stacks.ingredient(block));
        }
        return o;
    }

    // ------------------------------------------------------------------------------------- what LexicaBook asks

    @Override
    public String translate(String key) {
        return StatCollector.translateToLocal(key);
    }

    @Override
    public JsonElement ingredient(Object x) {
        return stacks.ingredient(x);
    }

    @Override
    public JsonArray ingredients(Object list) {
        return stacks.ingredients(list);
    }

    @Override
    public void crafting(JsonObject o, Object recipe) {
        o.add("out", stacks.ingredient(((IRecipe) recipe).getRecipeOutput()));
        stacks.grid(o, recipe);
    }

    @Override
    public JsonArray brewContainers(Object recipe) throws Exception {
        JsonArray list = new JsonArray();
        Object brew = call(recipe, "getBrew");
        for (Object container : (Collection<?>) callStatic("vazkii.botania.client.core.helper.BrewHelper", "getBrewContainers")) {
            Object filled = call(recipe, "getOutput", container);
            if (filled == null) continue;
            JsonObject o = new JsonObject();
            o.add("in", stacks.ingredient(container));
            o.add("out", stacks.ingredient(filled));
            o.addProperty("mana", (Number) call(((ItemStack) container).getItem(), "getManaCost", brew, container));
            list.add(o);
        }
        return list;
    }

    /** Only in the plate's own code: three items on it, a platform of two blocks and a fixed amount of mana. */
    @Override
    public JsonObject terrasteel() throws Exception {
        String plate = "vazkii.botania.common.block.tile.TileTerraPlate";
        Item resource = (Item) staticField("vazkii.botania.common.item.ModItems", "manaResource");
        Object mana = staticField(plate, "MAX_MANA");
        Object rock = staticField(plate, "LIVINGROCK_BLOCKS"), lapis = staticField(plate, "LAPIS_BLOCKS");
        Object livingrock = staticField(BLOCKS, "livingrock"), terraPlate = staticField(BLOCKS, "terraPlate");
        if (resource == null || mana == null || !(rock instanceof int[][]) || !(lapis instanceof int[][]) || livingrock == null || terraPlate == null) {
            throw new ThaumFiles.Problem("the terrasteel recipe was not found");
        }
        JsonObject o = new JsonObject();
        o.add("out", stacks.item(new ItemStack(resource, 1, 4)));
        JsonArray in = new JsonArray();
        for (int meta = 0; meta < 3; meta++) in.add(stacks.item(new ItemStack(resource, 1, meta)));
        o.add("in", in);
        o.addProperty("mana", (Number) mana);
        JsonArray blocks = new JsonArray();
        blocks.add(stacks.item(new ItemStack((net.minecraft.block.Block) livingrock, ((int[][]) rock).length)));
        blocks.add(stacks.item(new ItemStack(Blocks.lapis_block, ((int[][]) lapis).length)));
        blocks.add(stacks.item(new ItemStack((net.minecraft.block.Block) terraPlate)));
        o.add("blocks", blocks);
        return o;
    }

    @Override
    public String entity(Class<?> type) {
        return String.valueOf(EntityList.classToStringMapping.get(type));
    }

    @Override
    public JsonObject component(Object component) throws Exception {
        net.minecraft.util.ChunkCoordinates at = (net.minecraft.util.ChunkCoordinates) call(component, "getRelativePosition");
        JsonArray pos = new JsonArray();
        pos.add(Integer.valueOf(at.posX));
        pos.add(Integer.valueOf(at.posY));
        pos.add(Integer.valueOf(at.posZ));
        JsonObject o = new JsonObject();
        o.add("at", pos);
        Object name = net.minecraft.block.Block.blockRegistry.getNameForObject(call(component, "getBlock"));
        o.addProperty("block", name == null ? "?" : BookFiles.itemKey(String.valueOf(name), 0));
        o.addProperty("meta", (Number) call(component, "getMeta"));
        return o;
    }

    @Override
    public JsonArray itemsOf(Object entry) {
        return items.get(entry);
    }

    @Override
    public Collection<?> live(String type) {
        return live.get(type);
    }

    @Override
    public Collection<?> similar(String type, Object recipe) {
        List<Object> found = new ArrayList<Object>();
        Object brew = safeCall(recipe, "getBrew");
        ItemStack made = output(recipe);
        for (Object x : live.get(type)) {
            if (brew != null) {
                if (safeCall(x, "getBrew") == brew) found.add(x);
                continue;
            }
            ItemStack other = output(x);
            if (made != null && other != null && made.getItem() == other.getItem() && made.getItemDamage() == other.getItemDamage()) found.add(x);
        }
        return found;
    }

    private static ItemStack output(Object recipe) {
        try {
            Object made = recipe instanceof IRecipe ? ((IRecipe) recipe).getRecipeOutput() : safeCall(recipe, "getOutput");
            return made instanceof ItemStack ? (ItemStack) made : null;
        } catch (RuntimeException e) {
            return null;
        }
    }
}
