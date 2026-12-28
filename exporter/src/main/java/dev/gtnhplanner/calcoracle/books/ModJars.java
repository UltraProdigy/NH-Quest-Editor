package dev.gtnhplanner.calcoracle.books;

import cpw.mods.fml.common.Loader;
import cpw.mods.fml.common.ModContainer;
import net.minecraft.util.StringTranslate;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/** The jars of the loaded mods, read as files. */
final class ModJars implements LexicaRights.Jars {

    /** The keys found by elsewhere, once it was asked. */
    private Set<String> others;

    private static ModContainer mod(String id) {
        for (ModContainer mod : Loader.instance().getModList()) if (id.equalsIgnoreCase(mod.getModId())) return mod;
        return null;
    }

    @Override
    public String version(String mod) {
        return BookStacks.modVersion(mod);
    }

    @Override
    public Map<String, String> lang(String mod) throws Exception {
        File source = mod(mod).getSource();
        Map<String, String> lang = source != null && source.isFile() ? lang(source) : new HashMap<String, String>();
        if (lang.isEmpty()) throw new ThaumFiles.Problem(mod + ": no English lang file in its jar");
        return lang;
    }

    @Override
    public Map<String, String[]> files(String mod) throws Exception {
        Map<String, String[]> files = new HashMap<String, String[]>();
        File source = mod(mod).getSource();
        if (source != null && source.isFile()) {
            try (ZipFile zip = new ZipFile(source)) {
                for (Enumeration<? extends ZipEntry> all = zip.entries(); all.hasMoreElements();) {
                    ZipEntry entry = all.nextElement();
                    if (!entry.getName().matches("assets/[^/]+/lang/en_US\\.lang")) continue;
                    try (InputStream in = zip.getInputStream(entry)) {
                        LangFiles.read(in, entry.getName(), files);
                    }
                }
            }
        }
        return files;
    }

    @Override
    public String ref(String mod) {
        File source = mod(mod).getSource();
        return LangFiles.ref(source == null ? null : source.getName(), version(mod));
    }

    @Override
    public boolean elsewhere(String key, Set<String> these) throws Exception {
        if (others == null) {
            Set<File> known = new HashSet<File>();
            for (String id : these) known.add(mod(id).getSource());
            others = new HashSet<String>();
            for (ModContainer mod : Loader.instance().getModList()) {
                File source = mod.getSource();
                if (source != null && source.isFile() && known.add(source)) others.addAll(lang(source).keySet());
            }
        }
        return others.contains(key);
    }

    @Override
    public byte[] file(String mod, String path) throws Exception {
        try (ZipFile zip = new ZipFile(mod(mod).getSource())) {
            ZipEntry entry = zip.getEntry(path);
            return entry == null ? null : read(zip, entry);
        }
    }

    /** Every loaded mod's jar with its texts; throws when one can't be read. noFile: gets the ids of the mods that have none. */
    static List<ThaumRights.Jar> all(Collection<String> noFile) throws ThaumFiles.Problem {
        Map<File, ThaumRights.Jar> jars = new LinkedHashMap<File, ThaumRights.Jar>();
        for (ModContainer mod : Loader.instance().getModList()) {
            File source = mod.getSource();
            if (source == null || !source.isFile()) {
                noFile.add(mod.getModId());
                continue;
            }
            ThaumRights.Jar jar = jars.get(source);
            if (jar == null) {
                jars.put(source, jar = new ThaumRights.Jar());
                jar.name = source.getName();
                read(source, mod.getModId(), jar);
            }
            jar.versions.put(mod.getModId(), String.valueOf(mod.getVersion()));
        }
        return new ArrayList<ThaumRights.Jar>(jars.values());
    }

    static void read(File source, String mod, ThaumRights.Jar jar) throws ThaumFiles.Problem {
        try (ZipFile zip = new ZipFile(source)) {
            for (Enumeration<? extends ZipEntry> all = zip.entries(); all.hasMoreElements();) {
                ZipEntry entry = all.nextElement();
                if (!entry.getName().matches("(?i)assets/[^/]+/lang/en_US\\.lang")) continue;
                byte[] bytes = read(zip, entry);
                for (Map.Entry<String, String> e : StringTranslate.parseLangFile(new ByteArrayInputStream(bytes)).entrySet()) jar.put(e.getKey(), e.getValue());
                LangFiles.read(new ByteArrayInputStream(bytes), entry.getName(), jar.files);
            }
        } catch (IOException | RuntimeException e) {
            throw new ThaumFiles.Problem(mod + ": its jar could not be read (" + e.getClass().getSimpleName() + ")");
        }
    }

    private static Map<String, String> lang(File jar) throws IOException {
        Map<String, String> lang = new HashMap<String, String>();
        try (ZipFile zip = new ZipFile(jar)) {
            for (Enumeration<? extends ZipEntry> all = zip.entries(); all.hasMoreElements();) {
                ZipEntry entry = all.nextElement();
                if (!entry.getName().matches("assets/[^/]+/lang/en_US\\.lang")) continue;
                try (InputStream in = zip.getInputStream(entry)) {
                    lang.putAll(StringTranslate.parseLangFile(in));
                }
            }
        }
        return lang;
    }

    private static byte[] read(ZipFile zip, ZipEntry entry) throws IOException {
        try (InputStream in = zip.getInputStream(entry)) {
            return BookFiles.readAll(in);
        }
    }
}
