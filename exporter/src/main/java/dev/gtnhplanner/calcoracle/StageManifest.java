package dev.gtnhplanner.calcoracle;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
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

    public static void write(Stages stages) {
        String path = System.getProperty("gtnh.oracle.stageManifest", "");
        if (path.isEmpty()) return;
        Map<String, Long> marks;
        synchronized (MARKS) {
            marks = new LinkedHashMap<String, Long>(MARKS);
        }
        Map<String, Object> root = build(
            stages,
            System.getProperty("gtnh.oracle.datasetVersionId", ""),
            System.getProperty("gtnh.oracle.packVersion", ""),
            dataFile,
            questList,
            movingStacks,
            marks,
            System.currentTimeMillis()
        );
        File file = new File(path);
        File parent = file.getAbsoluteFile().getParentFile();
        if (parent != null) parent.mkdirs();
        try (Writer writer = new OutputStreamWriter(new FileOutputStream(file), "UTF-8")) {
            GSON.toJson(root, writer);
            writer.write('\n');
            GtnhCalcOracleMod.LOG.info("GTNH export stage manifest written to {}: {}.", file, stages);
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
        Map<String, Object> root = new LinkedHashMap<String, Object>();
        root.put("format", FORMAT);
        root.put("stages", stages.run());
        root.put("complete", Boolean.valueOf(stages.complete()));
        root.put("requested", stages.requested());
        root.put("notExported", stages.notExported());
        root.put("build", build);
        // A stable release names its version; a daily is only known by its tag.
        root.put("kind", packVersion.isEmpty() ? "daily" : "stable");
        root.put("packVersion", packVersion.isEmpty() ? null : packVersion);
        root.put("minecraftVersion", "1.7.10");
        root.put("exporterVersion", Tags.VERSION);
        root.put("finishedAt", iso(finishedAt));

        // Paths are relative to the exporter's output folders: records/, icons/ and nei-layouts/.
        Map<String, Object> outputs = new LinkedHashMap<String, Object>();
        if (stages.has(Stages.Stage.DATA)) {
            List<String> files = new ArrayList<String>();
            files.add(dataFile != null ? "records/" + dataFile : "records/");
            files.add("nei-layouts/");
            files.add("gui-textures.tar.gz");
            outputs.put("data", files);
        }
        if (stages.has(Stages.Stage.ITEMS)) {
            List<String> files = new ArrayList<String>();
            files.add("icons/*.png");
            if (movingStacks) files.add("icons/quest/ (moving item and fluid stacks)");
            outputs.put("items", files);
        }
        if (stages.has(Stages.Stage.QUESTS)) {
            List<String> files = new ArrayList<String>();
            files.add("icons/quest/");
            outputs.put("quests", files);
        }
        root.put("outputs", outputs);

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
