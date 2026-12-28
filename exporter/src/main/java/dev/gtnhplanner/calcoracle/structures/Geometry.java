package dev.gtnhplanner.calcoracle.structures;

import cpw.mods.fml.common.Loader;
import cpw.mods.fml.common.ModContainer;
import dev.gtnhplanner.calcoracle.GtnhCalcOracleMod;
import dev.gtnhplanner.calcoracle.books.BookFiles;
import net.minecraft.block.Block;
import net.minecraft.block.BlockLiquid;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.RenderBlocks;
import net.minecraft.client.renderer.Tessellator;
import net.minecraft.client.renderer.entity.RenderManager;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.client.renderer.texture.ITextureObject;
import net.minecraft.client.renderer.texture.ITickableTextureObject;
import net.minecraft.client.renderer.texture.TextureAtlasSprite;
import net.minecraft.client.renderer.texture.TextureManager;
import net.minecraft.client.renderer.texture.TextureMap;
import net.minecraft.client.renderer.tileentity.TileEntityRendererDispatcher;
import net.minecraft.client.renderer.tileentity.TileEntitySpecialRenderer;
import net.minecraft.client.resources.data.AnimationMetadataSection;
import net.minecraft.entity.EntityLivingBase;
import net.minecraft.tileentity.TileEntity;
import net.minecraft.util.IIcon;
import net.minecraft.util.ResourceLocation;
import net.minecraft.world.World;
import net.minecraftforge.client.ForgeHooksClient;
import net.minecraftforge.fluids.Fluid;
import net.minecraftforge.fluids.IFluidBlock;
import org.lwjgl.BufferUtils;
import org.lwjgl.opengl.GL11;
import org.lwjgl.opengl.GL30;

import java.awt.image.BufferedImage;
import java.io.File;
import java.io.InputStream;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.ByteBuffer;
import java.nio.FloatBuffer;
import java.nio.IntBuffer;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

import javax.imageio.ImageIO;

/**
 * Captures each block as the game tessellates it, in place (neighbours as built, every face drawn, no smooth light),
 * through GTNHLib's capturing tessellator; fluids as still fluid blocks; tile entity renderers through GL feedback with
 * the texture each one binds. Sprites come from the block atlas or the bound picture, frames and timing from the sprite;
 * the art of KEPT_OUT mods and of unknown files only as a mean colour. Client time held at 0 so runs repeat. Runs on the
 * client thread.
 */
final class Geometry {

    private static final float FEEDBACK_RANGE = 8f;
    private static final int FEEDBACK_SIZE = 1024;
    private static final float[] SHADE = { 0.5f, 1f, 0.8f, 0.8f, 0.6f, 0.6f };

    final MeshFiles.Shared shared = new MeshFiles.Shared();
    private final Map<String, MeshFiles.Mesh> meshes = new HashMap<String, MeshFiles.Mesh>();
    private final Map<TextureAtlasSprite, String> spriteIds = new IdentityHashMap<TextureAtlasSprite, String>();

    private Method startCapturing, stopCapturing, clearQuads, getX, getY, getZ, getU, getV, getColor;
    private int atlasTexture, atlasW, atlasH, fbo;
    private Object[] grid;
    private int gridW;
    private Map<String, Set<String>> filesByPath;
    private Map<Long, String> keptArt;
    private FloatBuffer feedback;
    private boolean feedbackBroken;
    private final Map<ResourceLocation, String> pictures = new HashMap<ResourceLocation, String>();
    private Field[] clock;

    final Map<String, Integer> missing = new TreeMap<String, Integer>();
    final Map<String, Integer> failures = new TreeMap<String, Integer>();
    final Map<String, Integer> withheld = new TreeMap<String, Integer>();
    /** Tile entity classes whose renderer gave shapes, and how often. */
    final Map<String, Integer> rendererShapes = new TreeMap<String, Integer>();
    int captured, tesrShapes, tesrNothing, clamped, noSprite;

    /** Throws when GTNHLib's capturing tessellator or the block atlas can't be read. */
    void setUp() throws Exception {
        try {
            Class<?> manager = Class.forName("com.gtnewhorizon.gtnhlib.client.renderer.TessellatorManager");
            startCapturing = manager.getMethod("startCapturingAndGet");
            stopCapturing = manager.getMethod("stopCapturingToPooledQuads");
            clearQuads = startCapturing.getReturnType().getMethod("clearQuads");
            Class<?> quad = Class.forName("com.gtnewhorizon.gtnhlib.client.renderer.cel.model.quad.ModelQuadView");
            getX = quad.getMethod("getX", int.class);
            getY = quad.getMethod("getY", int.class);
            getZ = quad.getMethod("getZ", int.class);
            getU = quad.getMethod("getTexU", int.class);
            getV = quad.getMethod("getTexV", int.class);
            getColor = quad.getMethod("getColor", int.class);
        } catch (ClassNotFoundException | NoSuchMethodException e) {
            throw new StructureFiles.Problem("GTNHLib's capturing tessellator isn't what the exporter knows: " + e.getMessage());
        }
        TextureMap map = Minecraft.getMinecraft().getTextureMapBlocks();
        atlasTexture = map.getGlTextureId();
        int was = GL11.glGetInteger(GL11.GL_TEXTURE_BINDING_2D);
        GL11.glBindTexture(GL11.GL_TEXTURE_2D, atlasTexture);
        atlasW = GL11.glGetTexLevelParameteri(GL11.GL_TEXTURE_2D, 0, GL11.GL_TEXTURE_WIDTH);
        atlasH = GL11.glGetTexLevelParameteri(GL11.GL_TEXTURE_2D, 0, GL11.GL_TEXTURE_HEIGHT);
        GL11.glBindTexture(GL11.GL_TEXTURE_2D, was);
        if (atlasW <= 0 || atlasH <= 0) throw new StructureFiles.Problem("the block atlas has no size");
        index(sprites(map));
        filesByPath = blockTextureFiles();
        keptArt = keptArt();
        GtnhCalcOracleMod.LOG.info("Structures geometry: block atlas {}x{}, {} texture files known, {} pictures of art kept out.",
            Integer.valueOf(atlasW), Integer.valueOf(atlasH), Integer.valueOf(filesByPath.size()), Integer.valueOf(keptArt.size()));
    }

    void tearDown() {
        if (fbo != 0) {
            try {
                GL30.glDeleteFramebuffers(fbo);
            } catch (Throwable ignored) {
                // gone with the game
            }
            fbo = 0;
        }
    }

    MeshFiles.Mesh mesh(String id) {
        return meshes.get(id);
    }

    /** The block at x, y, z as drawn there; a box in its colour when nothing is drawn. Returns the mesh id. */
    String capture(World world, int x, int y, int z) {
        Block block = world.getBlock(x, y, z);
        int meta = world.getBlockMetadata(x, y, z);
        holdClock(world);
        if (block instanceof BlockLiquid || block instanceof IFluidBlock) {
            List<MeshFiles.Quad> f = fluid(world, block, meta, x, y, z);
            if (f != null) {
                captured++;
                return register(new MeshFiles.Mesh(f));
            }
        }
        List<MeshFiles.Quad> quads = new ArrayList<MeshFiles.Quad>();
        Minecraft mc = Minecraft.getMinecraft();
        int ao = mc.gameSettings.ambientOcclusion;
        mc.gameSettings.ambientOcclusion = 0;
        try {
            RenderBlocks rb = new RenderBlocks(world);
            rb.renderAllFaces = true;
            for (int pass = 0; pass < 2; pass++) {
                if (!block.canRenderInPass(pass)) continue;
                ForgeHooksClient.setRenderPass(pass);
                Tessellator t = (Tessellator) startCapturing.invoke(null);
                List<?> got;
                try {
                    t.setTranslation(0, 0, 0);
                    t.startDrawingQuads();
                    rb.renderBlockByRenderType(block, x, y, z);
                } finally {
                    got = (List<?>) stopCapturing.invoke(null);
                }
                try {
                    for (Object q : got) quads.add(quad(q, x, y, z, pass));
                } finally {
                    clearQuads.invoke(t);
                }
            }
        } catch (Throwable t) {
            count(failures, StructureExporter.reason(t));
        } finally {
            ForgeHooksClient.setRenderPass(-1);
            mc.gameSettings.ambientOcclusion = ao;
        }
        TileEntity te = world.getTileEntity(x, y, z);
        if (te != null && TileEntityRendererDispatcher.instance.hasSpecialRenderer(te)) {
            List<MeshFiles.Quad> more = feedback(te, colour(block, meta));
            if (more.isEmpty()) {
                tesrNothing++;
            } else {
                tesrShapes++;
                count(rendererShapes, te.getClass().getSimpleName());
            }
            quads.addAll(more);
        }
        if (quads.isEmpty()) {
            count(missing, BookFiles.itemKey(String.valueOf(Block.blockRegistry.getNameForObject(block)), meta));
            quads = box(colour(block, meta));
        } else {
            captured++;
        }
        return register(new MeshFiles.Mesh(quads));
    }

    private String register(MeshFiles.Mesh m) {
        for (MeshFiles.Quad q : m.quads) if (q.clamped) clamped++;
        if (!meshes.containsKey(m.id)) meshes.put(m.id, m);
        return m.id;
    }

    private MeshFiles.Quad quad(Object q, int x, int y, int z, int pass) throws Exception {
        float[] xyz = new float[12], uv = new float[8];
        int[] rgba = new int[4];
        float cu = 0, cv = 0;
        for (int i = 0; i < 4; i++) {
            Integer v = Integer.valueOf(i);
            xyz[i * 3] = ((Float) getX.invoke(q, v)).floatValue() - x;
            xyz[i * 3 + 1] = ((Float) getY.invoke(q, v)).floatValue() - y;
            xyz[i * 3 + 2] = ((Float) getZ.invoke(q, v)).floatValue() - z;
            uv[i * 2] = ((Float) getU.invoke(q, v)).floatValue() * atlasW;
            uv[i * 2 + 1] = ((Float) getV.invoke(q, v)).floatValue() * atlasH;
            cu += uv[i * 2] / 4;
            cv += uv[i * 2 + 1] / 4;
            int c = ((Integer) getColor.invoke(q, v)).intValue();
            // The tessellator keeps colour as bytes r, g, b, a in memory order.
            rgba[i] = (c & 255) << 24 | ((c >> 8) & 255) << 16 | ((c >> 16) & 255) << 8 | (c >>> 24);
        }
        TextureAtlasSprite s = spriteAt(cu, cv);
        String id = null;
        if (s != null) {
            id = spriteId(s);
            for (int i = 0; i < 4; i++) {
                uv[i * 2] = (uv[i * 2] - s.getOriginX()) / s.getIconWidth();
                uv[i * 2 + 1] = (uv[i * 2 + 1] - s.getOriginY()) / s.getIconHeight();
            }
        } else {
            noSprite++;
            java.util.Arrays.fill(uv, 0f);
        }
        return new MeshFiles.Quad(xyz, uv, rgba, id, pass);
    }

    // ------------------------------------------------------------------------------------- tile entity renderers

    /** The renderer's shapes through GL feedback, in the block's colour times what the renderer set; empty when it gives none. */
    private List<MeshFiles.Quad> feedback(TileEntity te, int tint) {
        List<MeshFiles.Quad> out = new ArrayList<MeshFiles.Quad>();
        if (feedbackBroken) return out;
        TileEntityRendererDispatcher d = TileEntityRendererDispatcher.instance;
        TileEntitySpecialRenderer r = d.getSpecialRenderer(te);
        if (r == null) return out;
        Minecraft mc = Minecraft.getMinecraft();
        TextureManager realManager = mc.getTextureManager(), dispatcherManager = d.field_147553_e, entityManager = RenderManager.instance.renderEngine;
        Binding binding = new Binding(realManager);
        if (feedback == null) feedback = BufferUtils.createFloatBuffer(1 << 21);
        feedback.clear();
        IntBuffer viewport = BufferUtils.createIntBuffer(16);
        GL11.glGetInteger(GL11.GL_VIEWPORT, viewport);
        int n = 0;
        GL11.glMatrixMode(GL11.GL_PROJECTION);
        GL11.glPushMatrix();
        GL11.glLoadIdentity();
        GL11.glOrtho(-FEEDBACK_RANGE, FEEDBACK_RANGE, -FEEDBACK_RANGE, FEEDBACK_RANGE, -FEEDBACK_RANGE, FEEDBACK_RANGE);
        GL11.glMatrixMode(GL11.GL_MODELVIEW);
        GL11.glPushMatrix();
        GL11.glLoadIdentity();
        GL11.glPushAttrib(GL11.GL_ALL_ATTRIB_BITS);
        try {
            GL11.glViewport(0, 0, FEEDBACK_SIZE, FEEDBACK_SIZE);
            GL11.glDisable(GL11.GL_CULL_FACE);
            GL11.glFeedbackBuffer(GL11.GL_3D_COLOR_TEXTURE, feedback);
            GL11.glRenderMode(GL11.GL_FEEDBACK);
            mc.renderEngine = binding;
            d.field_147553_e = binding;
            RenderManager.instance.renderEngine = binding;
            // renderers that check where the viewer is (drawer contents) see it at the block
            EntityLivingBase eye = mc.renderViewEntity;
            double[] was = eye == null ? null : new double[] { eye.posX, eye.posY, eye.posZ, eye.prevPosX, eye.prevPosY, eye.prevPosZ,
                eye.lastTickPosX, eye.lastTickPosY, eye.lastTickPosZ };
            if (eye != null) {
                eye.posX = eye.prevPosX = eye.lastTickPosX = te.xCoord;
                eye.posY = eye.prevPosY = eye.lastTickPosY = te.yCoord + 0.5;
                eye.posZ = eye.prevPosZ = eye.lastTickPosZ = te.zCoord;
            }
            try {
                GL11.glPassThrough(-1);
                r.renderTileEntityAt(te, 0, 0, 0, 0f);
            } finally {
                if (was != null) {
                    eye.posX = was[0];
                    eye.posY = was[1];
                    eye.posZ = was[2];
                    eye.prevPosX = was[3];
                    eye.prevPosY = was[4];
                    eye.prevPosZ = was[5];
                    eye.lastTickPosX = was[6];
                    eye.lastTickPosY = was[7];
                    eye.lastTickPosZ = was[8];
                }
                mc.renderEngine = realManager;
                d.field_147553_e = dispatcherManager;
                RenderManager.instance.renderEngine = entityManager;
                n = GL11.glRenderMode(GL11.GL_RENDER);
            }
        } catch (Throwable t) {
            count(failures, "renderer: " + StructureExporter.reason(t));
        } finally {
            GL11.glPopAttrib();
            GL11.glMatrixMode(GL11.GL_PROJECTION);
            GL11.glPopMatrix();
            GL11.glMatrixMode(GL11.GL_MODELVIEW);
            GL11.glPopMatrix();
            GL11.glViewport(viewport.get(0), viewport.get(1), viewport.get(2), viewport.get(3));
            while (GL11.glGetError() != GL11.GL_NO_ERROR) {
                // left by the renderer or by feedback mode; cleared so the game's own checks don't see them
            }
        }
        if (n < 0) count(failures, "renderer: more than the feedback buffer holds");
        if (n <= 0) return out;
        float[] v = new float[n];
        feedback.position(0);
        feedback.get(v, 0, Math.min(n, feedback.remaining()));
        int i = 0;
        ResourceLocation bound = null;
        while (i < n) {
            int token = (int) v[i++];
            if (token == GL11.GL_POLYGON_TOKEN) {
                int count = (int) v[i++];
                float[][] corners = new float[count][];
                for (int k = 0; k < count && i + 11 <= n; k++, i += 11) corners[k] = java.util.Arrays.copyOfRange(v, i, i + 11);
                if (corners.length > 0 && corners[count - 1] == null) break;
                for (int k = 1; k + 1 < count; k += 2) {
                    int last = k + 2 < count ? k + 2 : k + 1;
                    MeshFiles.Quad q = fromFeedback(new float[][] { corners[0], corners[k], corners[k + 1], corners[last] }, tint, bound);
                    out.add(q);
                    if (q.sprite != null) out.add(q.reversed());
                }
            } else if (token == GL11.GL_PASS_THROUGH_TOKEN) {
                int k = Math.round(v[i++]);
                bound = k >= 0 && k < binding.bound.size() ? binding.bound.get(k) : null;
            } else if (token == GL11.GL_POINT_TOKEN || token == GL11.GL_BITMAP_TOKEN || token == GL11.GL_DRAW_PIXEL_TOKEN || token == GL11.GL_COPY_PIXEL_TOKEN) {
                i += 11;
            } else if (token == GL11.GL_LINE_TOKEN || token == GL11.GL_LINE_RESET_TOKEN) {
                i += 22;
            } else {
                feedbackBroken = true;
                count(failures, "renderer: unknown feedback token " + token);
                break;
            }
        }
        return out;
    }

    private MeshFiles.Quad fromFeedback(float[][] c, int tint, ResourceLocation bound) {
        float[] xyz = new float[12], uv = new float[8];
        for (int k = 0; k < 4; k++) {
            float[] p = c[k];
            xyz[k * 3] = (p[0] / FEEDBACK_SIZE * 2 - 1) * FEEDBACK_RANGE;
            xyz[k * 3 + 1] = (p[1] / FEEDBACK_SIZE * 2 - 1) * FEEDBACK_RANGE;
            xyz[k * 3 + 2] = -(p[2] * 2 - 1) * FEEDBACK_RANGE;
            float q = p[10] == 0 ? 1 : p[10];
            uv[k * 2] = p[7] / q;
            uv[k * 2 + 1] = p[8] / q;
        }
        String sprite = null;
        boolean flatUv = true;
        for (int k = 1; k < 4; k++) flatUv &= uv[k * 2] == uv[0] && uv[k * 2 + 1] == uv[1];
        // model skins come through feedback with no texture coordinates; those stay in the renderer's colour
        if (bound != null && !flatUv) {
            if (bound.equals(TextureMap.locationBlocksTexture)) {
                float cu = 0, cv = 0;
                for (int k = 0; k < 4; k++) {
                    cu += uv[k * 2] * atlasW / 4;
                    cv += uv[k * 2 + 1] * atlasH / 4;
                }
                TextureAtlasSprite s = spriteAt(cu, cv);
                if (s != null) {
                    sprite = spriteId(s);
                    for (int k = 0; k < 4; k++) {
                        uv[k * 2] = (uv[k * 2] * atlasW - s.getOriginX()) / s.getIconWidth();
                        uv[k * 2 + 1] = (uv[k * 2 + 1] * atlasH - s.getOriginY()) / s.getIconHeight();
                    }
                }
            } else {
                sprite = picture(bound);
            }
        }
        if (sprite == null) java.util.Arrays.fill(uv, 0f);
        int base = sprite == null ? tint : 0xFFFFFFFF;
        int[] rgba = new int[4];
        for (int k = 0; k < 4; k++) {
            int col = 0;
            for (int ch = 0; ch < 4; ch++) col = col << 8 | Math.max(0, Math.min(255, Math.round(((base >>> (24 - ch * 8)) & 255) * c[k][3 + ch])));
            rgba[k] = col;
        }
        return new MeshFiles.Quad(xyz, uv, rgba, sprite, (rgba[0] & 255) < 255 ? 1 : 0);
    }

    /** A whole picture a renderer binds (a model's skin) as one sprite; null when it can't be read. */
    private String picture(ResourceLocation at) {
        if (pictures.containsKey(at)) return pictures.get(at);
        String id = null;
        try (InputStream in = Minecraft.getMinecraft().getResourceManager().getResource(at).getInputStream()) {
            BufferedImage image = ImageIO.read(in);
            if (image != null && image.getWidth() <= 1024 && image.getHeight() <= 1024) {
                int w = image.getWidth(), h = image.getHeight();
                int[] argb = image.getRGB(0, 0, w, h, null, 0, w);
                String name = at.getResourceDomain() + ":" + at.getResourcePath();
                MeshFiles.Sprite sprite = MeshFiles.sprite(name, w, h, new int[][] { argb }, null, MeshFiles.withheld(name, owners(name), like(argb, w, h)));
                shared.sprite(sprite);
                MeshFiles.Sprite kept = shared.sprites.get(sprite.id);
                if (kept.withheld != null && sprite.withheld != null) count(withheld, kept.withheld);
                id = sprite.id;
            }
        } catch (Exception e) {
            count(failures, "renderer picture: " + StructureExporter.reason(e));
        }
        pictures.put(at, id);
        return id;
    }

    /** Hands every texture on to the game's own and marks in the feedback which one each shape after it uses. */
    private static final class Binding extends TextureManager {

        final TextureManager real;
        final List<ResourceLocation> bound = new ArrayList<ResourceLocation>();

        Binding(TextureManager real) {
            super(Minecraft.getMinecraft().getResourceManager());
            this.real = real;
        }

        @Override
        public void bindTexture(ResourceLocation at) {
            real.bindTexture(at);
            int k = bound.indexOf(at);
            if (k < 0) {
                bound.add(at);
                k = bound.size() - 1;
            }
            GL11.glPassThrough(k);
        }

        @Override
        public ITextureObject getTexture(ResourceLocation at) {
            return real.getTexture(at);
        }

        @Override
        public boolean loadTexture(ResourceLocation at, ITextureObject texture) {
            return real.loadTexture(at, texture);
        }

        @Override
        public ResourceLocation getResourceLocation(int type) {
            return real.getResourceLocation(type);
        }

        @Override
        public boolean loadTextureMap(ResourceLocation at, TextureMap map) {
            return real.loadTextureMap(at, map);
        }

        @Override
        public boolean loadTickableTexture(ResourceLocation at, ITickableTextureObject texture) {
            return real.loadTickableTexture(at, texture);
        }

        @Override
        public ResourceLocation getDynamicTextureLocation(String name, DynamicTexture texture) {
            return real.getDynamicTextureLocation(name, texture);
        }

        @Override
        public void deleteTexture(ResourceLocation at) {
            real.deleteTexture(at);
        }
    }

    /** Renderers turn with world time, the viewer's age or Botania's tick count; all held at 0 so two runs draw the same. */
    private void holdClock(World world) {
        Minecraft mc = Minecraft.getMinecraft();
        for (World w : new World[] { world, mc.theWorld }) {
            if (w == null) continue;
            w.getWorldInfo().incrementTotalWorldTime(0L);
            w.getWorldInfo().setWorldTime(0L);
        }
        if (mc.renderViewEntity != null) mc.renderViewEntity.ticksExisted = 0;
        if (mc.thePlayer != null) mc.thePlayer.ticksExisted = 0;
        if (clock == null) {
            List<Field> got = new ArrayList<Field>();
            try {
                Class<?> c = Class.forName("vazkii.botania.client.core.handler.ClientTickHandler");
                for (String name : new String[] { "ticksInGame", "partialTicks", "total" }) {
                    try {
                        Field f = c.getField(name);
                        if (java.lang.reflect.Modifier.isStatic(f.getModifiers())) got.add(f);
                    } catch (NoSuchFieldException ignored) {
                        // not in this version
                    }
                }
            } catch (Throwable ignored) {
                // no Botania
            }
            clock = got.toArray(new Field[0]);
        }
        for (Field f : clock) {
            try {
                if (f.getType() == int.class) f.setInt(null, 0);
                else if (f.getType() == float.class) f.setFloat(null, 0f);
                else if (f.getType() == double.class) f.setDouble(null, 0d);
            } catch (Throwable ignored) {
                // final or gone
            }
        }
    }

    // ------------------------------------------------------------------------------------- fluids

    private static final float[][] FACES = {
        { 0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1 }, { 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0 },
        { 0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0 }, { 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1 },
        { 0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0 }, { 1, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1 } };
    private static final int[][] SIDES = { { 0, -1, 0 }, { 0, 1, 0 }, { 0, 0, -1 }, { 0, 0, 1 }, { -1, 0, 0 }, { 1, 0, 0 } };

    /** A still fluid block in its still sprite, translucent: faces next to the same fluid left out; null without a sprite. */
    private List<MeshFiles.Quad> fluid(World world, Block block, int meta, int x, int y, int z) {
        IIcon icon;
        try {
            icon = block.getIcon(1, meta);
            if (!(icon instanceof TextureAtlasSprite) && block instanceof IFluidBlock) {
                Fluid f = ((IFluidBlock) block).getFluid();
                icon = f == null ? null : f.getStillIcon();
            }
        } catch (Throwable t) {
            return null;
        }
        if (!(icon instanceof TextureAtlasSprite)) return null;
        String sprite = spriteId((TextureAtlasSprite) icon);
        int colour = 0xFFFFFF;
        try {
            int c = block.getRenderColor(meta) & 0xFFFFFF;
            if (c == 0xFFFFFF && block instanceof IFluidBlock && ((IFluidBlock) block).getFluid() != null) c = ((IFluidBlock) block).getFluid().getColor() & 0xFFFFFF;
            colour = c;
        } catch (Throwable ignored) {
            // white
        }
        boolean full = world.getBlock(x, y + 1, z) == block;
        float top = full ? 1f : 8f / 9f;
        List<MeshFiles.Quad> out = new ArrayList<MeshFiles.Quad>();
        for (int f = 0; f < 6; f++) {
            int[] d = SIDES[f];
            if (world.getBlock(x + d[0], y + d[1], z + d[2]) == block) continue;
            float[] xyz = FACES[f].clone(), uv = new float[8];
            for (int k = 0; k < 4; k++) {
                if (xyz[k * 3 + 1] == 1) xyz[k * 3 + 1] = top;
                float px = xyz[k * 3], py = xyz[k * 3 + 1], pz = xyz[k * 3 + 2];
                uv[k * 2] = f < 2 ? px : f < 4 ? px : pz;
                uv[k * 2 + 1] = f < 2 ? pz : 1 - py;
            }
            int c = 0;
            for (int ch = 0; ch < 3; ch++) c = c << 8 | Math.round(((colour >>> (16 - ch * 8)) & 255) * SHADE[f]);
            c = c << 8 | 255;
            out.add(new MeshFiles.Quad(xyz, uv, new int[] { c, c, c, c }, sprite, 1));
        }
        return out;
    }

    // ------------------------------------------------------------------------------------- boxes and colours

    private static List<MeshFiles.Quad> box(int colour) {
        float[][] faces = {
            { 0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1 }, { 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0 },
            { 0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0 }, { 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1 },
            { 0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0 }, { 1, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1 } };
        List<MeshFiles.Quad> out = new ArrayList<MeshFiles.Quad>();
        for (int f = 0; f < 6; f++) {
            int c = 0;
            for (int ch = 0; ch < 3; ch++) c = c << 8 | Math.round(((colour >>> (24 - ch * 8)) & 255) * SHADE[f]);
            c = c << 8 | 255;
            out.add(new MeshFiles.Quad(faces[f], new float[8], new int[] { c, c, c, c }, null, 0));
        }
        return out;
    }

    /** The mean colour of the block's side, 0xRRGGBBAA; grey when it has none. */
    private int colour(Block block, int meta) {
        try {
            IIcon icon = block.getIcon(2, meta);
            if (icon instanceof TextureAtlasSprite) {
                String id = spriteId((TextureAtlasSprite) icon);
                MeshFiles.Sprite s = shared.sprites.get(id);
                if (s != null && s.avg != 0) return s.avg | 255;
            }
        } catch (Throwable ignored) {
            // no icon
        }
        return 0x808080FF;
    }

    // ------------------------------------------------------------------------------------- sprites

    @SuppressWarnings("unchecked")
    private static Collection<TextureAtlasSprite> sprites(TextureMap map) throws Exception {
        Collection<TextureAtlasSprite> best = Collections.emptyList();
        for (Class<?> c = map.getClass(); c != null; c = c.getSuperclass()) {
            for (Field f : c.getDeclaredFields()) {
                if (!Map.class.isAssignableFrom(f.getType())) continue;
                f.setAccessible(true);
                Object v = f.get(map);
                if (!(v instanceof Map) || ((Map<?, ?>) v).isEmpty()) continue;
                Object first = ((Map<?, ?>) v).values().iterator().next();
                if (first instanceof TextureAtlasSprite && ((Map<?, ?>) v).size() > best.size()) best = ((Map<?, TextureAtlasSprite>) v).values();
            }
        }
        if (best.isEmpty()) throw new StructureFiles.Problem("the block atlas's sprites weren't found");
        return best;
    }

    /** A grid of 16 px cells over the atlas, each with the sprites on it. */
    private void index(Collection<TextureAtlasSprite> sprites) {
        gridW = (atlasW + 15) / 16;
        grid = new Object[gridW * ((atlasH + 15) / 16)];
        for (TextureAtlasSprite s : sprites) {
            for (int cy = s.getOriginY() / 16; cy <= (s.getOriginY() + s.getIconHeight() - 1) / 16; cy++) {
                for (int cx = s.getOriginX() / 16; cx <= (s.getOriginX() + s.getIconWidth() - 1) / 16; cx++) {
                    int k = cy * gridW + cx;
                    if (k < 0 || k >= grid.length) continue;
                    Object[] was = (Object[]) grid[k];
                    Object[] now = was == null ? new Object[1] : java.util.Arrays.copyOf(was, was.length + 1);
                    now[now.length - 1] = s;
                    grid[k] = now;
                }
            }
        }
    }

    private TextureAtlasSprite spriteAt(float px, float py) {
        int cx = (int) Math.floor(px / 16), cy = (int) Math.floor(py / 16);
        if (cx < 0 || cy < 0 || cx >= gridW || cy * gridW + cx >= grid.length) return null;
        Object[] here = (Object[]) grid[cy * gridW + cx];
        if (here == null) return null;
        for (Object o : here) {
            TextureAtlasSprite s = (TextureAtlasSprite) o;
            if (px >= s.getOriginX() && px <= s.getOriginX() + s.getIconWidth() && py >= s.getOriginY() && py <= s.getOriginY() + s.getIconHeight()) return s;
        }
        return null;
    }

    private String spriteId(TextureAtlasSprite s) {
        String known = spriteIds.get(s);
        if (known != null) return known;
        int w = s.getIconWidth(), h = s.getIconHeight();
        int[][] frames = null;
        int[][] anim = null;
        if (s.getFrameCount() > 1) {
            try {
                frames = new int[s.getFrameCount()][];
                for (int k = 0; k < frames.length; k++) frames[k] = s.getFrameTextureData(k)[0].clone();
                anim = animation(s, frames.length);
            } catch (Throwable t) {
                frames = null;
                anim = null;
            }
        }
        if (frames == null) frames = new int[][] { atlasPixels(s.getOriginX(), s.getOriginY(), w, h) };
        String name = s.getIconName();
        MeshFiles.Sprite sprite = MeshFiles.sprite(name, w, h, frames, anim, MeshFiles.withheld(name, owners(name), like(frames[0], w, h)));
        shared.sprite(sprite);
        MeshFiles.Sprite kept = shared.sprites.get(sprite.id);
        if (kept.withheld != null && sprite.withheld != null) count(withheld, kept.withheld);
        spriteIds.put(s, sprite.id);
        return sprite.id;
    }

    private static int[][] animation(TextureAtlasSprite s, int frames) throws Exception {
        AnimationMetadataSection meta = null;
        for (Class<?> c = s.getClass(); c != null && meta == null; c = c.getSuperclass()) {
            for (Field f : c.getDeclaredFields()) {
                if (f.getType() != AnimationMetadataSection.class) continue;
                f.setAccessible(true);
                meta = (AnimationMetadataSection) f.get(s);
                break;
            }
        }
        if (meta == null) return null;
        int steps = meta.getFrameCount() == 0 ? frames : meta.getFrameCount();
        int[][] out = new int[steps][];
        for (int i = 0; i < steps; i++) {
            int frame = meta.getFrameCount() == 0 ? i : meta.getFrameIndex(i);
            int ticks = meta.getFrameCount() == 0 ? meta.getFrameTime() : meta.getFrameTimeSingle(i);
            out[i] = new int[] { frame, Math.max(1, ticks) };
        }
        return out;
    }

    /** ARGB of a part of the block atlas, read through a framebuffer that has the atlas as its colour. */
    private int[] atlasPixels(int x, int y, int w, int h) {
        int[] out = new int[w * h];
        int was = GL11.glGetInteger(GL30.GL_READ_FRAMEBUFFER_BINDING);
        try {
            if (fbo == 0) fbo = GL30.glGenFramebuffers();
            GL30.glBindFramebuffer(GL30.GL_READ_FRAMEBUFFER, fbo);
            GL30.glFramebufferTexture2D(GL30.GL_READ_FRAMEBUFFER, GL30.GL_COLOR_ATTACHMENT0, GL11.GL_TEXTURE_2D, atlasTexture, 0);
            GL11.glReadBuffer(GL30.GL_COLOR_ATTACHMENT0);
            GL11.glPixelStorei(GL11.GL_PACK_ALIGNMENT, 1);
            ByteBuffer b = BufferUtils.createByteBuffer(w * h * 4);
            GL11.glReadPixels(x, y, w, h, GL11.GL_RGBA, GL11.GL_UNSIGNED_BYTE, b);
            // A texture's first row is the picture's top, so no flip.
            for (int i = 0; i < out.length; i++) {
                int r = b.get() & 255, g = b.get() & 255, bl = b.get() & 255, a = b.get() & 255;
                out[i] = a << 24 | r << 16 | g << 8 | bl;
            }
        } catch (Throwable t) {
            count(failures, "atlas: " + StructureExporter.reason(t));
        } finally {
            GL30.glBindFramebuffer(GL30.GL_READ_FRAMEBUFFER, was);
            while (GL11.glGetError() != GL11.GL_NO_ERROR) {
                // as above
            }
        }
        return out;
    }

    // ------------------------------------------------------------------------------------- whose art

    /** The mods (lower-case) whose jars have a sprite's file: a block texture, or a file named whole (Angelica's CTM tiles). */
    private Set<String> owners(String spriteName) {
        int colon = spriteName.indexOf(':');
        String domain = colon < 0 ? "minecraft" : spriteName.substring(0, colon).toLowerCase(java.util.Locale.ROOT);
        String path = colon < 0 ? spriteName : spriteName.substring(colon + 1);
        Set<String> out = new HashSet<String>();
        for (String file : new String[] { "textures/blocks/" + path + ".png", path, path + ".png" }) {
            Set<String> mods = filesByPath.get("assets/" + domain + "/" + file);
            if (mods != null) out.addAll(mods);
        }
        // Angelica makes the CTM tiles a compact set leaves out from the five it has, in the same folder.
        int slash = path.lastIndexOf('/');
        if (out.isEmpty() && slash > 0 && path.startsWith("mcpatcher/")) {
            Set<String> mods = filesByPath.get("assets/" + domain + "/" + path.substring(0, slash + 1));
            if (mods != null) out.addAll(mods);
        }
        return out;
    }

    /** Every picture in the loaded mods' jars, and every folder with one (ending in /) -> the mods of that jar. */
    private static Map<String, Set<String>> blockTextureFiles() {
        Map<String, Set<String>> out = new HashMap<String, Set<String>>();
        for (Map.Entry<File, Set<String>> jar : jars().entrySet()) {
            try (ZipFile zip = new ZipFile(jar.getKey())) {
                for (Enumeration<? extends ZipEntry> all = zip.entries(); all.hasMoreElements();) {
                    String name = all.nextElement().getName();
                    if (!name.startsWith("assets/") || !name.endsWith(".png")) continue;
                    for (String key : new String[] { name, name.substring(0, name.lastIndexOf('/') + 1) }) {
                        Set<String> mods = out.get(key);
                        if (mods == null) out.put(key, mods = new HashSet<String>());
                        mods.addAll(jar.getValue());
                    }
                }
            } catch (Exception e) {
                GtnhCalcOracleMod.LOG.warn("Structures geometry: a mod's jar could not be read ({}).", e.getClass().getSimpleName());
            }
        }
        return out;
    }

    /** Each mod's jar with the lower-case ids of the mods in it. */
    private static Map<File, Set<String>> jars() {
        Map<File, Set<String>> out = new LinkedHashMap<File, Set<String>>();
        for (ModContainer mod : Loader.instance().getModList()) {
            File f = mod.getSource();
            if (f == null || !f.isFile()) continue;
            Set<String> ids = out.get(f);
            if (ids == null) out.put(f, ids = new HashSet<String>());
            ids.add(mod.getModId().toLowerCase(java.util.Locale.ROOT));
        }
        return out;
    }

    /** Hashes of every square (frame) of every picture in the jars of KEPT_OUT mods -> whose. */
    private static Map<Long, String> keptArt() {
        Map<Long, String> out = new HashMap<Long, String>();
        for (Map.Entry<File, Set<String>> jar : jars().entrySet()) {
            String by = null;
            for (Map.Entry<String, String> e : MeshFiles.KEPT_OUT.entrySet()) if (by == null && jar.getValue().contains(e.getKey())) by = e.getValue();
            if (by == null) continue;
            try (ZipFile zip = new ZipFile(jar.getKey())) {
                for (Enumeration<? extends ZipEntry> all = zip.entries(); all.hasMoreElements();) {
                    ZipEntry entry = all.nextElement();
                    if (!entry.getName().endsWith(".png")) continue;
                    BufferedImage image;
                    try (InputStream in = zip.getInputStream(entry)) {
                        image = ImageIO.read(in);
                    } catch (Exception e) {
                        continue;
                    }
                    if (image == null) continue;
                    int w = image.getWidth(), h = image.getHeight();
                    int side = h % w == 0 ? w : h;
                    for (int top = 0; top + side <= h; top += side) {
                        out.put(Long.valueOf(hash(image.getRGB(0, top, w, side, null, 0, w), w, side)), by);
                    }
                }
            } catch (Exception e) {
                GtnhCalcOracleMod.LOG.warn("Structures geometry: a jar of art kept out could not be read ({}).", e.getClass().getSimpleName());
            }
        }
        return out;
    }

    private String like(int[] frame, int w, int h) {
        return keptArt.get(Long.valueOf(hash(frame, w, h)));
    }

    private static long hash(int[] argb, int w, int h) {
        long x = 0xcbf29ce484222325L ^ ((long) w << 32 | h);
        for (int v : argb) {
            x ^= MeshFiles.normal(v);
            x *= 0x100000001b3L;
        }
        return x;
    }

    private static void count(Map<String, Integer> m, String key) {
        Integer n = m.get(key);
        m.put(key, Integer.valueOf(n == null ? 1 : n.intValue() + 1));
    }
}
