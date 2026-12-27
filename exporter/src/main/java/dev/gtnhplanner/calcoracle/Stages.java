package dev.gtnhplanner.calcoracle;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Locale;

/**
 * Which parts of the export a run does, from {@code gtnh.oracle.stages}: a comma or space separated
 * list of stage names, or "all". Without it, the recipe export always runs and the icon stages follow
 * {@code gtnh.oracle.renderIcons}, as before stages existed.
 */
public final class Stages {

    public enum Stage {
        /** Recipes and NEI: the export JSON, NEI layouts and the icon names it refers to. */
        DATA("data", true),
        /** Item and fluid icons, and strips of the moving ones. */
        ITEMS("items", true),
        /** Animated quest icons from the quest stack list. */
        QUESTS("quests", true),
        /** GuideNH pages, pictures, LaTeX and Mermaid from the guide pack the client ships. */
        BOOKS("books", true),
        /** StructureLib multiblocks built in a dummy world: shapes per tier and channel, no textures. */
        STRUCTURES("structures", true),
        /** Spike: names, tooltips, NEI handler names and quest texts per language; only when named, never published. */
        LANG("lang", true, false);

        public final String id;
        /** False for stages that are accepted but have no exporter yet. */
        public final boolean implemented;
        /** Whether "all" and a full export include it. */
        public final boolean inAll;

        Stage(String id, boolean implemented) {
            this(id, implemented, true);
        }

        Stage(String id, boolean implemented, boolean inAll) {
            this.id = id;
            this.implemented = implemented;
            this.inAll = inAll;
        }

        static Stage byId(String id) {
            for (Stage stage : values()) {
                if (stage.id.equals(id)) return stage;
            }
            return null;
        }
    }

    private static Stages current;

    private final EnumSet<Stage> requested;
    private final EnumSet<Stage> run;
    private final boolean dataAdded;
    private final boolean explicit;

    private Stages(EnumSet<Stage> requested, boolean explicit) {
        this.requested = requested;
        this.explicit = explicit;
        EnumSet<Stage> run = EnumSet.noneOf(Stage.class);
        for (Stage stage : requested) {
            if (stage.implemented) run.add(stage);
        }
        // Item icons are found by walking the recipes, so they can't run without it.
        this.dataAdded = run.contains(Stage.ITEMS) && !run.contains(Stage.DATA);
        if (dataAdded) run.add(Stage.DATA);
        this.run = run;
    }

    public static Stages parse(String spec, boolean renderIcons) {
        EnumSet<Stage> requested = EnumSet.noneOf(Stage.class);
        if (spec == null || spec.trim().isEmpty()) {
            requested.add(Stage.DATA);
            if (renderIcons) {
                requested.add(Stage.ITEMS);
                requested.add(Stage.QUESTS);
            }
            return new Stages(requested, false);
        }
        for (String part : spec.trim().toLowerCase(Locale.ROOT).split("[,\\s]+")) {
            if (part.isEmpty()) continue;
            if (part.equals("all")) {
                for (Stage stage : Stage.values()) {
                    if (stage.inAll) requested.add(stage);
                }
                continue;
            }
            Stage stage = Stage.byId(part);
            if (stage == null) {
                throw new IllegalArgumentException("Unknown export stage \"" + part + "\"; known: all, " + ids(EnumSet.allOf(Stage.class)));
            }
            requested.add(stage);
        }
        if (requested.isEmpty()) {
            throw new IllegalArgumentException("No export stage in \"" + spec + "\".");
        }
        return new Stages(requested, true);
    }

    public static synchronized Stages current() {
        if (current == null) {
            current = parse(System.getProperty("gtnh.oracle.stages"), Boolean.getBoolean("gtnh.oracle.renderIcons"));
        }
        return current;
    }

    public boolean has(Stage stage) {
        return run.contains(stage);
    }

    /** Stages that run, in order. */
    public List<String> run() {
        return ids(run);
    }

    public List<String> requested() {
        return ids(requested);
    }

    /** Stages asked for that have no exporter yet. */
    public List<String> notExported() {
        List<String> out = new ArrayList<String>();
        for (Stage stage : requested) {
            if (!stage.implemented) out.add(stage.id);
        }
        return out;
    }

    /** Whether every stage with an exporter runs, i.e. the output is a full export. */
    public boolean complete() {
        for (Stage stage : Stage.values()) {
            if (stage.implemented && stage.inAll && !run.contains(stage)) return false;
        }
        return true;
    }

    /**
     * Whether the export JSON names each stack's icon file. Names are content hashes, so a data-only
     * export still matches the icons of another run; without stages they follow renderIcons as before.
     */
    public boolean namesIcons() {
        return has(Stage.DATA) && (explicit || has(Stage.ITEMS));
    }

    public boolean dataAdded() {
        return dataAdded;
    }

    private static List<String> ids(EnumSet<Stage> stages) {
        List<String> out = new ArrayList<String>();
        for (Stage stage : stages) out.add(stage.id);
        return out;
    }

    @Override
    public String toString() {
        return String.join(",", run());
    }
}
