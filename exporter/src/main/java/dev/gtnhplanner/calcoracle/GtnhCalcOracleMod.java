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

                boolean client = FMLCommonHandler.instance().getSide().isClient();
                if (stages.has(Stages.Stage.LANG)) {
                    exportLang(client);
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
        // Last, so a structure that hangs the game costs only this stage.
        if (stages.has(Stages.Stage.STRUCTURES)) exportStructures();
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

    /** The lang stage: this boot's language under gtnh.oracle.langDir; the workflow boots once per language. */
    private static void exportLang(boolean client) {
        StageManifest.mark("langStarted");
        if (!client) {
            StageManifest.failed(Stages.Stage.LANG.id, "the lang stage needs the client");
            return;
        }
        try {
            LOG.info("GTNH lang stage started.");
            java.io.File dir = new java.io.File(System.getProperty("gtnh.oracle.langDir", "lang"));
            java.io.File stacks = new java.io.File(System.getProperty("gtnh.oracle.langStacks", new java.io.File(dir, "stacks.json").getPath()));
            java.util.Map<String, Object> info = new dev.gtnhplanner.calcoracle.lang.LangDump(dir, stacks).run();
            langBooks(new java.io.File(dir, String.valueOf(info.get("locale"))));
            StageManifest.mark("langFinished");
            LOG.info("GTNH lang stage wrote {}: {}.", dir, info);
            StageManifest.finished(Stages.Stage.LANG.id);
        } catch (Throwable t) {
            StageManifest.mark("langFinished");
            StageManifest.failed(Stages.Stage.LANG.id, t);
        }
    }

    /** The books as this boot's language shows them, under <locale>/books; a book that fails is noted in books/info.json. */
    private static void langBooks(java.io.File localeDir) {
        final java.io.File dir = new java.io.File(localeDir, "books");
        java.util.Map<String, Object> info = new java.util.LinkedHashMap<String, Object>();
        try {
            info.put("guide", exportBook(new Book() {
                @Override
                public java.util.Map<String, Object> export() throws Exception {
                    return new dev.gtnhplanner.calcoracle.books.GuideBookExporter(dir).export();
                }
            }, true));
        } catch (Throwable t) {
            Throwable cause = t instanceof java.util.concurrent.ExecutionException && t.getCause() != null ? t.getCause() : t;
            LOG.error("GTNH lang stage: guide export failed.", cause);
            info.put("guideError", String.valueOf(cause));
        }
        // Another language's texts only where the en_US boot's book let them through (BookLang).
        final boolean en = localeDir.getName().equals("en_US");
        final java.io.File enBooks = new java.io.File(new java.io.File(localeDir.getParentFile(), "en_US"), "books");
        try {
            final java.io.File thaum = new java.io.File(enBooks, "thaum/thaum.json");
            if (!en && !thaum.isFile()) throw new dev.gtnhplanner.calcoracle.books.ThaumFiles.Problem("the en_US boot wrote no Thaumonomicon");
            info.put("thaum", exportBook(new Book() {
                @Override
                public java.util.Map<String, Object> export() throws Exception {
                    return en ? new dev.gtnhplanner.calcoracle.books.ThaumBookExporter(dir).export()
                        : new dev.gtnhplanner.calcoracle.books.ThaumBookExporter(dir, thaum).export();
                }
            }, false));
        } catch (Throwable t) {
            // The log is public: the reason only.
            info.put("thaumError", dev.gtnhplanner.calcoracle.books.ThaumFiles.reason(t));
        }
        try {
            final java.io.File lexica = new java.io.File(enBooks, "lexica/lexica.json");
            if (!en && !lexica.isFile()) throw new dev.gtnhplanner.calcoracle.books.ThaumFiles.Problem("the en_US boot wrote no Lexica Botania");
            info.put("lexica", exportBook(new Book() {
                @Override
                public java.util.Map<String, Object> export() throws Exception {
                    return en ? new dev.gtnhplanner.calcoracle.books.LexicaBookExporter(dir).export()
                        : new dev.gtnhplanner.calcoracle.books.LexicaBookExporter(dir, lexica).export();
                }
            }, false));
        } catch (Throwable t) {
            info.put("lexicaError", dev.gtnhplanner.calcoracle.books.ThaumFiles.reason(t));
        }
        try {
            final java.io.File tinker = new java.io.File(enBooks, "tinker/tinker.json");
            if (!en && !tinker.isFile()) throw new dev.gtnhplanner.calcoracle.books.ThaumFiles.Problem("the en_US boot wrote no Tinkers' manuals");
            info.put("tinker", exportBook(new Book() {
                @Override
                public java.util.Map<String, Object> export() throws Exception {
                    return en ? new dev.gtnhplanner.calcoracle.books.TinkerBookExporter(dir).export()
                        : new dev.gtnhplanner.calcoracle.books.TinkerBookExporter(dir, tinker).export();
                }
            }, false));
        } catch (Throwable t) {
            info.put("tinkerError", dev.gtnhplanner.calcoracle.books.ThaumFiles.reason(t));
        }
        try {
            dev.gtnhplanner.calcoracle.books.BookFiles.writeJson(new java.io.File(dir, "info.json"), info);
        } catch (Throwable t) {
            LOG.warn("GTNH lang stage could not write {}: {}", dir, String.valueOf(t));
        }
    }

    private static final AtomicBoolean STRUCTURES_RAN = new AtomicBoolean(false);

    /** The structures stage: a controller that can't be built is counted and skipped; the stage fails only when none can. */
    private static void exportStructures() {
        if (!STRUCTURES_RAN.compareAndSet(false, true)) return;
        StageManifest.mark("structuresStarted");
        if (!FMLCommonHandler.instance().getSide().isClient()) {
            StageManifest.failed(Stages.Stage.STRUCTURES.id, "the structures stage needs the client");
            return;
        }
        java.io.File dir = new java.io.File(System.getProperty("gtnh.oracle.structuresDir", "structures"));
        try {
            java.util.Map<String, Object> info = new dev.gtnhplanner.calcoracle.structures.StructureExporter(dir).export();
            StageManifest.structures(info);
            StageManifest.mark("structuresFinished");
            LOG.info("GTNH structures stage wrote {}: {}.", dir, info);
            Object failed = info.get("failed");
            if (failed instanceof java.util.Map && !((java.util.Map<?, ?>) failed).isEmpty()) {
                int n = 0;
                for (Object v : ((java.util.Map<?, ?>) failed).values()) n += ((Number) v).intValue();
                StageManifest.partFailed("structures/controllers", n + " controller(s) could not be built; left out, first: " + ((java.util.Map<?, ?>) failed).keySet().iterator().next());
            }
            if (info.get("geometry") != null) StageManifest.partFailed("structures/geometry", String.valueOf(info.get("geometry")));
            StageManifest.finished(Stages.Stage.STRUCTURES.id);
        } catch (Throwable t) {
            StageManifest.mark("structuresFinished");
            StageManifest.failed(Stages.Stage.STRUCTURES.id, t instanceof dev.gtnhplanner.calcoracle.structures.StructureFiles.Problem ? t.getMessage() : String.valueOf(t));
        }
    }

    /** One book of the books stage: writes it and returns its counts. */
    private interface Book {

        java.util.Map<String, Object> export() throws Exception;
    }

    /**
     * The books stage: each book by itself, so one failing leaves the others. The stage fails only when all do;
     * a failure is recorded in stages.json and the other stages go on.
     */
    private static void exportBooks(boolean client) {
        StageManifest.mark("booksStarted");
        final java.io.File dir = new java.io.File(System.getProperty("gtnh.oracle.booksDir", "books"));
        java.util.Map<String, Object> info = new java.util.LinkedHashMap<String, Object>();
        java.util.List<String> done = new java.util.ArrayList<String>();
        java.util.Map<String, String> failed = new java.util.LinkedHashMap<String, String>();
        if (!client) {
            StageManifest.failed(Stages.Stage.BOOKS.id, "the books stage needs the client");
            StageManifest.mark("booksFinished");
            return;
        }

        try {
            java.util.Map<String, Object> guide = exportBook(new Book() {
                @Override
                public java.util.Map<String, Object> export() throws Exception {
                    return new dev.gtnhplanner.calcoracle.books.GuideBookExporter(dir).export();
                }
            }, true);
            LOG.info("GTNH books stage wrote the guide to {}: {}.", dir, guide);
            info.putAll(guide);
            done.add("guide");
            partFailed("books/pages", guide, "failedPages", "page(s) could not be read; published with their source");
        } catch (Throwable t) {
            Throwable cause = t instanceof java.util.concurrent.ExecutionException && t.getCause() != null ? t.getCause() : t;
            LOG.error("GTNH guide export failed.", cause);
            failed.put("guide", String.valueOf(cause));
        }

        try {
            java.util.Map<String, Object> thaum = exportBook(new Book() {
                @Override
                public java.util.Map<String, Object> export() throws Exception {
                    return new dev.gtnhplanner.calcoracle.books.ThaumBookExporter(dir).export();
                }
            }, false);
            LOG.info("GTNH books stage wrote the Thaumonomicon to {}: {}.", dir, thaum);
            info.put("thaum", thaum);
            done.add("thaum");
            partFailed("books/thaum-pages", thaum, "failedPages", "page(s) could not be read; left out");
            partFailed("books/thaum-entries", thaum, "failedEntries", "research entries could not be read; left out");
            if (thaum.containsKey("noTexts")) StageManifest.partFailed("books/thaum-texts", "no text written: " + thaum.get("noTexts"));
        } catch (Throwable t) {
            // The log is public: only what ThaumFiles.reason lets through, never the exception itself.
            failed.put("thaum", dev.gtnhplanner.calcoracle.books.ThaumFiles.reason(t));
        }

        try {
            java.util.Map<String, Object> lexica = exportBook(new Book() {
                @Override
                public java.util.Map<String, Object> export() throws Exception {
                    return new dev.gtnhplanner.calcoracle.books.LexicaBookExporter(dir).export();
                }
            }, false);
            LOG.info("GTNH books stage wrote the Lexica Botania to {}: {}.", dir, lexica);
            info.put("lexica", lexica);
            done.add("lexica");
            partFailed("books/lexica-pages", lexica, "failedPages", "page(s) could not be read; left out");
            partFailed("books/lexica-entries", lexica, "failedEntries", "entries could not be read; left out");
            partFailed("books/lexica-recipes", lexica, "failedRecipes", "recipe(s) could not be read; left out");
        } catch (Throwable t) {
            // As above: the reason only.
            failed.put("lexica", dev.gtnhplanner.calcoracle.books.ThaumFiles.reason(t));
        }

        try {
            java.util.Map<String, Object> tinker = exportBook(new Book() {
                @Override
                public java.util.Map<String, Object> export() throws Exception {
                    return new dev.gtnhplanner.calcoracle.books.TinkerBookExporter(dir).export();
                }
            }, false);
            LOG.info("GTNH books stage wrote the Tinkers' manuals to {}: {}.", dir, tinker);
            info.put("tinker", tinker);
            done.add("tinker");
            partFailed("books/tinker-pages", tinker, "failedPages", "page(s) could not be read; left blank");
        } catch (Throwable t) {
            failed.put("tinker", dev.gtnhplanner.calcoracle.books.ThaumFiles.reason(t));
        }

        try {
            java.util.Map<String, Object> oc = exportBook(new Book() {
                @Override
                public java.util.Map<String, Object> export() throws Exception {
                    return new dev.gtnhplanner.calcoracle.books.OpenComputersBookExporter(dir).export();
                }
            }, false);
            LOG.info("GTNH books stage wrote the OpenComputers manual to {}: {}.", dir, oc);
            info.put("opencomputers", oc);
            done.add("opencomputers");
        } catch (Throwable t) {
            failed.put("opencomputers", dev.gtnhplanner.calcoracle.books.ThaumFiles.reason(t));
        }

        try {
            java.util.Map<String, Object> hee = exportBook(new Book() {
                @Override
                public java.util.Map<String, Object> export() throws Exception {
                    return new dev.gtnhplanner.calcoracle.books.HeeBookExporter(dir).export();
                }
            }, false);
            LOG.info("GTNH books stage wrote the Ender Compendium to {}: {}.", dir, hee);
            info.put("hee", hee);
            done.add("hee");
        } catch (Throwable t) {
            failed.put("hee", dev.gtnhplanner.calcoracle.books.ThaumFiles.reason(t));
        }

        try {
            java.util.Map<String, Object> witchery = exportBook(new Book() {
                @Override
                public java.util.Map<String, Object> export() throws Exception {
                    return new dev.gtnhplanner.calcoracle.books.WitcheryBookExporter(dir).export();
                }
            }, false);
            LOG.info("GTNH books stage wrote what the Witchery books list to {}: {}.", dir, witchery);
            info.put("witchery", witchery);
            done.add("witchery");
        } catch (Throwable t) {
            failed.put("witchery", dev.gtnhplanner.calcoracle.books.ThaumFiles.reason(t));
        }

        try {
            java.util.Map<String, Object> binnie = exportBook(new Book() {
                @Override
                public java.util.Map<String, Object> export() throws Exception {
                    return new dev.gtnhplanner.calcoracle.books.BinnieBookExporter(dir).export();
                }
            }, false);
            LOG.info("GTNH books stage wrote the Binnie databases to {}: {}.", dir, binnie);
            info.put("binnie", binnie);
            done.add("binnie");
        } catch (Throwable t) {
            failed.put("binnie", dev.gtnhplanner.calcoracle.books.ThaumFiles.reason(t));
        }

        info.put("done", done);
        StageManifest.books(info);
        StageManifest.mark("booksFinished");
        if (done.isEmpty()) {
            StageManifest.failed(Stages.Stage.BOOKS.id,
                "guide: " + failed.get("guide") + "; Thaumonomicon: " + failed.get("thaum") + "; Lexica Botania: " + failed.get("lexica")
                    + "; Tinkers' manuals: " + failed.get("tinker") + "; OpenComputers manual: " + failed.get("opencomputers")
                    + "; Ender Compendium: " + failed.get("hee")
                    + "; Witchery books: " + failed.get("witchery") + "; Binnie databases: " + failed.get("binnie"));
            return;
        }
        for (java.util.Map.Entry<String, String> e : failed.entrySet()) {
            StageManifest.failed(Stages.Stage.BOOKS.id + "/" + e.getKey(), e.getValue());
        }
        StageManifest.finished(Stages.Stage.BOOKS.id);
    }

    private static java.util.Map<String, Object> exportBook(final Book book, boolean waitForGuide) throws Exception {
        if (waitForGuide) {
            long deadline = System.currentTimeMillis() + 5L * 60L * 1000L;
            while (!dev.gtnhplanner.calcoracle.books.GuideBookExporter.pagesLoaded()) {
                if (System.currentTimeMillis() > deadline) {
                    LOG.warn("GuideNH has not loaded every guide after 5 minutes; exporting what it has.");
                    break;
                }
                Thread.sleep(1000);
            }
        }
        return ClientThread.call(new Callable<java.util.Map<String, Object>>() {
            @Override
            public java.util.Map<String, Object> call() throws Exception {
                return book.export();
            }
        }, 20);
    }

    private static void partFailed(String part, java.util.Map<String, Object> info, String count, String what) {
        Object n = info.get(count);
        if (n instanceof Number && ((Number) n).intValue() > 0) StageManifest.partFailed(part, n + " " + what);
    }

    static boolean isModLoaded(String modId) {
        try {
            return Loader.isModLoaded(modId);
        } catch (Throwable ignored) {
            return false;
        }
    }
}
