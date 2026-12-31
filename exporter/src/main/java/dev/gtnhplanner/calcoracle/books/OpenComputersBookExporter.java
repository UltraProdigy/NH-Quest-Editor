package dev.gtnhplanner.calcoracle.books;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

import net.minecraft.item.ItemStack;
import net.minecraftforge.oredict.OreDictionary;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;

import cpw.mods.fml.common.Loader;
import cpw.mods.fml.common.ModContainer;

/**
 * Writes books/opencomputers/: the OpenComputers manual with Computronics' pages in it. oc.json has the Markdown pages of
 * each language by their address without ".md" (Computronics' under "computronics/"), the words of the tabs, the items of the
 * ore names the pages use for their pictures, and the pictures' files. Both mods ship their pages in their jars, so every
 * language comes from the one boot.
 */
public final class OpenComputersBookExporter {

    public static final String FORMAT = "nh-quest-editor.opencomputers-export.v1";
    /** The languages of the site that the mods have pages in. */
    static final String LANGUAGES = "en_US|ru_RU|zh_CN";
    private static final Pattern PAGE = Pattern
        .compile("assets/(?:opencomputers/doc|computronics/doc/opencomputers/(computronics))/(" + LANGUAGES + ")/([\\w/-]+)\\.md");
    private static final Pattern WORDS = Pattern.compile("assets/(?:opencomputers|computronics)/lang/(" + LANGUAGES + ")\\.lang");
    private static final Pattern PICTURE = Pattern.compile("assets/(opencomputers|computronics)/((?:doc/img|textures/gui)/[\\w/-]+\\.png|textures/items/tape_steel\\.png)");
    /** What a page names as its picture: ![title](domain:path). */
    private static final Pattern NAMED = Pattern.compile("!\\[[^\\[]*]\\((opencomputers|computronics):/?([\\w/-]+\\.png)\\)");
    private static final String[] TABS = { "oc:gui.Manual.Home", "oc:gui.Manual.Blocks", "oc:gui.Manual.Items", "tooltip.computronics.manual.oc.tab.blocks",
        "tooltip.computronics.manual.oc.tab.items" };
    /** The window's own pictures. */
    private static final String[] GUI = { "opencomputers:textures/gui/manual.png", "opencomputers:textures/gui/manual_tab.png",
        "opencomputers:textures/gui/manual_home.png", "computronics:textures/items/tape_steel.png" };
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();

    private final File out;
    private final JsonArray warnings = new JsonArray();

    public OpenComputersBookExporter(File booksDir) {
        this.out = new File(booksDir, "opencomputers");
    }

    public Map<String, Object> export() throws Exception {
        long started = System.currentTimeMillis();
        BookFiles.deleteTree(out);
        try {
            return write(started);
        } catch (Exception | LinkageError e) {
            BookFiles.deleteTree(out);
            throw e;
        }
    }

    private Map<String, Object> write(long started) throws Exception {
        if (BookStacks.modVersion("OpenComputers") == null) throw new ThaumFiles.Problem("OpenComputers is not loaded.");
        Map<String, Map<String, String>> pages = new TreeMap<String, Map<String, String>>(), words = new TreeMap<String, Map<String, String>>();
        Map<String, byte[]> found = new TreeMap<String, byte[]>();
        for (String id : new String[] { "OpenComputers", "computronics" }) {
            File jar = jar(id);
            if (jar == null) warnings.add(new JsonPrimitive(id + ": no jar, so none of its pages"));
            else read(jar, pages, words, found);
        }
        Map<String, String> english = pages.get("en_US");
        if (english == null || !english.containsKey("index")) throw new ThaumFiles.Problem("OpenComputers' jar has no English manual.");

        JsonObject root = new JsonObject();
        root.addProperty("format", FORMAT);
        root.addProperty("openComputersVersion", BookStacks.modVersion("OpenComputers"));
        root.addProperty("computronicsVersion", BookStacks.modVersion("computronics"));
        root.add("pages", GSON.toJsonTree(pages));
        root.add("words", GSON.toJsonTree(words));
        root.add("items", items());

        TreeSet<String> wanted = new TreeSet<String>();
        for (Map<String, String> of : pages.values()) {
            for (String page : of.values()) {
                for (Matcher m = NAMED.matcher(page); m.find();) wanted.add(m.group(1) + ":" + m.group(2));
            }
        }
        JsonObject pictures = new JsonObject(), gui = new JsonObject();
        for (String name : wanted) picture(name, found, pictures);
        for (String name : GUI) picture(name, found, gui);
        root.add("pictures", pictures);
        root.add("gui", gui);
        root.add("warnings", warnings);

        byte[] bytes = GSON.toJson(root).getBytes("UTF-8");
        save("oc.json", bytes);
        Map<String, Object> info = new LinkedHashMap<String, Object>();
        info.put("openComputersVersion", BookStacks.modVersion("OpenComputers"));
        info.put("computronicsVersion", BookStacks.modVersion("computronics"));
        Map<String, Integer> counts = new TreeMap<String, Integer>();
        for (Map.Entry<String, Map<String, String>> e : pages.entrySet()) counts.put(e.getKey(), Integer.valueOf(e.getValue().size()));
        info.put("pagesPerLanguage", counts);
        info.put("items", Integer.valueOf(root.getAsJsonObject("items").entrySet().size()));
        info.put("pictures", Integer.valueOf(pictures.entrySet().size()));
        info.put("warnings", Integer.valueOf(warnings.size()));
        info.put("bytes", Integer.valueOf(bytes.length));
        info.put("seconds", Long.valueOf((System.currentTimeMillis() - started) / 1000));
        return info;
    }

    private static File jar(String id) {
        for (ModContainer mod : Loader.instance().getModList()) {
            if (id.equalsIgnoreCase(mod.getModId())) return mod.getSource() != null && mod.getSource().isFile() ? mod.getSource() : null;
        }
        return null;
    }

    static void read(File jar, Map<String, Map<String, String>> pages, Map<String, Map<String, String>> words, Map<String, byte[]> pictures) throws IOException {
        try (ZipFile zip = new ZipFile(jar)) {
            for (Enumeration<? extends ZipEntry> all = zip.entries(); all.hasMoreElements();) {
                ZipEntry entry = all.nextElement();
                Matcher page = PAGE.matcher(entry.getName()), lang = WORDS.matcher(entry.getName()), picture = PICTURE.matcher(entry.getName());
                if (page.matches()) {
                    of(pages, page.group(2)).put((page.group(1) == null ? "" : page.group(1) + "/") + page.group(3), new String(bytes(zip, entry), "UTF-8"));
                } else if (lang.matches()) {
                    for (String line : new String(bytes(zip, entry), "UTF-8").split("\r?\n")) {
                        for (String key : TABS) if (line.startsWith(key + "=")) of(words, lang.group(1)).put(key, line.substring(key.length() + 1).trim());
                    }
                } else if (picture.matches()) {
                    pictures.put(picture.group(1) + ":" + picture.group(2), bytes(zip, entry));
                }
            }
        }
    }

    private static Map<String, String> of(Map<String, Map<String, String>> all, String language) {
        if (!all.containsKey(language)) all.put(language, new TreeMap<String, String>());
        return all.get(language);
    }

    private static byte[] bytes(ZipFile zip, ZipEntry entry) throws IOException {
        try (InputStream in = zip.getInputStream(entry)) {
            return BookFiles.readAll(in);
        }
    }

    /** The item of each of OpenComputers' ore names, which are its items' own names and those of their pages. */
    private static JsonObject items() {
        JsonObject items = new JsonObject();
        BookStacks stacks = new BookStacks();
        for (String name : new TreeSet<String>(java.util.Arrays.asList(OreDictionary.getOreNames()))) {
            if (!name.startsWith("oc:") && !name.equals("craftingPiston")) continue;
            List<ItemStack> all = OreDictionary.getOres(name);
            if (!all.isEmpty()) items.add(name, stacks.item(all.get(0)));
        }
        return items;
    }

    private void picture(String name, Map<String, byte[]> found, JsonObject into) throws IOException {
        byte[] bytes = found.get(name);
        if (bytes == null) {
            warnings.add(new JsonPrimitive(name + ": not in the jars"));
            return;
        }
        String file = "pictures/" + BookFiles.sha1(bytes).substring(0, 20) + ".png";
        if (!new File(out, file).isFile()) save(file, bytes);
        into.addProperty(name, file);
    }

    private void save(String name, byte[] bytes) throws IOException {
        File f = new File(out, name), dir = f.getParentFile();
        if (!dir.mkdirs() && !dir.isDirectory()) throw new IOException("Could not create the output folder");
        Files.write(f.toPath(), bytes);
    }
}
