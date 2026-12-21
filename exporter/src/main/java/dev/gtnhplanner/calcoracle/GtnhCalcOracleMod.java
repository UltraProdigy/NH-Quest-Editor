package dev.gtnhplanner.calcoracle;

import cpw.mods.fml.common.FMLCommonHandler;
import cpw.mods.fml.common.Loader;
import cpw.mods.fml.common.Mod;
import cpw.mods.fml.common.event.FMLInitializationEvent;
import cpw.mods.fml.common.event.FMLServerStartedEvent;
import dev.gtnhplanner.calcoracle.icons.PngWriter;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;

import java.lang.reflect.Method;
import java.util.concurrent.Callable;
import java.util.concurrent.atomic.AtomicBoolean;

@Mod(modid = GtnhCalcOracleMod.MODID, name = "GTNH Calculation Oracle", version = Tags.VERSION)
public final class GtnhCalcOracleMod {

    public static final String MODID = "gtnhcalcoracle";
    public static final Logger LOG = LogManager.getLogger("GTNHCalcOracle");

    private static final AtomicBoolean AUTORUN_STARTED = new AtomicBoolean(false);

    @Mod.EventHandler
    public void init(FMLInitializationEvent event) {
        if (!Boolean.getBoolean("gtnh.oracle.autorun")) {
            return;
        }

        LOG.info("GTNH calculation oracle autorun enabled.");
        CclWorldGuard.register();
        if (FMLCommonHandler.instance().getSide().isClient()) {
            registerClientAutorunHandler();
        }
    }

    @Mod.EventHandler
    public void serverStarted(FMLServerStartedEvent event) {
        if (FMLCommonHandler.instance().getSide().isClient()) {
            return;
        }

        requestAutorunExport("server-started");
    }

    public static void requestAutorunExport(String trigger) {
        if (!Boolean.getBoolean("gtnh.oracle.autorun")) {
            return;
        }

        if (!AUTORUN_STARTED.compareAndSet(false, true)) {
            return;
        }

        Runnable task = new Runnable() {
            @Override
            public void run() {
                Stages stages;
                try {
                    stages = Stages.current();
                } catch (IllegalArgumentException e) {
                    LOG.error("GTNH calculation oracle export failed: {}", e.getMessage());
                    FMLCommonHandler.instance().exitJava(2, false);
                    return;
                }
                LOG.info("GTNH export stages: {} (asked for {}).", stages, String.join(",", stages.requested()));
                if (stages.dataAdded()) {
                    LOG.warn("Item icons are found by walking the recipes, so the data stage runs too.");
                }
                for (String stage : stages.notExported()) {
                    LOG.info("Export stage {} has no exporter yet; skipped.", stage);
                }

                // A stage that fails is recorded in stages.json and the others go on; the workflow
                // publishes only the stages listed as done.
                if (stages.has(Stages.Stage.DATA)) {
                    try {
                        LOG.info("GTNH calculation oracle export started from {}.", trigger);
                        StageManifest.mark("dataStarted");
                        GtnhCalcOracleExporter.ExportResult result = new GtnhCalcOracleExporter().export();
                        StageManifest.dataWritten(result.outputFile);
                        StageManifest.mark("dataFinished");
                        LOG.info(
                            "GTNH calculation oracle export wrote {} with {} recipe(s) across {} adapter(s).",
                            result.outputFile,
                            Integer.valueOf(result.recipeCount),
                            Integer.valueOf(result.adapterCount)
                        );
                        StageManifest.finished(Stages.Stage.DATA.id);
                    } catch (Throwable t) {
                        StageManifest.failed(Stages.Stage.DATA.id, t);
                        if (stages.has(Stages.Stage.ITEMS)) {
                            StageManifest.failed(Stages.Stage.ITEMS.id, "skipped: item icons are found by the recipe walk of the data stage, which failed");
                        }
                    }
                }

                boolean client = FMLCommonHandler.instance().getSide().isClient();
                if (stages.has(Stages.Stage.BOOKS)) {
                    exportBooks(client);
                }
                boolean items = stages.has(Stages.Stage.ITEMS) && !StageManifest.hasFailed(Stages.Stage.ITEMS.id);
                if (client && items) {
                    exportIconsThenExit(stages, "dev.gtnhplanner.calcoracle.icons.ClientItemStackIconRenderer", "exportQueuedIconsThen", false);
                    return;
                }
                if (client && stages.has(Stages.Stage.QUESTS)) {
                    // Nothing ran before this, so the client may be mid-tick: open the screen on its thread.
                    exportIconsThenExit(stages, "dev.gtnhplanner.calcoracle.icons.QuestStackIconExporter", "exportQuestListThen", true);
                    return;
                }

                PngWriter.awaitAll();
                exitWithManifest(stages);
            }
        };

        Thread thread = new Thread(task);
        thread.setDaemon(false);
        thread.setName("gtnh-calc-oracle-export");
        thread.start();
    }

    private static void registerClientAutorunHandler() {
        try {
            Class<?> handlerClass = Class.forName("dev.gtnhplanner.calcoracle.ClientAutorunHandler");
            Object handler = handlerClass.getConstructor().newInstance();
            FMLCommonHandler.instance().bus().register(handler);
            LOG.info("GTNH calculation oracle client autorun handler registered.");
        } catch (Throwable t) {
            LOG.error("Could not register GTNH calculation oracle client autorun handler.", t);
            FMLCommonHandler.instance().exitJava(2, false);
        }
    }

    /**
     * Writes stages.json and exits: 0 when every stage that ran is done, 3 when some failed and at
     * least one is done, 2 when none is.
     */
    static void exitWithManifest(Stages stages) {
        int done = 0, failed = 0;
        for (String stage : stages.run()) {
            if (StageManifest.hasFailed(stage)) failed++;
            else done++;
        }
        StageManifest.write(stages);
        FMLCommonHandler.instance().exitJava(failed == 0 ? 0 : done > 0 ? 3 : 2, false);
    }

    private static void exportIconsThenExit(final Stages stages, String className, String methodName, boolean onClientThread) {
        try {
            Class<?> renderer = Class.forName(className);
            final Method method = renderer.getMethod(methodName, Runnable.class);
            final Runnable after = new Runnable() {
                @Override
                public void run() {
                    try {
                        // The PNGs are encoded in the background: wait for the last ones before exiting.
                        PngWriter.awaitAll();
                        StageManifest.mark("iconsFinished");
                        LOG.info("GTNH calculation oracle icon export finished.");
                        for (Stages.Stage stage : new Stages.Stage[] {Stages.Stage.ITEMS, Stages.Stage.QUESTS}) {
                            if (stages.has(stage) && !StageManifest.hasFailed(stage.id)) StageManifest.finished(stage.id);
                        }
                    } catch (Throwable t) {
                        LOG.error("GTNH icon export could not finish.", t);
                        for (Stages.Stage stage : new Stages.Stage[] {Stages.Stage.ITEMS, Stages.Stage.QUESTS}) {
                            if (stages.has(stage)) StageManifest.failed(stage.id, "icons could not be finished: " + t);
                        }
                    }
                    exitWithManifest(stages);
                }
            };
            if (onClientThread) {
                ClientThread.call(new Callable<Object>() {
                    @Override
                    public Object call() throws Exception {
                        return method.invoke(null, after);
                    }
                }, 5);
            } else {
                method.invoke(null, after);
            }
        } catch (Throwable t) {
            LOG.error("GTNH calculation oracle queued icon export failed.", t);
            for (Stages.Stage stage : new Stages.Stage[] {Stages.Stage.ITEMS, Stages.Stage.QUESTS}) {
                if (stages.has(stage)) StageManifest.failed(stage.id, "the icon pass could not start: " + t);
            }
            exitWithManifest(stages);
        }
    }

    /** The books stage. A failure is recorded in stages.json and the other stages go on. */
    private static void exportBooks(boolean client) {
        StageManifest.mark("booksStarted");
        try {
            if (!client) throw new IllegalStateException("the books stage needs the client");
            long deadline = System.currentTimeMillis() + 5L * 60L * 1000L;
            while (!dev.gtnhplanner.calcoracle.books.GuideBookExporter.pagesLoaded()) {
                if (System.currentTimeMillis() > deadline) {
                    LOG.warn("GuideNH has not loaded every guide after 5 minutes; exporting what it has.");
                    break;
                }
                Thread.sleep(1000);
            }
            final java.io.File dir = new java.io.File(System.getProperty("gtnh.oracle.booksDir", "books"));
            java.util.Map<String, Object> info = ClientThread.call(new Callable<java.util.Map<String, Object>>() {
                @Override
                public java.util.Map<String, Object> call() throws Exception {
                    return new dev.gtnhplanner.calcoracle.books.GuideBookExporter(dir).export();
                }
            }, 20);
            StageManifest.books(info);
            LOG.info("GTNH books stage wrote {}: {}.", dir, info);
            Object failedPages = info.get("failedPages");
            if (failedPages instanceof Number && ((Number) failedPages).intValue() > 0) {
                // books.guide.tar.gz is one file, so these go out as their Markdown source with the error.
                StageManifest.partFailed("books/pages", failedPages + " page(s) could not be read; published with their source");
            }
            StageManifest.mark("booksFinished");
            StageManifest.finished(Stages.Stage.BOOKS.id);
        } catch (Throwable t) {
            StageManifest.failed(Stages.Stage.BOOKS.id, t);
            StageManifest.mark("booksFinished");
        }
    }

    static boolean isModLoaded(String modId) {
        try {
            return Loader.isModLoaded(modId);
        } catch (Throwable ignored) {
            return false;
        }
    }
}
