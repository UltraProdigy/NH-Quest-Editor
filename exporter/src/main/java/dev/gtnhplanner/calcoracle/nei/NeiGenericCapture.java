package dev.gtnhplanner.calcoracle.nei;

import static dev.gtnhplanner.calcoracle.nei.NeiHandlerExporter.call;
import static dev.gtnhplanner.calcoracle.nei.NeiHandlerExporter.callStatic;
import static dev.gtnhplanner.calcoracle.nei.NeiHandlerExporter.field;
import static dev.gtnhplanner.calcoracle.nei.NeiHandlerExporter.iterable;
import static dev.gtnhplanner.calcoracle.nei.NeiHandlerExporter.staticField;

import java.io.File;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.nio.ByteBuffer;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;


import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.FontRenderer;
import net.minecraft.client.gui.inventory.GuiInventory;
import net.minecraft.client.renderer.OpenGlHelper;
import net.minecraft.client.renderer.RenderHelper;
import net.minecraft.client.renderer.Tessellator;
import net.minecraft.client.shader.Framebuffer;
import net.minecraft.entity.EntityLivingBase;
import net.minecraft.entity.boss.BossStatus;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraftforge.fluids.FluidStack;

import org.lwjgl.BufferUtils;
import org.lwjgl.opengl.GL11;

import dev.gtnhplanner.calcoracle.GtnhCalcOracleMod;
import dev.gtnhplanner.calcoracle.icons.IconPixels;
import dev.gtnhplanner.calcoracle.icons.PngWriter;

/**
 * Captures what NEI shows for recipe handlers the site has no port of, the same way for every
 * handler: NEI loads the handler's recipes, and for each recipe the exporter records the stacks NEI
 * positions (ingredients, result, other stacks, with their permutations), the text the handler draws
 * (through a recording font renderer), and pictures of everything else it draws: drawBackground in
 * one layer, drawForeground's textures in another. Pictures are rendered off-screen at GUI scale 1
 * and stored once per distinct image, so a handler whose background never changes costs one file.
 *
 * Recipes come from TemplateRecipeHandler.getAllRecipeHandler (what NEI loads for a tab's "all
 * recipes"); handlers that load nothing that way are asked for each item of NEI's item list instead,
 * within a time budget, which also tells exactly which items each recipe is shown for.
 *
 * Fluid tanks (getFluidTanks() on a recipe, as Forestry, Tinkers' Construct and NEI Integration
 * have them) are recorded as stacks of their fluids, with the tooltip the tank gives.
 *
 * A foreground that moves with the handler's tick counter (progress bars drawn with
 * drawProgressBar) is recorded once per handler: the first recipe is drawn over a few hundred ticks,
 * the part of the picture that changes is cut out of every recipe's foreground, and pictures of that
 * part at each tick where it changes (within one period) are kept for the site to cycle through.
 *
 * MobsInfo's tabs (Mob Info, Villager Trades) draw the mob in a box that follows the mouse. The
 * mob is rendered separately at a higher resolution, at a few turns of its body and head, into one
 * sheet per mob ("mob" on the recipe, "mobs" and mobPreview()), and left out of the background.
 *
 * BeeBetterAtBees' Bee Breeding Tree is no TemplateRecipeHandler either, but answers the same
 * calls. Its lines and chance labels are read from the tree's nodes instead of pictured (the
 * pictures are at GUI scale 1, too coarse for its small labels), and which recipes NEI lists for an
 * item's usages is asked of the handler for every stack the trees show, since a tree shows more
 * bees than the mutation it is for (usages, "u" on the recipe).
 *
 * NEI Custom Diagram's groups are not TemplateRecipeHandlers and draw their items themselves; the
 * ones named in DIAGRAM_GROUPS (World-Gen Loot: the dungeon and structure chest loot tables) are
 * captured from their diagrams instead: slots with their components and tooltips, the layout as
 * the background and the labels as the foreground (captureDiagrams).
 *
 * Everything that draws runs on the client thread (ClientThread). Reflection only, but for the
 * vanilla classes the mob render uses.
 */
public final class NeiGenericCapture {

    /** Space around the recipe area in the pictures, for handlers that draw outside it. */
    public static final int MARGIN = 16;
    private static final int MAX_RECIPES = 20000;
    /** Ticks the first recipe's foreground is drawn over to find an animation, and its key frames kept. */
    private static final int PROBE_TICKS = 480;
    private static final int MAX_KEYS = 64;

    private static final Set<String> SKIPPED = new HashSet<String>(Arrays.asList(
        "codechicken.nei.recipe.ProfilerRecipeHandler",
        "bq_standard.integration.nei.QuestRecipeHandler",
        "blockrenderer6343.integration.structurelib.StructureCompatNEIHandler",
        "blockrenderer6343.integration.gregtech.GTNEIMultiblockHandler"));

    /** BeeBetterAtBees' tree tab: not a TemplateRecipeHandler, captured all the same. */
    private static final String BEE_TREE = "hellfirepvp.beebetteratbees.client.gui.BBABGuiRecipeTreeHandler";
    /** Handlers whose usages are asked of NEI stack by stack rather than read off the ingredients. */
    private static final Set<String> USAGES_BY_LOOKUP = new HashSet<String>(Arrays.asList(BEE_TREE));

    /** NEI Custom Diagram groups captured from their diagrams; gtnh.oracle.neiDiagramGroups adds more (comma separated ids). */
    private static final Set<String> DIAGRAM_GROUPS = new HashSet<String>(Arrays.asList(
        "neicustomdiagram.diagramgroup.forge.worldgenloot"));
    static {
        for (String id : System.getProperty("gtnh.oracle.neiDiagramGroups", "").split(",")) {
            if (id.trim().length() > 0) DIAGRAM_GROUPS.add(id.trim());
        }
    }
    private static final String DIAGRAM_GROUP = "com.github.dcysteine.neicustomdiagram.api.diagram.DiagramGroup";
    private static final String COMPONENT_GROUP = "com.github.dcysteine.neicustomdiagram.api.diagram.interactable.InteractiveComponentGroup";

    /** MobsInfo's preview box and anchor (MobUtils.PREVIEW_*), read from the mod when it has them. */
    private static final String MOB_UTILS = "com.kuba6000.mobsinfo.api.utils.MobUtils";
    private final int boxX = staticInt(MOB_UTILS, "PREVIEW_BOX_X", 8);
    private final int boxY = staticInt(MOB_UTILS, "PREVIEW_BOX_Y", 8);
    private final int boxW = staticInt(MOB_UTILS, "PREVIEW_BOX_WIDTH", 46);
    private final int boxH = staticInt(MOB_UTILS, "PREVIEW_BOX_HEIGHT", 52);
    private final int anchorX = staticInt(MOB_UTILS, "PREVIEW_ANCHOR_X", 31);
    private final int anchorY = staticInt(MOB_UTILS, "PREVIEW_ANCHOR_Y", 50);
    /** Pixels per GUI unit of the mob sheets. */
    private final int mobScale = Integer.getInteger("gtnh.oracle.mobPreviewScale", 3).intValue();
    /**
     * The turns the sheets hold: atan(lookX / 40) across, atan(lookY / 40) down, where look is what
     * GuiInventory.func_147046_a takes (the mob's anchor minus the mouse).
     */
    private static final float[] MOB_YAWS = { -1.2F, -0.8F, -0.4F, 0.0F, 0.4F, 0.8F, 1.2F };
    private static final float[] MOB_PITCHES = { -0.8F, 0.0F, 0.8F };
    /** Size of the canvas the mob is measured on, at MobsInfo's measuring scale. */
    private static final int MOB_MEASURE = 256;

    private final NeiHandlerExporter.Resources resources;
    private final File imageDir;
    public final List<String> warnings = new ArrayList<String>();

    /** Every stack the captured recipes show, once: the exporter's item maps. */
    public final List<Object> items = new ArrayList<Object>();
    private final Map<String, Integer> itemIds = new HashMap<String, Integer>();
    /** Picture files (in imageDir), once per distinct picture. */
    public final List<Object> images = new ArrayList<Object>();
    private final Map<String, Integer> imageIds = new HashMap<String, Integer>();
    /** Mob sheets (in imageDir), once per distinct sheet. */
    public final List<Object> mobs = new ArrayList<Object>();
    private final Map<String, Integer> mobIds = new HashMap<String, Integer>();
    private Canvas mobMeasure;
    private Canvas mobFrame;
    /** handleItemTooltip of each handler class, where it overrides TemplateRecipeHandler's. */
    private final Map<Class<?>, Method> tooltipMethods = new HashMap<Class<?>, Method>();
    /** Stands in for the font renderers while a handler draws (made once: it reads the glyph sizes). */
    private RecordingFontRenderer recorder;
    /** The handler being captured: its recipe width, and its foreground animation once probed. */
    private int handlerWidth = 166;
    private int handlerHeight = 65;
    private boolean animProbed;
    private Map<String, Object> anim;
    /** The part of the foreground that moves, in canvas pixels (rows bottom-up): x0, y0, x1, y1 inclusive. */
    private int[] animBox;

    public NeiGenericCapture(NeiHandlerExporter.Resources resources) {
        this.resources = resources;
        String dir = System.getProperty("gtnh.oracle.neiLayoutDir", "");
        this.imageDir = dir.length() == 0 ? null : new File(dir, "handlers");
        if (imageDir != null && !imageDir.isDirectory() && !imageDir.mkdirs()) {
            warn("cannot create " + imageDir);
        }
    }

    /** The handlers of NEI's recipe tabs this capture is for: [index in craftinghandlers, handler]. */
    public static List<Object[]> handlersToCapture() {
        List<Object[]> out = new ArrayList<Object[]>();
        Class<?> template = classOrNull("codechicken.nei.recipe.TemplateRecipeHandler");
        int index = 0;
        for (Object handler : iterable(staticField("codechicken.nei.recipe.GuiCraftingRecipe", "craftinghandlers"))) {
            String name = handler.getClass().getName();
            boolean generic = (template != null && template.isInstance(handler) || BEE_TREE.equals(name))
                && !SKIPPED.contains(name) && !isPorted(handler);
            if (generic || isCapturedDiagramGroup(handler)) {
                out.add(new Object[] { Integer.valueOf(index), handler });
            }
            index++;
        }
        return out;
    }

    private static boolean isCapturedDiagramGroup(Object handler) {
        return isA(handler, DIAGRAM_GROUP) && DIAGRAM_GROUPS.contains(String.valueOf(call(handler, "getHandlerId")));
    }

    private static boolean isA(Object o, String className) {
        for (Class<?> c = o == null ? null : o.getClass(); c != null; c = c.getSuperclass()) {
            if (className.equals(c.getName())) return true;
        }
        return false;
    }

    /** Handlers the site draws itself: crafting, smelting and GregTech's. */
    private static boolean isPorted(Object handler) {
        String name = handler.getClass().getName();
        if ("codechicken.nei.recipe.ShapedRecipeHandler".equals(name)
            || "codechicken.nei.recipe.ShapelessRecipeHandler".equals(name)
            || "codechicken.nei.recipe.FurnaceRecipeHandler".equals(name)) {
            return true;
        }
        for (Class<?> c = handler.getClass(); c != null; c = c.getSuperclass()) {
            if ("gregtech.nei.GTNEIDefaultHandler".equals(c.getName())) return true;
        }
        return false;
    }

    /**
     * Captures one handler. Runs on the client thread. `itemList` is NEI's item list, used for
     * handlers that load nothing for "all recipes".
     */
    public Map<String, Object> capture(int index, Object handler, List<ItemStack> itemList, long budgetMillis) {
        long deadline = System.currentTimeMillis() + budgetMillis;
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("index", Integer.valueOf(index));
        String className = handler.getClass().getName();

        Object info = callStatic("codechicken.nei.recipe.GuiRecipeTab", "getHandlerInfo", handler);
        int width = number(call(info, "getWidth"), 166);
        int height = number(call(info, "getHeight"), 65);
        out.put("size", Arrays.asList(Integer.valueOf(width), Integer.valueOf(height)));
        out.put("margin", Integer.valueOf(MARGIN));
        handlerWidth = width;
        handlerHeight = height;
        if (isA(handler, DIAGRAM_GROUP)) {
            return captureDiagrams(handler, out, width, height, deadline);
        }
        animProbed = false;
        anim = null;
        animBox = null;

        Canvas canvas;
        try {
            canvas = new Canvas(width + 2 * MARGIN, height + 2 * MARGIN);
        } catch (Throwable t) {
            warn(className + ": no framebuffer: " + t);
            out.put("status", "failed");
            return out;
        }
        List<Object> recipes = new ArrayList<Object>();
        Map<String, Integer> bySignature = new HashMap<String, Integer>();
        int[] failures = new int[1];
        try {
            Object loaded = loadAll(handler);
            int n = number(call(loaded, "numRecipes"), 0);
            if (n > 0) {
                out.put("mode", "all");
                Map<String, Object> captured = new HashMap<String, Object>();
                for (int r = 0; r < n && r < MAX_RECIPES; r++) {
                    if (System.currentTimeMillis() > deadline) {
                        out.put("truncated", Boolean.TRUE);
                        break;
                    }
                    Map<String, Object> recipe = recipe(loaded, r, canvas, failures);
                    if (recipe != null) {
                        recipes.add(recipe);
                        captured.put(signature(loaded, r), recipe);
                    }
                }
                if (USAGES_BY_LOOKUP.contains(className)) {
                    usages(handler, loaded, n, captured, deadline, out);
                }
            } else {
                // Handlers that only answer item lookups: ask for every item of NEI's list, and keep
                // which items each distinct recipe was shown for.
                out.put("mode", "items");
                Method lookup = method(handler, "getRecipeHandler", String.class, Object[].class);
                for (ItemStack stack : itemList) {
                    if (lookup == null || recipes.size() >= MAX_RECIPES) {
                        break;
                    }
                    if (System.currentTimeMillis() > deadline) {
                        out.put("truncated", Boolean.TRUE);
                        break;
                    }
                    Object h;
                    try {
                        h = lookup.invoke(handler, "item", new Object[] { stack });
                    } catch (Throwable t) {
                        failures[0]++;
                        continue;
                    }
                    int count = number(call(h, "numRecipes"), 0);
                    for (int r = 0; r < count; r++) {
                        String signature = signature(h, r);
                        Integer at = bySignature.get(signature);
                        if (at == null) {
                            Map<String, Object> recipe = recipe(h, r, canvas, failures);
                            if (recipe == null) {
                                continue;
                            }
                            at = Integer.valueOf(recipes.size());
                            bySignature.put(signature, at);
                            recipes.add(recipe);
                        }
                        @SuppressWarnings("unchecked")
                        Map<String, Object> recipe = (Map<String, Object>) recipes.get(at.intValue());
                        listOf(recipe, "for").add(Integer.valueOf(itemId(stack)));
                    }
                }
            }
        } catch (Throwable t) {
            warn(className + ": " + t);
        } finally {
            canvas.delete();
            deleteMobCanvases();
        }
        if (failures[0] > 0) {
            warn(className + ": " + failures[0] + " recipes failed to capture");
        }
        out.put("status", recipes.isEmpty() ? (failures[0] > 0 ? "failed" : "empty") : "captured");
        if (anim != null) {
            out.put("anim", anim);
        }
        out.put("recipes", recipes);
        return out;
    }

    /**
     * TemplateRecipeHandler.getAllRecipeHandler, or a new instance asked for its own overlay id. A
     * handler that is no TemplateRecipeHandler is asked for "all", as NEI's "all recipes" does.
     */
    private Object loadAll(Object handler) {
        Object all = call(handler, "getAllRecipeHandler");
        if (number(call(all, "numRecipes"), 0) > 0) {
            return all;
        }
        Class<?> template = classOrNull("codechicken.nei.recipe.TemplateRecipeHandler");
        Method get = method(handler, "getRecipeHandler", String.class, Object[].class);
        if (template != null && !template.isInstance(handler) && get != null) {
            try {
                return get.invoke(handler, "all", new Object[0]);
            } catch (Throwable ignored) {
            }
        }
        Object fresh = call(handler, "newInstance");
        Object id = call(handler, "getOverlayIdentifier");
        Method load = method(fresh, "loadCraftingRecipes", String.class, Object[].class);
        if (fresh != null && id != null && load != null) {
            try {
                load.invoke(fresh, String.valueOf(id), new Object[0]);
                return fresh;
            } catch (Throwable ignored) {
            }
        }
        return all;
    }

    // ------------------------------------------------------------------------------------- one recipe

    private Map<String, Object> recipe(Object h, int r, Canvas canvas, int[] failures) {
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        List<Object> stacks = new ArrayList<Object>();
        List<Object> custom = new ArrayList<Object>();
        try {
            addStacks(stacks, custom, call(h, "getIngredientStacks", Integer.valueOf(r)), 0, h, r);
            addStacks(stacks, custom, call(h, "getResultStack", Integer.valueOf(r)), 1, h, r);
            addStacks(stacks, custom, call(h, "getOtherStacks", Integer.valueOf(r)), 2, h, r);
        } catch (Throwable t) {
            failures[0]++;
            return null;
        }
        try {
            addTanks(stacks, h, r);
        } catch (Throwable t) {
            warnOnce("tanks: " + t);
        }
        out.put("s", stacks);
        int rh = number(call(h, "getRecipeHeight", Integer.valueOf(r)), -1);
        if (rh > 0 && rh != handlerHeight) {
            out.put("h", Integer.valueOf(rh));
        }

        // MobsInfo's mob: rendered into its own sheet, and kept out of the background picture.
        Object cached = cachedRecipe(h, r);
        Field mobField = mobField(h, cached);
        Object mob = null;
        if (mobField != null) {
            try {
                mob = mobField.get(cached);
                mobField.set(cached, mob); // fails where the field cannot be changed: leave the mob in the picture
                if (!(mob instanceof EntityLivingBase) || Boolean.FALSE.equals(call(cached, "isUnlocked"))) {
                    mobField = null;
                } else {
                    int sheet = mobPreview((EntityLivingBase) mob);
                    if (sheet >= 0) out.put("mob", Integer.valueOf(sheet));
                    else mobField = null;
                }
            } catch (Throwable t) {
                warnOnce("mob preview: " + t);
                mobField = null;
            }
        }
        final Field hiddenMob = mobField;
        final Object shownMob = mob;

        Minecraft mc = Minecraft.getMinecraft();
        FontRenderer realFont = mc.fontRenderer;
        Object guiDrawFont = staticField("codechicken.lib.gui.GuiDraw", "fontRenderer");
        if (recorder == null) {
            try {
                recorder = new RecordingFontRenderer(mc, realFont);
            } catch (Throwable t) {
                failures[0]++;
                return null;
            }
        }
        recorder.lines.clear();
        List<Object> text = new ArrayList<Object>();
        final boolean treeNodes = treeNodes(cached, out, text, realFont);
        try {
            mc.fontRenderer = recorder;
            setStatic("codechicken.lib.gui.GuiDraw", "fontRenderer", recorder);
            Field ticks = treeNodes ? null : cycleTicks(h);
            if (!animProbed) {
                animProbed = true;
                if (ticks != null) {
                    try {
                        probe(h, r, canvas, ticks);
                    } catch (Throwable t) {
                        warnOnce("animation: " + t);
                        anim = null;
                        animBox = null;
                    }
                }
                recorder.lines.clear();
            }
            setTicks(h, ticks, 0);
            int bg = canvas.draw(() -> {
                if (hiddenMob != null) {
                    // The handler's own preview catches the missing mob and draws nothing.
                    try {
                        hiddenMob.set(cached, null);
                        call(h, "drawBackground", Integer.valueOf(r));
                    } catch (Throwable ignored) {
                    } finally {
                        try {
                            hiddenMob.set(cached, shownMob);
                        } catch (Throwable ignored) {
                        }
                    }
                } else {
                    call(h, "drawBackground", Integer.valueOf(r));
                }
                if (!custom.isEmpty()) {
                    RenderHelper.enableGUIStandardItemLighting();
                    for (Object p : custom) {
                        call(p, "draw", Integer.valueOf(-1000), Integer.valueOf(-1000));
                    }
                    RenderHelper.disableStandardItemLighting();
                }
            });
            addText(text, recorder, 0);
            int fg = -1;
            if (!treeNodes) {
                byte[] front = canvas.render(() -> call(h, "drawForeground", Integer.valueOf(r)));
                if (animBox != null) {
                    cut(front, canvas.width, animBox, false);
                }
                fg = canvas.store(front);
                addText(text, recorder, 1);
            }
            if (bg >= 0) out.put("bg", Integer.valueOf(bg));
            if (fg >= 0) out.put("fg", Integer.valueOf(fg));
        } catch (Throwable t) {
            failures[0]++;
        } finally {
            mc.fontRenderer = realFont;
            setStatic("codechicken.lib.gui.GuiDraw", "fontRenderer", guiDrawFont);
        }
        if (!text.isEmpty()) {
            out.put("t", text);
        }
        return out;
    }

    /**
     * The Bee Breeding Tree's foreground (CachedBeeMutationTree.getMutationNodesToRender): its lines
     * ("ln": x1, y1, x2, y2, ARGB, width in screen pixels) and chance labels (text drawn at 0.65
     * scale, with the conditions as the label's tooltip in "tp": x, y, w, h, lines). False for
     * recipes without such nodes, which are pictured as usual.
     */
    private static boolean treeNodes(Object cached, Map<String, Object> out, List<Object> text, FontRenderer font) {
        Object nodes = call(cached, "getMutationNodesToRender");
        if (!(nodes instanceof List)) return false;
        List<Object> lines = new ArrayList<Object>();
        List<Object> tips = new ArrayList<Object>();
        for (Object node : (List<?>) nodes) {
            String kind = node.getClass().getSimpleName();
            if ("LineNode".equals(kind)) {
                Object c = field(node, "color");
                int rgb = c instanceof java.awt.Color ? ((java.awt.Color) c).getRGB() & 0xFFFFFF : 0;
                lines.add(Arrays.asList(
                    round(field(node, "lx")), round(field(node, "ly")), round(field(node, "hx")), round(field(node, "hy")),
                    Integer.valueOf(0x7F000000 | rgb), Integer.valueOf(3)));
            } else if ("ChanceInfoNode".equals(kind)) {
                int x = number(field(node, "x"), 0), y = number(field(node, "y"), 0);
                String label = String.valueOf(field(node, "displayString"));
                Object c = field(node, "drawColor");
                int color = c instanceof java.awt.Color ? ((java.awt.Color) c).getRGB() : 0;
                // renderNode: translate to (x + 8, y + 1), scale 0.65, GuiDraw.drawStringC.
                float k = 0.65F;
                text.add(Arrays.asList(
                    label, round(Float.valueOf(x + 8 - k * (font.getStringWidth(label) / 2))), Integer.valueOf(y + 1),
                    Integer.valueOf(color), Integer.valueOf(0), Integer.valueOf(1), Float.valueOf(k)));
                List<Object> info = new ArrayList<Object>();
                for (Object l : iterable(field(node, "infoLines"))) info.add(String.valueOf(l));
                if (!info.isEmpty()) {
                    tips.add(Arrays.asList(Integer.valueOf(x), Integer.valueOf(y + 1), Integer.valueOf(16), Integer.valueOf(5), info));
                }
            }
        }
        if (!lines.isEmpty()) out.put("ln", lines);
        if (!tips.isEmpty()) out.put("tp", tips);
        return true;
    }

    private static Object round(Object v) {
        if (!(v instanceof Number)) return Integer.valueOf(0);
        double d = Math.round(((Number) v).doubleValue() * 100) / 100.0;
        return d == Math.rint(d) ? (Object) Integer.valueOf((int) d) : (Object) Double.valueOf(d);
    }

    /**
     * NEI's usages of the captured recipes ("u": the items each is listed for): every distinct stack
     * the recipes show is looked up with getUsageHandler, as NEI does when asked for its uses.
     */
    private void usages(Object handler, Object loaded, int n, Map<String, Object> captured, long deadline, Map<String, Object> out) {
        Method lookup = method(handler, "getUsageHandler", String.class, Object[].class);
        if (lookup == null) return;
        for (Object recipe : captured.values()) {
            @SuppressWarnings("unchecked")
            Map<String, Object> m = (Map<String, Object>) recipe;
            listOf(m, "u");
        }
        Set<String> asked = new HashSet<String>();
        for (int r = 0; r < n && r < MAX_RECIPES; r++) {
            for (Object p : iterable(call(loaded, "getIngredientStacks", Integer.valueOf(r)))) {
                for (Object o : iterable(field(p, "items"))) {
                    if (!(o instanceof ItemStack) || !asked.add(stackKey((ItemStack) o))) continue;
                    if (System.currentTimeMillis() > deadline) {
                        // Part of the usages would be wrong: the site falls back to the ingredients.
                        warn(String.valueOf(out.get("index")) + ": no time left for the usages");
                        for (Object recipe : captured.values()) ((Map<?, ?>) recipe).remove("u");
                        return;
                    }
                    ItemStack stack = (ItemStack) o;
                    Object h;
                    try {
                        h = lookup.invoke(handler, "item", new Object[] { stack });
                    } catch (Throwable t) {
                        continue;
                    }
                    int id = itemId(stack);
                    int count = number(call(h, "numRecipes"), 0);
                    for (int u = 0; u < count && id >= 0; u++) {
                        @SuppressWarnings("unchecked")
                        Map<String, Object> recipe = (Map<String, Object>) captured.get(signature(h, u));
                        if (recipe == null) continue;
                        List<Object> list = listOf(recipe, "u");
                        if (!list.contains(Integer.valueOf(id))) list.add(Integer.valueOf(id));
                    }
                }
            }
        }
    }

    /** Text lines: [text, x, y, colour, shadow, layer (0 background, 1 foreground), scale when not 1]. */
    private static void addText(List<Object> out, RecordingFontRenderer recorder, int layer) {
        for (RecordingFontRenderer.Line line : recorder.lines) {
            List<Object> l = new ArrayList<Object>();
            boolean scaled = line.k != 1;
            l.add(line.text);
            l.add(scaled ? round(Float.valueOf(line.fx)) : Integer.valueOf(line.x));
            l.add(scaled ? round(Float.valueOf(line.fy)) : Integer.valueOf(line.y));
            l.add(Integer.valueOf(line.color));
            l.add(Integer.valueOf(line.shadow ? 1 : 0));
            l.add(Integer.valueOf(layer));
            if (scaled) l.add(round(Float.valueOf(line.k)));
            out.add(l);
        }
        recorder.lines.clear();
    }

    /**
     * Positioned stacks: x, y, w, h, role (0 ingredient, 1 result, 2 other), item ids (the
     * permutations NEI cycles through), chance out of 10000 when not always, and d = 1 for
     * PositionedStack subclasses that draw themselves (tanks and the like), which are pictured in
     * the background layer instead of drawn as items.
     */
    private void addStacks(List<Object> out, List<Object> custom, Object value, int role, Object h, int r) {
        for (Object p : iterable(value)) {
            if (p == null) {
                continue;
            }
            Map<String, Object> s = new LinkedHashMap<String, Object>();
            s.put("x", Integer.valueOf(number(field(p, "relx"), 0)));
            s.put("y", Integer.valueOf(number(field(p, "rely"), 0)));
            int w = number(field(p, "width"), 16), hgt = number(field(p, "height"), 16);
            if (w != 16 || hgt != 16) {
                s.put("w", Integer.valueOf(w));
                s.put("h", Integer.valueOf(hgt));
            }
            s.put("r", Integer.valueOf(role));
            List<Object> ids = new ArrayList<Object>();
            Object perms = field(p, "items");
            for (Object o : iterable(perms)) {
                if (o instanceof ItemStack) {
                    int id = itemId((ItemStack) o);
                    if (id >= 0) ids.add(Integer.valueOf(id));
                }
            }
            if (ids.isEmpty() && field(p, "item") instanceof ItemStack) {
                int id = itemId((ItemStack) field(p, "item"));
                if (id >= 0) ids.add(Integer.valueOf(id));
            }
            s.put("i", ids);
            Object current = field(p, "item");
            if (current instanceof ItemStack && ids.size() > 1) {
                int id = itemId((ItemStack) current);
                int at = ids.indexOf(Integer.valueOf(id));
                if (at > 0) s.put("a", Integer.valueOf(at));
            }
            int chance = number(call(p, "getChance"), 10000);
            if (chance > 0 && chance < 10000) {
                s.put("c", Integer.valueOf(chance));
            }
            List<Object> lines = new ArrayList<Object>();
            Object tip = call(p, "getTooltip");
            if (tip instanceof List) {
                for (Object l : (List<?>) tip) lines.add(String.valueOf(l));
            }
            lines.addAll(handlerTooltip(h, r, current));
            if (!lines.isEmpty()) {
                s.put("tip", lines);
            }
            if (!"codechicken.nei.PositionedStack".equals(p.getClass().getName())) {
                s.put("cls", p.getClass().getSimpleName());
                if (overridesDraw(p.getClass())) {
                    s.put("d", Integer.valueOf(1));
                    custom.add(p);
                }
            }
            out.add(s);
        }
    }

    private static boolean overridesDraw(Class<?> c) {
        for (; c != null && !"codechicken.nei.PositionedStack".equals(c.getName()); c = c.getSuperclass()) {
            try {
                c.getDeclaredMethod("draw", int.class, int.class);
                return true;
            } catch (NoSuchMethodException ignored) {
            }
        }
        return false;
    }

    // ------------------------------------------------------------------------------------- fluid tanks

    /**
     * Fluid tanks of the recipe (CachedRecipe.getFluidTanks()): each one's area, its fluids (the
     * permutations of a tank that cycles) and the tooltip it gives. A tank right of every ingredient
     * (or, without ingredients, in the right half) is a result, any other one an ingredient. The
     * handler draws its tanks, so they are pictured, not drawn as items.
     */
    private void addTanks(List<Object> out, Object h, int r) {
        Object list = field(h, "arecipes");
        if (!(list instanceof List) || r >= ((List<?>) list).size()) {
            return;
        }
        Object tanks = call(((List<?>) list).get(r), "getFluidTanks");
        if (tanks == null) {
            return;
        }
        int inputsRight = -1;
        for (Object o : out) {
            @SuppressWarnings("unchecked")
            Map<String, Object> s = (Map<String, Object>) o;
            if (Integer.valueOf(0).equals(s.get("r"))) {
                int w = s.get("w") instanceof Integer ? ((Integer) s.get("w")).intValue() : 16;
                inputsRight = Math.max(inputsRight, ((Integer) s.get("x")).intValue() + w);
            }
        }
        for (Object tank : iterable(tanks)) {
            Object pos = field(tank, "position");
            if (!(pos instanceof java.awt.Rectangle)) {
                continue;
            }
            java.awt.Rectangle rect = (java.awt.Rectangle) pos;
            List<FluidStack> fluids = new ArrayList<FluidStack>();
            Object many = field(tank, "tanks");
            if (many instanceof Object[]) {
                for (Object t : (Object[]) many) addFluid(fluids, t);
            }
            if (fluids.isEmpty()) {
                addFluid(fluids, field(tank, "tank"));
                addFluid(fluids, field(tank, "fluid"));
            }
            List<Object> ids = new ArrayList<Object>();
            for (FluidStack f : fluids) {
                int id = fluidId(f);
                if (id >= 0 && !ids.contains(Integer.valueOf(id))) ids.add(Integer.valueOf(id));
            }
            if (ids.isEmpty()) {
                continue;
            }
            int centre = rect.x + rect.width / 2;
            boolean input = inputsRight >= 0 ? centre <= inputsRight : centre < handlerWidth / 2;
            Map<String, Object> s = new LinkedHashMap<String, Object>();
            s.put("x", Integer.valueOf(rect.x));
            s.put("y", Integer.valueOf(rect.y));
            s.put("w", Integer.valueOf(rect.width));
            s.put("h", Integer.valueOf(rect.height));
            s.put("r", Integer.valueOf(input ? 0 : 1));
            s.put("i", ids);
            Object tip = call(tank, "handleTooltip", new ArrayList<String>());
            if (tip instanceof List && !((List<?>) tip).isEmpty()) {
                List<Object> lines = new ArrayList<Object>();
                for (Object l : (List<?>) tip) lines.add(String.valueOf(l));
                s.put("name", lines.get(0));
                if (lines.size() > 1) s.put("tip", lines.subList(1, lines.size()));
            }
            s.put("cls", tank.getClass().getSimpleName());
            s.put("d", Integer.valueOf(1));
            out.add(s);
        }
    }

    private static void addFluid(List<FluidStack> out, Object o) {
        if (o != null && !(o instanceof FluidStack)) {
            o = call(o, "getFluid");
        }
        if (o instanceof FluidStack && ((FluidStack) o).getFluid() != null && ((FluidStack) o).amount > 0) {
            out.add((FluidStack) o);
        }
    }

    private int fluidId(FluidStack fluid) {
        String key = "fluid:" + fluid.getFluid().getName() + "x" + fluid.amount;
        Integer id = itemIds.get(key);
        if (id == null) {
            Map<String, Object> item = resources.fluid(fluid);
            id = Integer.valueOf(item == null ? -1 : items.size());
            if (item != null) {
                items.add(item);
            }
            itemIds.put(key, id);
        }
        return id.intValue();
    }

    // ------------------------------------------------------------------------------------- animation

    /** TemplateRecipeHandler.cycleticks, the counter drawProgressBar reads. */
    private static Field cycleTicks(Object h) {
        for (Class<?> c = h.getClass(); c != null; c = c.getSuperclass()) {
            try {
                Field f = c.getDeclaredField("cycleticks");
                if (f.getType() == int.class) {
                    f.setAccessible(true);
                    return f;
                }
            } catch (Throwable ignored) {
            }
        }
        return null;
    }

    private static void setTicks(Object h, Field f, int ticks) {
        if (f == null) return;
        try {
            f.setInt(h, ticks);
        } catch (Throwable ignored) {
        }
    }

    /**
     * Draws the foreground of the handler's first recipe at a few ticks; if it changes, over
     * PROBE_TICKS ticks, and when that repeats with a period, keeps the area that changes and a
     * picture of it at every tick within the period where it changes ("anim": period, keys, pics).
     */
    private void probe(Object h, int r, Canvas canvas, Field ticks) throws Exception {
        Runnable front = () -> call(h, "drawForeground", Integer.valueOf(r));
        String first = null;
        boolean moves = false;
        for (int t : new int[] { 0, 5, 11, 17, 23, 37, 61 }) {
            setTicks(h, ticks, t);
            String hash = sha1(canvas.render(front));
            if (first == null) first = hash;
            else if (!hash.equals(first)) moves = true;
        }
        if (!moves) {
            return;
        }
        String[] hashes = new String[PROBE_TICKS];
        Map<String, byte[]> frames = new HashMap<String, byte[]>();
        for (int t = 0; t < PROBE_TICKS; t++) {
            setTicks(h, ticks, t);
            byte[] b = canvas.render(front);
            hashes[t] = sha1(b);
            if (!frames.containsKey(hashes[t])) frames.put(hashes[t], b);
        }
        int period = -1;
        search:
        for (int p = 1; p <= PROBE_TICKS / 2; p++) {
            for (int t = p; t < PROBE_TICKS; t++) {
                if (!hashes[t].equals(hashes[t - p])) continue search;
            }
            period = p;
            break;
        }
        if (period < 0) {
            warnOnce("foreground changes without repeating; drawn still");
            return;
        }
        List<Integer> keys = new ArrayList<Integer>();
        for (int t = 0; t < period; t++) {
            if (t == 0 || !hashes[t].equals(hashes[t - 1])) keys.add(Integer.valueOf(t));
        }
        if (keys.size() < 2) {
            return;
        }
        if (keys.size() > MAX_KEYS) {
            List<Integer> fewer = new ArrayList<Integer>();
            for (int k = 0; k < MAX_KEYS; k++) fewer.add(keys.get(k * keys.size() / MAX_KEYS));
            keys = fewer;
        }
        // The area where any frame of the period differs from the first.
        byte[] base = frames.get(hashes[0]);
        int w = canvas.width, hgt = canvas.height;
        int x0 = w, y0 = hgt, x1 = -1, y1 = -1;
        for (int t = 1; t < period; t++) {
            if (hashes[t].equals(hashes[t - 1])) continue;
            byte[] f = frames.get(hashes[t]);
            for (int y = 0; y < hgt; y++) {
                for (int x = 0; x < w; x++) {
                    int i = (y * w + x) * 4;
                    if (f[i] != base[i] || f[i + 1] != base[i + 1] || f[i + 2] != base[i + 2] || f[i + 3] != base[i + 3]) {
                        x0 = Math.min(x0, x);
                        y0 = Math.min(y0, y);
                        x1 = Math.max(x1, x);
                        y1 = Math.max(y1, y);
                    }
                }
            }
        }
        if (x1 < 0) {
            return;
        }
        int[] box = new int[] { x0, y0, x1, y1 };
        List<Object> pics = new ArrayList<Object>();
        for (Integer k : keys) {
            byte[] f = frames.get(hashes[k.intValue()]).clone();
            cut(f, w, box, true);
            pics.add(Integer.valueOf(canvas.store(f)));
        }
        Map<String, Object> a = new LinkedHashMap<String, Object>();
        a.put("period", Integer.valueOf(period));
        a.put("keys", keys);
        a.put("pics", pics);
        anim = a;
        animBox = box;
    }

    /** Clears the pixels inside the box (keep = false) or outside it (keep = true). */
    private static void cut(byte[] rgba, int width, int[] box, boolean keep) {
        int height = rgba.length / 4 / width;
        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) {
                boolean in = x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];
                if (in != keep) {
                    int i = (y * width + x) * 4;
                    rgba[i] = rgba[i + 1] = rgba[i + 2] = rgba[i + 3] = 0;
                }
            }
        }
    }

    /** The recipe's stacks, to recognise the same recipe coming back from another item's lookup. */
    private static String signature(Object h, int r) {
        StringBuilder b = new StringBuilder();
        for (String m : new String[] { "getIngredientStacks", "getResultStack", "getOtherStacks" }) {
            b.append('|');
            for (Object p : iterable(call(h, m, Integer.valueOf(r)))) {
                if (p == null) continue;
                b.append(field(p, "relx")).append(',').append(field(p, "rely")).append(':');
                for (Object o : iterable(field(p, "items"))) {
                    if (o instanceof ItemStack) b.append(stackKey((ItemStack) o)).append(';');
                }
            }
        }
        return b.toString();
    }

    private int itemId(ItemStack stack) {
        if (stack == null || stack.getItem() == null) {
            return -1;
        }
        String key = stackKey(stack);
        Integer id = itemIds.get(key);
        if (id == null) {
            ItemStack s = stack;
            if (s.stackSize <= 0) {
                s = stack.copy();
                s.stackSize = 1;
            }
            Map<String, Object> item = resources.item(s);
            id = Integer.valueOf(item == null ? -1 : items.size());
            if (item != null) {
                items.add(item);
            }
            itemIds.put(key, id);
        }
        return id.intValue();
    }

    private static String stackKey(ItemStack stack) {
        Object name = Item.itemRegistry.getNameForObject(stack.getItem());
        return name + "@" + stack.getItemDamage() + "x" + stack.stackSize
            + (stack.stackTagCompound == null ? "" : "#" + stack.stackTagCompound);
    }


    // ------------------------------------------------------------------------------------- tooltips

    /**
     * The lines the handler adds to a stack's tooltip (handleItemTooltip: MobsInfo's drop chances,
     * loot bag weights and the like), for handlers that override TemplateRecipeHandler's. Called
     * without a GuiRecipe; handlers that need one give nothing.
     */
    private List<String> handlerTooltip(Object h, int r, Object stack) {
        if (h == null || !(stack instanceof ItemStack)) {
            return Collections.emptyList();
        }
        Method m = tooltipMethod(h.getClass());
        if (m == null) {
            return Collections.emptyList();
        }
        List<String> tip = new ArrayList<String>();
        try {
            Object res = m.invoke(h, new Object[] { null, stack, tip, Integer.valueOf(r) });
            List<String> out = new ArrayList<String>();
            for (Object l : iterable(res instanceof List ? res : tip)) {
                if (l != null) out.add(String.valueOf(l));
            }
            return out;
        } catch (Throwable t) {
            return Collections.emptyList();
        }
    }

    private Method tooltipMethod(Class<?> type) {
        if (tooltipMethods.containsKey(type)) {
            return tooltipMethods.get(type);
        }
        Method found = null;
        search:
        for (Class<?> c = type; c != null; c = c.getSuperclass()) {
            String name = c.getName();
            if ("codechicken.nei.recipe.TemplateRecipeHandler".equals(name) || "java.lang.Object".equals(name)) {
                break;
            }
            for (Method m : c.getDeclaredMethods()) {
                if ("handleItemTooltip".equals(m.getName()) && m.getParameterTypes().length == 4 && !Modifier.isStatic(m.getModifiers())) {
                    m.setAccessible(true);
                    found = m;
                    break search;
                }
            }
        }
        tooltipMethods.put(type, found);
        return found;
    }

    // ------------------------------------------------------------------------------------- mobs

    /** The handler's CachedRecipe at r (TemplateRecipeHandler.arecipes). */
    private static Object cachedRecipe(Object h, int r) {
        Object list = field(h, "arecipes");
        return list instanceof List && r < ((List<?>) list).size() ? ((List<?>) list).get(r) : null;
    }

    /** The field holding the mob a MobsInfo recipe shows (MobCachedRecipe.mob, VillagerCachedRecipe.displayMob). */
    private static Field mobField(Object h, Object cached) {
        if (cached == null || !h.getClass().getName().startsWith("com.kuba6000.mobsinfo.")) {
            return null;
        }
        for (Class<?> c = cached.getClass(); c != null && c != Object.class; c = c.getSuperclass()) {
            for (Field f : c.getDeclaredFields()) {
                if (!Modifier.isStatic(f.getModifiers()) && EntityLivingBase.class.isAssignableFrom(f.getType())) {
                    try {
                        f.setAccessible(true);
                        return f;
                    } catch (Throwable t) {
                        return null;
                    }
                }
            }
        }
        return null;
    }

    /** How the site reads the mob sheets: the box they fill, their pixels per GUI unit and their turns. */
    public Map<String, Object> mobPreview() {
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("box", Arrays.asList(Integer.valueOf(boxX), Integer.valueOf(boxY), Integer.valueOf(boxW), Integer.valueOf(boxH)));
        out.put("anchor", Arrays.asList(Integer.valueOf(anchorX), Integer.valueOf(anchorY)));
        out.put("scale", Integer.valueOf(mobScale));
        List<Object> yaws = new ArrayList<Object>();
        for (float f : MOB_YAWS) yaws.add(Float.valueOf(f));
        List<Object> pitches = new ArrayList<Object>();
        for (float f : MOB_PITCHES) pitches.add(Float.valueOf(f));
        out.put("yaws", yaws);
        out.put("pitches", pitches);
        return out;
    }

    /**
     * Renders the mob as MobUtils.renderMobPreview places it (measured at scale 20 with no turn,
     * scaled to fit 38 x 40, its feet at y = 54, its anchor at x = 31), once for each turn of the
     * sheet, and stores the sheet. Returns its number, or -1 when nothing was drawn.
     */
    private int mobPreview(final EntityLivingBase mob) throws Exception {
        if (mobMeasure == null) {
            mobMeasure = new Canvas(MOB_MEASURE, MOB_MEASURE, 1, 0, 0);
            mobFrame = new Canvas(boxW, boxH, mobScale, -boxX, -boxY);
        }
        final int cx = MOB_MEASURE / 2, cy = MOB_MEASURE * 3 / 4;
        int[] b = null;
        int measured = 20;
        for (final int s : new int[] { 20, 5, 1 }) {
            b = bounds(mobMeasure.render(() -> drawMob(mob, cx, cy, s, 0.0F, 0.0F)), MOB_MEASURE, MOB_MEASURE);
            if (b == null) {
                return -1;
            }
            measured = s;
            if (b[0] > 0 && b[1] > 0 && b[2] < MOB_MEASURE - 1 && b[3] < MOB_MEASURE - 1) {
                break;
            }
        }
        float k20 = 20.0F / measured;
        float width = (b[2] + 1 - b[0]) * k20, height = (b[3] + 1 - b[1]) * k20;
        float bottom = (b[3] + 1 - cy) * k20;
        float fit = Math.min(40.0F / height, 38.0F / width);
        final int scale = Math.max(1, Math.round(20.0F * fit));
        final int y = (int) (54.0F - bottom * scale / 20.0F);
        final int pw = mobFrame.width, ph = mobFrame.height;
        int cols = MOB_YAWS.length, rows = MOB_PITCHES.length;
        int[] sheet = new int[pw * cols * ph * rows];
        for (int row = 0; row < rows; row++) {
            for (int col = 0; col < cols; col++) {
                final float lookX = (float) (40.0 * Math.tan(MOB_YAWS[col]));
                final float lookY = (float) (40.0 * Math.tan(MOB_PITCHES[row]));
                byte[] frame = mobFrame.render(() -> drawMob(mob, anchorX, y, scale, lookX, lookY));
                int[] argb = IconPixels.argbFromRgba(ByteBuffer.wrap(frame), pw, ph);
                for (int line = 0; line < ph; line++) {
                    System.arraycopy(argb, line * pw, sheet, (row * ph + line) * pw * cols + col * pw, pw);
                }
            }
        }
        if (!IconPixels.anyVisible(sheet)) {
            return -1;
        }
        return storeMob(sheet, pw * cols, ph * rows);
    }

    /** GuiInventory.func_147046_a, as MobsInfo calls it: at the player's position, boss bar left as it was. */
    private static void drawMob(EntityLivingBase mob, int x, int y, int scale, float lookX, float lookY) {
        Minecraft mc = Minecraft.getMinecraft();
        float healthScale = BossStatus.healthScale;
        int statusBarTime = BossStatus.statusBarTime;
        String bossName = BossStatus.bossName;
        boolean hasColorModifier = BossStatus.hasColorModifier;
        int depth = GL11.glGetInteger(GL11.GL_MODELVIEW_STACK_DEPTH);
        GL11.glPushMatrix();
        try {
            if (mc.thePlayer != null) {
                mob.setPosition(mc.thePlayer.posX, mc.thePlayer.posY, mc.thePlayer.posZ);
                mob.lastTickPosX = mob.posX;
                mob.lastTickPosY = mob.posY;
                mob.lastTickPosZ = mob.posZ;
            }
            GL11.glEnable(GL11.GL_DEPTH_TEST);
            GL11.glColor4f(1.0F, 1.0F, 1.0F, 1.0F);
            OpenGlHelper.setActiveTexture(OpenGlHelper.lightmapTexUnit);
            GL11.glDisable(GL11.GL_TEXTURE_2D);
            OpenGlHelper.setActiveTexture(OpenGlHelper.defaultTexUnit);
            GuiInventory.func_147046_a(x, y, scale, lookX, lookY, mob);
        } catch (Throwable t) {
            try {
                Tessellator.instance.draw();
            } catch (Throwable ignored) {
            }
        } finally {
            BossStatus.healthScale = healthScale;
            BossStatus.statusBarTime = statusBarTime;
            BossStatus.bossName = bossName;
            BossStatus.hasColorModifier = hasColorModifier;
            GL11.glMatrixMode(GL11.GL_MODELVIEW);
            for (int d = GL11.glGetInteger(GL11.GL_MODELVIEW_STACK_DEPTH); d > depth; d--) {
                GL11.glPopMatrix();
            }
        }
    }

    /** What was drawn on a canvas (RGBA, rows bottom-up): x0, y0, x1, y1 inclusive, rows top-down; null when nothing. */
    private static int[] bounds(byte[] rgba, int width, int height) {
        int x0 = width, y0 = height, x1 = -1, y1 = -1;
        for (int row = 0; row < height; row++) {
            int y = height - 1 - row;
            for (int x = 0; x < width; x++) {
                if (rgba[(row * width + x) * 4 + 3] != 0) {
                    if (x < x0) x0 = x;
                    if (x > x1) x1 = x;
                    if (y < y0) y0 = y;
                    if (y > y1) y1 = y;
                }
            }
        }
        return x1 < 0 ? null : new int[] { x0, y0, x1, y1 };
    }

    private int storeMob(int[] argb, int width, int height) throws Exception {
        ByteBuffer bytes = ByteBuffer.allocate(argb.length * 4);
        bytes.asIntBuffer().put(argb);
        String hash = sha1(bytes.array());
        Integer id = mobIds.get(hash);
        if (id != null) {
            return id.intValue();
        }
        String file = "mob-" + hash.substring(0, 16) + ".png";
        if (imageDir != null) {
            PngWriter.write(argb, width, height, new File(imageDir, file));
        }
        id = Integer.valueOf(mobs.size());
        mobs.add(file);
        mobIds.put(hash, id);
        return id.intValue();
    }

    private void deleteMobCanvases() {
        if (mobMeasure != null) mobMeasure.delete();
        if (mobFrame != null) mobFrame.delete();
        mobMeasure = null;
        mobFrame = null;
    }

    // ------------------------------------------------------------------------------------- NEI Custom Diagram

    /**
     * An NEI Custom Diagram group, from its diagrams: each slot that holds components as a stack (its
     * components as the permutations, its tooltip lines), the layout (slots, lines, labels) as the
     * background and the other interactables (labels, buttons) as the foreground, with their text
     * recorded. Diagrams differ in height ("h").
     */
    private Map<String, Object> captureDiagrams(Object handler, Map<String, Object> out, int width, int height, long deadline) {
        String className = handler.getClass().getName();
        String id = String.valueOf(call(handler, "getHandlerId"));
        Object loaded = call(handler, "getRecipeHandler", id, new Object[0]);
        final Object state = field(loaded, "diagramState");
        Object list = field(loaded, "diagrams");
        List<?> diagrams = list instanceof List ? (List<?>) list : Collections.emptyList();
        out.put("mode", "all");
        int n = Math.min(diagrams.size(), MAX_RECIPES);
        int[] heights = new int[n];
        int w = width, tallest = height;
        for (int r = 0; r < n; r++) {
            heights[r] = number(call(loaded, "getRecipeHeight", Integer.valueOf(r)), height);
            tallest = Math.max(tallest, heights[r]);
            w = Math.max(w, number(call(call(diagrams.get(r), "dimension", state), "width"), 0));
        }
        Canvas canvas;
        try {
            canvas = new Canvas(w + 2 * MARGIN, tallest + 2 * MARGIN);
        } catch (Throwable t) {
            warn(className + ": no framebuffer: " + t);
            out.put("status", "failed");
            return out;
        }
        List<Object> recipes = new ArrayList<Object>();
        int failures = 0;
        Minecraft mc = Minecraft.getMinecraft();
        FontRenderer realFont = mc.fontRenderer;
        Object guiDrawFont = staticField("codechicken.lib.gui.GuiDraw", "fontRenderer");
        try {
            if (recorder == null) {
                recorder = new RecordingFontRenderer(mc, realFont);
            }
            mc.fontRenderer = recorder;
            setStatic("codechicken.lib.gui.GuiDraw", "fontRenderer", recorder);
            for (int r = 0; r < n; r++) {
                if (System.currentTimeMillis() > deadline) {
                    out.put("truncated", Boolean.TRUE);
                    break;
                }
                final Object d = diagrams.get(r);
                try {
                    Map<String, Object> recipe = new LinkedHashMap<String, Object>();
                    List<Object> stacks = new ArrayList<Object>();
                    for (Object i : iterable(call(d, "interactables", state))) {
                        if (isA(i, COMPONENT_GROUP)) diagramStack(stacks, i);
                    }
                    recipe.put("s", stacks);
                    recorder.lines.clear();
                    List<Object> text = new ArrayList<Object>();
                    int bg = canvas.draw(() -> call(d, "drawBackground", state));
                    addText(text, recorder, 0);
                    int fg = canvas.draw(() -> {
                        for (Object i : iterable(field(d, "interactables"))) {
                            if (!isA(i, COMPONENT_GROUP)) call(i, "draw", state);
                        }
                    });
                    addText(text, recorder, 1);
                    if (bg >= 0) recipe.put("bg", Integer.valueOf(bg));
                    if (fg >= 0) recipe.put("fg", Integer.valueOf(fg));
                    if (!text.isEmpty()) recipe.put("t", text);
                    if (heights[r] != height) recipe.put("h", Integer.valueOf(heights[r]));
                    recipes.add(recipe);
                } catch (Throwable t) {
                    failures++;
                }
            }
        } catch (Throwable t) {
            warn(className + ": " + t);
        } finally {
            mc.fontRenderer = realFont;
            setStatic("codechicken.lib.gui.GuiDraw", "fontRenderer", guiDrawFont);
            canvas.delete();
        }
        if (failures > 0) {
            warn(className + " (" + id + "): " + failures + " diagrams failed to capture");
        }
        out.put("status", recipes.isEmpty() ? (failures > 0 ? "failed" : "empty") : "captured");
        out.put("recipes", recipes);
        return out;
    }

    /** One slot of a diagram (InteractiveComponentGroup): drawn as an item at its position less 8. */
    private void diagramStack(List<Object> out, Object group) {
        Object pos = call(group, "position");
        List<Object> ids = new ArrayList<Object>();
        List<Object> tip = null;
        for (Object dc : iterable(field(group, "components"))) {
            Object stack = call(dc, "stack");
            Integer size = optionalInt(call(dc, "stackSize"));
            int id = -1;
            if (stack instanceof ItemStack) {
                ItemStack s = ((ItemStack) stack).copy();
                if (size != null) s.stackSize = size.intValue();
                id = itemId(s);
            } else if (stack instanceof FluidStack) {
                FluidStack f = ((FluidStack) stack).copy();
                if (size != null) f.amount = size.intValue();
                if (f.getFluid() != null && f.amount > 0) id = fluidId(f);
            }
            if (id >= 0 && !ids.contains(Integer.valueOf(id))) ids.add(Integer.valueOf(id));
            if (tip == null) {
                tip = new ArrayList<Object>();
                tip.addAll(tooltipLines(field(group, "slotTooltip")));
                tip.addAll(tooltipLines(call(dc, "additionalTooltip")));
            }
        }
        if (ids.isEmpty()) {
            return;
        }
        Map<String, Object> s = new LinkedHashMap<String, Object>();
        s.put("x", Integer.valueOf(number(call(pos, "x"), 8) - 8));
        s.put("y", Integer.valueOf(number(call(pos, "y"), 8) - 8));
        s.put("r", Integer.valueOf(2));
        s.put("i", ids);
        if (tip != null && !tip.isEmpty()) s.put("tip", tip);
        out.add(s);
    }

    /** An NEI Custom Diagram Tooltip as lines of text with formatting codes (icons and spacing left out). */
    private static List<String> tooltipLines(Object tooltip) {
        List<String> out = new ArrayList<String>();
        for (Object line : iterable(call(tooltip, "lines"))) {
            StringBuilder b = new StringBuilder();
            boolean text = false;
            for (Object e : iterable(call(line, "elements"))) {
                String type = String.valueOf(call(e, "type"));
                Object v = null;
                if ("TEXT".equals(type)) {
                    v = call(e, "text");
                    text = true;
                } else if ("FORMATTING".equals(type)) {
                    v = call(call(e, "formatting"), "format", "");
                } else if ("COMPONENT_DESCRIPTION".equals(type)) {
                    v = call(call(e, "componentDescription"), "description");
                    text = true;
                }
                if (v != null) b.append(v);
            }
            if (text) out.add(b.toString());
        }
        return out;
    }

    /** An Optional's value as an Integer (java.util or Guava), or null. */
    private static Integer optionalInt(Object optional) {
        if (optional instanceof Integer) return (Integer) optional;
        if (optional == null || !Boolean.TRUE.equals(call(optional, "isPresent"))) return null;
        Object v = call(optional, "get");
        return v instanceof Number ? Integer.valueOf(((Number) v).intValue()) : null;
    }

    private static int staticInt(String className, String name, int fallback) {
        return number(staticField(className, name), fallback);
    }

    // ------------------------------------------------------------------------------------- pictures

    /**
     * An off-screen framebuffer the size of a recipe (plus the margin), drawn at GUI scale 1; or of
     * any GUI area at some pixels per GUI unit, with (originX, originY) at its top left corner.
     */
    private final class Canvas {

        /** Size in pixels. */
        final int width;
        final int height;
        final int guiWidth;
        final int guiHeight;
        final int originX;
        final int originY;
        final Framebuffer fb;
        final ByteBuffer pixels;

        Canvas(int width, int height) {
            this(width, height, 1, MARGIN, MARGIN);
        }

        Canvas(int guiWidth, int guiHeight, int scale, int originX, int originY) {
            this.guiWidth = guiWidth;
            this.guiHeight = guiHeight;
            this.width = guiWidth * scale;
            this.height = guiHeight * scale;
            this.originX = originX;
            this.originY = originY;
            this.fb = new Framebuffer(width, height, true);
            this.pixels = BufferUtils.createByteBuffer(width * height * 4);
        }

        void delete() {
            fb.deleteFramebuffer();
        }

        /** Draws into a cleared canvas and returns the picture's id, or -1 when nothing was drawn. */
        int draw(Runnable drawing) throws Exception {
            return store(render(drawing));
        }

        /** Draws into a cleared canvas and returns its pixels (RGBA, rows bottom-up). */
        byte[] render(Runnable drawing) throws Exception {
            GL11.glPushAttrib(GL11.GL_ALL_ATTRIB_BITS);
            GL11.glMatrixMode(GL11.GL_PROJECTION);
            GL11.glPushMatrix();
            GL11.glMatrixMode(GL11.GL_MODELVIEW);
            GL11.glPushMatrix();
            try {
                fb.bindFramebuffer(true);
                GL11.glViewport(0, 0, width, height);
                GL11.glClearColor(0.0F, 0.0F, 0.0F, 0.0F);
                GL11.glClear(GL11.GL_COLOR_BUFFER_BIT | GL11.GL_DEPTH_BUFFER_BIT);
                GL11.glMatrixMode(GL11.GL_PROJECTION);
                GL11.glLoadIdentity();
                GL11.glOrtho(0.0D, guiWidth, guiHeight, 0.0D, 1000.0D, 3000.0D);
                GL11.glMatrixMode(GL11.GL_MODELVIEW);
                GL11.glLoadIdentity();
                GL11.glTranslatef(originX, originY, -2000.0F);
                GL11.glEnable(GL11.GL_TEXTURE_2D);
                GL11.glDisable(GL11.GL_LIGHTING);
                GL11.glEnable(GL11.GL_ALPHA_TEST);
                GL11.glEnable(GL11.GL_BLEND);
                // Keep the alpha of what is drawn over the transparent canvas, so the picture can be
                // laid over the recipe window on the site.
                OpenGlHelper.glBlendFunc(GL11.GL_SRC_ALPHA, GL11.GL_ONE_MINUS_SRC_ALPHA, GL11.GL_ONE, GL11.GL_ONE_MINUS_SRC_ALPHA);
                GL11.glColor4f(1.0F, 1.0F, 1.0F, 1.0F);
                RecordingFontRenderer.originX = originX;
                RecordingFontRenderer.originY = originY;
                try {
                    drawing.run();
                } finally {
                    RecordingFontRenderer.originX = Float.NaN;
                    RecordingFontRenderer.originY = Float.NaN;
                }
                GL11.glFlush();
                pixels.clear();
                GL11.glReadPixels(0, 0, width, height, GL11.GL_RGBA, GL11.GL_UNSIGNED_BYTE, pixels);
            } finally {
                fb.unbindFramebuffer();
                GL11.glMatrixMode(GL11.GL_PROJECTION);
                GL11.glPopMatrix();
                GL11.glMatrixMode(GL11.GL_MODELVIEW);
                GL11.glPopMatrix();
                GL11.glPopAttrib();
            }
            byte[] bytes = new byte[width * height * 4];
            pixels.get(bytes);
            return bytes;
        }

        /** Stores a picture once and returns its id, or -1 when it is empty. */
        int store(byte[] bytes) throws Exception {
            boolean any = false;
            for (int i = 3; i < bytes.length; i += 4) {
                if (bytes[i] != 0) {
                    any = true;
                    break;
                }
            }
            if (!any) {
                return -1;
            }
            String hash = sha1(bytes);
            Integer id = imageIds.get(hash);
            if (id != null) {
                return id.intValue();
            }
            String file = hash.substring(0, 16) + ".png";
            if (imageDir != null) {
                PngWriter.write(IconPixels.argbFromRgba(ByteBuffer.wrap(bytes), width, height), width, height,
                    new File(imageDir, file));
            }
            id = Integer.valueOf(images.size());
            images.add(file);
            imageIds.put(hash, id);
            return id.intValue();
        }
    }

    // ------------------------------------------------------------------------------------- helpers

    private static String sha1(byte[] data) throws Exception {
        byte[] d = MessageDigest.getInstance("SHA-1").digest(data);
        StringBuilder b = new StringBuilder();
        for (byte x : d) b.append(String.format("%02x", Byte.valueOf(x)));
        return b.toString();
    }

    @SuppressWarnings("unchecked")
    private static List<Object> listOf(Map<String, Object> map, String name) {
        Object list = map.get(name);
        if (!(list instanceof List)) {
            list = new ArrayList<Object>();
            map.put(name, list);
        }
        return (List<Object>) list;
    }

    private static int number(Object v, int fallback) {
        return v instanceof Number ? ((Number) v).intValue() : fallback;
    }

    private static Method method(Object target, String name, Class<?>... types) {
        if (target == null) return null;
        try {
            return target.getClass().getMethod(name, types);
        } catch (Throwable t) {
            return null;
        }
    }

    private static Class<?> classOrNull(String name) {
        try {
            return Class.forName(name);
        } catch (Throwable t) {
            return null;
        }
    }

    private static void setStatic(String className, String name, Object value) {
        try {
            Field f = Class.forName(className).getDeclaredField(name);
            f.setAccessible(true);
            f.set(null, value);
        } catch (Throwable ignored) {
        }
    }

    private final Set<String> warnedOnce = new HashSet<String>();

    /** A warning shown once per kind of problem, however many handlers have it. */
    private void warnOnce(String message) {
        if (warnedOnce.add(message)) {
            warn(message);
        }
    }

    private void warn(String message) {
        if (warnings.size() < 80) {
            warnings.add(message);
        }
        GtnhCalcOracleMod.LOG.warn("NEI generic capture: {}", message);
    }
}
