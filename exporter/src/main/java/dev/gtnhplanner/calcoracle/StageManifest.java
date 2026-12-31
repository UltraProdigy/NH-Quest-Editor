package dev.gtnhplanner.calcoracle;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;

/**
 * stages.json, written at the end of a run to {@code gtnh.oracle.stageManifest}: which stages the
 * output holds, what build it came from, which files belong to each stage and when each pass ran.
 */
public final class StageManifest {

    public static final String FORMAT = "nh-quest-editor.stages.v1";

    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().serializeNulls().disableHtmlEscaping().create();
    private static final Map<String, Long> MARKS = new LinkedHashMap<String, Long>();
    private static volatile String dataFile;
    private static volatile boolean questList, movingStacks;
    private static volatile Map<String, Object> books;
    private static volatile Map<String, Object> structures;
    private static final Map<String, String> FAILED = new LinkedHashMap<String, String>();
    private static final Set<String> FINISHED = new LinkedHashSet<String>();
    /** Pieces of a stage that failed without failing it (e.g. single icons): count and first reason. */
    private static final Map<String, int[]> PART_COUNTS = new LinkedHashMap<String, int[]>();
    private static final Map<String, String> PART_FIRST = new LinkedHashMap<String, String>();

    private StageManifest() {}

    /** Notes the time a pass started or ended (e.g. "dataStarted"). */
    public static void mark(String name) {
        synchronized (MARKS) {
            MARKS.put(name, Long.valueOf(System.currentTimeMillis()));
        }
    }

    public static void dataWritten(String file) {
        dataFile = new File(file).getName();
    }

    /** What the quest icon pass covered: the quest stack list, the moving stacks of the item icon pass. */
    public static void questPass(boolean list, boolean moving) {
        questList = list;
        movingStacks = moving;
    }

    /** What the books stage wrote: the guide's versions and counts, the other books' under "thaum", "lexica", "tinker", "opencomputers", "hee", "witchery" and "binnie", and which are "done". */
    public static void books(Map<String, Object> info) {
        books = info;
    }

    /** What the structures stage wrote: counts, skips and failures. */
    public static void structures(Map<String, Object> info) {
        structures = info;
    }

    /**
     * A stage that ran but failed: left out of "stages", with its reason under "failed", and the other
     * stages go on. The first reason given for a stage is kept.
     */
    public static void failed(String stage, String reason) {
        synchronized (FAILED) {
            if (!FAILED.containsKey(stage)) FAILED.put(stage, oneLine(reason));
        }
        GtnhCalcOracleMod.LOG.error("GTNH export stage {} failed: {}", stage, oneLine(reason));
        checkpoint();
    }

    public static void failed(String stage, Throwable t) {
        Throwable cause = t instanceof java.util.concurrent.ExecutionException && t.getCause() != null ? t.getCause() : t;
        GtnhCalcOracleMod.LOG.error("GTNH export stage " + stage + " failed.", cause);
        failed(stage, String.valueOf(cause));
    }

    public static boolean hasFailed(String stage) {
        synchronized (FAILED) {
            return FAILED.containsKey(stage);
        }
    }

    /** A stage whose output is all written; stages.json is rewritten so a later crash leaves it listed. */
    public static void finished(String stage) {
        synchronized (FINISHED) {
            FINISHED.add(stage);
        }
        checkpoint();
    }

    /** One piece of a stage that failed while the stage went on, as "stage/part" (e.g. "items/item-icons"). */
    public static void partFailed(String part, String reason) {
        synchronized (PART_COUNTS) {
            int[] count = PART_COUNTS.get(part);
            if (count == null) {
                PART_COUNTS.put(part, count = new int[1]);
                PART_FIRST.put(part, oneLine(reason));
            }
            count[0]++;
        }
    }

    private static void checkpoint() {
        try {
            write(Stages.current());
        } catch (Throwable t) {
            GtnhCalcOracleMod.LOG.warn("Could not update the stage manifest: " + t);
        }
    }

    static String oneLine(String reason) {
        String s = String.valueOf(reason).replaceAll("\\s+", " ").trim();
        return s.length() > 300 ? s.substring(0, 297) + "..." : s;
    }

    public static synchronized void write(Stages stages) {
        String path = System.getProperty("gtnh.oracle.stageManifest", "");
        if (path.isEmpty()) return;
        Map<String, Long> marks;
        synchronized (MARKS) {
            marks = new LinkedHashMap<String, Long>(MARKS);
        }
        Map<String, String> failed;
        synchronized (FAILED) {
            failed = new LinkedHashMap<String, String>(FAILED);
        }
        synchronized (PART_COUNTS) {
            for (Map.Entry<String, int[]> e : PART_COUNTS.entrySet()) {
                int n = e.getValue()[0];
                failed.put(e.getKey(), n + (n == 1 ? " failure" : " failures") + ", first: " + PART_FIRST.get(e.getKey()));
            }
        }
        List<String> finished;
        synchronized (FINISHED) {
            finished = new ArrayList<String>(FINISHED);
        }
        Map<String, Object> root = build(
            stages,
            System.getProperty("gtnh.oracle.datasetVersionId", ""),
            System.getProperty("gtnh.oracle.packVersion", ""),
            dataFile,
            questList,
            movingStacks,
            marks,
            System.currentTimeMillis(),
            books,
            failed,
            finished
        );
        if (structures != null) root.put("structures", structures);
        File file = new File(path);
        File parent = file.getAbsoluteFile().getParentFile();
        if (parent != null) parent.mkdirs();
        // Written beside it and moved over it, so a crash mid-write leaves the last whole one.
        File tmp = new File(file.getPath() + ".tmp");
        try {
            try (Writer writer = new OutputStreamWriter(new FileOutputStream(tmp), "UTF-8")) {
                GSON.toJson(root, writer);
                writer.write('\n');
            }
            Files.move(tmp.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            GtnhCalcOracleMod.LOG.info("GTNH export stage manifest written to {}: {} done of {}.", file, root.get("stages"), stages);
        } catch (Throwable t) {
            GtnhCalcOracleMod.LOG.error("Could not write the stage manifest " + file + ".", t);
        }
    }

    static Map<String, Object> build(
        Stages stages,
        String build,
        String packVersion,
        String dataFile,
        boolean questList,
        boolean movingStacks,
        Map<String, Long> marks,
        long finishedAt
    ) {
        return build(stages, build, packVersion, dataFile, questList, movingStacks, marks, finishedAt, null,
            java.util.Collections.<String, String>emptyMap());
    }

    static Map<String, Object> build(
        Stages stages,
        String build,
        String packVersion,
        String dataFile,
        boolean questList,
        boolean movingStacks,
        Map<String, Long> marks,
        long finishedAt,
        Map<String, Object> books,
        Map<String, String> failed
    ) {
        return build(stages, build, packVersion, dataFile, questList, movingStacks, marks, finishedAt, books, failed, null);
    }

    /**
     * finished: the stages whose output is all written so far, or null for every stage that ran.
     * "stages" holds those that finished and didn't fail; "pending" those still running when written.
     * "failed" keys are stage ids, or "stage/part" for pieces that failed without failing their stage
     * (for books, "books/guide", "books/thaum", "books/lexica", "books/tinker", "books/opencomputers", "books/hee", "books/witchery" and "books/binnie" are whole books).
     */
    static Map<String, Object> build(
        Stages stages,
        String build,
        String packVersion,
        String dataFile,
        boolean questList,
        boolean movingStacks,
        Map<String, Long> marks,
        long finishedAt,
        Map<String, Object> books,
        Map<String, String> failed,
        Collection<String> finished
    ) {
        Map<String, Object> root = new LinkedHashMap<String, Object>();
        root.put("format", FORMAT);
        List<String> done = new ArrayList<String>();
        List<String> pending = new ArrayList<String>();
        for (String stage : stages.run()) {
            if (failed.containsKey(stage)) continue;
            if (finished == null || finished.contains(stage)) done.add(stage);
            else pending.add(stage);
        }
        root.put("stages", done);
        root.put("complete", Boolean.valueOf(stages.complete() && done.size() == stages.run().size()));
        if (!pending.isEmpty()) root.put("pending", pending);
        root.put("requested", stages.requested());
        root.put("notExported", stages.notExported());
        root.put("build", build);
        // A stable release names its version; a daily is only known by its tag.
        root.put("kind", packVersion.isEmpty() ? "daily" : "stable");
        root.put("packVersion", packVersion.isEmpty() ? null : packVersion);
        root.put("minecraftVersion", "1.7.10");
        root.put("exporterVersion", Tags.VERSION);
        root.put("finishedAt", iso(finishedAt));

        // Paths are relative to the exporter's output folders: records/, icons/, nei-layouts/, books/ and structures/.
        Map<String, Object> outputs = new LinkedHashMap<String, Object>();
        if (done.contains("data")) {
            List<String> files = new ArrayList<String>();
            files.add(dataFile != null ? "records/" + dataFile : "records/");
            files.add("nei-layouts/");
            files.add("gui-textures.tar.gz");
            outputs.put("data", files);
        }
        if (done.contains("items")) {
            List<String> files = new ArrayList<String>();
            files.add("icons/*.png");
            if (movingStacks) files.add("icons/quest/ (moving item and fluid stacks)");
            outputs.put("items", files);
        }
        if (done.contains("quests")) {
            List<String> files = new ArrayList<String>();
            files.add("icons/quest/");
            outputs.put("quests", files);
        }
        if (done.contains("books")) {
            List<String> files = new ArrayList<String>();
            Object written = books == null ? null : books.get("done");
            if (written instanceof Collection) {
                for (Object book : (Collection<?>) written) files.add("books/" + book + "/");
            } else {
                files.add("books/guide/");
            }
            outputs.put("books", files);
        }
        if (done.contains("structures")) outputs.put("structures", java.util.Collections.singletonList("structures/"));
        root.put("outputs", outputs);
        if (!failed.isEmpty()) root.put("failed", failed);
        if (books != null) root.put("books", books);

        Map<String, Object> quest = new LinkedHashMap<String, Object>();
        quest.put("questList", Boolean.valueOf(questList));
        quest.put("movingItemStacks", Boolean.valueOf(movingStacks));
        root.put("questIcons", quest);

        Map<String, Object> times = new LinkedHashMap<String, Object>();
        for (Map.Entry<String, Long> e : marks.entrySet()) {
            times.put(e.getKey(), iso(e.getValue().longValue()));
        }
        root.put("marks", times);
        return root;
    }

    private static String iso(long millis) {
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'");
        format.setTimeZone(TimeZone.getTimeZone("UTC"));
        return format.format(new Date(millis));
    }
}
