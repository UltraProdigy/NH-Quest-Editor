package dev.gtnhplanner.calcoracle.icons;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.ByteBuffer;
import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;


import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.JsonPrimitive;

import dev.gtnhplanner.calcoracle.GtnhCalcOracleMod;
import dev.gtnhplanner.calcoracle.StageManifest;
import dev.gtnhplanner.calcoracle.Stages;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiScreen;
import net.minecraft.client.renderer.RenderHelper;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.client.renderer.texture.ITextureObject;
import net.minecraft.client.renderer.texture.SimpleTexture;
import net.minecraft.client.renderer.texture.TextureManager;
import net.minecraft.client.shader.Framebuffer;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.nbt.NBTBase;
import net.minecraft.nbt.NBTTagByte;
import net.minecraft.nbt.NBTTagByteArray;
import net.minecraft.nbt.NBTTagCompound;
import net.minecraft.nbt.NBTTagDouble;
import net.minecraft.nbt.NBTTagFloat;
import net.minecraft.nbt.NBTTagInt;
import net.minecraft.nbt.NBTTagIntArray;
import net.minecraft.nbt.NBTTagList;
import net.minecraft.nbt.NBTTagLong;
import net.minecraft.nbt.NBTTagShort;
import net.minecraft.nbt.NBTTagString;
import net.minecraft.util.ResourceLocation;
import org.lwjgl.BufferUtils;
import org.lwjgl.opengl.GL11;
import org.lwjgl.opengl.GL12;

/**
 * Renders every item stack the questbook shows, exactly as the quest stores it (NBT included), so the
 * site can show Tinkers tools, wands and other NBT-defined items the recipe export never meets.
 *
 * <p>Input: {@code -Dgtnh.oracle.questStacks=<file>}, one JSON object per line:
 * {@code {"k": key, "id": registry name, "dmg": damage, "tag": BetterQuesting typed NBT JSON text}}.
 *
 * <p>Output in {@code <iconDir>/quest/}: one PNG per stack and {@code manifest.json}. A PNG is a
 * vertical strip of square layers:
 * <ul>
 * <li>frames: the item as the GUI draws it, one layer per animation frame ({@code ticks} gives each
 * frame's length in game ticks). Without {@code lit} the frames are the finished icon.</li>
 * <li>with {@code lit} (3D items lit by the GUI item lights), the frames are the unlit colours U, and
 * one more layer D holds each light's diffuse factor (red: light 0, green: light 1, 0-255 for 0-1),
 * so the site can relight the item the way BetterQuesting's scaled drawing does
 * (colour = min(T, U * (0.4 + 0.6 * (c0 * D0 + c1 * D1)))). With {@code t}, a last layer T holds
 * the texture colours before the vertex tint (the cap of that min); otherwise T equals U.</li>
 * <li>{@code glint}: the enchantment glint was taken out of the layers; the site draws it.</li>
 * <li>{@code random}: the stack looks different on every render (Infinity's pulse, Six-Phased Copper's
 * glitch); the frames are samples and the site shows a random one on every display frame.</li>
 * <li>{@code bounce}: the stack drifts with the clock (shaders); the frames are a stretch of it, which
 * the site plays forwards and back.</li>
 * </ul>
 *
 * <p>Layers are stored at the smallest of 32, 64, 128 or 256 px that loses nothing: a layer is
 * shrunk only while every block of pixels it merges has one colour, so nearest-neighbour enlarging
 * gives back the 256 px render exactly. Flat 16 px items come out at 32 px.
 */
public final class QuestStackIconExporter {

    private static final int SIZE = Integer.getInteger("gtnh.oracle.iconSize", 256);
    private static final int CANVAS = 32;
    private static final int ITEM_XY = (CANVAS - 16) / 2;
    /** Ticks between the two renders that decide whether a stack is animated. */
    private static final int ANIMATION_PROBE_TICKS = 7;
    /** Longest loop searched for, in game ticks (GT nanites loop every 90, Gaia Spirit every 180). */
    private static final int ANIMATION_MAX_TICKS = Integer.getInteger("gtnh.oracle.animationTicks", 400);
    private static final int MAX_ANIMATION_FRAMES = Integer.getInteger("gtnh.oracle.maxAnimationFrames", 240);
    /** Tallest strip written; browsers cap canvases at 32767 px a side. */
    private static final int MAX_STRIP_HEIGHT = 32760;
    /** Frames recorded for one turn of a GregTech spin (Transcendent Metal: 3.5 degrees a tick). */
    private static final int SPIN_FRAMES = 103;
    private static final float SPIN_DEGREES_PER_TICK = 3.5F;
    /** Frames kept of a stack that changes on every render (random or clock-driven effects). */
    private static final int RANDOM_FRAMES = 16;
    /** Real time before the second render that tells whether a stack changes by itself (GT's glitch frames last 10 ms). */
    private static final long RANDOM_CHECK_MS = 12L;
    /** Real time between the frames kept of such a stack. */
    private static final long RANDOM_FRAME_SPACING_MS = 23L;
    /** Renders kept of a stack that drifts with the clock, and the game ticks between them. */
    private static final int DRIFT_FRAMES = 20;
    private static final int DRIFT_TICKS = 2;
    /** Largest strip kept for a drift; above it the stack stays still. */
    private static final long MAX_DRIFT_BYTES = Long.getLong("gtnh.oracle.maxDriftBytes", 2500000L);
    private static final long FRAME_BUDGET_MS = 250L;
    private static final ResourceLocation GLINT = new ResourceLocation("textures/misc/enchanted_item_glint.png");

    private enum Lights {
        /** RenderHelper.enableGUIStandardItemLighting as the GUI sets it. */
        GUI,
        /** Every lit surface at full colour: ambient 1, no diffuse. */
        UNLIT,
        LIGHT0,
        LIGHT1,
        /** Huge ambient: colour clamps to the texture colour, before any vertex tint. */
        TEXTURE
    }

    private static Framebuffer framebuffer;
    private static ByteBuffer readback;
    private static DynamicTexture blankGlint;
    private static final FloatBuffer LIGHT_BUFFER = BufferUtils.createFloatBuffer(4);
    /** Where the pass spends its time, for the log. */
    private static long renderNanos, tickNanos, sleepNanos, writeNanos;
    private static int renders, ticks;

    private QuestStackIconExporter() {}

    /** The quest stack pass over the stack list alone, for a run without the item icon pass. */
    public static void exportQuestListThen(Runnable after) {
        exportThen(true, after);
    }

    /**
     * Runs the quest stack pass over the stack list given, if any and {@code questList}, and the moving
     * stacks the icon pass found (AnimatedStacks), then {@code after}.
     */
    public static void exportThen(boolean questList, Runnable after) {
        try {
            start(questList, after);
        } catch (Throwable t) {
            failPass("could not start: " + t);
            after.run();
        }
    }

    /** The whole pass failed: the quest strips, and the moving strips the items stage keeps there. */
    private static void failPass(String reason) {
        if (Stages.current().has(Stages.Stage.QUESTS)) StageManifest.failed(Stages.Stage.QUESTS.id, "quest stack pass " + reason);
        if (!AnimatedStacks.ENTRIES.isEmpty() && Stages.current().has(Stages.Stage.ITEMS)) {
            StageManifest.failed(Stages.Stage.ITEMS.id, "moving stack strips (quest stack pass) " + reason);
        }
    }

    private static void start(boolean questList, Runnable after) {
        String path = questList ? System.getProperty("gtnh.oracle.questStacks") : null;
        StageManifest.questPass(path != null && !path.trim().isEmpty(), !AnimatedStacks.ENTRIES.isEmpty());
        StageManifest.mark("questIconsStarted");
        Minecraft minecraft = Minecraft.getMinecraft();
        if (minecraft == null) {
            after.run();
            return;
        }
        List<JsonObject> entries = new ArrayList<JsonObject>();
        java.util.Set<String> keys = new java.util.HashSet<String>();
        if (path != null && !path.trim().isEmpty()) {
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(new FileInputStream(path), "UTF-8"))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    line = line.trim();
                    if (line.isEmpty()) continue;
                    JsonObject entry = JsonParser.parseString(line).getAsJsonObject();
                    entries.add(entry);
                    if (entry.has("k")) keys.add(entry.get("k").getAsString());
                }
            } catch (Throwable t) {
                GtnhCalcOracleMod.LOG.error("Could not read the quest stack list " + path + "; skipping quest icons.", t);
                StageManifest.failed(Stages.Stage.QUESTS.id, "could not read the quest stack list: " + t);
                entries.clear();
                keys.clear();
            }
        } else if (questList) {
            StageManifest.failed(Stages.Stage.QUESTS.id, "no quest stack list was given (gtnh.oracle.questStacks)");
        }
        final int listed = entries.size();
        int extra = 0;
        for (Map.Entry<String, JsonObject> e : AnimatedStacks.ENTRIES.entrySet()) {
            if (keys.add(e.getKey())) {
                entries.add(e.getValue());
                extra++;
            }
        }
        if (entries.isEmpty()) {
            after.run();
            return;
        }
        GtnhCalcOracleMod.LOG.info("Quest stack pass: " + (entries.size() - extra) + " quest stacks, " + extra
            + " moving stacks from the recipe and item list icons.");
        minecraft.displayGuiScreen(new ExportScreen(entries, listed, after));
    }

    private static final class ExportScreen extends GuiScreen {

        private final List<JsonObject> entries;
        /** Entries before this index are the quest stack list; the rest are the items stage's moving stacks. */
        private final int listed;
        private final Runnable after;
        private final Map<String, String> manifest = new LinkedHashMap<String, String>();
        private final File outDir = new File(ClientItemStackIconRenderer.iconDir(), "quest");
        private int index;
        private int rendered, lit, animated, random, drifting, clockDriven, tooLong, glint, noItem, invisible, failed;
        private boolean finished;
        private final long startedAt = System.nanoTime();

        private ExportScreen(List<JsonObject> entries, int listed, Runnable after) {
            this.entries = entries;
            this.listed = listed;
            this.after = after;
            outDir.mkdirs();
            GtnhCalcOracleMod.LOG.info("GTNH quest stack icons started: " + entries.size() + " stacks, " + SIZE + "px.");
        }

        private boolean handedOn;

        @Override
        public void drawScreen(int mouseX, int mouseY, float partialTicks) {
            if (finished) return;
            try {
                drawBatch();
            } catch (Throwable t) {
                // Thrown out of drawScreen it would crash the game: fail the pass, let the run finish.
                ClientItemStackIconRenderer.resetTessellator();
                finished = true;
                if (handedOn) {
                    GtnhCalcOracleMod.LOG.error("GTNH export after the quest stack pass failed.", t);
                    return;
                }
                handedOn = true;
                failPass("failed: " + t);
                after.run();
            }
        }

        private void drawBatch() {
            long start = System.currentTimeMillis();
            while (index < entries.size() && System.currentTimeMillis() - start < FRAME_BUDGET_MS) {
                int at = index;
                JsonObject entry = entries.get(index++);
                String key = entry.has("k") ? entry.get("k").getAsString() : "?";
                try {
                    process(key, entry);
                } catch (Throwable t) {
                    failed++;
                    ClientItemStackIconRenderer.resetTessellator();
                    if (failed <= 50) GtnhCalcOracleMod.LOG.warn("Quest stack icon failed for " + key + ": " + t);
                    StageManifest.partFailed(at < listed ? "quests/stacks" : "items/moving-stacks", key + ": " + t);
                }
                if (index % 256 == 0 || index == entries.size()) {
                    GtnhCalcOracleMod.LOG.info(
                        "GTNH quest stack icon progress " + index + "/" + entries.size() + " (rendered " + rendered
                            + ", lit " + lit + ", animated " + animated + ", random " + random
                            + ", drifting " + drifting + ", clock-driven still " + clockDriven + ", too long " + tooLong + ", glint " + glint
                            + ", no item " + noItem + ", invisible " + invisible + ", failed " + failed + ").");
                }
            }
            if (index >= entries.size()) {
                finished = true;
                writeManifest();
                GtnhCalcOracleMod.LOG.info(
                    "GTNH quest stack icons finished in " + (System.nanoTime() - startedAt) / 1000000000L + " s: "
                        + renders + " renders (" + renderNanos / 1000000000L + " s), " + ticks + " game ticks ("
                        + tickNanos / 1000000000L + " s), waiting for the clock " + sleepNanos / 1000000000L
                        + " s, strips " + writeNanos / 1000000000L + " s; the rest is comparing renders and the frames in between.");
                handedOn = true;
                after.run();
            }
        }

        private void process(String key, JsonObject entry) throws Exception {
            ItemStack stack = buildStack(entry);
            if (stack == null) {
                noItem++;
                return;
            }
            String name;
            try {
                name = stack.getDisplayName();
            } catch (Throwable t) {
                name = null;
            }

            Minecraft mc = Minecraft.getMinecraft();
            TextureManager textures = mc.getTextureManager();
            int[] withGlint = render(stack, Lights.GUI);
            long renderedAt = System.currentTimeMillis();
            boolean mayGlint = hasEffect(stack);
            boolean blank = false;
            ITextureObject realGlint = textures.getTexture(GLINT);
            try {
                int[] base = withGlint;
                if (mayGlint) {
                    // Same render with an invisible glint texture: any difference is the glint.
                    if (blankGlint == null) {
                        blankGlint = new DynamicTexture(1, 1);
                        blankGlint.updateDynamicTexture();
                    }
                    textures.loadTexture(GLINT, blankGlint);
                    blank = true;
                    base = render(stack, Lights.GUI);
                }
                if (!visible(base)) {
                    invisible++;
                    record(key, name, null);
                    return;
                }
                boolean hasGlint = mayGlint && !same(withGlint, base);

                List<int[]> extra = new ArrayList<int[]>();
                boolean isLit = false, hasT = false;
                int[] unlit = render(stack, Lights.UNLIT);
                if (!same(unlit, base)) {
                    int[] d = diffuseLayer(unlit, render(stack, Lights.LIGHT0), render(stack, Lights.LIGHT1));
                    int[] tex = render(stack, Lights.TEXTURE);
                    if (!hasGlint && reconstructs(base, unlit, d, tex)) {
                        isLit = true;
                        extra.add(d);
                        if (!same(tex, unlit)) {
                            hasT = true;
                            extra.add(tex);
                        }
                    }
                }
                // A stack that changes between two renders with no tick in between has a random or
                // clock-driven effect. Keep samples of it as they are and drop the lighting split above,
                // which compares renders and mistakes those changes for lighting. (Checked after the
                // lighting renders, so that the wait for the clock to move is mostly spent already.)
                Samples sampled = mayGlint ? null : randomSamples(stack, base, renderedAt);
                if (sampled != null) {
                    List<int[]> samples = sampled.frames;
                    String file = ClientItemStackIconRenderer.sha1(key).substring(0, 16) + ".png";
                    File strip = new File(outDir, file);
                    writeStrip(strip, samples);
                    if (sampled.drift && strip.length() > MAX_DRIFT_BYTES) {
                        // Shader noise barely compresses: past this, a still icon is the better trade.
                        samples = samples.subList(0, 1);
                        writeStrip(strip, samples);
                    }
                    StringBuilder json = new StringBuilder();
                    json.append("{\"name\":").append(jsonString(name)).append(",\"icon\":")
                        .append(jsonString("quest/" + file));
                    if (samples.size() > 1 && sampled.drift) {
                        json.append(",\"frames\":").append(samples.size()).append(",\"ticks\":[");
                        for (int i = 0; i < samples.size(); i++) json.append(i > 0 ? "," : "").append(DRIFT_TICKS);
                        json.append("],\"bounce\":1");
                        drifting++;
                        animated++;
                    } else if (samples.size() > 1) {
                        json.append(",\"frames\":").append(samples.size()).append(",\"random\":1");
                        random++;
                        animated++;
                    } else clockDriven++;
                    json.append('}');
                    manifest.put(key, json.toString());
                    rendered++;
                    return;
                }

                boolean baked = false;
                if (hasGlint && !isLit && !same(unlit, base)) {
                    // A lit item with a glint: the site can't relight under a glint, so keep this one baked.
                    hasGlint = false;
                    baked = true;
                    base = withGlint;
                }

                Lights setup = isLit ? Lights.UNLIT : Lights.GUI;
                List<int[]> frames = new ArrayList<int[]>();
                List<Integer> ticks = new ArrayList<Integer>();
                List<int[]> guiFrames = isLit ? new ArrayList<int[]>() : null;
                frames.add(isLit ? unlit : base);
                ticks.add(Integer.valueOf(1));
                // A baked glint moves with time, which would look like an animation.
                if (!baked) recordAnimation(stack, setup, frames, ticks, guiFrames);
                if (isLit && frames.size() > 1) {
                    // The light layer comes from the first frame. If the item moves (Transcendent Metal
                    // spins), its lighting changes from frame to frame: keep the lit frames instead.
                    int[] d = extra.get(0);
                    boolean holds = true;
                    for (int i = 0; i < frames.size() && holds; i++) {
                        int[] cap = hasT ? scaledTexture(extra.get(1), frames.get(0), frames.get(i)) : frames.get(i);
                        holds = reconstructs(guiFrames.get(i), frames.get(i), d, cap);
                    }
                    if (!holds) {
                        isLit = false;
                        hasT = false;
                        extra.clear();
                        frames.clear();
                        frames.addAll(guiFrames);
                    }
                }

                List<int[]> layers = new ArrayList<int[]>(frames);
                layers.addAll(extra);
                if (frames.size() > 1 && layerSize(layers) * layers.size() > MAX_STRIP_HEIGHT) {
                    // Browsers (and the site's relighting canvas) refuse images this tall: keep it still.
                    tooLong++;
                    frames.subList(1, frames.size()).clear();
                    ticks.subList(1, ticks.size()).clear();
                    layers = new ArrayList<int[]>(frames);
                    layers.addAll(extra);
                }
                String file = ClientItemStackIconRenderer.sha1(key).substring(0, 16) + ".png";
                writeStrip(new File(outDir, file), layers);

                StringBuilder json = new StringBuilder();
                json.append("{\"name\":").append(jsonString(name)).append(",\"icon\":").append(jsonString("quest/" + file));
                if (frames.size() > 1) {
                    json.append(",\"frames\":").append(frames.size()).append(",\"ticks\":[");
                    for (int i = 0; i < ticks.size(); i++) json.append(i > 0 ? "," : "").append(ticks.get(i));
                    json.append(']');
                    animated++;
                }
                if (isLit) {
                    json.append(",\"lit\":1");
                    lit++;
                }
                if (hasT) json.append(",\"t\":1");
                if (hasGlint) {
                    json.append(",\"glint\":1");
                    glint++;
                }
                json.append('}');
                manifest.put(key, json.toString());
                rendered++;
            } finally {
                if (blank && realGlint != null) textures.loadTexture(GLINT, realGlint);
                else if (blank) textures.loadTexture(GLINT, new SimpleTexture(GLINT));
            }
        }

        private void record(String key, String name, String icon) {
            manifest.put(key, "{\"name\":" + jsonString(name) + (icon != null ? ",\"icon\":" + jsonString(icon) : "") + "}");
        }

        private void writeManifest() {
            File file = new File(outDir, "manifest.json");
            try (Writer writer = new OutputStreamWriter(new java.io.FileOutputStream(file), "UTF-8")) {
                writer.write("{\n");
                int i = 0;
                for (Map.Entry<String, String> e : manifest.entrySet()) {
                    writer.write((i++ > 0 ? ",\n" : "") + jsonString(e.getKey()) + ":" + e.getValue());
                }
                writer.write("\n}\n");
            } catch (Throwable t) {
                GtnhCalcOracleMod.LOG.error("Could not write the quest stack manifest.", t);
            }
        }
    }

    // ---------------------------------------------------------------- animation

    /**
     * Steps the game one tick at a time (texture animations and GregTech's animation counter). If the
     * stack changes within a few ticks, renders tick by tick until the first frames come round again
     * (up to {@link #ANIMATION_MAX_TICKS}) and keeps each distinct frame of that loop with its length.
     * Replaces the single frame in {@code frames} when animated.
     */
    private static void recordAnimation(
        ItemStack stack, Lights setup, List<int[]> frames, List<Integer> ticks, List<int[]> guiFrames)
        throws Exception {
        // Render before every tick. GTNH only advances the animations of textures drawn since the
        // last tick, so ticks without a render in between would leave a frame out of step.
        for (int i = 0; i < ANIMATION_PROBE_TICKS; i++) {
            tickGame();
            render(stack, setup);
        }
        tickGame();
        int[] probe = render(stack, setup);
        if (same(probe, frames.get(0))) return;

        List<int[]> seq = new ArrayList<int[]>();
        List<Integer> hashes = new ArrayList<Integer>();
        List<int[]> gui = new ArrayList<int[]>();
        int period = -1;
        for (int i = 0; i < ANIMATION_MAX_TICKS + LOOP_CHECK_MAX && period < 0; i++) {
            tickGame();
            int[] f = render(stack, setup);
            seq.add(f);
            hashes.add(Integer.valueOf(java.util.Arrays.hashCode(f)));
            if (guiFrames != null) gui.add(render(stack, Lights.GUI));
            period = loopEndingAt(seq, hashes, i);
        }
        if (period < 0) {
            // GregTech's spin turns 3.5 degrees a tick, so it comes round only every 102.86 ticks and
            // never closes on a whole tick. Record one turn in even steps of GregTech's counter instead.
            if (!recordSpin(stack, setup, seq, gui, guiFrames != null)) return;
            period = seq.size();
            ticks.clear();
            frames.clear();
            frames.addAll(seq);
            for (int i = 0; i < period; i++) ticks.add(Integer.valueOf(1));
            if (guiFrames != null) {
                guiFrames.clear();
                guiFrames.addAll(gui);
            }
            return;
        }
        List<int[]> outFrames = new ArrayList<int[]>();
        List<int[]> outGui = new ArrayList<int[]>();
        List<Integer> outTicks = new ArrayList<Integer>();
        for (int i = 0; i < period; i++) {
            int[] f = seq.get(i);
            boolean repeat = !outFrames.isEmpty() && same(outFrames.get(outFrames.size() - 1), f)
                && (guiFrames == null || same(outGui.get(outGui.size() - 1), gui.get(i)));
            if (repeat) {
                int last = outTicks.size() - 1;
                outTicks.set(last, Integer.valueOf(outTicks.get(last).intValue() + 1));
            } else {
                outFrames.add(f);
                if (guiFrames != null) outGui.add(gui.get(i));
                outTicks.add(Integer.valueOf(1));
            }
        }
        if (outFrames.size() < 2 || outFrames.size() > MAX_ANIMATION_FRAMES) return;
        frames.clear();
        frames.addAll(outFrames);
        ticks.clear();
        ticks.addAll(outTicks);
        if (guiFrames != null) {
            guiFrames.clear();
            guiFrames.addAll(outGui);
        }
    }

    /**
     * If the stack changes when only GregTech's counter moves, renders {@link #SPIN_FRAMES} frames over
     * one turn of the spin (360 / 3.5 counter ticks) into {@code seq} (and GUI-lit ones into {@code gui})
     * and returns true. The frames are one game tick apart on the site, which is 0.1% slow.
     */
    private static boolean recordSpin(ItemStack stack, Lights setup, List<int[]> seq, List<int[]> gui, boolean withGui)
        throws Exception {
        if (gtAnimationTick == null || gtRenderTickTime == null) return false;
        long base = gtAnimationTick.getLong(gtClient);
        int[] first = render(stack, setup);
        setGtCounter(base, 1.0);
        boolean moves = !same(first, render(stack, setup));
        setGtCounter(base, 0.0);
        if (!moves) return false;
        seq.clear();
        gui.clear();
        double step = 360.0 / SPIN_DEGREES_PER_TICK / SPIN_FRAMES;
        for (int n = 0; n < SPIN_FRAMES; n++) {
            setGtCounter(base, n * step);
            seq.add(render(stack, setup));
            if (withGui) gui.add(render(stack, Lights.GUI));
        }
        setGtCounter(base, 0.0);
        return true;
    }

    private static void setGtCounter(long base, double offset) throws Exception {
        long whole = (long) Math.floor(offset);
        gtAnimationTick.setLong(gtClient, base + whole);
        gtRenderTickTime.setFloat(gtClient, (float) (offset - whole));
    }

    /** The site's texture cap for a later frame: T scaled by how that frame's colour compares with the first's. */
    private static int[] scaledTexture(int[] tex, int[] first, int[] frame) {
        int[] out = new int[tex.length];
        for (int i = 0; i < tex.length; i++) {
            int v = 0xFF000000;
            for (int c = 0; c <= 16; c += 8) {
                int t = (tex[i] >> c) & 255, f = (first[i] >> c) & 255, u = (frame[i] >> c) & 255;
                v |= Math.min(255, f == 0 ? t : t * u / f) << c;
            }
            out[i] = v;
        }
        return out;
    }

    /**
     * Ticks compared to accept a loop of p ticks: a whole period, but at least 16 and at most 48. A
     * cell's small window onto an animated fluid repeats a frame now and then, so a short check would
     * take a repeat inside the loop for its end.
     */
    private static final int LOOP_CHECK_MIN = 16;
    private static final int LOOP_CHECK_MAX = 48;

    private static int loopCheck(int p) {
        return Math.min(Math.max(p, LOOP_CHECK_MIN), LOOP_CHECK_MAX);
    }

    /**
     * The loop period p whose check completes with tick {@code i}: ticks p .. p + c - 1 equal ticks
     * 0 .. c - 1, with c = loopCheck(p). -1 if none.
     */
    private static int loopEndingAt(List<int[]> seq, List<Integer> hashes, int i) {
        int[] candidates = { i - LOOP_CHECK_MIN + 1, (i + 1) % 2 == 0 ? (i + 1) / 2 : -1, i - LOOP_CHECK_MAX + 1 };
        for (int p : candidates) {
            if (p < 2 || p + loopCheck(p) - 1 != i) continue;
            boolean loops = true;
            for (int j = 0; j < loopCheck(p) && loops; j++) {
                loops = hashes.get(j).intValue() == hashes.get(p + j).intValue() && same(seq.get(j), seq.get(p + j));
            }
            if (loops) return p;
        }
        return -1;
    }

    /** Renders of a stack that changes by itself: samples to pick from at random, or a stretch of a drift. */
    private static final class Samples {
        final List<int[]> frames;
        final boolean drift;

        Samples(List<int[]> frames, boolean drift) {
            this.frames = frames;
            this.drift = drift;
        }
    }

    /**
     * Renders the stack again, {@link #RANDOM_CHECK_MS} after {@code first} and without advancing
     * the game. Null if nothing changed. Otherwise {@link #RANDOM_FRAMES} renders taken
     * {@link #RANDOM_FRAME_SPACING_MS} apart: when they jump about (Infinity's random pulse,
     * Six-Phased Copper's glitch), all of them, for the site to pick from at random. When they drift
     * smoothly with the clock (the Universium and cosmic shaders, which loop only every few minutes),
     * {@link #DRIFT_FRAMES} renders {@link #DRIFT_TICKS} ticks apart instead, which the site plays
     * forwards and back.
     */
    private static Samples randomSamples(ItemStack stack, int[] first, long firstAt) throws Exception {
        long wait = firstAt + RANDOM_CHECK_MS - System.currentTimeMillis();
        if (wait > 0) sleep(wait);
        int[] again = render(stack, Lights.GUI);
        if (same(again, first)) return null;
        List<int[]> out = new ArrayList<int[]>();
        out.add(first);
        out.add(again);
        while (out.size() < RANDOM_FRAMES) {
            sleep(RANDOM_FRAME_SPACING_MS);
            out.add(render(stack, Lights.GUI));
        }
        long near = differingPixels(out.get(0), out.get(1)), far = 0;
        for (int k = RANDOM_FRAMES / 2; k < RANDOM_FRAMES; k++) far += differingPixels(out.get(0), out.get(k));
        far /= RANDOM_FRAMES - RANDOM_FRAMES / 2;
        if (far > 2 * Math.max(near, 16L)) {
            List<int[]> drift = new ArrayList<int[]>();
            long start = System.currentTimeMillis();
            for (int i = 0; i < DRIFT_FRAMES; i++) {
                long due = start + i * DRIFT_TICKS * 50L - System.currentTimeMillis();
                if (due > 0) sleep(due);
                drift.add(render(stack, Lights.GUI));
            }
            return new Samples(drift, true);
        }
        return new Samples(out, false);
    }

    private static void sleep(long ms) throws InterruptedException {
        long start = System.nanoTime();
        Thread.sleep(ms);
        sleepNanos += System.nanoTime() - start;
    }

    private static long differingPixels(int[] a, int[] b) {
        long n = 0;
        for (int i = 0; i < a.length; i++) {
            int x = a[i], y = b[i];
            if (x == y) continue;
            for (int c = 0; c <= 24; c += 8) {
                if (Math.abs(((x >>> c) & 255) - ((y >>> c) & 255)) > 8) {
                    n++;
                    break;
                }
            }
        }
        return n;
    }

    // GregTech's own animation counter (GTClient.mAnimationTick), which its item renderers read through
    // getAnimationRenderTicks(): Transcendent Metal's spin, Prismatic Naquadah's and Gaia Spirit's colours.
    private static Object gtClient;
    private static java.lang.reflect.Field gtAnimationTick;
    private static java.lang.reflect.Field gtRenderTickTime;
    private static boolean gtLookedUp;

    /** One game tick for everything an item render can animate with. */
    private static void tickGame() {
        long start = System.nanoTime();
        try {
            tickGameUntimed();
        } finally {
            tickNanos += System.nanoTime() - start;
            ticks++;
        }
    }

    private static void tickGameUntimed() {
        Minecraft.getMinecraft().getTextureManager().tick();
        if (!gtLookedUp) {
            gtLookedUp = true;
            try {
                gtClient = Class.forName("gregtech.GTMod").getMethod("clientProxy").invoke(null);
                for (Class<?> c = gtClient.getClass(); c != null && gtAnimationTick == null; c = c.getSuperclass()) {
                    try {
                        gtAnimationTick = c.getDeclaredField("mAnimationTick");
                        gtAnimationTick.setAccessible(true);
                        gtRenderTickTime = c.getDeclaredField("renderTickTime");
                        gtRenderTickTime.setAccessible(true);
                        gtRenderTickTime.setFloat(gtClient, 0F);
                    } catch (NoSuchFieldException ignored) {
                        // keep looking in the superclass
                    }
                }
            } catch (Throwable t) {
                GtnhCalcOracleMod.LOG.warn("GregTech's animation counter is not reachable; its effects stay still: " + t);
                gtAnimationTick = null;
            }
        }
        if (gtAnimationTick != null) {
            try {
                gtAnimationTick.setLong(gtClient, gtAnimationTick.getLong(gtClient) + 1L);
            } catch (Throwable ignored) {
                gtAnimationTick = null;
            }
        }
    }

    // ---------------------------------------------------------------- lighting layers

    /** Diffuse factor of each GUI item light per pixel, from the single-light renders and the unlit one. */
    private static int[] diffuseLayer(int[] unlit, int[] light0, int[] light1) {
        int[] out = new int[unlit.length];
        for (int i = 0; i < unlit.length; i++) {
            int u = unlit[i];
            if ((u >>> 24) == 0) continue;
            int c = brightestChannelShift(u);
            int uc = (u >> c) & 255;
            int d0 = uc == 0 ? 0 : Math.min(255, Math.round(((light0[i] >> c) & 255) * 255F / uc));
            int d1 = uc == 0 ? 0 : Math.min(255, Math.round(((light1[i] >> c) & 255) * 255F / uc));
            out[i] = 0xFF000000 | (d0 << 16) | (d1 << 8);
        }
        return out;
    }

    private static int brightestChannelShift(int argb) {
        int r = (argb >> 16) & 255, g = (argb >> 8) & 255, b = argb & 255;
        return r >= g && r >= b ? 16 : g >= b ? 8 : 0;
    }

    /**
     * Checks that min(T, U * (0.4 + 0.6 * (D0 + D1))) gives back the GUI render, i.e. that the item is
     * lit only by the fixed GUI lights. Renderers that set up their own lighting fail this and keep
     * their ordinary icon.
     */
    private static boolean reconstructs(int[] gui, int[] unlit, int[] d, int[] tex) {
        long error = 0;
        int counted = 0, bad = 0;
        for (int i = 0; i < gui.length; i++) {
            if ((gui[i] >>> 24) == 0) continue;
            float light = 0.4F + 0.6F * (((d[i] >> 16) & 255) + ((d[i] >> 8) & 255)) / 255F;
            for (int c = 0; c <= 16; c += 8) {
                int expect = Math.min((tex[i] >> c) & 255, Math.round(((unlit[i] >> c) & 255) * light));
                int diff = Math.abs(expect - ((gui[i] >> c) & 255));
                error += diff;
                counted++;
                if (diff > 16) bad++;
            }
        }
        return counted > 0 && error <= 3L * counted && bad * 50 <= counted;
    }

    // ---------------------------------------------------------------- rendering

    /** Renders one stack the way the in-game GUI does, with the given lights, into ARGB pixels (top row first). */
    private static int[] render(ItemStack stack, Lights lights) {
        long start = System.nanoTime();
        try {
            int[] pixels = renderUntimed(stack, lights, 0F);
            if (IconPixels.anyPartlyTransparent(pixels)) {
                // See IconPixels.restoreOpacity: solid blocks with a blended layer read back see-through.
                IconPixels.restoreOpacity(pixels, renderUntimed(stack, lights, 1F));
                renders++;
            }
            return pixels;
        } finally {
            renderNanos += System.nanoTime() - start;
            renders++;
        }
    }

    private static int[] renderUntimed(ItemStack stack, Lights lights, float background) {
        Minecraft mc = Minecraft.getMinecraft();
        if (framebuffer == null) {
            framebuffer = new Framebuffer(SIZE, SIZE, true);
            readback = BufferUtils.createByteBuffer(SIZE * SIZE * 4);
        }
        boolean projectionPushed = false, modelViewPushed = false;
        try {
            ClientItemStackIconRenderer.resetTessellator();
            framebuffer.bindFramebuffer(true);
            GL11.glViewport(0, 0, SIZE, SIZE);
            GL11.glClearColor(background, background, background, 0F);
            GL11.glClear(GL11.GL_COLOR_BUFFER_BIT | GL11.GL_DEPTH_BUFFER_BIT);
            GL11.glClearColor(0F, 0F, 0F, 0F);
            GL11.glMatrixMode(GL11.GL_PROJECTION);
            GL11.glPushMatrix();
            projectionPushed = true;
            GL11.glLoadIdentity();
            GL11.glOrtho(0D, CANVAS, CANVAS, 0D, 1000D, 3000D);
            GL11.glMatrixMode(GL11.GL_MODELVIEW);
            GL11.glPushMatrix();
            modelViewPushed = true;
            GL11.glLoadIdentity();
            GL11.glTranslatef(0F, 0F, -2000F);

            ClientItemStackIconRenderer.forceNearestFiltering(mc);
            RenderHelper.enableGUIStandardItemLighting();
            setLights(lights);
            GL11.glEnable(GL12.GL_RESCALE_NORMAL);
            codechicken.nei.guihook.GuiContainerManager.drawItem(ITEM_XY, ITEM_XY, stack);
            RenderHelper.disableStandardItemLighting();
            GL11.glDisable(GL12.GL_RESCALE_NORMAL);
            ClientItemStackIconRenderer.resetTessellator();
            GL11.glFlush();
            readback.clear();
            GL11.glReadPixels(0, 0, SIZE, SIZE, GL11.GL_RGBA, GL11.GL_UNSIGNED_BYTE, readback);
        } finally {
            RenderHelper.disableStandardItemLighting();
            GL11.glDisable(GL12.GL_RESCALE_NORMAL);
            ClientItemStackIconRenderer.resetTessellator();
            if (modelViewPushed) {
                GL11.glMatrixMode(GL11.GL_MODELVIEW);
                GL11.glPopMatrix();
            }
            if (projectionPushed) {
                GL11.glMatrixMode(GL11.GL_PROJECTION);
                GL11.glPopMatrix();
            }
            GL11.glMatrixMode(GL11.GL_MODELVIEW);
            framebuffer.unbindFramebuffer();
        }
        return IconPixels.argbFromRgba(readback, SIZE, SIZE);
    }

    /** Light parameters on top of the GUI item lighting (positions are kept, only strengths change). */
    private static void setLights(Lights lights) {
        if (lights == Lights.GUI) return;
        float ambient = lights == Lights.UNLIT ? 1F : lights == Lights.TEXTURE ? 64F : 0F;
        GL11.glLightModel(GL11.GL_LIGHT_MODEL_AMBIENT, color(ambient));
        GL11.glLight(GL11.GL_LIGHT0, GL11.GL_DIFFUSE, color(lights == Lights.LIGHT0 ? 1F : 0F));
        GL11.glLight(GL11.GL_LIGHT1, GL11.GL_DIFFUSE, color(lights == Lights.LIGHT1 ? 1F : 0F));
    }

    private static FloatBuffer color(float v) {
        LIGHT_BUFFER.clear();
        LIGHT_BUFFER.put(v).put(v).put(v).put(1F);
        LIGHT_BUFFER.flip();
        return LIGHT_BUFFER;
    }

    private static boolean hasEffect(ItemStack stack) {
        try {
            return stack.hasEffect(0) || stack.hasEffect(1);
        } catch (Throwable t) {
            return false;
        }
    }

    private static boolean same(int[] a, int[] b) {
        return java.util.Arrays.equals(a, b);
    }

    private static boolean visible(int[] px) {
        for (int p : px) {
            if ((p >>> 24) != 0) return !ClientItemStackIconRenderer.looksLikeMissingTexture(px);
        }
        return false;
    }

    /** Writes the layers as one vertical strip, at the smallest size that keeps every pixel (see the class notes). */
    private static void writeStrip(File file, List<int[]> layers) throws Exception {
        long start = System.nanoTime();
        int out = layerSize(layers);
        int[] strip = new int[out * out * layers.size()];
        for (int i = 0; i < layers.size(); i++) {
            int[] layer = IconPixels.shrink(layers.get(i), SIZE, out);
            System.arraycopy(layer, 0, strip, i * out * out, out * out);
        }
        PngWriter.write(strip, out, out * layers.size(), file);
        writeNanos += System.nanoTime() - start;
    }

    /** Side of the layers as stored: the smallest that keeps every pixel. */
    private static int layerSize(List<int[]> layers) {
        int step = 1;
        while (SIZE / (step * 2) >= CANVAS && SIZE % (step * 2) == 0 && uniformBlocks(layers, step * 2)) step *= 2;
        return SIZE / step;
    }

    /** Whether every step x step block of every layer is one colour (fully transparent pixels count as equal). */
    private static boolean uniformBlocks(List<int[]> layers, int step) {
        for (int[] px : layers) {
            if (!IconPixels.uniformBlocks(px, SIZE, step)) return false;
        }
        return true;
    }

    // ---------------------------------------------------------------- stacks from BetterQuesting JSON

    private static ItemStack buildStack(JsonObject entry) {
        Object item = Item.itemRegistry.getObject(entry.get("id").getAsString());
        if (!(item instanceof Item)) return null;
        ItemStack stack = new ItemStack((Item) item, 1, entry.has("dmg") ? entry.get("dmg").getAsInt() : 0);
        if (entry.has("tag")) {
            JsonElement tag = JsonParser.parseString(entry.get("tag").getAsString());
            if (tag.isJsonObject()) stack.setTagCompound(compound(tag.getAsJsonObject()));
        }
        return stack;
    }

    /** Port of BetterQuesting's NBTConverter.JSONtoNBT_Object for its typed keys ("name:type"). */
    static NBTTagCompound compound(JsonObject json) {
        NBTTagCompound tag = new NBTTagCompound();
        for (Map.Entry<String, JsonElement> e : json.entrySet()) {
            String key = e.getKey();
            String name = key;
            byte type = 0;
            int colon = key.lastIndexOf(':');
            if (colon >= 0) {
                try {
                    type = Byte.parseByte(key.substring(colon + 1));
                    name = key.substring(0, colon);
                } catch (NumberFormatException ignored) {
                    type = 0;
                }
            }
            tag.setTag(name, element(e.getValue(), type));
        }
        return tag;
    }

    private static NBTBase element(JsonElement json, byte declared) {
        byte type = declared > 0 ? declared : guessType(json);
        switch (type) {
            case 1:
                if (json.isJsonPrimitive() && json.getAsJsonPrimitive().isBoolean()) {
                    return new NBTTagByte((byte) (json.getAsBoolean() ? 1 : 0));
                }
                return new NBTTagByte(json.getAsNumber().byteValue());
            case 2:
                return new NBTTagShort(json.getAsNumber().shortValue());
            case 3:
                return new NBTTagInt(json.getAsNumber().intValue());
            case 4:
                return new NBTTagLong(json.getAsNumber().longValue());
            case 5:
                return new NBTTagFloat(json.getAsNumber().floatValue());
            case 6:
                return new NBTTagDouble(json.getAsNumber().doubleValue());
            case 7: {
                JsonArray array = json.getAsJsonArray();
                byte[] values = new byte[array.size()];
                for (int i = 0; i < values.length; i++) values[i] = array.get(i).getAsByte();
                return new NBTTagByteArray(values);
            }
            case 8:
                return new NBTTagString(json.getAsString());
            case 9: {
                NBTTagList list = new NBTTagList();
                if (json.isJsonArray()) {
                    for (JsonElement x : json.getAsJsonArray()) list.appendTag(element(x, (byte) 0));
                } else if (json.isJsonObject()) {
                    for (Map.Entry<String, JsonElement> e : json.getAsJsonObject().entrySet()) {
                        String key = e.getKey();
                        byte t = 0;
                        int colon = key.lastIndexOf(':');
                        if (colon >= 0) {
                            try {
                                t = Byte.parseByte(key.substring(colon + 1));
                            } catch (NumberFormatException ignored) {
                                t = 0;
                            }
                        }
                        list.appendTag(element(e.getValue(), t));
                    }
                }
                return list;
            }
            case 10:
                return json.isJsonObject() ? compound(json.getAsJsonObject()) : new NBTTagCompound();
            case 11: {
                JsonArray array = json.getAsJsonArray();
                int[] values = new int[array.size()];
                for (int i = 0; i < values.length; i++) values[i] = array.get(i).getAsInt();
                return new NBTTagIntArray(values);
            }
            default:
                return new NBTTagString(json.isJsonPrimitive() ? json.getAsString() : json.toString());
        }
    }

    private static byte guessType(JsonElement json) {
        if (json.isJsonPrimitive()) {
            JsonPrimitive p = json.getAsJsonPrimitive();
            if (p.isBoolean()) return 1;
            if (p.isNumber()) return p.getAsString().contains(".") ? (byte) 6 : (byte) 4;
            return 8;
        }
        return json.isJsonArray() ? (byte) 9 : (byte) 10;
    }

    private static String jsonString(String value) {
        if (value == null) return "null";
        StringBuilder out = new StringBuilder("\"");
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c == '"' || c == '\\') out.append('\\').append(c);
            else if (c < 0x20) out.append(String.format("\\u%04x", (int) c));
            else out.append(c);
        }
        return out.append('"').toString();
    }
}
