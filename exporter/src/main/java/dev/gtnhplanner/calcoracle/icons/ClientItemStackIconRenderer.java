package dev.gtnhplanner.calcoracle.icons;

import java.awt.image.BufferedImage;
import java.awt.Graphics2D;
import java.io.File;
import java.io.FileWriter;
import java.io.IOException;
import java.lang.reflect.Array;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

import javax.imageio.ImageIO;

import dev.gtnhplanner.calcoracle.GtnhCalcOracleMod;
import dev.gtnhplanner.calcoracle.StageManifest;
import dev.gtnhplanner.calcoracle.Stages;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.FontRenderer;
import net.minecraft.client.gui.GuiScreen;
import net.minecraft.client.renderer.RenderHelper;
import net.minecraft.client.renderer.RenderBlocks;
import net.minecraft.client.renderer.Tessellator;
import net.minecraft.client.renderer.entity.RenderItem;
import net.minecraft.client.renderer.texture.TextureMap;
import net.minecraft.client.shader.Framebuffer;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.util.ResourceLocation;
import net.minecraftforge.client.ForgeHooksClient;
import net.minecraftforge.oredict.OreDictionary;
import org.lwjgl.BufferUtils;
import org.lwjgl.opengl.GL11;
import org.lwjgl.opengl.GL12;

public final class ClientItemStackIconRenderer {

    private static final int ICON_SIZE = Integer.getInteger("gtnh.oracle.iconSize", 256);
    private static final int GUI_ICON_CANVAS_SIZE = 32;
    private static final boolean USE_NEI_RENDERER = "nei".equals(System.getProperty("gtnh.oracle.iconRenderer", "oracle"));
    private static final int GUI_ITEM_SIZE = 16;
    /** Time spent on icons per frame of the export screen. */
    static final long ICON_FRAME_BUDGET_MS = Long.getLong("gtnh.oracle.iconFrameBudgetMs", 250L);
    /**
     * Whether rendered icons are also kept in the cache directory and reused from it by a later run
     * (off with {@code -Dgtnh.oracle.iconCache=false}, as on CI, where nothing outlives the run).
     */
    static final boolean CACHE_ENABLED = !"false".equals(System.getProperty("gtnh.oracle.iconCache", "true"));
    private static long renderNanos;
    private static long processNanos;
    private static long writeNanos;
    private static final int ICON_PROGRESS_EVERY = Integer.getInteger("gtnh.oracle.iconProgressEvery", 256);
    private static final int MAX_RENDER_WARNINGS = Integer.getInteger("gtnh.oracle.maxIconRenderWarnings", 50);
    private static final Map<String, String> ICONS_BY_STACK_KEY = new LinkedHashMap<String, String>();
    private static final Map<String, ItemStack> PENDING_STACKS_BY_KEY = new LinkedHashMap<String, ItemStack>();
    private static final RenderItem RENDER_ITEM = new RenderItem();
    private static final RenderBlocks RENDER_BLOCKS = new RenderBlocks();
    private static int renderWarnings;

    private ClientItemStackIconRenderer() {}

    public static String lookupIcon(ItemStack stack) {
        return captureIcon(stack);
    }

    public static String captureIcon(ItemStack stack) {
        if (stack == null || stack.getItem() == null || stack.stackSize <= 0) {
            return null;
        }

        String key = stackKey(stack);
        if (ICONS_BY_STACK_KEY.containsKey(key)) {
            String value = ICONS_BY_STACK_KEY.get(key);
            return value != null && value.length() > 0 ? value : null;
        }

        try {
            ItemStack renderStack = renderableStack(stack);
            String renderKey = stackKey(renderStack);
            String filename = existingIconFilename(renderKey);
            if (filename == null) {
                filename = safeName(renderStack) + "-" + sha1(renderKey).substring(0, 12) + ".png";
                ICONS_BY_STACK_KEY.put(renderKey, filename);
                PENDING_STACKS_BY_KEY.put(renderKey, renderStack);
            }
            ICONS_BY_STACK_KEY.put(key, filename);
            return filename;
        } catch (Throwable t) {
            ICONS_BY_STACK_KEY.put(key, "");
            warnRenderFailure(stack, t);
            return null;
        }
    }

    private static ItemStack renderableStack(ItemStack stack) {
        ItemStack renderStack = stack.copy();
        renderStack.stackSize = 1;
        if (renderStack.getItemDamage() == OreDictionary.WILDCARD_VALUE) {
            renderStack.setItemDamage(0);
        }
        return renderStack;
    }

    private static String existingIconFilename(String key) {
        if (!ICONS_BY_STACK_KEY.containsKey(key)) {
            return null;
        }
        String value = ICONS_BY_STACK_KEY.get(key);
        return value != null && value.length() > 0 ? value : null;
    }

    public static void exportRegistryIconsThen(Runnable afterExport) {
        Minecraft minecraft = Minecraft.getMinecraft();
        if (minecraft == null) {
            afterExport.run();
            return;
        }

        GtnhCalcOracleMod.LOG.info("GTNH 1.7.10 icon exporter is ready for on-demand ItemStack rendering.");
        minecraft.displayGuiScreen(new IconExportScreen(afterExport));
    }

    public static void exportQueuedIconsThen(Runnable afterExport) {
        Minecraft minecraft = Minecraft.getMinecraft();
        if (minecraft == null) {
            afterExport.run();
            return;
        }

        minecraft.displayGuiScreen(new QueuedIconExportScreen(afterExport));
    }

    /** One off-screen framebuffer and readback buffer for every item render (created on first use). */
    private static Framebuffer iconFramebuffer;
    private static ByteBuffer iconReadback;

    /** The stack drawn as the GUI draws it, as ARGB pixels (top row first), ICON_SIZE square. */
    static int[] renderStackPixels(ItemStack stack) throws Exception {
        int[] pixels = renderStackPixels(stack, 0.0F);
        if (IconPixels.anyPartlyTransparent(pixels)) {
            IconPixels.restoreOpacity(pixels, renderStackPixels(stack, 1.0F));
        }
        return pixels;
    }

    /** The item alone, without the room around it: the middle half of the render, as small as it can be without loss. */
    public static BufferedImage itemImage(ItemStack stack) throws Exception {
        int[] all = renderStackPixels(renderableStack(stack));
        if (!IconPixels.anyVisible(all) || looksLikeMissingTexture(all)) return null;
        int side = ICON_SIZE / 2, from = ICON_SIZE / 4;
        int[] own = new int[side * side];
        for (int y = 0; y < side; y++) System.arraycopy(all, (y + from) * ICON_SIZE + from, own, y * side, side);
        int small = IconPixels.losslessSide(own, side, 16);
        int[] px = small == side ? own : IconPixels.shrink(own, side, small);
        BufferedImage image = new BufferedImage(small, small, BufferedImage.TYPE_INT_ARGB);
        image.setRGB(0, 0, small, small, px, 0, small);
        return image;
    }

    /** One render over a clear colour of grey level {@code background} (alpha 0). */
    private static int[] renderStackPixels(ItemStack stack, float background) throws Exception {
        Minecraft minecraft = Minecraft.getMinecraft();
        if (minecraft == null || minecraft.getTextureManager() == null) {
            throw new IllegalStateException("Minecraft client is not ready.");
        }

        if (iconFramebuffer == null) {
            iconFramebuffer = new Framebuffer(ICON_SIZE, ICON_SIZE, true);
            iconReadback = BufferUtils.createByteBuffer(ICON_SIZE * ICON_SIZE * 4);
        }
        Framebuffer framebuffer = iconFramebuffer;
        ByteBuffer buffer = iconReadback;
        boolean projectionPushed = false;
        boolean modelViewPushed = false;

        try {
            resetTessellator();
            framebuffer.bindFramebuffer(true);

            GL11.glViewport(0, 0, ICON_SIZE, ICON_SIZE);
            GL11.glClearColor(background, background, background, 0.0F);
            GL11.glClear(GL11.GL_COLOR_BUFFER_BIT | GL11.GL_DEPTH_BUFFER_BIT);
            GL11.glClearColor(0.0F, 0.0F, 0.0F, 0.0F);

            GL11.glMatrixMode(GL11.GL_PROJECTION);
            GL11.glPushMatrix();
            projectionPushed = true;
            GL11.glLoadIdentity();
            GL11.glOrtho(0.0D, GUI_ICON_CANVAS_SIZE, GUI_ICON_CANVAS_SIZE, 0.0D, 1000.0D, 3000.0D);

            GL11.glMatrixMode(GL11.GL_MODELVIEW);
            GL11.glPushMatrix();
            modelViewPushed = true;
            GL11.glLoadIdentity();
            GL11.glTranslatef(0.0F, 0.0F, -2000.0F);

            forceNearestFiltering(minecraft);
            RenderHelper.enableGUIStandardItemLighting();
            GL11.glEnable(GL12.GL_RESCALE_NORMAL);
            FontRenderer fontRenderer = stack.getItem().getFontRenderer(stack);
            if (fontRenderer == null) {
                fontRenderer = minecraft.fontRenderer;
            }
            int itemX = (GUI_ICON_CANVAS_SIZE - GUI_ITEM_SIZE) / 2;
            int itemY = (GUI_ICON_CANVAS_SIZE - GUI_ITEM_SIZE) / 2;
            if (USE_NEI_RENDERER) {
                // Draw through NEI's item panel routine, which sets up GL state the way the in-game GUI does
                // (including the enchantment glint).
                codechicken.nei.guihook.GuiContainerManager.drawItem(itemX, itemY, stack);
            } else if (
                !ForgeHooksClient
                    .renderInventoryItem(RENDER_BLOCKS, minecraft.getTextureManager(), stack, true, 0.0F, itemX, itemY)
            ) {
                RENDER_ITEM.renderItemIntoGUI(
                    fontRenderer,
                    minecraft.getTextureManager(),
                    stack,
                    itemX,
                    itemY
                );
            }
            RenderHelper.disableStandardItemLighting();
            GL11.glDisable(GL12.GL_RESCALE_NORMAL);
            resetTessellator();
            GL11.glFlush();

            buffer.clear();
            GL11.glReadPixels(0, 0, ICON_SIZE, ICON_SIZE, GL11.GL_RGBA, GL11.GL_UNSIGNED_BYTE, buffer);
        } finally {
            RenderHelper.disableStandardItemLighting();
            GL11.glDisable(GL12.GL_RESCALE_NORMAL);
            resetTessellator();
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

        return IconPixels.argbFromRgba(buffer, ICON_SIZE, ICON_SIZE);
    }

    /**
     * The game samples item and block textures with GL_NEAREST, so texels stay sharp however large the
     * item is drawn. On the export runner the block atlas came out linearly filtered (anisotropic
     * filtering or a texture mod), which blurs 3D blocks at icon resolution, so set it back before
     * every render.
     */
    static void forceNearestFiltering(Minecraft minecraft) {
        ResourceLocation[] atlases = { TextureMap.locationBlocksTexture, TextureMap.locationItemsTexture };
        for (ResourceLocation atlas : atlases) {
            minecraft.getTextureManager().bindTexture(atlas);
            GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_MIN_FILTER, GL11.GL_NEAREST);
            GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_MAG_FILTER, GL11.GL_NEAREST);
            // GL_TEXTURE_MAX_ANISOTROPY_EXT; an error here only means the extension is missing.
            GL11.glTexParameterf(GL11.GL_TEXTURE_2D, 0x84FE, 1.0F);
            GL11.glGetError();
        }
    }

    private static int[] renderWithContainerBaseIfNeeded(ItemStack stack, int[] overlay) {
        if (!shouldRenderContainerBase(stack)) {
            return overlay;
        }

        try {
            int[] base = renderContainerBasePixels(stack);
            if (base == null) {
                return overlay;
            }

            // Composited with Java2D as before (source over), so the result is the same to the bit.
            BufferedImage combined = new BufferedImage(ICON_SIZE, ICON_SIZE, BufferedImage.TYPE_INT_ARGB);
            Graphics2D graphics = combined.createGraphics();
            try {
                graphics.drawImage(toImage(base), 0, 0, null);
                graphics.drawImage(toImage(overlay), 0, 0, null);
            } finally {
                graphics.dispose();
            }
            return combined.getRGB(0, 0, ICON_SIZE, ICON_SIZE, null, 0, ICON_SIZE);
        } catch (Throwable ignored) {
            return overlay;
        }
    }

    private static BufferedImage toImage(int[] argb) {
        BufferedImage image = new BufferedImage(ICON_SIZE, ICON_SIZE, BufferedImage.TYPE_INT_ARGB);
        image.setRGB(0, 0, ICON_SIZE, ICON_SIZE, argb, 0, ICON_SIZE);
        return image;
    }

    private static int[] renderContainerBasePixels(ItemStack stack) throws Exception {
        if (isCapsuleStack(stack)) {
            ItemStack capsuleBase = new ItemStack(stack.getItem(), 1, 0);
            int[] capsule = renderStackPixels(capsuleBase);
            if (IconPixels.anyVisible(capsule) && !looksLikeMissingTexture(capsule)) {
                return capsule;
            }
        }

        Item emptyCellItem = (Item) Item.itemRegistry.getObject("IC2:itemCellEmpty");
        return emptyCellItem == null ? null : renderStackPixels(new ItemStack(emptyCellItem, 1, 0));
    }

    private static boolean shouldRenderContainerBase(ItemStack stack) {
        String displayName;
        try {
            displayName = String.valueOf(stack.getDisplayName());
        } catch (Throwable ignored) {
            return false;
        }

        if (
            (!displayName.endsWith(" Cell") && !displayName.endsWith(" Capsule"))
                || "Empty Cell".equals(displayName)
                || "Empty Capsule".equals(displayName)
        ) {
            return false;
        }

        String registryName = String.valueOf(Item.itemRegistry.getNameForObject(stack.getItem()));
        return registryName.startsWith("gregtech:")
            || registryName.startsWith("IC2:")
            || registryName.startsWith("miscutils:")
            || registryName.startsWith("bartworks:");
    }

    private static boolean isCapsuleStack(ItemStack stack) {
        try {
            return String.valueOf(stack.getDisplayName()).endsWith(" Capsule");
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static final class IconExportScreen extends GuiScreen {

        private final Runnable afterExport;
        private boolean done;

        private IconExportScreen(Runnable afterExport) {
            this.afterExport = afterExport;
        }

        @Override
        public void drawScreen(int mouseX, int mouseY, float partialTicks) {
            if (done) {
                return;
            }
            done = true;
            writeIconMap();
            GtnhCalcOracleMod.LOG.info("GTNH 1.7.10 icon exporter finished initialisation.");
            mc.displayGuiScreen(null);
            afterExport.run();
        }
    }

    private static final class QueuedIconExportScreen extends GuiScreen {

        private final Runnable afterExport;
        private final Iterator<Map.Entry<String, ItemStack>> iterator;
        private final int total;
        private int processed;
        private int rendered;
        private int cacheHits;
        private int skipped;
        private boolean finished, rechecking;

        private final long startedAt = System.nanoTime();

        private QueuedIconExportScreen(Runnable afterExport) {
            this.afterExport = afterExport;
            this.iterator = PENDING_STACKS_BY_KEY.entrySet().iterator();
            this.total = PENDING_STACKS_BY_KEY.size();
            StageManifest.mark("itemIconsStarted");
            GtnhCalcOracleMod.LOG.info(
                "GTNH 1.7.10 item icon batch started: "
                    + total
                    + " queued, size "
                    + ICON_SIZE
                    + "px, "
                    + ICON_FRAME_BUDGET_MS
                    + " ms per frame."
            );
        }

        @Override
        public void drawScreen(int mouseX, int mouseY, float partialTicks) {
            if (finished) {
                return;
            }
            try {
                drawBatch();
            } catch (Throwable t) {
                // Thrown out of drawScreen it would crash the game: fail this stage, go on to the quest pass.
                finished = true;
                resetTessellator();
                StageManifest.failed(Stages.Stage.ITEMS.id, "item icon pass: " + t);
                questPassThen(afterExport);
            }
        }

        private void drawBatch() {
            // As many icons as fit in the frame budget rather than a fixed count: every frame in
            // between also draws the game behind this screen, so fewer, fuller frames waste less.
            long frameStart = System.nanoTime();
            AnimatedStacks.newFrame();
            if (rechecking) {
                if (AnimatedStacks.recheckCustomRenderers(ICON_FRAME_BUDGET_MS * 1000000L)) {
                    finished = true;
                    finish();
                }
                return;
            }
            while (iterator.hasNext() && System.nanoTime() - frameStart < ICON_FRAME_BUDGET_MS * 1000000L) {
                Map.Entry<String, ItemStack> entry = iterator.next();
                processed++;
                try {
                    MaterializedIconResult result = materializeIcon(entry.getKey(), entry.getValue());
                    if (result == MaterializedIconResult.RENDERED) {
                        rendered++;
                    } else if (result == MaterializedIconResult.CACHE_HIT) {
                        cacheHits++;
                    } else {
                        skipped++;
                    }
                } catch (Throwable t) {
                    skipped++;
                    ICONS_BY_STACK_KEY.put(entry.getKey(), "");
                    warnRenderFailure(entry.getValue(), t);
                }

                if (processed % ICON_PROGRESS_EVERY == 0 || processed == total) {
                    GtnhCalcOracleMod.LOG.info(
                        "GTNH item icon progress "
                            + processed
                            + "/"
                            + total
                            + " (rendered "
                            + rendered
                            + ", cache "
                            + cacheHits
                            + ", skipped "
                            + skipped
                            + ", "
                            + (System.nanoTime() - startedAt) / 1000000000L
                            + " s)."
                    );
                }
            }

            if (!iterator.hasNext()) {
                writeIconMap();
                // Next frames: the custom-rendered stacks again, to see which of them move.
                rechecking = true;
            }
        }

        private void finish() {
            GtnhCalcOracleMod.LOG.info(
                "GTNH item icon batch finished: rendered "
                    + rendered
                    + ", cache "
                    + cacheHits
                    + ", skipped "
                    + skipped
                    + " in "
                    + (System.nanoTime() - startedAt) / 1000000000L
                    + " s (render "
                    + renderNanos / 1000000000L
                    + " s, checks and shrinking "
                    + processNanos / 1000000000L
                    + " s, handing to the PNG writer "
                    + writeNanos / 1000000000L
                    + " s; the rest is the frames in between)."
            );
            ClientFluidStackIconRenderer.exportQueuedIconsThen(new Runnable() {
                @Override
                public void run() {
                    questPassThen(afterExport);
                }
            });
        }
    }

    /** The quest stack pass after the item and fluid icons (or after either failed), then afterExport. */
    static void questPassThen(final Runnable afterExport) {
        QuestStackIconExporter.exportThen(Stages.current().has(Stages.Stage.QUESTS), new Runnable() {
            @Override
            public void run() {
                Minecraft.getMinecraft().displayGuiScreen(null);
                afterExport.run();
            }
        });
    }

    private enum MaterializedIconResult {
        RENDERED,
        CACHE_HIT,
        SKIPPED
    }

    private static MaterializedIconResult materializeIcon(String key, ItemStack stack) throws Exception {
        String filename = ICONS_BY_STACK_KEY.get(key);
        if (filename == null || filename.length() == 0) {
            return MaterializedIconResult.SKIPPED;
        }

        File outDir = iconDir();
        if (!outDir.exists() && !outDir.mkdirs()) {
            return MaterializedIconResult.SKIPPED;
        }

        File outFile = new File(outDir, filename);
        if (outFile.isFile()) {
            return MaterializedIconResult.SKIPPED;
        }

        File cachedFile = cacheFileForKey(key, filename);
        if (CACHE_ENABLED && cachedFile.isFile()) {
            if (isUsableCachedIcon(cachedFile)) {
                Files.copy(cachedFile.toPath(), outFile.toPath(), StandardCopyOption.REPLACE_EXISTING);
                return MaterializedIconResult.CACHE_HIT;
            }
            cachedFile.delete();
        }
        File legacyCachedFile = cacheFile(filename);
        if (CACHE_ENABLED && legacyCachedFile.isFile()) {
            if (isUsableCachedIcon(legacyCachedFile)) {
                Files.copy(legacyCachedFile.toPath(), outFile.toPath(), StandardCopyOption.REPLACE_EXISTING);
                Files.copy(legacyCachedFile.toPath(), cachedFile.toPath(), StandardCopyOption.REPLACE_EXISTING);
                return MaterializedIconResult.CACHE_HIT;
            }
            legacyCachedFile.delete();
        }

        long start = System.nanoTime();
        AnimatedStacks.beforeRender();
        int[] pixels = renderStackPixels(stack);
        AnimatedStacks.afterRender(stack, pixels);
        long rendered = System.nanoTime();
        applyMissingItemTint(stack, pixels);
        int[] single = pixels;
        pixels = renderWithContainerBaseIfNeeded(stack, pixels);
        if (pixels != single) AnimatedStacks.newFrame();
        if (!IconPixels.anyVisible(pixels) || looksLikeMissingTexture(pixels)) {
            ICONS_BY_STACK_KEY.put(key, "");
            renderNanos += rendered - start;
            processNanos += System.nanoTime() - rendered;
            return MaterializedIconResult.SKIPPED;
        }
        // Stored at the smallest size that loses nothing (nearest-neighbour enlarging gives back the
        // full render exactly), as the quest stack icons are; the site draws icons point-sampled.
        int side = IconPixels.losslessSide(pixels, ICON_SIZE, GUI_ICON_CANVAS_SIZE);
        int[] stored = IconPixels.shrink(pixels, ICON_SIZE, side);
        long processed = System.nanoTime();
        PngWriter.write(stored, side, side, outFile, CACHE_ENABLED ? cachedFile : null);
        renderNanos += rendered - start;
        processNanos += processed - rendered;
        writeNanos += System.nanoTime() - processed;
        return MaterializedIconResult.RENDERED;
    }

    private static boolean isUsableCachedIcon(File file) {
        try {
            BufferedImage image = ImageIO.read(file);
            return image != null && imageHasVisiblePixels(image) && !isMissingTexture(image);
        } catch (Throwable ignored) {
            return false;
        }
    }

    static boolean imageHasVisiblePixels(BufferedImage image) {
        for (int y = 0; y < image.getHeight(); y++) {
            for (int x = 0; x < image.getWidth(); x++) {
                if (((image.getRGB(x, y) >>> 24) & 255) > 0) {
                    return true;
                }
            }
        }
        return false;
    }

    private static boolean isMissingTexture(BufferedImage image) {
        int[] argb = image.getRGB(0, 0, image.getWidth(), image.getHeight(), null, 0, image.getWidth());
        return looksLikeMissingTexture(argb);
    }

    /**
     * Whether a render shows Minecraft's missing texture: the magenta (0xF800F8) and black checker
     * board, so about half magenta and half black. Counting magenta alone also rejected items that
     * really are magenta (Blood Magic's Purpura incense, Botania's Pixie Dust).
     */
    static boolean looksLikeMissingTexture(int[] argb) {
        int shown = 0, magenta = 0, black = 0;
        for (int value : argb) {
            if ((value >>> 24) == 0) {
                continue;
            }
            shown++;
            int red = (value >> 16) & 255;
            int green = (value >> 8) & 255;
            int blue = value & 255;
            if (red >= 200 && green <= 40 && blue >= 200) {
                magenta++;
            } else if (red <= 24 && green <= 24 && blue <= 24) {
                black++;
            }
        }
        return shown > 0 && magenta * 4 >= shown && black * 4 >= shown && (magenta + black) * 10 >= shown * 9;
    }

    private static void applyMissingItemTint(ItemStack stack, int[] pixels) {
        int color = stackTintColor(stack);
        if (color < 0) {
            return;
        }

        if ((color & 0x00FFFFFF) == 0x00FFFFFF || !imageLooksUntinted(pixels)) {
            return;
        }

        int tintRed = (color >> 16) & 255;
        int tintGreen = (color >> 8) & 255;
        int tintBlue = color & 255;

        for (int i = 0; i < pixels.length; i++) {
            int value = pixels[i];
            int alpha = (value >>> 24) & 255;
            if (alpha == 0) {
                continue;
            }

            int red = (((value >> 16) & 255) * tintRed) / 255;
            int green = (((value >> 8) & 255) * tintGreen) / 255;
            int blue = ((value & 255) * tintBlue) / 255;
            pixels[i] = (alpha << 24) | (red << 16) | (green << 8) | blue;
        }
    }

    private static boolean imageLooksUntinted(int[] pixels) {
        int visiblePixels = 0;
        int neutralPixels = 0;
        for (int value : pixels) {
            int alpha = (value >>> 24) & 255;
            if (alpha == 0) {
                continue;
            }

            visiblePixels++;
            int red = (value >> 16) & 255;
            int green = (value >> 8) & 255;
            int blue = value & 255;
            int max = Math.max(red, Math.max(green, blue));
            int min = Math.min(red, Math.min(green, blue));
            if (max - min <= 10) {
                neutralPixels++;
            }
        }

        return visiblePixels > 0 && (double) neutralPixels / (double) visiblePixels > 0.85D;
    }

    private static int stackTintColor(ItemStack stack) {
        int gregTechColor = gregTechMaterialColor(stack);
        if (gregTechColor >= 0) {
            return gregTechColor;
        }

        try {
            return stack.getItem().getColorFromItemStack(stack, 0) & 0x00FFFFFF;
        } catch (Throwable ignored) {
            return -1;
        }
    }

    private static int gregTechMaterialColor(ItemStack stack) {
        Object item = stack.getItem();
        Class<?> type = item.getClass();
        while (type != null) {
            int methodColor = gregTechMaterialColorFromMethod(item, type, stack);
            if (methodColor >= 0) {
                return methodColor;
            }

            int fieldColor = gregTechMaterialColorFromField(item, type, stack.getItemDamage());
            if (fieldColor >= 0) {
                return fieldColor;
            }
            type = type.getSuperclass();
        }

        return -1;
    }

    private static int gregTechMaterialColorFromMethod(Object item, Class<?> type, ItemStack stack) {
        String[] methodNames = new String[] { "getRGBa", "getRGBA" };
        for (String methodName : methodNames) {
            try {
                Method method = type.getDeclaredMethod(methodName, ItemStack.class);
                method.setAccessible(true);
                int color = colorFromRgbArray(method.invoke(item, stack));
                if (color >= 0) {
                    return color;
                }
            } catch (Throwable ignored) {
            }
        }

        return -1;
    }

    private static int gregTechMaterialColorFromField(Object item, Class<?> type, int meta) {
        try {
            Field field = type.getDeclaredField("mRGBa");
            field.setAccessible(true);
            Object table = field.get(item);
            if (table == null || !table.getClass().isArray() || meta < 0 || meta >= Array.getLength(table)) {
                return -1;
            }

            return colorFromRgbArray(Array.get(table, meta));
        } catch (Throwable ignored) {
            return -1;
        }
    }

    private static int colorFromRgbArray(Object value) {
        if (value == null || !value.getClass().isArray() || Array.getLength(value) < 3) {
            return -1;
        }

        int red = colorChannel(Array.get(value, 0));
        int green = colorChannel(Array.get(value, 1));
        int blue = colorChannel(Array.get(value, 2));
        if (red < 0 || green < 0 || blue < 0) {
            return -1;
        }

        return (red << 16) | (green << 8) | blue;
    }

    private static int colorChannel(Object value) {
        if (!(value instanceof Number)) {
            return -1;
        }
        int channel = ((Number) value).intValue();
        return Math.max(0, Math.min(255, channel));
    }

    static File iconDir() {
        String configured = System.getProperty("gtnh.oracle.iconDir");
        if (configured != null && configured.trim().length() > 0) {
            return new File(configured);
        }
        return new File(Minecraft.getMinecraft().mcDataDir, "GTNH-Calc-Oracle-Rendered-Icons");
    }

    static File cacheDir() {
        String configured = System.getProperty("gtnh.oracle.iconCacheDir");
        if (configured != null && configured.trim().length() > 0) {
            return new File(configured);
        }
        return new File(iconDir(), ".cache-" + ICON_SIZE);
    }

    static File cacheFile(String filename) {
        return new File(cacheDir(), filename);
    }

    static File cacheFileForKey(String key, String defaultFilename) {
        try {
            return new File(cacheDir(), "stack-" + sha1(key) + ".png");
        } catch (Throwable t) {
            return cacheFile(defaultFilename);
        }
    }

    static void resetTessellator() {
        String[] fieldNames = new String[] { "isDrawing", "field_78415_z" };
        for (String fieldName : fieldNames) {
            try {
                Field isDrawing = Tessellator.class.getDeclaredField(fieldName);
                isDrawing.setAccessible(true);
                if (isDrawing.getBoolean(Tessellator.instance)) {
                    isDrawing.setBoolean(Tessellator.instance, false);
                }
                return;
            } catch (Throwable ignored) {
            }
        }
    }

    private static void warnRenderFailure(ItemStack stack, Throwable throwable) {
        renderWarnings++;
        StageManifest.partFailed("items/item-icons", stack + ": " + throwable);
        if (renderWarnings <= MAX_RENDER_WARNINGS || renderWarnings % 1000 == 0) {
            GtnhCalcOracleMod.LOG.warn(
                "GTNH 1.7.10 icon exporter failed for "
                    + stack
                    + " ("
                    + renderWarnings
                    + " failures): "
                    + throwable.toString()
            );
        }
    }

    static void writeIconMap() {
        File file = new File(iconDir(), "icon-map.json");
        FileWriter writer = null;
        try {
            writer = new FileWriter(file);
            writer.write("{\n");
            int index = 0;
            for (Map.Entry<String, String> entry : ICONS_BY_STACK_KEY.entrySet()) {
                if (index > 0) {
                    writer.write(",\n");
                }
                writer.write("  \"" + jsonEscape(entry.getKey()) + "\": \"" + jsonEscape(entry.getValue()) + "\"");
                index++;
            }
            writer.write("\n}\n");
        } catch (IOException e) {
            GtnhCalcOracleMod.LOG.warn("Could not write GTNH icon map.", e);
        } finally {
            if (writer != null) {
                try {
                    writer.close();
                } catch (IOException ignored) {
                }
            }
        }
    }

    private static String stackKey(ItemStack stack) {
        String nbt = stack.hasTagCompound() ? stack.getTagCompound().toString() : "";
        return String.valueOf(Item.itemRegistry.getNameForObject(stack.getItem()))
            + "@" + stack.getItemDamage()
            + "#" + nbt;
    }

    private static String safeName(ItemStack stack) {
        String raw;
        try {
            raw = String.valueOf(stack.getDisplayName());
        } catch (Throwable t) {
            raw = String.valueOf(Item.itemRegistry.getNameForObject(stack.getItem()));
        }
        String safe = raw.toLowerCase().replaceAll("[^a-z0-9._-]+", "_").replaceAll("^_+|_+$", "");
        return safe.length() > 0 ? safe.substring(0, Math.min(safe.length(), 60)) : "item";
    }

    static String sha1(String value) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-1");
        byte[] bytes = digest.digest(value.getBytes("UTF-8"));
        StringBuilder builder = new StringBuilder();
        for (byte b : bytes) {
            builder.append(String.format("%02x", b & 255));
        }
        return builder.toString();
    }

    private static String jsonEscape(String value) {
        return String.valueOf(value)
            .replace("\\", "\\\\")
            .replace("\"", "\\\"")
            .replace("\n", "\\n")
            .replace("\r", "\\r");
    }
}
