package dev.gtnhplanner.calcoracle.structures;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.gtnewhorizon.structurelib.StructureEvent;
import com.gtnewhorizon.structurelib.StructureLibAPI;
import com.gtnewhorizon.structurelib.alignment.constructable.ChannelDataAccessor;
import com.gtnewhorizon.structurelib.alignment.constructable.IConstructable;
import com.gtnewhorizon.structurelib.alignment.constructable.IConstructableProvider;
import com.gtnewhorizon.structurelib.alignment.constructable.IMultiblockInfoContainer;
import com.gtnewhorizon.structurelib.alignment.constructable.ISurvivalConstructable;
import com.gtnewhorizon.structurelib.alignment.enumerable.ExtendedFacing;
import com.gtnewhorizon.structurelib.structure.AutoPlaceEnvironment;
import com.gtnewhorizon.structurelib.structure.IItemSource;
import com.gtnewhorizon.structurelib.structure.IStructureDefinition;
import com.gtnewhorizon.structurelib.structure.IStructureElement;
import com.gtnewhorizon.structurelib.structure.IStructureElementChain;
import com.gtnewhorizon.structurelib.structure.ISurvivalBuildEnvironment;
import cpw.mods.fml.common.eventhandler.SubscribeEvent;
import dev.gtnhplanner.calcoracle.ClientThread;
import dev.gtnhplanner.calcoracle.GtnhCalcOracleMod;
import dev.gtnhplanner.calcoracle.books.BookFiles;
import gregtech.api.GregTechAPI;
import gregtech.api.interfaces.INEIPreviewModifier;
import gregtech.api.interfaces.metatileentity.IMetaTileEntity;
import gregtech.api.interfaces.tileentity.IGregTechTileEntity;
import gregtech.api.interfaces.tileentity.ITurnable;
import net.minecraft.block.Block;
import net.minecraft.entity.Entity;
import net.minecraft.entity.player.EntityPlayer;
import net.minecraft.init.Blocks;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.nbt.NBTTagCompound;
import net.minecraft.nbt.NBTTagList;
import net.minecraft.network.play.server.S35PacketUpdateTileEntity;
import net.minecraft.tileentity.TileEntity;
import net.minecraft.world.World;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.common.util.ForgeDirection;

import java.io.File;
import java.lang.reflect.Array;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.concurrent.Callable;
import java.util.concurrent.TimeoutException;
import java.util.function.Predicate;
import java.util.regex.Pattern;

/**
 * The structures stage: every StructureLib controller (GregTech's machines, and the tile entities registered with
 * IMultiblockInfoContainer such as Botania's) built in BlockRenderer6343's dummy world the way its NEI tab builds
 * them, per master tier and per channel that changes the shape; each block captured as drawn in place (Geometry), and
 * every candidate by itself.
 */
public final class StructureExporter {

    private static final String INSTRUMENT = "nh-quest-editor";
    private static final String HATCH_CHANNEL = "gt_hatch";
    /** Most values tried per master tier or shape channel. */
    static final int CAP = Integer.getInteger("gtnh.oracle.structureCap", 16);
    private static final int MAX_ROUNDS = 500;
    private static final int MAX_TIER_SCAN = 100;
    private static final int MAX_CANDIDATES = 512;
    private static final int MAX_BLOCKS = 300000;
    private static final Pattern CODES = Pattern.compile("\u00a7.");

    private final File dir;
    private final long controllerMillis = Long.getLong("gtnh.oracle.structureSeconds", 120L) * 1000L;
    private final long stageDeadline = System.currentTimeMillis() + Long.getLong("gtnh.oracle.structureMinutes", 45L) * 60000L;

    private Class<?> worldClass;
    private Method hasChanged, updateEntities, unpackX, unpackY, unpackZ;
    private Field blockMap;
    private EntityPlayer fakePlayer;
    private IItemSource creative;
    private World emptyWorld;
    private AutoPlaceEnvironment env;
    private List<ItemStack> neiItems;
    private Geometry geometry;
    private String geometryProblem;
    private final Map<Long, Object> visited = new HashMap<Long, Object>();

    private final Map<String, Integer> skipped = new TreeMap<String, Integer>();
    private final Map<String, String> skippedIds = new TreeMap<String, String>();
    private final Map<String, Integer> failures = new TreeMap<String, Integer>();
    private final Map<String, Integer> channelUse = new TreeMap<String, Integer>();
    private final Map<String, Integer> shapeChannels = new TreeMap<String, Integer>();
    private int candidateFailures, cut, cappedTiers, cappedChannels, shapes, stored, blocks, largest, sceneBlocks;
    private String guideProblem;
    private final Map<String, Integer> sceneFailures = new TreeMap<String, Integer>();
    private String largestId;
    private final Map<String, Long> slowest = new LinkedHashMap<String, Long>();

    public StructureExporter(File dir) {
        this.dir = dir;
    }

    /** Called on the export thread: each controller runs on the client thread by itself. Returns the counts for stages.json. */
    public Map<String, Object> export() throws Exception {
        long started = System.currentTimeMillis();
        setUp();
        try {
            ClientThread.call(new Callable<Object>() {

                @Override
                public Object call() throws Exception {
                    Geometry g = new Geometry();
                    g.setUp();
                    geometry = g;
                    return null;
                }
            }, 10);
        } catch (Throwable t) {
            Throwable cause = t instanceof java.util.concurrent.ExecutionException && t.getCause() != null ? t.getCause() : t;
            geometryProblem = reason(cause);
            GtnhCalcOracleMod.LOG.warn("Structures geometry left out: {}", geometryProblem);
        }
        List<Controller> controllers = controllers();
        Listener listener = new Listener();
        MinecraftForge.EVENT_BUS.register(listener);
        List<StructureFiles.Entry> entries = new ArrayList<StructureFiles.Entry>();
        int gt = 0, other = 0;
        try {
            for (final Controller c : controllers) {
                if (c.mte != null) gt++;
                else other++;
                if (System.currentTimeMillis() > stageDeadline) {
                    count(skipped, "outOfTime");
                    continue;
                }
                long t0 = System.currentTimeMillis();
                try {
                    StructureFiles.Entry e = ClientThread.call(new Callable<StructureFiles.Entry>() {

                        @Override
                        public StructureFiles.Entry call() throws Exception {
                            return exportOne(c);
                        }
                    }, 10);
                    if (e != null) entries.add(e);
                } catch (TimeoutException e) {
                    throw new StructureFiles.Problem("the client thread stopped answering at " + c.id);
                } catch (Skip s) {
                    skip(s.getMessage(), c.id);
                } catch (Throwable t) {
                    Throwable cause = t instanceof java.util.concurrent.ExecutionException && t.getCause() != null ? t.getCause() : t;
                    if (cause instanceof Skip) {
                        skip(cause.getMessage(), c.id);
                    } else {
                        count(failures, reason(cause));
                        GtnhCalcOracleMod.LOG.warn("Structure {} skipped: {}", c.id, reason(cause));
                    }
                }
                noteTime(c.id, System.currentTimeMillis() - t0);
            }
        } finally {
            MinecraftForge.EVENT_BUS.unregister(listener);
        }
        try {
            StructureFiles.Entry gaia = ClientThread.call(new Callable<StructureFiles.Entry>() {

                @Override
                public StructureFiles.Entry call() throws Exception {
                    return gaia();
                }
            }, 5);
            if (gaia != null) entries.add(gaia);
        } catch (Throwable t) {
            Throwable cause = t instanceof java.util.concurrent.ExecutionException && t.getCause() != null ? t.getCause() : t;
            if (cause instanceof java.lang.reflect.InvocationTargetException && cause.getCause() != null) cause = cause.getCause();
            count(failures, "gaia: " + reason(cause));
        }
        if (entries.isEmpty()) throw new StructureFiles.Problem("no structure could be built");
        int items = 0;
        long geometryStarted = System.currentTimeMillis();
        GuideScenes guide = null;
        List<StructureFiles.Entry> scenes = new ArrayList<StructureFiles.Entry>();
        if (geometry != null) {
            try {
                guide = GuideScenes.read(dev.gtnhplanner.calcoracle.books.GuideBookExporter.packZip());
            } catch (Throwable t) {
                guideProblem = reason(t);
            }
        }
        if (geometry != null) {
            items = captureCandidates(entries, guide == null ? Collections.<String>emptySet() : guide.blocks);
            if (guide != null) scenes = captureScenes(guide);
            ClientThread.call(new Callable<Object>() {

                @Override
                public Object call() {
                    geometry.tearDown();
                    return null;
                }
            }, 1);
        }
        Map<String, String> versions = new TreeMap<String, String>();
        for (String mod : new String[] {"structurelib", "blockrenderer6343", "gregtech", "Botania"}) {
            String v = modVersion(mod);
            if (v != null) versions.put(mod.toLowerCase(java.util.Locale.ROOT), v);
        }
        List<StructureFiles.Entry> all = new ArrayList<StructureFiles.Entry>(entries);
        all.addAll(scenes);
        int[] written = StructureFiles.write(dir, all, versions, geometry == null ? null : geometry.shared);
        List<String> problems = StructureFiles.problems(dir);
        if (!problems.isEmpty()) {
            StructureFiles.deleteTree(dir);
            throw new StructureFiles.Problem(problems.size() + " problem(s) in the output, first: " + problems.get(0));
        }

        Map<String, Object> info = new LinkedHashMap<String, Object>();
        info.put("versions", versions);
        info.put("controllers", Integer.valueOf(controllers.size()));
        info.put("gregtech", Integer.valueOf(gt));
        info.put("infoContainers", Integer.valueOf(other));
        info.put("written", Integer.valueOf(entries.size()));
        info.put("skipped", skipped);
        info.put("skippedIds", skippedIds);
        info.put("failed", failures);
        info.put("shapes", Integer.valueOf(shapes));
        info.put("shapesStored", Integer.valueOf(stored));
        info.put("blocksStored", Integer.valueOf(blocks));
        info.put("largestShape", largestId + " (" + largest + " blocks)");
        info.put("cappedTiers", Integer.valueOf(cappedTiers));
        info.put("cappedChannels", Integer.valueOf(cappedChannels));
        info.put("cutForTime", Integer.valueOf(cut));
        info.put("candidateFailures", Integer.valueOf(candidateFailures));
        info.put("channels", channelUse);
        info.put("shapeChannels", shapeChannels);
        info.put("files", Integer.valueOf(written[0]));
        info.put("bytes", Integer.valueOf(written[1]));
        info.put("slowestSeconds", slowestSeconds());
        if (geometry == null) {
            info.put("geometry", "left out: " + geometryProblem);
        } else {
            info.put("blocksCaptured", Integer.valueOf(geometry.captured));
            info.put("candidatesCaptured", Integer.valueOf(items));
            info.put("missingBlocks", Integer.valueOf(geometry.missing.size()));
            info.put("missing", geometry.missing);
            info.put("rendererShapes", Integer.valueOf(geometry.tesrShapes));
            info.put("rendererShapesByTile", geometry.rendererShapes);
            info.put("rendererNothing", Integer.valueOf(geometry.tesrNothing));
            info.put("quadsClamped", Integer.valueOf(geometry.clamped));
            info.put("quadsWithoutSprite", Integer.valueOf(geometry.noSprite));
            info.put("captureFailures", geometry.failures);
            int kept = 0;
            for (MeshFiles.Sprite sp : geometry.shared.sprites.values()) if (sp.withheld != null) kept++;
            info.put("sprites", Integer.valueOf(geometry.shared.sprites.size()));
            info.put("spritesWithheld", Integer.valueOf(kept));
            info.put("withheld", geometry.withheld);
            info.put("candidateSeconds", Long.valueOf((System.currentTimeMillis() - geometryStarted) / 1000L));
            if (guide == null) {
                info.put("guideScenes", "left out: " + guideProblem);
            } else {
                info.put("guideSceneFiles", Integer.valueOf(guide.scenes.size()));
                info.put("guideScenesWritten", Integer.valueOf(scenes.size()));
                info.put("guideSceneBlocks", Integer.valueOf(sceneBlocks));
                info.put("guideBlockTags", Integer.valueOf(guide.blocks.size()));
                info.put("guideSceneFailures", sceneFailures);
            }
        }
        info.put("seconds", Long.valueOf((System.currentTimeMillis() - started) / 1000L));
        return info;
    }

    // ------------------------------------------------------------ set-up

    private void setUp() throws Exception {
        try {
            worldClass = Class.forName("blockrenderer6343.client.world.TrackedDummyWorld");
            hasChanged = worldClass.getMethod("hasChanged");
            updateEntities = worldClass.getMethod("updateEntitiesForNEI");
            blockMap = worldClass.getField("blockMap");
            Class<?> util = Class.forName("blockrenderer6343.client.utils.BRUtil");
            fakePlayer = (EntityPlayer) util.getField("FAKE_PLAYER").get(null);
            creative = (IItemSource) Class.forName("blockrenderer6343.api.utils.CreativeItemSource").getField("instance").get(null);
            emptyWorld = (World) Class.forName("blockrenderer6343.client.world.DummyWorld").getField("INSTANCE").get(null);
            Class<?> packer = Class.forName("com.gtnewhorizon.gtnhlib.util.CoordinatePacker");
            unpackX = packer.getMethod("unpackX", long.class);
            unpackY = packer.getMethod("unpackY", long.class);
            unpackZ = packer.getMethod("unpackZ", long.class);
        } catch (ClassNotFoundException | NoSuchMethodException | NoSuchFieldException e) {
            throw new StructureFiles.Problem("BlockRenderer6343 or GTNHLib isn't what the exporter knows: " + e.getClass().getSimpleName() + " " + e.getMessage());
        }
        env = AutoPlaceEnvironment.fromLegacy(creative, fakePlayer, chat -> {});
        long until = System.currentTimeMillis() + 5L * 60L * 1000L;
        Class<?> itemList = Class.forName("codechicken.nei.ItemList");
        while (!Boolean.TRUE.equals(itemList.getField("loadFinished").get(null))) {
            if (System.currentTimeMillis() > until) throw new StructureFiles.Problem("NEI's item list didn't load");
            Thread.sleep(1000);
        }
        @SuppressWarnings("unchecked")
        List<ItemStack> items = new ArrayList<ItemStack>((Collection<ItemStack>) itemList.getField("items").get(null));
        neiItems = items;
    }

    private static final class Controller {

        final String id;
        final IMetaTileEntity mte;
        final String tileClass;
        final IMultiblockInfoContainer<TileEntity> container;

        Controller(String id, IMetaTileEntity mte, String tileClass, IMultiblockInfoContainer<TileEntity> container) {
            this.id = id;
            this.mte = mte;
            this.tileClass = tileClass;
            this.container = container;
        }
    }

    @SuppressWarnings("unchecked")
    private static List<Controller> controllers() {
        List<Controller> out = new ArrayList<Controller>();
        IMetaTileEntity[] all = GregTechAPI.METATILEENTITIES;
        for (int i = 0; i < all.length; i++) {
            if (all[i] instanceof IConstructable) out.add(new Controller("gt:" + i, all[i], null, null));
        }
        for (Map.Entry<String, IMultiblockInfoContainer<?>> e : new TreeMap<String, IMultiblockInfoContainer<?>>(IMultiblockInfoContainer.MULTIBLOCK_MAP).entrySet()) {
            out.add(new Controller("sl:" + e.getKey(), null, e.getKey(), (IMultiblockInfoContainer<TileEntity>) e.getValue()));
        }
        return out;
    }

    public static final class Listener {

        @SubscribeEvent
        public void onVisit(StructureEvent.StructureElementVisitedEvent e) {
            if (!INSTRUMENT.equals(e.getInstrumentIdentifier()) || CURRENT == null) return;
            CURRENT.visited.put(Long.valueOf(pack(e.getX(), e.getY(), e.getZ())), e.getElement());
        }
    }

    private static volatile StructureExporter CURRENT;

    private static final class Skip extends Exception {

        private static final long serialVersionUID = 1L;

        Skip(String why) {
            super(why);
        }
    }

    // ------------------------------------------------------------ one controller

    /** What a build left: its shape, the context object its elements read, and the description lines (first build only). */
    private static final class Built {

        StructureFiles.Shape shape;
        Object context;
        String[] description;
        final Map<Object, int[]> firstAt = new IdentityHashMap<Object, int[]>();
    }

    private abstract class Builder {

        ItemStack stack;

        abstract void prepare() throws Exception;

        abstract Built build(ItemStack trigger, boolean describe, boolean capture) throws Exception;

        abstract IStructureDefinition<?> definition();

        /** A controller with nothing built round it, for filters that drop what a built one already holds; or null. */
        Object unbuilt() throws Exception {
            return null;
        }
    }

    private final class GtBuilder extends Builder {

        final IMetaTileEntity base;

        GtBuilder(IMetaTileEntity base) {
            this.base = base;
        }

        @Override
        void prepare() throws Skip {
            stack = base.getStackForm(1);
            if (stack == null || stack.getItem() == null) throw new Skip("noItem");
        }

        @Override
        IStructureDefinition<?> definition() {
            return ((IConstructable) base).getStructureDefinition();
        }

        @Override
        Object unbuilt() throws Exception {
            return place(newWorld());
        }

        private IMetaTileEntity place(World world) throws Exception {
            fakePlayer.setWorld(world);
            ItemStack copy = stack.copy();
            copy.getItem().onItemUse(copy, fakePlayer, world, 0, 64, 0, 0, 0f, 64f, 0f);
            TileEntity te = world.getTileEntity(0, 64, 0);
            if (!(te instanceof IGregTechTileEntity)) throw new Skip("notPlaced");
            ((ITurnable) te).setFrontFacing(ForgeDirection.SOUTH);
            return ((IGregTechTileEntity) te).getMetaTileEntity();
        }

        @Override
        Built build(ItemStack trigger, boolean describe, boolean capture) throws Exception {
            World world = newWorld();
            IMetaTileEntity mte = place(world);
            TileEntity te = (TileEntity) mte.getBaseMetaTileEntity();
            Boolean updates = gtUpdates(null);
            visited.clear();
            StructureLibAPI.enableInstrument(INSTRUMENT);
            try {
                if (mte instanceof INEIPreviewModifier) ((INEIPreviewModifier) mte).onPreviewConstruct(trigger);
                if (mte instanceof ISurvivalConstructable) {
                    forgetTaken();
                    orderBlockMaps(definition(), mte);
                    int rounds = 0;
                    do {
                        ((ISurvivalConstructable) mte).survivalConstruct(trigger, Integer.MAX_VALUE, ISurvivalBuildEnvironment.create(creative, fakePlayer));
                    } while (changed(world) && ++rounds < MAX_ROUNDS);
                } else {
                    IConstructable c = mte instanceof IConstructable ? (IConstructable) mte
                        : te instanceof IConstructableProvider ? ((IConstructableProvider) te).getConstructable() : null;
                    if (c != null) c.construct(trigger, false);
                }
                if (mte instanceof INEIPreviewModifier) ((INEIPreviewModifier) mte).onPreviewStructureComplete(trigger);
            } finally {
                StructureLibAPI.disableInstrument();
                if (updates != null) gtUpdates(updates);
            }
            Built b = read(world, trigger, capture);
            b.context = mte;
            if (describe && mte instanceof IConstructable) b.description = ((IConstructable) mte).getStructureDescription(trigger);
            return b;
        }
    }

    private final class InfoBuilder extends Builder {

        final String tileClass;
        final IMultiblockInfoContainer<TileEntity> container;
        Block block;
        int meta;

        InfoBuilder(String tileClass, IMultiblockInfoContainer<TileEntity> container) {
            this.tileClass = tileClass;
            this.container = container;
        }

        @Override
        IStructureDefinition<?> definition() {
            return null;
        }

        @Override
        void prepare() throws Exception {
            TileEntity te;
            try {
                te = (TileEntity) Class.forName(tileClass).getDeclaredConstructor().newInstance();
            } catch (ReflectiveOperationException e) {
                throw new Skip("noTile");
            }
            World world = newWorld();
            world.setTileEntity(0, 64, 0, te);
            ItemStack holo = trigger(1, Collections.<String, Integer>emptyMap(), false);
            container.toConstructable(te, ExtendedFacing.DEFAULT).construct(holo, false);
            block = world.getBlock(0, 64, 0);
            meta = world.getBlockMetadata(0, 64, 0);
            if (block == null || block == Blocks.air) throw new Skip("noControllerBlock");
            stack = new ItemStack(block, 1, block.getDamageValue(world, 0, 64, 0));
        }

        @Override
        Built build(ItemStack trigger, boolean describe, boolean capture) throws Exception {
            World world = newWorld();
            fakePlayer.setWorld(world);
            world.setBlock(0, 64, 0, block, meta, 3);
            TileEntity te = world.getTileEntity(0, 64, 0);
            if (te == null) throw new Skip("notPlaced");
            IMultiblockInfoContainer<TileEntity> own = IMultiblockInfoContainer.get(te.getClass());
            ISurvivalConstructable multi = (own != null ? own : container).toConstructable(te, ExtendedFacing.DEFAULT);
            visited.clear();
            StructureLibAPI.enableInstrument(INSTRUMENT);
            try {
                forgetTaken();
                orderBlockMaps(multi, te);
                int rounds = 0, result;
                boolean construct = false;
                do {
                    result = multi.survivalConstruct(trigger, Integer.MAX_VALUE, ISurvivalBuildEnvironment.create(creative, fakePlayer));
                    if (result == -2) {
                        construct = true;
                        break;
                    }
                } while (changed(world) && ++rounds < MAX_ROUNDS);
                if (construct) multi.construct(trigger, false);
                try {
                    updateEntities.invoke(world);
                } catch (Throwable ignored) {
                    // as BlockRenderer6343: a tick some structures need, nothing more
                }
            } finally {
                StructureLibAPI.disableInstrument();
            }
            Built b = read(world, trigger, capture);
            b.context = te;
            if (describe) {
                try {
                    b.description = multi.getStructureDescription(trigger);
                } catch (Throwable ignored) {
                    b.description = null;
                }
            }
            return b;
        }
    }

    private StructureFiles.Entry exportOne(Controller c) throws Exception {
        CURRENT = this;
        long until = System.currentTimeMillis() + controllerMillis;
        Builder builder = c.mte != null ? new GtBuilder(c.mte) : new InfoBuilder(c.tileClass, c.container);
        builder.prepare();
        String item = itemKey(builder.stack);

        Built first = builder.build(trigger(1, Collections.<String, Integer>emptyMap(), true), true, true);
        // Some start with the controller alone (Blood Magic's altar at tier 1).
        if (first.shape.size() <= 1 && builder.build(trigger(2, Collections.<String, Integer>emptyMap(), true), false, false).shape.size() <= 1) {
            throw new Skip("noBlocks");
        }
        Object context = first.context;
        Map<Object, int[]> firstAt = new IdentityHashMap<Object, int[]>(first.firstAt);
        List<StructureFiles.Shape> list = new ArrayList<StructureFiles.Shape>();
        list.add(first.shape);
        boolean timeUp = false;

        // Master tiers, until one builds the same as the one before.
        int tiers = 1;
        boolean tiersCapped = false;
        StructureFiles.Shape prev = first.shape;
        for (int t = 2; t <= CAP + 1; t++) {
            if (System.currentTimeMillis() > until) {
                timeUp = true;
                break;
            }
            Built b = builder.build(trigger(t, Collections.<String, Integer>emptyMap(), true), false, true);
            if (StructureFiles.sameBuild(b.shape, prev)) break;
            if (t == CAP + 1) {
                tiersCapped = true;
                break;
            }
            merge(firstAt, b.firstAt);
            list.add(b.shape);
            prev = b.shape;
            tiers = t;
        }

        // Channels: declared by the structure, or read by one of its elements.
        Map<String, int[]> declared = declaredChannels(builder.definition());
        Set<String> names = new TreeSet<String>(declared.keySet());
        Map<Object, Set<String>> elementChannels = new IdentityHashMap<Object, Set<String>>();
        Map<Object, List<String>> elementTiers = new IdentityHashMap<Object, List<String>>();
        for (Map.Entry<Object, int[]> e : firstAt.entrySet()) {
            Set<String> ch = channelsOf(e.getKey(), context);
            ch.remove(HATCH_CHANNEL);
            elementChannels.put(e.getKey(), ch);
            names.addAll(ch);
            if (!ch.isEmpty()) elementTiers.put(e.getKey(), tierList(e.getKey(), context, e.getValue(), ch));
        }
        names.remove(HATCH_CHANNEL);
        JsonObject channels = new JsonObject();
        for (String name : names) {
            count(channelUse, name);
            int[] bounds = declared.get(name);
            boolean bounded = bounds != null && bounds[1] != Integer.MAX_VALUE;
            int min = bounds == null ? 1 : Math.max(1, bounds[0]);
            // Bounded: the declared maximum; otherwise the most tiers one of its elements has (0: unknown).
            int known = bounded ? bounds[1] : 0;
            if (!bounded) {
                for (Map.Entry<Object, Set<String>> e : elementChannels.entrySet()) {
                    if (e.getValue().contains(name)) known = Math.max(known, elementTiers.get(e.getKey()).size());
                }
            }
            int top = known > 0 ? Math.min(known, CAP) : CAP;
            boolean shape = false, capped = false;
            List<Integer> probes = new ArrayList<Integer>();
            if (min + 1 <= top) probes.add(Integer.valueOf(min + 1));
            if (top > min + 1) probes.add(Integer.valueOf(top));
            for (Integer v : probes) {
                if (System.currentTimeMillis() > until) {
                    timeUp = true;
                    break;
                }
                Built b = builder.build(trigger(1, Collections.singletonMap(name, v), true), false, false);
                if (!StructureFiles.samePositions(b.shape, first.shape)) {
                    shape = true;
                    break;
                }
            }
            int max = known;
            if (shape) {
                count(shapeChannels, name);
                StructureFiles.Shape last = null;
                int reached = 0;
                for (int v = min; v <= (known > 0 ? top : CAP + 1); v++) {
                    if (System.currentTimeMillis() > until) {
                        timeUp = true;
                        break;
                    }
                    Built b = builder.build(trigger(1, Collections.singletonMap(name, Integer.valueOf(v)), true), false, true);
                    if (known == 0 && last != null && StructureFiles.sameBuild(b.shape, last)) break;
                    if (v > CAP) {
                        capped = true;
                        break;
                    }
                    merge(firstAt, b.firstAt);
                    list.add(b.shape);
                    last = b.shape;
                    reached = v;
                }
                if (known > top) capped = true;
                max = capped ? top : known > 0 ? known : reached;
            }
            JsonObject o = new JsonObject();
            if (min > 1) o.addProperty("min", Integer.valueOf(min));
            if (max > 0) o.addProperty("max", Integer.valueOf(max));
            o.addProperty("shape", Boolean.valueOf(shape));
            if (capped) {
                o.addProperty("capped", Boolean.TRUE);
                cappedChannels++;
            }
            channels.add(name, o);
        }

        StructureFiles.Assembled a = StructureFiles.assemble(list);
        Map<Integer, String> hatchNames = new TreeMap<Integer, String>();
        // GregTech's hatch filters leave out hatches the built controller already has enough of.
        Object unbuilt = builder.unbuilt();
        Object candidates = unbuilt != null ? unbuilt : context;
        Map<Object, JsonObject> infos = new IdentityHashMap<Object, JsonObject>();
        Map<String, Object> byInfo = new HashMap<String, Object>();
        Map<Object, Object> canon = new IdentityHashMap<Object, Object>();
        for (Object element : a.elements) {
            int[] at = firstAt.get(element);
            if (at == null) at = new int[] {0, 64, 0};
            Set<String> ch = elementChannels.get(element);
            if (ch == null) {
                ch = channelsOf(element, context);
                ch.remove(HATCH_CHANNEL);
                if (!ch.isEmpty()) elementTiers.put(element, tierList(element, context, at, ch));
            }
            JsonObject info = elementInfo(element, candidates, at, ch, elementTiers.get(element), hatchNames);
            infos.put(element, info);
            Object same = byInfo.get(info.toString());
            if (same != null) canon.put(element, same);
            else byInfo.put(info.toString(), element);
        }
        // Elements that read the same (each casing of a structure is often its own) become one.
        if (!canon.isEmpty()) {
            List<StructureFiles.Shape> merged = new ArrayList<StructureFiles.Shape>(list.size());
            for (StructureFiles.Shape s : list) merged.add(StructureFiles.withElements(s, canon));
            a = StructureFiles.assemble(merged);
        }
        JsonArray elements = new JsonArray();
        for (Object element : a.elements) elements.add(infos.get(element));
        Map<Integer, String> hints = StructureFiles.hints(first.description);
        for (Map.Entry<Integer, String> e : hatchNames.entrySet()) {
            if (!hints.containsKey(e.getKey()) && e.getValue() != null) hints.put(e.getKey(), e.getValue());
        }

        JsonObject o = new JsonObject();
        o.addProperty("tiers", Integer.valueOf(tiers));
        if (tiersCapped) {
            o.addProperty("tiersCapped", Boolean.TRUE);
            cappedTiers++;
        }
        o.add("channels", channels);
        o.add("palette", a.palette);
        o.add("shapes", a.shapes);
        byte[] bundle = null;
        if (!a.meshes.isEmpty()) {
            List<MeshFiles.Mesh> used = new ArrayList<MeshFiles.Mesh>();
            for (String id : a.meshes) used.add(geometry.mesh(id));
            bundle = MeshFiles.bundle(used);
            o.addProperty("meshes", MeshFiles.bundleName(bundle));
        }
        o.add("elements", elements);
        JsonObject h = new JsonObject();
        for (Map.Entry<Integer, String> e : hints.entrySet()) h.addProperty(String.valueOf(e.getKey()), e.getValue());
        o.add("hints", h);
        if (timeUp) {
            o.addProperty("cut", Boolean.TRUE);
            cut++;
        }
        shapes += list.size();
        stored += a.shapes.size() - countRefs(a.shapes);
        blocks += a.blocks;
        for (StructureFiles.Shape s : list) {
            if (s.size() > largest) {
                largest = s.size();
                largestId = c.id;
            }
        }
        return new StructureFiles.Entry(c.id, item, o, bundle);
    }

    /** Every block an element accepts, captured by itself; returns how many were. */
    private int captureCandidates(List<StructureFiles.Entry> entries, Set<String> more) throws Exception {
        final Map<String, Item> items = new HashMap<String, Item>();
        for (Object name : Item.itemRegistry.getKeys()) {
            Item item = (Item) Item.itemRegistry.getObject(name);
            if (item != null) items.put(BookFiles.itemKey(String.valueOf(name), 0), item);
        }
        Set<String> keys = new TreeSet<String>(more);
        for (StructureFiles.Entry e : entries) {
            for (com.google.gson.JsonElement el : e.content.getAsJsonArray("elements")) {
                JsonArray cand = el.getAsJsonObject().getAsJsonArray("cand");
                if (cand != null) for (com.google.gson.JsonElement k : cand) keys.add(k.getAsString());
            }
        }
        final List<String> all = new ArrayList<String>(keys);
        int done = 0;
        for (int from = 0; from < all.size(); from += 100) {
            if (System.currentTimeMillis() > stageDeadline) {
                count(skipped, "candidatesOutOfTime");
                break;
            }
            final int start = from;
            done += ClientThread.call(new Callable<Integer>() {

                @Override
                public Integer call() throws Exception {
                    int n = 0;
                    for (int i = start; i < Math.min(all.size(), start + 100); i++) {
                        String mesh = captureItem(all.get(i), items);
                        if (mesh == null) continue;
                        geometry.shared.item(all.get(i), geometry.mesh(mesh));
                        n++;
                    }
                    return Integer.valueOf(n);
                }
            }, 10).intValue();
        }
        return done;
    }

    /** The item's block placed by itself, as a player would, and captured; null when it is no block. */
    private String captureItem(String key, Map<String, Item> items) {
        int at = key.lastIndexOf('@');
        Item item = items.get(at < 0 ? key : key.substring(0, at));
        if (item == null || Block.getBlockFromItem(item) == Blocks.air) return null;
        ItemStack stack = new ItemStack(item, 1, at < 0 ? 0 : Integer.parseInt(key.substring(at + 1)));
        try {
            World world = newWorld();
            fakePlayer.setWorld(world);
            try {
                item.onItemUse(stack.copy(), fakePlayer, world, 0, 64, 0, 0, 0f, 64f, 0f);
            } catch (Throwable ignored) {
                // placed by hand below
            }
            if (world.getBlock(0, 64, 0) == Blocks.air) world.setBlock(0, 64, 0, Block.getBlockFromItem(item), item.getMetadata(stack.getItemDamage()), 3);
            if (world.getBlock(0, 64, 0) == Blocks.air) return null;
            TileEntity te = world.getTileEntity(0, 64, 0);
            if (te instanceof ITurnable) ((ITurnable) te).setFrontFacing(ForgeDirection.SOUTH);
            return geometry.capture(world, 0, 64, 0);
        } catch (Throwable t) {
            candidateFailures++;
            return null;
        }
    }

    /** The guide's structure files placed in a dummy world (GuideNH reads them) and captured block by block. */
    private List<StructureFiles.Entry> captureScenes(GuideScenes guide) throws Exception {
        List<StructureFiles.Entry> out = new ArrayList<StructureFiles.Entry>();
        final Method read;
        try {
            read = Class.forName("com.hfstudio.guidenh.guide.internal.structure.GuideTextNbtCodec").getMethod("readStructureNbt", byte[].class);
        } catch (ClassNotFoundException | NoSuchMethodException e) {
            guideProblem = "GuideNH's structure reader isn't what the exporter knows: " + e.getMessage();
            return out;
        }
        for (final GuideScenes.Scene s : guide.scenes) {
            if (System.currentTimeMillis() > stageDeadline) {
                count(sceneFailures, "outOfTime");
                break;
            }
            try {
                StructureFiles.Entry e = ClientThread.call(new Callable<StructureFiles.Entry>() {

                    @Override
                    public StructureFiles.Entry call() throws Exception {
                        return captureScene(s, (NBTTagCompound) read.invoke(null, (Object) s.data));
                    }
                }, 5);
                if (e != null) out.add(e);
            } catch (Throwable t) {
                Throwable cause = t instanceof java.util.concurrent.ExecutionException && t.getCause() != null ? t.getCause() : t;
                if (cause instanceof java.lang.reflect.InvocationTargetException && cause.getCause() != null) cause = cause.getCause();
                count(sceneFailures, reason(cause));
                GtnhCalcOracleMod.LOG.warn("Guide scene {} left out: {}", s.id, reason(cause));
            }
        }
        return out;
    }

    private StructureFiles.Entry captureScene(GuideScenes.Scene s, NBTTagCompound root) throws Exception {
        NBTTagList palette = root.getTagList("palette", 10);
        NBTTagList list = root.getTagList("blocks", 10);
        World world = newWorld();
        fakePlayer.setWorld(world);
        List<int[]> at = new ArrayList<int[]>();
        List<TileEntity> tiles = new ArrayList<TileEntity>();
        Map<TileEntity, NBTTagCompound> tags = new IdentityHashMap<TileEntity, NBTTagCompound>();
        for (int i = 0; i < list.tagCount(); i++) {
            NBTTagCompound b = list.getCompoundTagAt(i);
            int state = b.getInteger("state");
            int[] pos = b.getIntArray("pos");
            if (state < 0 || state >= palette.tagCount() || pos.length < 3) continue;
            Block block = (Block) Block.blockRegistry.getObject(palette.getCompoundTagAt(state).getString("Name"));
            if (block == null || block == Blocks.air) continue;
            int x = pos[0], y = pos[1] + 64, z = pos[2];
            if (y < 1 || y > 254) continue;
            world.setBlock(x, y, z, block, b.getInteger("meta"), 2);
            if (b.hasKey("nbt", 10)) {
                NBTTagCompound nbt = (NBTTagCompound) b.getCompoundTag("nbt").copy();
                nbt.setInteger("x", x);
                nbt.setInteger("y", y);
                nbt.setInteger("z", z);
                try {
                    TileEntity te = TileEntity.createAndLoadEntity(nbt);
                    if (te != null) {
                        world.setTileEntity(x, y, z, te);
                        tiles.add(te);
                        tags.put(te, b);
                        networkState(te, b.getCompoundTag("guidenh_server_preview_supplement"));
                    }
                } catch (Throwable t) {
                    count(sceneFailures, "tile " + reason(t));
                }
            }
            at.add(new int[] {x, y, z});
        }
        // AE2's cables work out what they connect to from their neighbours.
        for (TileEntity te : tiles) {
            try {
                Object bus = te.getClass().getMethod("getCableBus").invoke(te);
                if (bus != null) bus.getClass().getMethod("updateConnections").invoke(bus);
            } catch (Throwable ignored) {
                // not a cable bus
            }
        }
        for (TileEntity te : tiles) cableSides(world, te, tags.get(te));
        if (at.isEmpty()) throw new Skip("noBlocks");
        List<StructureFiles.Placed> placed = new ArrayList<StructureFiles.Placed>(at.size());
        for (int[] p : at) {
            if (world.getBlock(p[0], p[1], p[2]) == Blocks.air) continue;
            placed.add(placedAt(world, p[0], p[1], p[2], null, geometry.capture(world, p[0], p[1], p[2])));
        }
        sceneBlocks += placed.size();
        StructureFiles.Assembled a = StructureFiles.assemble(Collections.singletonList(new StructureFiles.Shape(1, Collections.<String, Integer>emptyMap(), placed)));
        JsonObject o = new JsonObject();
        o.addProperty("tiers", Integer.valueOf(1));
        o.add("channels", new JsonObject());
        o.add("palette", a.palette);
        o.add("shapes", a.shapes);
        byte[] bundle = null;
        if (!a.meshes.isEmpty()) {
            List<MeshFiles.Mesh> used = new ArrayList<MeshFiles.Mesh>();
            for (String id : a.meshes) used.add(geometry.mesh(id));
            bundle = MeshFiles.bundle(used);
            o.addProperty("meshes", MeshFiles.bundleName(bundle));
        }
        o.add("elements", new JsonArray());
        o.add("hints", new JsonObject());
        return new StructureFiles.Entry(s.id, null, o, bundle, s.sha1);
    }

    /**
     * The sides an AE2 cable is drawn joined on, as a client gets them: from the cable stream GuideNH stored with the
     * scene, else (as GuideNH does) every neighbour on the grid whose cable colour doesn't clash.
     */
    private static void cableSides(World world, TileEntity te, NBTTagCompound tag) {
        Object cable = centre(te);
        if (cable == null || !hasMethod(cable, "getCableColor")) return;
        int cs = -1, side = 0;
        try {
            byte[] raw = (byte[]) Class.forName("com.hfstudio.guidenh.guide.scene.snapshot.ServerPreviewSupplementNbt")
                .getMethod("readSupplement", NBTTagCompound.class, String.class).invoke(null, tag, "guidenh.ae2.cable_bus");
            if (raw != null && raw.length > 0) {
                Object snap = Class.forName("com.hfstudio.guidenh.integration.ae2.Ae2CablePreviewWireCodec").getMethod("decode", byte[].class).invoke(null, (Object) raw);
                if (Boolean.TRUE.equals(snap.getClass().getMethod("hasCableCore").invoke(snap))) {
                    cs = ((Number) snap.getClass().getMethod("gridCsUnsigned").invoke(snap)).intValue();
                    side = ((Number) snap.getClass().getMethod("sideOut").invoke(snap)).intValue();
                }
            }
        } catch (Throwable ignored) {
            // worked out below
        }
        if (cs < 0) {
            cs = 0;
            String colour = colourOf(cable);
            for (ForgeDirection d : ForgeDirection.VALID_DIRECTIONS) {
                TileEntity adj = world.getTileEntity(te.xCoord + d.offsetX, te.yCoord + d.offsetY, te.zCoord + d.offsetZ);
                if (adj == null) continue;
                Object bus = busOf(adj);
                if (bus != null) {
                    if (partOn(bus, d.getOpposite()) != null) continue;
                    Object other = centre(adj);
                    if (other == null) continue;
                    String c = colourOf(other);
                    if (colour != null && c != null && !colour.equals(c) && !"Transparent".equals(colour) && !"Transparent".equals(c)) continue;
                } else if (!isGridHost(adj)) {
                    continue;
                }
                cs |= 1 << d.ordinal();
            }
        }
        try {
            io.netty.buffer.ByteBuf buf = io.netty.buffer.Unpooled.buffer(5);
            buf.writeByte((byte) cs);
            buf.writeInt(side);
            cable.getClass().getMethod("readFromStream", io.netty.buffer.ByteBuf.class).invoke(cable, buf);
        } catch (Throwable ignored) {
            // drawn as loaded
        }
    }

    private static Object busOf(TileEntity te) {
        try {
            return te.getClass().getMethod("getCableBus").invoke(te);
        } catch (Throwable t) {
            return null;
        }
    }

    private static Object partOn(Object bus, ForgeDirection d) {
        try {
            return bus.getClass().getMethod("getPart", ForgeDirection.class).invoke(bus, d);
        } catch (Throwable t) {
            return null;
        }
    }

    private static Object centre(TileEntity te) {
        Object bus = busOf(te);
        return bus == null ? null : partOn(bus, ForgeDirection.UNKNOWN);
    }

    private static String colourOf(Object cable) {
        try {
            Object c = cable.getClass().getMethod("getCableColor").invoke(cable);
            return c == null ? null : ((Enum<?>) c).name();
        } catch (Throwable t) {
            return null;
        }
    }

    private static boolean hasMethod(Object o, String name) {
        for (Method m : o.getClass().getMethods()) if (m.getName().equals(name)) return true;
        return false;
    }

    private static boolean isGridHost(TileEntity te) {
        try {
            return Class.forName("appeng.api.networking.IGridHost").isInstance(te);
        } catch (Throwable t) {
            return false;
        }
    }

    /** Botania's Gaia ritual, which has no controller in StructureLib: the Lexica's own blocks round the beacon. */
    private StructureFiles.Entry gaia() throws Exception {
        Class<?> boss;
        try {
            boss = Class.forName("vazkii.botania.common.entity.EntityDoppleganger");
        } catch (ClassNotFoundException e) {
            return null;
        }
        Object set = boss.getMethod("makeMultiblockSet").invoke(null);
        Object mb = set.getClass().getMethod("getForIndex", int.class).invoke(set, Integer.valueOf(0));
        List<Object[]> parts = new ArrayList<Object[]>();
        int[] origin = null;
        for (Object c : (List<?>) mb.getClass().getMethod("getComponents").invoke(mb)) {
            Block block = (Block) c.getClass().getMethod("getBlock").invoke(c);
            int meta = ((Number) c.getClass().getMethod("getMeta").invoke(c)).intValue();
            net.minecraft.util.ChunkCoordinates p = (net.minecraft.util.ChunkCoordinates) c.getClass().getMethod("getRelativePosition").invoke(c);
            parts.add(new Object[] {block, Integer.valueOf(meta), new int[] {p.posX, p.posY, p.posZ}});
            if (block == Blocks.beacon) origin = new int[] {p.posX, p.posY, p.posZ};
        }
        if (origin == null) throw new Skip("noBeacon");
        World world = newWorld();
        fakePlayer.setWorld(world);
        List<int[]> at = new ArrayList<int[]>();
        for (Object[] part : parts) {
            int[] p = (int[]) part[2];
            int x = p[0] - origin[0], y = p[1] - origin[1] + 64, z = p[2] - origin[2];
            world.setBlock(x, y, z, (Block) part[0], ((Integer) part[1]).intValue(), 2);
            at.add(new int[] {x, y, z});
        }
        List<StructureFiles.Placed> placed = new ArrayList<StructureFiles.Placed>(at.size());
        for (int[] p : at) {
            if (world.getBlock(p[0], p[1], p[2]) == Blocks.air) continue;
            placed.add(placedAt(world, p[0], p[1], p[2], null, geometry == null ? null : geometry.capture(world, p[0], p[1], p[2])));
        }
        if (placed.isEmpty()) throw new Skip("noBlocks");
        StructureFiles.Assembled a = StructureFiles.assemble(Collections.singletonList(new StructureFiles.Shape(1, Collections.<String, Integer>emptyMap(), placed)));
        JsonObject o = new JsonObject();
        o.addProperty("tiers", Integer.valueOf(1));
        o.add("channels", new JsonObject());
        o.add("palette", a.palette);
        o.add("shapes", a.shapes);
        byte[] bundle = null;
        if (!a.meshes.isEmpty()) {
            List<MeshFiles.Mesh> used = new ArrayList<MeshFiles.Mesh>();
            for (String id : a.meshes) used.add(geometry.mesh(id));
            bundle = MeshFiles.bundle(used);
            o.addProperty("meshes", MeshFiles.bundleName(bundle));
        }
        o.add("elements", new JsonArray());
        o.add("hints", new JsonObject());
        shapes++;
        stored++;
        blocks += a.blocks;
        return new StructureFiles.Entry("sl:" + boss.getName(), itemKey(new ItemStack(Blocks.beacon)), o, bundle);
    }

    /** AE2's state a client gets with a tile (drive lights, facing), as GuideNH stored it with the scene. */
    private static void networkState(TileEntity te, NBTTagCompound supplement) {
        NBTTagCompound got = supplement.getCompoundTag("guidenh.ae2.ae_base_tile_network");
        String b64 = got.getString("b64");
        if (b64.isEmpty()) return;
        try {
            NBTTagCompound data = new NBTTagCompound();
            data.setByteArray("X", java.util.Base64.getDecoder().decode(b64));
            te.onDataPacket(null, new S35PacketUpdateTileEntity(te.xCoord, te.yCoord, te.zCoord, 64, data));
        } catch (Throwable ignored) {
            // drawn as loaded
        }
    }

    /** A placed block of a world built at y 64, with its palette entry. */
    private StructureFiles.Placed placedAt(World world, int x, int y, int z, Object element, String mesh) {
        Block block = world.getBlock(x, y, z);
        int meta = world.getBlockMetadata(x, y, z);
        Item item = Item.getItemFromBlock(block);
        String itemKey = null;
        if (item != null) {
            int damage;
            try {
                damage = block.getDamageValue(world, x, y, z);
            } catch (Throwable t) {
                damage = meta;
            }
            itemKey = itemKey(new ItemStack(item, 1, damage));
        }
        return new StructureFiles.Placed(x, y - 64, z, BookFiles.itemKey(String.valueOf(Block.blockRegistry.getNameForObject(block)), 0), meta, itemKey, element, mesh);
    }

    private static int countRefs(JsonArray shapes) {
        int n = 0;
        for (int i = 0; i < shapes.size(); i++) {
            if (shapes.get(i).getAsJsonObject().has("as")) n++;
        }
        return n;
    }

    private static void merge(Map<Object, int[]> into, Map<Object, int[]> from) {
        for (Map.Entry<Object, int[]> e : from.entrySet()) {
            if (!into.containsKey(e.getKey())) into.put(e.getKey(), e.getValue());
        }
    }

    /** The hologram trigger: master tier as its size, channels set apart from it, GregTech's hatches placed. */
    static ItemStack trigger(int tier, Map<String, Integer> channels, boolean hatches) {
        ItemStack t = new ItemStack(StructureLibAPI.getDefaultHologramItem(), tier);
        for (Map.Entry<String, Integer> e : channels.entrySet()) ChannelDataAccessor.setChannelData(t, e.getKey(), e.getValue().intValue());
        if (hatches) ChannelDataAccessor.setChannelData(t, HATCH_CHANNEL, 1);
        return t;
    }

    private World newWorld() throws Exception {
        return (World) worldClass.getConstructor().newInstance();
    }

    private boolean changed(World world) throws Exception {
        return Boolean.TRUE.equals(hasChanged.invoke(world));
    }

    /** The world's blocks relative to the controller, each with the element that visited it last. */
    private Built read(World world, ItemStack trigger, boolean capture) throws Exception {
        Built b = new Built();
        Map<?, ?> map = (Map<?, ?>) blockMap.get(world);
        if (map.size() > MAX_BLOCKS) throw new Skip("tooLarge");
        List<StructureFiles.Placed> placed = new ArrayList<StructureFiles.Placed>(map.size());
        for (Object key : map.keySet()) {
            long p = ((Long) key).longValue();
            int x = ((Integer) unpackX.invoke(null, Long.valueOf(p))).intValue();
            int y = ((Integer) unpackY.invoke(null, Long.valueOf(p))).intValue();
            int z = ((Integer) unpackZ.invoke(null, Long.valueOf(p))).intValue();
            Block block = world.getBlock(x, y, z);
            if (block == null || block == Blocks.air) continue;
            int meta = world.getBlockMetadata(x, y, z);
            Object name = Block.blockRegistry.getNameForObject(block);
            Item item = Item.getItemFromBlock(block);
            String itemKey = null;
            if (item != null) {
                int damage;
                try {
                    damage = block.getDamageValue(world, x, y, z);
                } catch (Throwable t) {
                    damage = meta;
                }
                itemKey = itemKey(new ItemStack(item, 1, damage));
            }
            Object element = visited.get(Long.valueOf(pack(x, y, z)));
            if (element != null && !b.firstAt.containsKey(element)) b.firstAt.put(element, new int[] {x, y, z});
            String mesh = capture && geometry != null ? geometry.capture(world, x, y, z) : null;
            placed.add(new StructureFiles.Placed(x, y - 64, z, BookFiles.itemKey(String.valueOf(name), 0), meta, itemKey, element, mesh));
        }
        Map<String, Integer> ch = new TreeMap<String, Integer>();
        if (trigger.hasTagCompound() && trigger.getTagCompound().hasKey("channels")) {
            for (Object k : trigger.getTagCompound().getCompoundTag("channels").func_150296_c()) {
                String n = String.valueOf(k);
                if (!HATCH_CHANNEL.equals(n)) ch.put(n, Integer.valueOf(ChannelDataAccessor.getChannelData(trigger, n)));
            }
        }
        b.shape = new StructureFiles.Shape(trigger.stackSize, ch, placed);
        return b;
    }

    // ------------------------------------------------------------ elements

    private JsonObject elementInfo(Object element, Object context, int[] at, Set<String> ch, List<String> tiers, Map<Integer, String> hatchNames) {
        JsonObject o = new JsonObject();
        if (ch != null && !ch.isEmpty()) {
            JsonArray a = new JsonArray();
            for (String c : ch) a.add(c);
            o.add("ch", a);
        }
        Object hatch = hatchBuilder(element, context);
        if (hatch != null) {
            Object dot = field(hatch, "mHint");
            if (dot instanceof Integer && ((Integer) dot).intValue() > 0) {
                o.addProperty("hatch", (Integer) dot);
                if (!hatchNames.containsKey(dot)) hatchNames.put((Integer) dot, hatchTypeName(hatch));
            }
        }
        if (tiers != null && !tiers.isEmpty()) {
            JsonArray a = new JsonArray();
            for (String t : tiers) a.add(t);
            o.add("tiers", a);
        }
        Set<String> cand = new LinkedHashSet<String>();
        if (tiers != null) cand.addAll(tiers);
        int more = 0;
        try {
            @SuppressWarnings("unchecked")
            IStructureElement<Object> e = (IStructureElement<Object>) element;
            IStructureElement.BlocksToPlace btp = e.getBlocksToPlace(context, emptyWorld, at[0], at[1], at[2], trigger(1, Collections.<String, Integer>emptyMap(), true), env);
            if (btp != null) {
                Iterable<ItemStack> stacks = btp.getStacks();
                if (stacks != null) {
                    // some elements list blocks out of a HashMap keyed by identity
                    Set<String> listed = new TreeSet<String>(KEY_ORDER);
                    for (ItemStack s : stacks) {
                        String k = itemKey(s);
                        if (k != null) listed.add(k);
                    }
                    cand.addAll(listed);
                }
                if (stacks == null || hatch != null) {
                    Predicate<ItemStack> p = btp.getPredicate();
                    Set<String> found = new TreeSet<String>();
                    for (ItemStack s : neiItems) {
                        boolean ok;
                        try {
                            ok = p != null && s != null && p.test(s);
                        } catch (Throwable t) {
                            ok = false;
                        }
                        if (ok) {
                            String k = itemKey(s);
                            if (k != null) found.add(k);
                        }
                    }
                    cand.addAll(found);
                }
            }
        } catch (Throwable t) {
            candidateFailures++;
        }
        JsonArray a = new JsonArray();
        for (String k : cand) {
            if (a.size() >= MAX_CANDIDATES) {
                more++;
                continue;
            }
            a.add(k);
        }
        o.add("cand", a);
        if (more > 0) o.addProperty("more", Integer.valueOf(more));
        return o;
    }

    /** The first block per value of the element's channels, from 1 until it repeats: as BlockRenderer6343 finds tiers. */
    private List<String> tierList(Object element, Object context, int[] at, Set<String> channels) {
        List<String> out = new ArrayList<String>();
        try {
            @SuppressWarnings("unchecked")
            IStructureElement<Object> e = (IStructureElement<Object>) element;
            for (int v = 1; v <= MAX_TIER_SCAN; v++) {
                Map<String, Integer> ch = new TreeMap<String, Integer>();
                for (String c : channels) ch.put(c, Integer.valueOf(v));
                IStructureElement.BlocksToPlace btp = e.getBlocksToPlace(context, emptyWorld, at[0], at[1], at[2], trigger(v, ch, true), env);
                if (btp == null || btp.getStacks() == null) break;
                java.util.Iterator<ItemStack> it = btp.getStacks().iterator();
                if (!it.hasNext()) break;
                String k = itemKey(it.next());
                if (k == null || out.contains(k)) break;
                out.add(k);
            }
        } catch (Throwable t) {
            candidateFailures++;
        }
        return out;
    }

    /** Channels of the element and of every element inside it (chains, wrappers, lazy ones). */
    private static Set<String> channelsOf(Object element, Object context) {
        final Set<String> out = new TreeSet<String>();
        walk(element, context, new Visitor() {

            @Override
            public boolean visit(Object e) {
                try {
                    Method m = e.getClass().getMethod("getChannels");
                    m.setAccessible(true);
                    Object r = m.invoke(e);
                    if (r instanceof Collection) {
                        for (Object c : (Collection<?>) r) out.add(String.valueOf(c));
                    }
                } catch (Throwable ignored) {
                    // a StructureLib without channels on elements
                }
                return false;
            }
        });
        return out;
    }

    private static Object hatchBuilder(Object element, Object context) {
        final Object[] found = new Object[1];
        walk(element, context, new Visitor() {

            @Override
            public boolean visit(Object e) {
                for (Field f : e.getClass().getDeclaredFields()) {
                    if (Modifier.isStatic(f.getModifiers())) continue;
                    try {
                        f.setAccessible(true);
                        Object v = f.get(e);
                        if (v != null && "gregtech.api.util.HatchElementBuilder".equals(v.getClass().getName())) {
                            found[0] = v;
                            return true;
                        }
                    } catch (Throwable ignored) {
                        // not readable
                    }
                }
                return false;
            }
        });
        return found[0];
    }

    private static String hatchTypeName(Object builder) {
        Object supplier = field(builder, "mHatchItemType");
        if (!(supplier instanceof java.util.function.Supplier)) return null;
        try {
            Object name = ((java.util.function.Supplier<?>) supplier).get();
            return name == null ? null : CODES.matcher(String.valueOf(name)).replaceAll("").trim();
        } catch (Throwable t) {
            return null;
        }
    }

    private interface Visitor {

        /** True to stop. */
        boolean visit(Object element);
    }

    private static void walk(Object element, Object context, Visitor visitor) {
        walk(element, context, visitor, Collections.newSetFromMap(new IdentityHashMap<Object, Boolean>()), 0);
    }

    private static boolean walk(Object element, Object context, Visitor visitor, Set<Object> seen, int depth) {
        if (element == null || depth > 8 || !seen.add(element)) return false;
        if (visitor.visit(element)) return true;
        List<Object> children = new ArrayList<Object>();
        if (element instanceof IStructureElementChain) {
            Object[] f = ((IStructureElementChain<?>) element).fallbacks();
            if (f != null) Collections.addAll(children, f);
        }
        if ("com.gtnewhorizon.structurelib.structure.LazyStructureElement".equals(element.getClass().getName())) {
            try {
                Method get = element.getClass().getDeclaredMethod("get", Object.class);
                get.setAccessible(true);
                children.add(get.invoke(element, context));
            } catch (Throwable ignored) {
                // left out
            }
        }
        for (Class<?> k = element.getClass(); k != null && k != Object.class; k = k.getSuperclass()) {
            for (Field f : k.getDeclaredFields()) {
                if (Modifier.isStatic(f.getModifiers())) continue;
                try {
                    f.setAccessible(true);
                    Object v = f.get(element);
                    if (v instanceof IStructureElement) {
                        children.add(v);
                    } else if (v instanceof IStructureElement[]) {
                        for (int i = 0; i < Array.getLength(v); i++) children.add(Array.get(v, i));
                    } else if (v instanceof Collection) {
                        for (Object x : (Collection<?>) v) {
                            if (x instanceof IStructureElement) children.add(x);
                        }
                    }
                } catch (Throwable ignored) {
                    // not readable
                }
            }
        }
        for (Object child : children) {
            if (walk(child, context, visitor, seen, depth + 1)) return true;
        }
        return false;
    }

    /** name -> {min, max} of the structure's declared channels. */
    private static Map<String, int[]> declaredChannels(IStructureDefinition<?> definition) {
        Map<String, int[]> out = new TreeMap<String, int[]>();
        if (definition == null) return out;
        try {
            Method m = definition.getClass().getMethod("getChannelDefinitions");
            Object defs = m.invoke(definition);
            if (!(defs instanceof Collection)) return out;
            for (Object d : (Collection<?>) defs) {
                Method name = d.getClass().getMethod("getChannel"), min = d.getClass().getMethod("getMinimumValue"),
                    max = d.getClass().getMethod("getMaximumValue");
                name.setAccessible(true);
                min.setAccessible(true);
                max.setAccessible(true);
                out.put(String.valueOf(name.invoke(d)), new int[] {((Integer) min.invoke(d)).intValue(), ((Integer) max.invoke(d)).intValue()});
            }
        } catch (Throwable ignored) {
            // a StructureLib without channel definitions
        }
        return out;
    }

    // ------------------------------------------------------------ small things

    static long pack(int x, int y, int z) {
        long m = (1L << 21) - 1;
        return ((x + (1L << 20)) & m) << 42 | ((y + (1L << 20)) & m) << 21 | ((z + (1L << 20)) & m);
    }

    private static final Comparator<String> KEY_ORDER = new Comparator<String>() {

        @Override
        public int compare(String a, String b) {
            int i = a.lastIndexOf('@'), j = b.lastIndexOf('@');
            String na = i < 0 ? a : a.substring(0, i), nb = j < 0 ? b : b.substring(0, j);
            int c = na.compareTo(nb);
            if (c != 0) return c;
            c = Long.compare(meta(a, i), meta(b, j));
            return c != 0 ? c : a.compareTo(b);
        }

        private long meta(String k, int at) {
            try {
                return at < 0 ? 0 : Long.parseLong(k.substring(at + 1));
            } catch (NumberFormatException e) {
                return Long.MAX_VALUE;
            }
        }
    };

    private static String itemKey(ItemStack s) {
        if (s == null || s.getItem() == null) return null;
        Object id = Item.itemRegistry.getNameForObject(s.getItem());
        return id == null ? null : BookFiles.itemKey(String.valueOf(id), s.getItemDamage());
    }

    private final Set<Object> ordered = Collections.newSetFromMap(new IdentityHashMap<Object, Boolean>());

    /**
     * Elements over a block map list their blocks in HashMap order, and a survival build places the first, so it
     * changed between runs; each such list is put in a fixed order, its hint block first.
     */
    private void orderBlockMaps(Object root, final Object context) {
        final List<Object> elements = new ArrayList<Object>();
        collectElements(root, elements, Collections.newSetFromMap(new IdentityHashMap<Object, Boolean>()), 0);
        for (Object top : elements) {
            walk(top, context, new Visitor() {

                @Override
                public boolean visit(Object element) {
                    if (ordered.add(element)) orderBlockMap(element, context);
                    return false;
                }
            });
        }
    }

    private static void collectElements(Object o, List<Object> out, Set<Object> seen, int depth) {
        if (o == null || depth > 5 || o instanceof World || o instanceof TileEntity || o instanceof Entity || !seen.add(o)) return;
        if (o instanceof IStructureElement) {
            out.add(o);
            return;
        }
        if (o instanceof Object[]) {
            for (Object x : (Object[]) o) collectElements(x, out, seen, depth + 1);
            return;
        }
        if (o instanceof Map) {
            for (Object x : ((Map<?, ?>) o).values()) collectElements(x, out, seen, depth + 1);
            return;
        }
        if (o instanceof Collection) {
            for (Object x : (Collection<?>) o) collectElements(x, out, seen, depth + 1);
            return;
        }
        if (o.getClass().getName().startsWith("java.")) return;
        for (Class<?> k = o.getClass(); k != null && k != Object.class; k = k.getSuperclass()) {
            for (Field f : k.getDeclaredFields()) {
                if (Modifier.isStatic(f.getModifiers()) || f.getType().isPrimitive()) continue;
                try {
                    f.setAccessible(true);
                    collectElements(f.get(o), out, seen, depth + 1);
                } catch (Throwable ignored) {
                    // not readable
                }
            }
        }
    }

    private void orderBlockMap(Object element, Object context) {
        Object map = field(element, "val$blocsMap");
        if (!(map instanceof Map) || !(element instanceof IStructureElement)) return;
        try {
            @SuppressWarnings("unchecked")
            IStructureElement<Object> e = (IStructureElement<Object>) element;
            IStructureElement.BlocksToPlace btp = e.getBlocksToPlace(context, emptyWorld, 0, 64, 0, null, null);
            if (btp == null || !(btp.getStacks() instanceof Collection)) return;
            Object block = field(element, "val$defaultBlock"), meta = field(element, "val$defaultMeta");
            String first = block instanceof Block && meta instanceof Integer ? itemKey(new ItemStack((Block) block, 1, (Integer) meta)) : null;
            final Map<ItemStack, String> keys = new IdentityHashMap<ItemStack, String>();
            List<ItemStack> list = new ArrayList<ItemStack>();
            for (ItemStack s : btp.getStacks()) {
                String k = itemKey(s);
                keys.put(s, k == null ? "" : k);
                list.add(s);
            }
            final String head = first;
            Collections.sort(list, (a, b) -> {
                String ka = keys.get(a), kb = keys.get(b);
                if (ka.equals(head) != kb.equals(head)) return ka.equals(head) ? -1 : 1;
                return KEY_ORDER.compare(ka, kb);
            });
            Field f = IStructureElement.BlocksToPlace.class.getDeclaredField("stacks");
            f.setAccessible(true);
            f.set(btp, list);
        } catch (Throwable ignored) {
            // left in its own order
        }
    }

    /** BR6343's creative source prefers whatever an earlier build took; each build starts from NEI's order instead. */
    private void forgetTaken() {
        Object taken = creative == null ? null : field(creative, "tempItemList");
        if (taken instanceof Map) ((Map<?, ?>) taken).clear();
    }

    private static Object field(Object target, String name) {
        for (Class<?> c = target.getClass(); c != null; c = c.getSuperclass()) {
            try {
                Field f = c.getDeclaredField(name);
                f.setAccessible(true);
                return f.get(target);
            } catch (NoSuchFieldException e) {
                // the parent may have it
            } catch (Throwable t) {
                return null;
            }
        }
        return null;
    }

    /** GregTech's machine update thread, off while building as BlockRenderer6343 does; returns what it was, null if unknown. */
    private static Boolean gtUpdates(Boolean set) {
        try {
            Object proxy = Class.forName("gregtech.GTMod").getField("proxy").get(null);
            Object manager = proxy.getClass().getMethod("getRunnableUpdateManager").invoke(proxy);
            if (set != null) {
                manager.getClass().getMethod("setCurrentThreadEnabled", boolean.class).invoke(manager, set);
                return set;
            }
            Boolean was = (Boolean) manager.getClass().getMethod("isCurrentThreadEnabled").invoke(manager);
            if (Boolean.TRUE.equals(was)) manager.getClass().getMethod("setCurrentThreadEnabled", boolean.class).invoke(manager, Boolean.FALSE);
            return was;
        } catch (Throwable t) {
            return null;
        }
    }

    private static String modVersion(String modId) {
        for (cpw.mods.fml.common.ModContainer mod : cpw.mods.fml.common.Loader.instance().getModList()) {
            if (modId.equalsIgnoreCase(mod.getModId())) return mod.getVersion();
        }
        return null;
    }

    static String reason(Throwable t) {
        Throwable c = t;
        while (c instanceof java.lang.reflect.InvocationTargetException && c.getCause() != null) c = c.getCause();
        if (c instanceof StructureFiles.Problem) return c.getMessage();
        StackTraceElement[] stack = c.getStackTrace();
        String where = stack.length == 0 ? "" : " at " + stack[0].getClassName().substring(stack[0].getClassName().lastIndexOf('.') + 1) + "." + stack[0].getMethodName();
        return c.getClass().getSimpleName() + where;
    }

    private void skip(String reason, String id) {
        count(skipped, reason);
        String ids = skippedIds.get(reason);
        if (ids == null) skippedIds.put(reason, id);
        else if (skipped.get(reason).intValue() <= 10) skippedIds.put(reason, ids + ", " + id);
    }

    private static void count(Map<String, Integer> m, String key) {
        Integer n = m.get(key);
        m.put(key, Integer.valueOf(n == null ? 1 : n.intValue() + 1));
    }

    private void noteTime(String id, long millis) {
        slowest.put(id, Long.valueOf(millis));
        if (slowest.size() > 5) {
            String least = null;
            for (Map.Entry<String, Long> e : slowest.entrySet()) {
                if (least == null || e.getValue().longValue() < slowest.get(least).longValue()) least = e.getKey();
            }
            slowest.remove(least);
        }
    }

    private Map<String, Object> slowestSeconds() {
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        List<Map.Entry<String, Long>> list = new ArrayList<Map.Entry<String, Long>>(slowest.entrySet());
        Collections.sort(list, (a, b) -> Long.compare(b.getValue().longValue(), a.getValue().longValue()));
        for (Map.Entry<String, Long> e : list) out.put(e.getKey(), Double.valueOf(Math.round(e.getValue().longValue() / 100.0) / 10.0));
        return out;
    }
}
