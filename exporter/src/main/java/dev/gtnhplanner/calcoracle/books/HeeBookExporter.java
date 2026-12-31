package dev.gtnhplanner.calcoracle.books;

import static dev.gtnhplanner.calcoracle.books.Reflect.call;
import static dev.gtnhplanner.calcoracle.books.Reflect.field;
import static dev.gtnhplanner.calcoracle.books.Reflect.staticField;

import java.io.File;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.nio.file.Files;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.Map;

import net.minecraft.item.ItemStack;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;

/**
 * Writes books/hee/hee.json: how Hardcore Ender Expansion's Ender Compendium is laid out, which is its phases, the objects
 * in them, and each object's fragments. The mod is all rights reserved, so of a fragment of text only its number is
 * written, never the text, and none of its pictures; the site has its own words for them.
 */
public final class HeeBookExporter {

    public static final String FORMAT = "nh-quest-editor.hee-export.v1";
    private static final String AT = "chylex.hee.mechanics.compendium.";
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();

    private final File out;
    private final BookStacks stacks = new BookStacks();
    private final JsonArray warnings = new JsonArray();
    /** What the mod's code calls each object. */
    private final Map<Object, String> keys = new IdentityHashMap<Object, String>();
    private int objects, texts, recipes, missingRecipes;

    public HeeBookExporter(File booksDir) {
        this.out = new File(booksDir, "hee");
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
        String version = BookStacks.modVersion("HardcoreEnderExpansion");
        if (version == null) throw new ThaumFiles.Problem("Hardcore Ender Expansion is not loaded.");
        for (Field f : Class.forName(AT + "KnowledgeRegistrations").getDeclaredFields()) {
            if (!Modifier.isStatic(f.getModifiers()) || !Class.forName(AT + "content.KnowledgeObject").isAssignableFrom(f.getType())) continue;
            f.setAccessible(true);
            Object o = f.get(null);
            if (o != null) keys.put(o, f.getName());
        }
        JsonObject root = new JsonObject();
        root.addProperty("format", FORMAT);
        root.addProperty("heeVersion", version);
        JsonArray phases = new JsonArray();
        for (Object category : (Object[]) staticField(AT + "KnowledgeCategories", "categoryList")) phases.add(phase(category));
        if (objects == 0) throw new ThaumFiles.Problem("the Compendium has no objects.");
        root.add("phases", phases);
        // Those the mod shows apart from the phases: its help and the essences.
        JsonArray apart = new JsonArray();
        for (String name : new String[] { "HELP", "ESSENCE" }) {
            Object o = staticField(AT + "KnowledgeRegistrations", name);
            if (o != null) apart.add(object(o));
        }
        root.add("apart", apart);
        root.add("ores", stacks.ores());
        root.add("warnings", warnings);

        byte[] bytes = GSON.toJson(root).getBytes("UTF-8");
        if (!out.mkdirs() && !out.isDirectory()) throw new java.io.IOException("Could not create the output folder");
        Files.write(new File(out, "hee.json").toPath(), bytes);
        Map<String, Object> info = new LinkedHashMap<String, Object>();
        info.put("heeVersion", version);
        info.put("phases", Integer.valueOf(phases.size()));
        info.put("objects", Integer.valueOf(objects));
        info.put("textFragments", Integer.valueOf(texts));
        info.put("recipes", Integer.valueOf(recipes));
        info.put("recipesTheGameLacks", Integer.valueOf(missingRecipes));
        info.put("unresolvedItems", Integer.valueOf(stacks.unresolved));
        info.put("warnings", Integer.valueOf(warnings.size()));
        info.put("bytes", Integer.valueOf(bytes.length));
        info.put("seconds", Long.valueOf((System.currentTimeMillis() - started) / 1000L));
        return info;
    }

    private JsonObject phase(Object category) throws Exception {
        JsonObject o = new JsonObject();
        o.addProperty("name", String.valueOf(call(category, "getTooltip")));
        o.add("item", stacks.item((ItemStack) call(category, "getItemStack")));
        JsonArray list = new JsonArray();
        for (Object x : (Iterable<?>) call(category, "getAllObjects")) list.add(object(x));
        o.add("objects", list);
        return o;
    }

    private JsonObject object(Object x) throws Exception {
        JsonObject o = new JsonObject();
        String key = keys.get(x);
        if (key == null) {
            key = "object" + field(x, "globalID");
            warnings.add(new JsonPrimitive(key + ": the mod's code has no name for it"));
        }
        o.addProperty("key", key);
        o.addProperty("name", String.valueOf(call(x, "getTooltip")).replaceAll("\u00a7.", ""));
        o.add("item", stacks.item((ItemStack) call(x, "getItemStack")));
        o.addProperty("kind", call(x, "getObject").getClass().getSimpleName().replace("Object", "").toLowerCase());
        Object mob = call(call(x, "getObject"), "getUnderlyingObject");
        if (mob instanceof Class) o.addProperty("mob", String.valueOf(net.minecraft.entity.EntityList.classToStringMapping.get(mob)));
        if (Boolean.TRUE.equals(call(x, "isCategoryObject"))) o.addProperty("main", Boolean.TRUE);
        else {
            o.addProperty("x", (Number) call(x, "getX"));
            o.addProperty("y", (Number) call(x, "getY"));
        }
        objects++;
        if (x.getClass().getSimpleName().equals("LinkedKnowledgeObject")) {
            o.addProperty("same", keys.get(field(x, "linkedObject")));
            return o;
        }
        JsonArray fragments = new JsonArray();
        for (Object f : (Iterable<?>) call(x, "getFragments")) {
            try {
                fragments.add(fragment(f));
            } catch (Exception | LinkageError e) {
                warnings.add(new JsonPrimitive(key + " fragment " + field(f, "globalID") + ": " + ThaumFiles.reason(e)));
            }
        }
        o.add("fragments", fragments);
        return o;
    }

    private JsonObject fragment(Object f) throws Exception {
        JsonObject o = new JsonObject();
        String type = f.getClass().getSimpleName().replace("KnowledgeFragment", "");
        o.addProperty("id", (Number) field(f, "globalID"));
        if (type.equals("Text")) {
            texts++;
        } else if (type.equals("Crafting")) {
            // As it is crafted now: the mod looks the recipe up again when the page first shows.
            java.lang.reflect.Method verify = f.getClass().getDeclaredMethod("verifyRecipe");
            verify.setAccessible(true);
            verify.invoke(f);
            Object made = field(f, "output"), of = field(f, "ingredients");
            recipes++;
            if (made == null || of == null) {
                missingRecipes++;
                o.add("made", stacks.item((ItemStack) field(f, "findOutput")));
                o.addProperty("gone", Boolean.TRUE);
                return o;
            }
            o.add("made", stacks.item((ItemStack) made));
            o.add("of", items((ItemStack[]) of));
        } else if (type.equals("ItemConversion")) {
            o.add("from", stacks.item((ItemStack) field(f, "itemFrom")));
            o.add("to", stacks.item((ItemStack) field(f, "itemTo")));
        } else if (type.equals("Enhancement")) {
            Object enhancement = field(f, "enhancement");
            o.addProperty("enhancement", String.valueOf(field(f, "name")));
            o.add("with", stacks.item((ItemStack) call(call(enhancement, "getItemSelector"), "getRepresentativeItem")));
        } else if (type.equals("Charm")) {
            o.add("made", stacks.item((ItemStack) field(f, "charm")));
            o.add("runes", items((ItemStack[]) field(f, "runes")));
        } else {
            throw new ThaumFiles.Problem("a kind of fragment this doesn't know (" + type + ")");
        }
        return o;
    }

    private JsonArray items(ItemStack[] all) {
        JsonArray a = new JsonArray();
        for (ItemStack s : all) a.add(s == null ? com.google.gson.JsonNull.INSTANCE : stacks.item(s));
        return a;
    }
}
