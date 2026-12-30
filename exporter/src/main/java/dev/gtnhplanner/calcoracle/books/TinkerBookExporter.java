package dev.gtnhplanner.calcoracle.books;

import static dev.gtnhplanner.calcoracle.books.Reflect.call;
import static dev.gtnhplanner.calcoracle.books.Reflect.callStatic;
import static dev.gtnhplanner.calcoracle.books.Reflect.field;
import static dev.gtnhplanner.calcoracle.books.Reflect.staticField;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TreeMap;

import javax.imageio.ImageIO;

import net.minecraft.block.Block;
import net.minecraft.client.Minecraft;
import net.minecraft.item.ItemStack;
import net.minecraft.util.ResourceLocation;
import net.minecraft.util.StatCollector;
import net.minecraftforge.fluids.Fluid;
import net.minecraftforge.fluids.FluidRegistry;

import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;

import dev.gtnhplanner.calcoracle.icons.ClientItemStackIconRenderer;

/**
 * Tinkers' Construct's manuals as the game opens them: the pages of each book's XML, with the items, recipes and
 * material stats their names stand for, into one tinker.json, the books' own pictures, and those of the tools on their
 * pages, which NEI's icons don't have. Runs on the client thread.
 */
public final class TinkerBookExporter {

    public static final String FORMAT = "nh-quest-editor.tinker-export.v1";
    /** Key, the name Mantle has it under, the item's class and meta. */
    private static final String[][] BOOKS = {
        { "beginner", "tconstruct.manual.beginner", "tconstruct.tools.items.Manual", "0" },
        { "toolstation", "tconstruct.manual.toolstation", "tconstruct.tools.items.Manual", "1" },
        { "smeltery", "tconstruct.manual.smeltery", "tconstruct.tools.items.Manual", "2" },
        { "diary", "tconstruct.manual.diary", "tconstruct.tools.items.Manual", "3" },
        { "weaponry", "tconstruct.manual.weaponry", "tconstruct.tools.items.Manual", "4" },
        { "twilight", "tconstruct.manual.twilightmaterials", "tconstruct.tools.items.TFManual", "0" } };
    private static final String[] GUI = { "mantle:bookleft", "mantle:bookright", "mantle:bookcrafting", "mantle:bookfurnace", "tinker:bookmodify", "tinker:booksmeltery" };
    /** The words of the pages themselves. */
    private static final String[] WORDS = { "tool1", "casting1", "modifier1", "modifier2", "modifier3", "material.material", "material.shard", "material.rod",
        "material.durability", "material.handle", "material.speed", "material.level", "material.attack", "material1", "material2", "material3", "material4",
        "material5", "material6", "material7", "material8", "material9" };
    private static final String[] TRAVEL = { "goggles", "vest", "wings", "boots", "glove", "belt" };
    private static final String REGISTRY = "mantle.lib.client.MantleClientRegistry";
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();

    private final File out;
    /** The en_US boot's book, for another language; null in English. */
    private final File english;
    private final BookStacks stacks = new BookStacks();
    private final JsonArray warnings = new JsonArray();
    private final Map<String, Integer> pagesPerType = new TreeMap<String, Integer>(), pagesPerBook = new LinkedHashMap<String, Integer>();
    private final Map<String, String> icons = new LinkedHashMap<String, String>();
    private int pages, failedPages, pictures;
    private long pictureBytes;
    /** Whether the book being read keeps lang keys for texts. */
    private boolean keys;

    public TinkerBookExporter(File booksDir) {
        this(booksDir, null);
    }

    public TinkerBookExporter(File booksDir, File english) {
        this.out = new File(booksDir, "tinker");
        this.english = english;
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
        String version = BookStacks.modVersion("TConstruct");
        if (version == null) throw new ThaumFiles.Problem("Tinkers' Construct is not loaded.");
        JsonObject root = new JsonObject();
        root.addProperty("format", FORMAT);
        root.addProperty("tinkersVersion", version);
        root.addProperty("twilightVersion", BookStacks.modVersion("TwilightForest"));
        JsonArray books = new JsonArray();
        for (String[] b : BOOKS) {
            Object data = callStatic("mantle.books.BookDataStore", "getBookFromName", "TConstruct:" + b[1]);
            Object doc = data == null ? null : field(data, "doc");
            ItemStack item = bookItem(b[2], Integer.parseInt(b[3]));
            if (!(doc instanceof Document) || item == null) {
                // Twilight Forest's is there only with its Tinkers' integration on, which GTNH leaves off.
                if (!b[0].equals("twilight")) warn(b[0] + ": the game has no such book");
                continue;
            }
            books.add(book(b[0], data, (Document) doc, item));
        }
        if (books.size() == 0) throw new ThaumFiles.Problem("Mantle has none of the manuals.");
        root.add("books", books);
        JsonObject words = new JsonObject();
        for (String w : WORDS) words.add(w, translated("manual.page." + w));
        root.add("words", words);
        JsonObject gui = new JsonObject();
        for (String g : GUI) {
            String[] at = g.split(":");
            String file = picture(new ResourceLocation(at[0], "textures/gui/" + at[1] + ".png"));
            if (file == null) warn("gui " + g + ": not found");
            else gui.addProperty(at[1], file);
        }
        root.add("gui", gui);
        root.add("ores", stacks.ores());
        root.add("warnings", warnings);
        if (english != null) return BookLang.write(out, BookLang.of("tinker", BookLang.locale(), BookLang.read(english), root), started);

        byte[] bytes = GSON.toJson(root).getBytes("UTF-8");
        save("tinker.json", bytes);
        Map<String, Object> info = new LinkedHashMap<String, Object>();
        info.put("tinkersVersion", version);
        info.put("books", Integer.valueOf(books.size()));
        info.put("pages", Integer.valueOf(pages));
        info.put("pagesPerBook", pagesPerBook);
        info.put("pagesPerType", pagesPerType);
        info.put("failedPages", Integer.valueOf(failedPages));
        info.put("toolIcons", Integer.valueOf(icons.size()));
        info.put("pictures", Integer.valueOf(pictures));
        info.put("pictureBytes", Long.valueOf(pictureBytes));
        info.put("unresolvedItems", Integer.valueOf(stacks.unresolved));
        info.put("warnings", Integer.valueOf(warnings.size()));
        info.put("bytes", Integer.valueOf(bytes.length));
        info.put("seconds", Long.valueOf((System.currentTimeMillis() - started) / 1000L));
        return info;
    }

    private static ItemStack bookItem(String type, int meta) {
        for (Object o : net.minecraft.item.Item.itemRegistry) {
            if (o.getClass().getName().equals(type)) return new ItemStack((net.minecraft.item.Item) o, 1, meta);
        }
        return null;
    }

    private JsonObject book(String key, Object data, Document doc, ItemStack item) {
        keys = Boolean.TRUE.equals(field(data, "isTranslatable"));
        JsonObject o = new JsonObject();
        o.addProperty("key", key);
        o.add("item", stacks.item(item));
        o.addProperty("name", item.getDisplayName());
        JsonArray list = new JsonArray();
        NodeList nodes = doc.getElementsByTagName("page");
        for (int i = 0; i < nodes.getLength(); i++) {
            Element e = (Element) nodes.item(i);
            String type = e.getAttribute("type");
            JsonObject page;
            try {
                page = page(type, e);
                ThaumFiles.count(pagesPerType, type);
            } catch (Exception | LinkageError t) {
                failedPages++;
                warn(key + " page " + (i + 1) + " (" + type + "): " + ThaumFiles.reason(t));
                page = new JsonObject();
                page.addProperty("type", "blank");
            }
            list.add(page);
            pages++;
        }
        pagesPerBook.put(key, Integer.valueOf(nodes.getLength()));
        o.add("pages", list);
        return o;
    }

    private JsonObject page(String type, Element e) throws Exception {
        JsonObject o = new JsonObject();
        o.addProperty("type", type);
        String title = content(e, "title", 0);
        if (title != null) o.add("title", text(title));
        if (type.equals("blank")) return o;
        if (type.equals("materialstats")) return material(o, e, title);
        if (type.equals("modifier")) return modifier(o, e);
        if (type.equals("toolpage")) {
            o.add("text", text(content(e, "text", 0)));
            o.add("use", text(content(e, "text", 1)));
            o.add("icon", icon(content(e, "icon", 0)));
            o.add("rows", rows(e, "item"));
            return o;
        }
        String said = content(e, "text", 0);
        if (said != null) o.add("text", text(said));
        if (type.equals("contents")) o.add("rows", rows(e, "link"));
        else if (type.equals("sidebar")) o.add("rows", rows(e, "item"));
        else if (type.equals("picture")) {
            String at = content(e, "location", 0), file = at == null ? null : picture(new ResourceLocation(at));
            if (file == null) warn("picture " + at + ": not found");
            else o.addProperty("picture", file);
        } else if (type.equals("crafting")) {
            o.addProperty("size", "two".equals(content(e, "size", 0)) ? 2 : 3);
            o.add("recipe", recipe(content(e, "name", 0)));
        } else if (type.equals("furnace") || type.equals("blockcast")) {
            o.add("recipe", recipe(content(e, "recipe", 0)));
            if (type.equals("furnace")) o.add("fuel", icon("coal"));
        } else if (!type.equals("text") && !type.equals("intro") && !type.equals("sectionpage")) {
            throw new ThaumFiles.Problem("a kind of page this doesn't know");
        }
        return o;
    }

    /** What a tool is modified with; armour's pages show each piece in turn. */
    private JsonObject modifier(JsonObject o, Element e) throws Exception {
        String tool = content(e, "tooltype", 0), name = content(e, "recipe", 0);
        JsonArray steps = new JsonArray();
        if ("travelmulti".equals(tool)) {
            for (String part : TRAVEL) {
                if (recipeIcons(name + part) != null) steps.add(step("travel" + part, name + part));
            }
        } else {
            steps.add(step("weapon".equals(tool) ? "ironlongsword" : tool != null && tool.startsWith("travel") ? tool : "ironpick", name));
        }
        if (steps.size() == 0) throw new ThaumFiles.Problem("no recipe " + name);
        o.add("steps", steps);
        return o;
    }

    private JsonObject step(String tool, String recipe) throws Exception {
        JsonObject o = new JsonObject();
        o.add("tool", icon(tool));
        o.add("recipe", recipe(recipe));
        return o;
    }

    private JsonObject material(JsonObject o, Element e, String title) throws Exception {
        o.add("text", text(content(e, "text", 0)));
        String named = content(e, "toolmaterial", 0);
        Object m = callStatic("tconstruct.library.TConstructRegistry", "getMaterial", named == null ? title : named);
        if (m == null) throw new ThaumFiles.Problem("no material " + (named == null ? title : named));
        String name = String.valueOf(call(m, "name"));
        Object builder = staticField("tconstruct.library.crafting.PatternBuilder", "instance");
        o.add("main", icon(content((Element) e.getElementsByTagName("material").item(0), null, 0)));
        o.add("shard", stack((ItemStack) call(builder, "getShardFromSet", name)));
        o.add("rod", stack((ItemStack) call(builder, "getRodFromSet", name)));
        JsonObject stats = new JsonObject();
        for (String s : new String[] { "durability", "handleDurability", "toolSpeed", "harvestLevel", "attack", "reinforced", "shoddy" }) stats.addProperty(s, (Number) call(m, s));
        Object level = callStatic("tconstruct.library.util.HarvestLevels", "getHarvestLevelName", call(m, "harvestLevel"));
        stats.add("level", said(String.valueOf(level)));
        String ability = String.valueOf(call(m, "ability"));
        if (!ability.isEmpty()) stats.add("ability", said(ability));
        if (name.equals("Paper") || name.equals("Thaumium")) stats.addProperty("extra", Boolean.TRUE);
        o.add("stats", stats);
        return o;
    }

    private JsonArray rows(Element e, String tag) throws Exception {
        JsonArray list = new JsonArray();
        NodeList nodes = e.getElementsByTagName(tag);
        for (int i = 0; i < nodes.getLength(); i++) {
            Element row = (Element) nodes.item(i);
            JsonObject o = new JsonObject();
            o.add("text", text(content(row, "text", 0)));
            o.add("icon", icon(content(row, "icon", 0)));
            list.add(o);
        }
        return list;
    }

    /** The text of the n-th such element, or of the first of any name; null when there is none. */
    private static String content(Element e, String tag, int n) {
        if (tag != null) {
            Node node = e.getElementsByTagName(tag).item(n);
            return node == null ? null : node.getTextContent();
        }
        for (Node c = e.getFirstChild(); c != null; c = c.getNextSibling()) if (c instanceof Element) return c.getTextContent();
        return null;
    }

    /** {lang, text}: the key only where the book has keys for texts. */
    private JsonObject text(String s) {
        if (keys && s != null) return translated(s);
        return said(s == null ? "" : s);
    }

    private static JsonObject translated(String key) {
        JsonObject o = new JsonObject();
        o.addProperty("lang", key);
        o.addProperty("text", StatCollector.translateToLocal(key));
        return o;
    }

    private static JsonObject said(String s) {
        JsonObject o = new JsonObject();
        o.addProperty("text", s);
        return o;
    }

    private com.google.gson.JsonElement icon(String name) throws Exception {
        if (name == null) return JsonNull.INSTANCE;
        Map<?, ?> all = (Map<?, ?>) staticField(REGISTRY, "manualIcons");
        if (all != null && !all.containsKey(name)) warn("icon " + name + ": not registered, so the game shows its iron ingot");
        return stack((ItemStack) callStatic(REGISTRY, "getManualIcon", name));
    }

    private static ItemStack[] recipeIcons(String name) throws Exception {
        return (ItemStack[]) callStatic(REGISTRY, "getRecipeIcons", name);
    }

    /** The result first, then what it is made of. */
    private JsonArray recipe(String name) throws Exception {
        ItemStack[] all = recipeIcons(name);
        if (all == null || all.length < 2) throw new ThaumFiles.Problem("no recipe " + name);
        JsonArray list = new JsonArray();
        for (ItemStack s : all) list.add(stack(s));
        return list;
    }

    /** As BookStacks writes it, a fluid's block as the fluid; one with a tag, or a shard (NEI hides some), gets the name it has and, in English, a picture. */
    private com.google.gson.JsonElement stack(ItemStack s) {
        if (s == null) return JsonNull.INSTANCE;
        JsonObject o = stacks.item(s);
        if (!o.has("item")) return o;
        Block block = Block.getBlockFromItem(s.getItem());
        Fluid fluid = block == null ? null : FluidRegistry.lookupFluidForBlock(block);
        if (fluid != null) {
            JsonObject f = new JsonObject();
            f.addProperty("item", "fluid:" + fluid.getName());
            return f;
        }
        if (!o.has("nbt") && !o.get("item").getAsString().startsWith("tconstruct:toolshard")) return o;
        try {
            o.addProperty("name", s.getDisplayName());
            if (english != null) return o;
            String id = o.get("item").getAsString() + " " + (o.has("nbt") ? o.get("nbt").getAsString() : "");
            if (!icons.containsKey(id)) {
                BufferedImage image = ClientItemStackIconRenderer.itemImage(s);
                if (image == null) warn(o.get("item").getAsString() + ": nothing to see in its picture");
                icons.put(id, image == null ? null : png("icons", image));
            }
            if (icons.get(id) != null) o.addProperty("icon", icons.get(id));
        } catch (Exception | LinkageError e) {
            warn(o.get("item").getAsString() + ": " + ThaumFiles.reason(e));
        }
        return o;
    }

    private String png(String dir, BufferedImage image) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        ImageIO.write(image, "png", b);
        return keep(dir, b.toByteArray());
    }

    /** A picture of the game's, copied under its content's name; null when there is none. In another language only its place is read. */
    private String picture(ResourceLocation at) {
        try (InputStream in = Minecraft.getMinecraft().getResourceManager().getResource(at).getInputStream()) {
            return keep("pictures", BookFiles.readAll(in));
        } catch (IOException e) {
            return null;
        }
    }

    private String keep(String dir, byte[] bytes) throws IOException {
        String name = dir + "/" + BookFiles.sha1(bytes).substring(0, 20) + ".png";
        if (english != null || new File(out, name).isFile()) return name;
        save(name, bytes);
        pictures++;
        pictureBytes += bytes.length;
        return name;
    }

    private void save(String name, byte[] bytes) throws IOException {
        File f = new File(out, name), dir = f.getParentFile();
        if (!dir.mkdirs() && !dir.isDirectory()) throw new IOException("Could not create the output folder");
        Files.write(f.toPath(), bytes);
    }

    private void warn(String what) {
        warnings.add(new com.google.gson.JsonPrimitive(what));
    }
}
