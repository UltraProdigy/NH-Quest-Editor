package dev.gtnhplanner.calcoracle.books;

import static dev.gtnhplanner.calcoracle.books.Reflect.either;
import static dev.gtnhplanner.calcoracle.books.Reflect.field;
import static dev.gtnhplanner.calcoracle.books.Reflect.safeCall;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;

import cpw.mods.fml.common.Loader;
import cpw.mods.fml.common.ModContainer;
import net.minecraft.block.Block;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.item.crafting.ShapedRecipes;
import net.minecraft.item.crafting.ShapelessRecipes;
import net.minecraft.nbt.NBTTagCompound;
import net.minecraftforge.oredict.OreDictionary;

import java.util.Arrays;
import java.util.Collection;
import java.util.IdentityHashMap;
import java.util.Map;
import java.util.TreeMap;

/** How the books write items, ore dictionary lists and crafting grids, with the ore lists used so far. */
final class BookStacks {

    /** Classes of recipes whose ingredients couldn't be read. */
    final Map<String, Integer> unknownRecipes = new TreeMap<String, Integer>();
    int unresolved;
    private final Map<Object, String> oreNames = new IdentityHashMap<Object, String>();
    private final Map<String, JsonElement> ores = new TreeMap<String, JsonElement>();

    BookStacks() {
        for (String name : OreDictionary.getOreNames()) oreNames.put(OreDictionary.getOres(name), name);
    }

    JsonArray ingredients(Object list) {
        JsonArray a = new JsonArray();
        if (list == null) return a;
        for (Object x : list instanceof Object[] ? Arrays.asList((Object[]) list) : (Collection<?>) list) a.add(ingredient(x));
        return a;
    }

    /** An item, {ore} for an ore dictionary list (its items are in the "ores" table), {any: [...]} for another list, null for an empty slot. */
    JsonElement ingredient(Object x) {
        if (x == null) return JsonNull.INSTANCE;
        if (x instanceof ItemStack) return item((ItemStack) x);
        JsonObject o = new JsonObject();
        if (x instanceof String) return ore((String) x);
        if (x instanceof Item) return item(new ItemStack((Item) x));
        if (x instanceof Block) return item(new ItemStack((Block) x));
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
    JsonObject item(ItemStack stack) {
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

    /** {size: [w, h], in: [...]} for a shaped recipe, {in: [...]} for a shapeless one. */
    void grid(JsonObject o, Object r) {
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
            if (in == null) {
                // Avaritia's copies of the two vanilla classes above.
                in = field(r, "recipeItems");
                width = field(r, "recipeWidth");
                height = field(r, "recipeHeight");
            }
        }
        if (in instanceof Object[] && width instanceof Number && height instanceof Number) {
            JsonArray size = new JsonArray();
            size.add((Number) width);
            size.add((Number) height);
            o.add("size", size);
        }
        if (in instanceof Object[] || in instanceof Collection) {
            o.add("in", ingredients(in));
        } else {
            o.addProperty("class", r.getClass().getName());
            ThaumFiles.count(unknownRecipes, r.getClass().getName());
        }
    }

    /** The items of every ore dictionary name written so far. */
    JsonObject ores() {
        JsonObject o = new JsonObject();
        for (Map.Entry<String, JsonElement> e : ores.entrySet()) o.add(e.getKey(), e.getValue());
        return o;
    }

    static String modVersion(String modId) {
        for (ModContainer mod : Loader.instance().getModList()) {
            if (modId.equalsIgnoreCase(mod.getModId())) return mod.getVersion();
        }
        return null;
    }
}
