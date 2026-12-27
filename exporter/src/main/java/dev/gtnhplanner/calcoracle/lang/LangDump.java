package dev.gtnhplanner.calcoracle.lang;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import dev.gtnhplanner.calcoracle.ClientThread;
import dev.gtnhplanner.calcoracle.GtnhCalcOracleMod;
import gregtech.api.recipe.RecipeMap;
import gregtech.api.util.GTRecipe;
import net.minecraft.client.Minecraft;
import net.minecraft.client.resources.Language;
import net.minecraft.client.resources.LanguageManager;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.item.crafting.CraftingManager;
import net.minecraft.item.crafting.FurnaceRecipes;
import net.minecraft.item.crafting.IRecipe;
import net.minecraftforge.fluids.Fluid;
import net.minecraftforge.fluids.FluidRegistry;
import net.minecraftforge.fluids.FluidStack;
import net.minecraftforge.oredict.OreDictionary;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.Callable;

/**
 * Spike for the lang stage: dumps the strings the game shows, keyed, in the language it booted in and
 * again after switching language at runtime ({@code gtnh.oracle.langSwitch}, light reload; with
 * {@code gtnh.oracle.langRefresh} also after a full resource reload). Keys: i: item name, t: item tooltip
 * (lines after the name), f: fluid name, h: NEI handler name and tab name, then BetterQuesting's own lang keys.
 */
public final class LangDump {

    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().create();
    private static final Gson FLAT = new GsonBuilder().disableHtmlEscaping().create();

    private final File dir;

    public LangDump(File dir) {
        this.dir = dir;
    }

    public Map<String, Object> run() throws Exception {
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IllegalStateException("Could not create " + dir);
        Map<String, Object> info = new LinkedHashMap<String, Object>();
        info.put("readyAt", Long.valueOf(System.currentTimeMillis()));
        String boot = current();
        info.put("boot", boot);

        long t0 = System.currentTimeMillis();
        waitForNei(10L * 60L * 1000L);
        info.put("neiWaitMs", Long.valueOf(System.currentTimeMillis() - t0));
        t0 = System.currentTimeMillis();
        Map<String, ItemStack> stacks = stacks();
        info.put("stacks", Integer.valueOf(stacks.size()));
        info.put("collectMs", Long.valueOf(System.currentTimeMillis() - t0));

        List<Object> dumps = new ArrayList<Object>();
        dumps.add(dump(boot + "-boot", stacks));
        writeRaw();
        String now = boot;
        List<String> refresh = list(System.getProperty("gtnh.oracle.langRefresh", ""));
        for (String target : list(System.getProperty("gtnh.oracle.langSwitch", ""))) {
            if (target.equals(now)) continue;
            t0 = System.currentTimeMillis();
            switchTo(target, false);
            long switchMs = System.currentTimeMillis() - t0;
            Map<String, Object> d = dump(target + "-switch-from-" + boot, stacks);
            d.put("switchMs", Long.valueOf(switchMs));
            dumps.add(d);
            if (refresh.contains(target)) {
                t0 = System.currentTimeMillis();
                switchTo(target, true);
                switchMs = System.currentTimeMillis() - t0;
                d = dump(target + "-refresh-from-" + boot, stacks);
                d.put("switchMs", Long.valueOf(switchMs));
                dumps.add(d);
            }
            now = target;
        }
        // Back to the boot language, so stages after this one see what they would without it.
        if (!now.equals(boot)) switchTo(boot, false);
        info.put("dumps", dumps);
        info.put("finishedAt", Long.valueOf(System.currentTimeMillis()));
        write(new File(dir, "info-" + boot + ".json"), GSON, info);
        return info;
    }

    private static String current() throws Exception {
        return ClientThread.call(new Callable<String>() {
            @Override
            public String call() {
                return Minecraft.getMinecraft().getLanguageManager().getCurrentLanguage().getLanguageCode();
            }
        }, 5);
    }

    /** As GuiLanguage does it; without full, only the language reload (no textures). */
    private static void switchTo(final String code, final boolean full) throws Exception {
        ClientThread.call(new Callable<Object>() {
            @Override
            public Object call() {
                Minecraft mc = Minecraft.getMinecraft();
                LanguageManager lm = mc.getLanguageManager();
                Language found = null;
                for (Object o : lm.getLanguages()) {
                    Language l = (Language) o;
                    if (l.getLanguageCode().equals(code)) found = l;
                }
                if (found == null) throw new IllegalStateException("No language " + code);
                mc.gameSettings.language = code;
                lm.setCurrentLanguage(found);
                if (full) mc.refreshResources();
                else lm.onResourceManagerReload(mc.getResourceManager());
                return null;
            }
        }, 30);
        GtnhCalcOracleMod.LOG.info("GTNH lang stage switched to {} ({}).", code, full ? "full reload" : "language reload");
    }

    private Map<String, Object> dump(String name, Map<String, ItemStack> stacks) throws Exception {
        long t0 = System.currentTimeMillis();
        Map<String, String> out = new TreeMap<String, String>();
        int failed = 0;
        // Keys from collection time: some items add a tag to themselves when named.
        for (Map.Entry<String, ItemStack> e : stacks.entrySet()) {
            String key = e.getKey();
            ItemStack stack = e.getValue();
            try {
                out.put("i:" + key, stack.getDisplayName());
                List<String> lines = tooltip(stack);
                if (lines.size() > 1) out.put("t:" + key, join(lines.subList(1, lines.size())));
            } catch (Throwable t) {
                failed++;
            }
        }
        for (Fluid fluid : FluidRegistry.getRegisteredFluids().values()) {
            try {
                out.put("f:" + fluid.getName(), new FluidStack(fluid, 1000).getLocalizedName());
            } catch (Throwable t) {
                failed++;
            }
        }
        handlers(out);
        quests(out, null);
        File file = new File(dir, name + ".json");
        write(file, FLAT, out);
        Map<String, Object> d = new LinkedHashMap<String, Object>();
        d.put("name", name);
        d.put("keys", Integer.valueOf(out.size()));
        d.put("failed", Integer.valueOf(failed));
        d.put("dumpMs", Long.valueOf(System.currentTimeMillis() - t0));
        d.put("bytes", Long.valueOf(file.length()));
        GtnhCalcOracleMod.LOG.info("GTNH lang stage wrote {}: {}.", file, d);
        return d;
    }

    /** The quest texts as stored (DefaultQuests), for comparing with the en_US lang file. */
    private void writeRaw() throws Exception {
        Map<String, String> raw = new TreeMap<String, String>();
        quests(null, raw);
        write(new File(dir, "quests-raw.json"), FLAT, raw);
    }

    private static List<String> tooltip(ItemStack stack) {
        List<String> out = new ArrayList<String>();
        List<?> lines = stack.copy().getTooltip(Minecraft.getMinecraft().thePlayer, false);
        if (lines != null) for (Object line : lines) out.add(line == null ? "" : String.valueOf(line));
        return out;
    }

    private static void handlers(Map<String, String> out) {
        Object list = staticField("codechicken.nei.recipe.GuiCraftingRecipe", "craftinghandlers");
        if (!(list instanceof Iterable)) return;
        for (Object handler : (Iterable<?>) list) {
            String id = str(call(handler, "getOverlayIdentifier"));
            String key = handler.getClass().getName() + (id == null ? "" : "|" + id);
            String name = str(call(handler, "getRecipeName"));
            String tab = str(call(handler, "getRecipeTabName"));
            if (name != null) out.put("h:" + key, name);
            if (tab != null && !tab.equals(name)) out.put("h:" + key + "|tab", tab);
        }
    }

    /** Through BetterQuesting's QuestTranslation, as the quest book shows them; raw gets the stored texts. */
    private static void quests(Map<String, String> out, Map<String, String> raw) {
        try {
            Class<?> qt = Class.forName("betterquesting.api2.utils.QuestTranslation");
            Class<?> props = Class.forName("betterquesting.api.properties.NativeProps");
            Object nameProp = props.getField("NAME").get(null);
            Object descProp = props.getField("DESC").get(null);
            for (String kind : new String[] {"Quest", "QuestLine"}) {
                Object db = Class.forName("betterquesting.questing." + kind + "Database").getField("INSTANCE").get(null);
                Method nameKey = method(qt, "build" + kind + "NameKey", 1);
                Method descKey = method(qt, "build" + kind + "DescriptionKey", 1);
                Method name = method(qt, "translate" + kind + "Name", 2);
                Method desc = method(qt, "translate" + kind + "Description", 2);
                for (Map.Entry<?, ?> e : new ArrayList<Map.Entry<?, ?>>(((Map<?, ?>) db).entrySet())) {
                    UUID id = (UUID) e.getKey();
                    Object q = e.getValue();
                    String nk = (String) nameKey.invoke(null, id), dk = (String) descKey.invoke(null, id);
                    if (out != null) {
                        out.put(nk, String.valueOf(name.invoke(null, id, q)));
                        out.put(dk, String.valueOf(desc.invoke(null, id, q)));
                    }
                    if (raw != null) {
                        Method get = method(q.getClass(), "getProperty", 1);
                        raw.put(nk, String.valueOf(get.invoke(q, nameProp)));
                        raw.put(dk, String.valueOf(get.invoke(q, descProp)));
                    }
                }
            }
        } catch (Throwable t) {
            GtnhCalcOracleMod.LOG.warn("GTNH lang stage could not read the quests: {}", String.valueOf(t));
        }
    }

    /** Every stack the data stage can name: NEI's item list, the ore dictionary and recipe ingredients and outputs. */
    private static Map<String, ItemStack> stacks() {
        Map<String, ItemStack> all = new TreeMap<String, ItemStack>();
        Object items = staticField("codechicken.nei.ItemList", "items");
        if (items instanceof Collection) {
            for (Object o : new ArrayList<Object>((Collection<?>) items)) add(all, o);
        }
        for (String ore : OreDictionary.getOreNames()) {
            for (ItemStack s : OreDictionary.getOres(ore)) add(all, s);
        }
        for (RecipeMap<?> map : RecipeMap.ALL_RECIPE_MAPS.values()) {
            for (GTRecipe r : map.getAllRecipes()) {
                if (r.mInputs != null) for (ItemStack s : r.mInputs) add(all, s);
                if (r.mOutputs != null) for (ItemStack s : r.mOutputs) add(all, s);
            }
        }
        for (Object r : CraftingManager.getInstance().getRecipeList()) {
            if (r instanceof IRecipe) add(all, ((IRecipe) r).getRecipeOutput());
        }
        for (Object e : FurnaceRecipes.smelting().getSmeltingList().entrySet()) {
            add(all, ((Map.Entry<?, ?>) e).getKey());
            add(all, ((Map.Entry<?, ?>) e).getValue());
        }
        return all;
    }

    private static void add(Map<String, ItemStack> all, Object o) {
        if (!(o instanceof ItemStack)) return;
        ItemStack s = (ItemStack) o;
        if (s.getItem() == null || s.getItemDamage() == OreDictionary.WILDCARD_VALUE) return;
        String key = key(s);
        if (key == null || all.containsKey(key)) return;
        ItemStack copy = s.copy();
        copy.stackSize = 1;
        all.put(key, copy);
    }

    /** registryId@meta, with #nbt when the stack has a tag (as the site's items carry them). */
    private static String key(ItemStack s) {
        Object id = Item.itemRegistry.getNameForObject(s.getItem());
        if (id == null) return null;
        String key = id + "@" + s.getItemDamage();
        return s.stackTagCompound == null ? key : key + "#" + s.stackTagCompound;
    }

    private static void waitForNei(long millis) throws InterruptedException {
        long deadline = System.currentTimeMillis() + millis;
        while (!Boolean.TRUE.equals(staticField("codechicken.nei.ItemList", "loadFinished"))) {
            if (System.currentTimeMillis() > deadline) {
                GtnhCalcOracleMod.LOG.warn("GTNH lang stage: NEI's item list did not finish loading");
                return;
            }
            Thread.sleep(500);
        }
    }

    private static void write(File file, Gson gson, Object value) throws Exception {
        Writer w = new OutputStreamWriter(new FileOutputStream(file), "UTF-8");
        try {
            gson.toJson(value, w);
            w.write('\n');
        } finally {
            w.close();
        }
    }

    private static List<String> list(String spec) {
        List<String> out = new ArrayList<String>();
        for (String s : spec.split("[,\\s]+")) if (!s.isEmpty()) out.add(s);
        return out;
    }

    private static String join(List<String> lines) {
        StringBuilder b = new StringBuilder();
        for (String l : lines) {
            if (b.length() > 0) b.append('\n');
            b.append(l);
        }
        return b.toString();
    }

    private static String str(Object o) {
        return o == null ? null : String.valueOf(o);
    }

    private static Method method(Class<?> c, String name, int params) throws NoSuchMethodException {
        for (Method m : c.getMethods()) {
            if (m.getName().equals(name) && m.getParameterTypes().length == params
                && (params == 0 || m.getParameterTypes()[0] != Map.Entry.class)) return m;
        }
        throw new NoSuchMethodException(c.getName() + "." + name);
    }

    private static Object staticField(String className, String name) {
        try {
            Field f = Class.forName(className).getDeclaredField(name);
            f.setAccessible(true);
            return f.get(null);
        } catch (Throwable t) {
            return null;
        }
    }

    private static Object call(Object target, String name) {
        try {
            Method m = target.getClass().getMethod(name);
            m.setAccessible(true);
            return m.invoke(target);
        } catch (Throwable t) {
            return null;
        }
    }
}
