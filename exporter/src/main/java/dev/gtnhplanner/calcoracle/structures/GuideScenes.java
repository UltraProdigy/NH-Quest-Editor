package dev.gtnhplanner.calcoracle.structures;

import dev.gtnhplanner.calcoracle.books.BookFiles;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * What the guide's scenes need from GuideNH's pack: every structure file (.snbt) by its resource id, and the blocks
 * pages place one by one with {@code <Block>}, as item keys.
 */
final class GuideScenes {

    private static final Pattern FILE = Pattern.compile("assets/([^/]+)/guidenh/(.+)");
    private static final Pattern LANGUAGE = Pattern.compile("_[a-z]{2}_[a-z]{2}/(.*)");
    private static final Pattern BLOCK_TAG = Pattern.compile("<Block\\b([^>]*)>");
    private static final Pattern ATTR = Pattern.compile("(\\w+)\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|\\{([^}]*)\\})");

    static final class Scene {

        /** "guide:namespace:path", as a page's src resolves. */
        final String id;
        final String sha1;
        final byte[] data;

        Scene(String id, String sha1, byte[] data) {
            this.id = id;
            this.sha1 = sha1;
            this.data = data;
        }
    }

    final List<Scene> scenes = new ArrayList<Scene>();
    final Set<String> blocks = new TreeSet<String>();

    static GuideScenes read(File zip) throws IOException {
        GuideScenes out = new GuideScenes();
        Set<String> ids = new TreeSet<String>();
        ZipFile z = new ZipFile(zip);
        try {
            Enumeration<? extends ZipEntry> all = z.entries();
            while (all.hasMoreElements()) {
                ZipEntry e = all.nextElement();
                if (e.isDirectory()) continue;
                Matcher m = FILE.matcher(e.getName());
                if (!m.matches()) continue;
                String path = m.group(2);
                Matcher lang = LANGUAGE.matcher(path);
                if (lang.matches()) {
                    if (!path.startsWith("_en_us/")) continue;
                    path = lang.group(1);
                }
                if (path.endsWith(".snbt")) {
                    String id = "guide:" + m.group(1) + ":" + path;
                    if (!ids.add(id)) continue;
                    byte[] data = bytes(z, e);
                    out.scenes.add(new Scene(id, StructureFiles.sha1(data), data));
                } else if (path.endsWith(".md")) {
                    blockTags(new String(bytes(z, e), StandardCharsets.UTF_8), out.blocks);
                }
            }
        } finally {
            z.close();
        }
        return out;
    }

    static void blockTags(String text, Set<String> into) {
        Matcher m = BLOCK_TAG.matcher(text);
        while (m.find()) {
            String id = null, meta = null;
            Matcher a = ATTR.matcher(m.group(1));
            while (a.find()) {
                String v = a.group(2) != null ? a.group(2) : a.group(3) != null ? a.group(3) : a.group(4);
                if (a.group(1).equals("id")) id = v;
                else if (a.group(1).equals("meta")) meta = v;
            }
            String key = blockKey(id, meta);
            if (key != null) into.add(key);
        }
    }

    /** "mod:name" or "mod:name:meta" (and a meta attribute) as an item key; null when it is no block id. */
    static String blockKey(String id, String meta) {
        if (id == null) return null;
        id = id.trim();
        String[] parts = id.split(":");
        if (parts.length < 2 || parts.length > 3) return null;
        int m = 0;
        try {
            if (parts.length == 3) m = Integer.parseInt(parts[2].trim());
            if (meta != null && !meta.trim().isEmpty()) m = Integer.parseInt(meta.trim());
        } catch (NumberFormatException e) {
            return null;
        }
        return BookFiles.itemKey(parts[0] + ":" + parts[1], m);
    }

    private static byte[] bytes(ZipFile z, ZipEntry e) throws IOException {
        InputStream in = z.getInputStream(e);
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toByteArray();
        } finally {
            in.close();
        }
    }
}
