package dev.gtnhplanner.calcoracle.lang;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.reflect.TypeToken;
import dev.gtnhplanner.calcoracle.ClientThread;
import dev.gtnhplanner.calcoracle.GtnhCalcOracleMod;
import dev.gtnhplanner.calcoracle.nei.TooltipComponents;
import gregtech.api.recipe.RecipeMap;
import gregtech.api.util.GTRecipe;
import net.minecraft.client.Minecraft;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.item.crafting.CraftingManager;
import net.minecraft.item.crafting.FurnaceRecipes;
import net.minecraft.item.crafting.IRecipe;
import net.minecraft.nbt.CompressedStreamTools;
import net.minecraft.nbt.NBTTagCompound;
import net.minecraftforge.fluids.Fluid;
import net.minecraftforge.fluids.FluidRegistry;
import net.minecraftforge.fluids.FluidStack;
import net.minecraftforge.oredict.OreDictionary;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Reader;
import java.io.Writer;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The lang stage: the strings the game shows in the language it booted in, as flat keys in
 * {@code <langDir>/<locale>/dump.json}. Keys: i: item name and t: tooltip (lines after the name) by the data
 * stage's resource id ("#nbt" added for stacks with a tag), f: fluid, h:/ht: NEI handler name and tab, qn:/qd:
 * quest name and description, ln:/ld: questline, g: a word of BetterQuesting's, NEI's or GregTech's NEI screens by its
 * lang key (as the game has it, unformatted). The first boot writes the stacks it named to
 * {@code gtnh.oracle.langStacks}; later boots name exactly those. Names and tooltips are read three times: the
 * first warms the caches some tooltips fill late, keys that differ between the other two go to noise.json
 * with both texts.
 */
public final class LangDump {

    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().create();
    private static final Gson FLAT = new GsonBuilder().disableHtmlEscaping().create();
    private static final Pattern BQ_KEY = Pattern.compile("^betterquesting\\.quest(line)?\\.(.+)\\.(name|desc)$");

    private final File base;
    private final File stacksFile;

    public LangDump(File base, File stacksFile) {
        this.base = base;
        this.stacksFile = stacksFile;
    }

    public Map<String, Object> run() throws Exception {
        Map<String, Object> info = new LinkedHashMap<String, Object>();
        String locale = current();
        String expected = System.getProperty("gtnh.oracle.langExpect", "");
        if (!expected.isEmpty() && !expected.equals(locale)) {
            throw new IllegalStateException("the game started in " + locale + ", not " + expected);
        }
        File dir = new File(base, locale);
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IllegalStateException("Could not create " + dir);
        info.put("locale", locale);

        long t0 = System.currentTimeMillis();
        if (!waitForNei(10L * 60L * 1000L)) throw new IllegalStateException("NEI's item list did not finish loading");
        info.put("neiWaitMs", Long.valueOf(System.currentTimeMillis() - t0));

        t0 = System.currentTimeMillis();
        Map<String, ItemStack> stacks;
        if (stacksFile.isFile()) {
            int[] missing = new int[1];
            stacks = readStacks(stacksFile, missing);
            info.put("stacksMissing", Integer.valueOf(missing[0]));
        } else {
            stacks = collect();
            writeStacks(stacksFile, stacks);
            info.put("stacksWritten", stacksFile.getPath());
        }
        info.put("stacks", Integer.valueOf(stacks.size()));
        info.put("collectMs", Long.valueOf(System.currentTimeMillis() - t0));

        int[] failed = new int[1];
        t0 = System.currentTimeMillis();
        names(stacks, failed);
        info.put("warmMs", Long.valueOf(System.currentTimeMillis() - t0));
        t0 = System.currentTimeMillis();
        Map<String, String> first = names(stacks, failed);
        Map<String, String> out = names(stacks, failed);
        info.put("dumpMs", Long.valueOf(System.currentTimeMillis() - t0));
        info.put("failed", Integer.valueOf(failed[0] / 3));

        Map<String, String[]> noise = new TreeMap<String, String[]>();
        for (Map.Entry<String, String> e : out.entrySet()) {
            String was = first.get(e.getKey());
            if (!e.getValue().equals(was)) noise.put(e.getKey(), new String[] {was, e.getValue()});
        }
        for (String k : first.keySet()) if (!out.containsKey(k)) noise.put(k, new String[] {first.get(k), null});
        info.put("noise", Integer.valueOf(noise.size()));

        handlers(out);
        try {
            info.put("words", Integer.valueOf(words(out)));
        } catch (Throwable t) {
            info.put("wordsError", String.valueOf(t));
        }
        try {
            quests(out);
        } catch (Throwable t) {
            info.put("questsError", String.valueOf(t));
            GtnhCalcOracleMod.LOG.warn("GTNH lang stage could not read the quests: {}", String.valueOf(t));
        }
        info.put("keys", Integer.valueOf(out.size()));
        File dump = new File(dir, "dump.json");
        write(dump, FLAT, out);
        write(new File(dir, "noise.json"), FLAT, noise);
        info.put("bytes", Long.valueOf(dump.length()));
        write(new File(dir, "info.json"), GSON, info);
        GtnhCalcOracleMod.LOG.info("GTNH lang stage wrote {}: {}.", dir, info);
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

    private static Map<String, String> names(Map<String, ItemStack> stacks, int[] failed) {
        Map<String, String> out = new TreeMap<String, String>();
        for (Map.Entry<String, ItemStack> e : stacks.entrySet()) {
            String key = e.getKey();
            ItemStack stack = e.getValue();
            try {
                out.put("i:" + key, stack.copy().getDisplayName());
                List<String> lines = tooltip(stack);
                if (lines.size() > 1) out.put("t:" + key, join(lines.subList(1, lines.size())));
            } catch (Throwable t) {
                failed[0]++;
            }
        }
        for (Fluid fluid : FluidRegistry.getRegisteredFluids().values()) {
            try {
                out.put("f:" + fluid.getName(), new FluidStack(fluid, 1000).getLocalizedName());
            } catch (Throwable t) {
                failed[0]++;
            }
        }
        return out;
    }

    /**
     * As the NEI list shows it: ItemStack.getTooltip, Chromatic Tooltips' placeholders put back, without GuideNH's
     * "hold G" line (added only once its index has loaded, so it comes and goes between reads).
     */
    private static List<String> tooltip(final ItemStack stack) {
        List<?> lines = withoutGuideHint(new Supplier<List<?>>() {
            @Override
            public List<?> get() {
                return stack.copy().getTooltip(Minecraft.getMinecraft().thePlayer, false);
            }
        });
        List<String> raw = new ArrayList<String>();
        String hint = guideHint();
        if (lines != null) {
            for (Object line : lines) {
                String l = line == null ? "" : String.valueOf(line);
                if (!l.equals(hint)) raw.add(l);
            }
        }
        return TooltipComponents.expandPlain(raw);
    }

    private static final String GUIDE_HOTKEY = "com.hfstudio.guidenh.client.hotkey.OpenGuideHotkey";
    private static Method withoutHints;
    private static String hint;
    private static boolean guideLookedUp;

    private static void lookUpGuide() {
        if (guideLookedUp) return;
        guideLookedUp = true;
        try {
            Class<?> c = Class.forName(GUIDE_HOTKEY);
            try {
                withoutHints = c.getMethod("withoutTooltipHints", Supplier.class);
            } catch (Throwable ignored) {
            }
            hint = String.valueOf(c.getMethod("renderHint", Float.TYPE).invoke(null, Float.valueOf(0f)));
        } catch (Throwable ignored) {
        }
    }

    private static String guideHint() {
        lookUpGuide();
        return hint;
    }

    private static List<?> withoutGuideHint(Supplier<List<?>> tooltip) {
        lookUpGuide();
        if (withoutHints != null) {
            try {
                return (List<?>) withoutHints.invoke(null, tooltip);
            } catch (Throwable ignored) {
            }
        }
        return tooltip.get();
    }

    /** Keyed as the site names handlers: overlay id, else handler id, else class; ".index" when taken. */
    private static void handlers(Map<String, String> out) {
        Object list = staticField("codechicken.nei.recipe.GuiCraftingRecipe", "craftinghandlers");
        if (!(list instanceof Iterable)) return;
        int index = -1;
        TreeSet<String> used = new TreeSet<String>();
        for (Object handler : (Iterable<?>) list) {
            index++;
            String key = str(call(handler, "getOverlayIdentifier"));
            if (key == null) key = str(call(handler, "getHandlerId"));
            if (key == null) key = handler.getClass().getName();
            if (!used.add(key)) key = key + "." + index;
            used.add(key);
            String name = str(call(handler, "getRecipeName"));
            String tab = str(call(handler, "getRecipeTabName"));
            if (name != null) out.put("h:" + key, name.trim());
            if (tab != null && !tab.trim().equals(name == null ? null : name.trim())) out.put("ht:" + key, tab.trim());
        }
    }

    /** From the tables StatCollector and I18n read (I18n's wins); found by type, as the names are obfuscated. */
    private static int words(Map<String, String> out) throws Exception {
        Map<String, String> all = new TreeMap<String, String>();
        Object translate = staticOfType(net.minecraft.util.StringTranslate.class, net.minecraft.util.StringTranslate.class);
        Object locale = staticOfType(net.minecraft.client.resources.LanguageManager.class, net.minecraft.client.resources.Locale.class);
        for (Object table : new Object[] {mapIn(translate), mapIn(locale)}) {
            if (!(table instanceof Map)) continue;
            for (Map.Entry<?, ?> e : new ArrayList<Map.Entry<?, ?>>(((Map<?, ?>) table).entrySet())) {
                String k = String.valueOf(e.getKey());
                if (e.getValue() != null && LangWords.isWord(k)) all.put(k, String.valueOf(e.getValue()));
            }
        }
        if (all.isEmpty()) throw new IllegalStateException("no lang table found");
        for (Map.Entry<String, String> e : all.entrySet()) out.put("g:" + e.getKey(), e.getValue());
        return all.size();
    }

    private static Object staticOfType(Class<?> in, Class<?> type) throws Exception {
        for (Field f : in.getDeclaredFields()) {
            if (java.lang.reflect.Modifier.isStatic(f.getModifiers()) && f.getType() == type) {
                f.setAccessible(true);
                return f.get(null);
            }
        }
        return null;
    }

    private static Object mapIn(Object o) throws Exception {
        if (o == null) return null;
        for (Field f : o.getClass().getDeclaredFields()) {
            if (!java.lang.reflect.Modifier.isStatic(f.getModifiers()) && Map.class.isAssignableFrom(f.getType())) {
                f.setAccessible(true);
                return f.get(o);
            }
        }
        return null;
    }

    /** Through BetterQuesting's QuestTranslation, as the quest book shows them. */
    private static void quests(Map<String, String> out) throws Exception {
        Class<?> qt = Class.forName("betterquesting.api2.utils.QuestTranslation");
        for (String kind : new String[] {"Quest", "QuestLine"}) {
            Object db = Class.forName("betterquesting.questing." + kind + "Database").getField("INSTANCE").get(null);
            Method nameKey = method(qt, "build" + kind + "NameKey", 1);
            Method descKey = method(qt, "build" + kind + "DescriptionKey", 1);
            Method name = method(qt, "translate" + kind + "Name", 2);
            Method desc = method(qt, "translate" + kind + "Description", 2);
            for (Map.Entry<?, ?> e : new ArrayList<Map.Entry<?, ?>>(((Map<?, ?>) db).entrySet())) {
                UUID id = (UUID) e.getKey();
                Object q = e.getValue();
                put(out, (String) nameKey.invoke(null, id), String.valueOf(name.invoke(null, id, q)));
                put(out, (String) descKey.invoke(null, id), String.valueOf(desc.invoke(null, id, q)));
            }
        }
    }

    private static void put(Map<String, String> out, String bqKey, String text) {
        Matcher m = BQ_KEY.matcher(bqKey);
        if (!m.matches()) return;
        String prefix = (m.group(1) == null ? "q" : "l") + (m.group(3).equals("name") ? "n" : "d");
        out.put(prefix + ":" + m.group(2), text);
    }

    /** Every stack the data stage can name: NEI's item list, the ore dictionary and recipe ingredients and outputs. */
    private static Map<String, ItemStack> collect() {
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

    /** The data stage's resource id (lower case, "@meta" unless 0), with "#nbt" when the stack has a tag. */
    static String key(ItemStack s) {
        Object id = Item.itemRegistry.getNameForObject(s.getItem());
        if (id == null) return null;
        String key = resourceId(String.valueOf(id), s.getItemDamage());
        return s.stackTagCompound == null ? key : key + "#" + s.stackTagCompound;
    }

    static String resourceId(String registryId, int meta) {
        String id = registryId.trim().toLowerCase(Locale.ROOT);
        return meta == 0 ? id : id + "@" + meta;
    }

    /** key -> [registry name, meta, tag as base64 NBT or null], so later boots name the same stacks. */
    private static void writeStacks(File file, Map<String, ItemStack> stacks) throws Exception {
        File parent = file.getAbsoluteFile().getParentFile();
        if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IllegalStateException("Could not create " + parent);
        Map<String, Object[]> out = new TreeMap<String, Object[]>();
        for (Map.Entry<String, ItemStack> e : stacks.entrySet()) {
            ItemStack s = e.getValue();
            String tag = null;
            if (s.stackTagCompound != null) {
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                CompressedStreamTools.write(s.stackTagCompound, new DataOutputStream(bytes));
                tag = Base64.getEncoder().encodeToString(bytes.toByteArray());
            }
            out.put(e.getKey(), new Object[] {String.valueOf(Item.itemRegistry.getNameForObject(s.getItem())), Integer.valueOf(s.getItemDamage()), tag});
        }
        write(file, FLAT, out);
    }

    private static Map<String, ItemStack> readStacks(File file, int[] missing) throws Exception {
        Reader r = new InputStreamReader(new FileInputStream(file), "UTF-8");
        Map<String, List<Object>> in;
        try {
            in = FLAT.fromJson(r, new TypeToken<Map<String, List<Object>>>() {}.getType());
        } finally {
            r.close();
        }
        Map<String, ItemStack> out = new TreeMap<String, ItemStack>();
        for (Map.Entry<String, List<Object>> e : in.entrySet()) {
            List<Object> v = e.getValue();
            Object item = Item.itemRegistry.getObject(String.valueOf(v.get(0)));
            if (!(item instanceof Item)) {
                missing[0]++;
                continue;
            }
            ItemStack s = new ItemStack((Item) item, 1, ((Number) v.get(1)).intValue());
            if (v.size() > 2 && v.get(2) != null) {
                byte[] bytes = Base64.getDecoder().decode(String.valueOf(v.get(2)));
                NBTTagCompound tag = CompressedStreamTools.read(new DataInputStream(new ByteArrayInputStream(bytes)));
                s.setTagCompound(tag);
            }
            out.put(e.getKey(), s);
        }
        return out;
    }

    private static boolean waitForNei(long millis) throws InterruptedException {
        long deadline = System.currentTimeMillis() + millis;
        while (!Boolean.TRUE.equals(staticField("codechicken.nei.ItemList", "loadFinished"))) {
            if (System.currentTimeMillis() > deadline) return false;
            Thread.sleep(500);
        }
        return true;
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
