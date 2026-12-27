package dev.gtnhplanner.calcoracle.books;

import static dev.gtnhplanner.calcoracle.books.Reflect.call;
import static dev.gtnhplanner.calcoracle.books.Reflect.callStatic;
import static dev.gtnhplanner.calcoracle.books.Reflect.safeCall;
import static dev.gtnhplanner.calcoracle.books.Reflect.staticField;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import cpw.mods.fml.common.Loader;
import cpw.mods.fml.common.ModContainer;
import dev.gtnhplanner.calcoracle.GtnhCalcOracleMod;
import net.minecraft.client.Minecraft;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.util.ResourceLocation;
import net.minecraftforge.fluids.Fluid;
import net.minecraftforge.fluids.FluidRegistry;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.StringWriter;
import java.io.Writer;
import java.lang.reflect.Constructor;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * The GuideNH guides as GuideNH parsed them: each page's Markdown/MDX tree (GuideNH's own JSON form, without
 * source positions), its front matter, the site's item keys for every item and fluid it names, its pictures and
 * scene files, LaTeX drawn to PNG and Mermaid laid out by GuideNH's site renderer. In the game's language: GuideNH
 * loads each page in it where there is one, else in English.
 *
 * GuideNH is reached by reflection, so the exporter builds without it. Runs on the client thread.
 */
public final class GuideBookExporter {

    private static final String GN = "com.hfstudio.guidenh.";
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();
    private static final int MAX_WARNINGS = 300;
    private static final java.util.regex.Pattern PRE_SRC = java.util.regex.Pattern.compile("\\bsrc=\"([^\"]+)\"");

    private final File out;
    private final String language = language();
    private final List<String> warnings = new ArrayList<String>();
    private final Map<String, String> assets = new LinkedHashMap<String, String>();
    private final Map<String, Integer> tagCounts = new LinkedHashMap<String, Integer>();
    private long assetBytes;
    private int latexCount, mermaidCount, itemRefs, unresolved, failedPages;
    private Object latexExporter, latexAssets;
    private String latexRootPrefix = "";

    public GuideBookExporter(File booksDir) {
        this.out = new File(booksDir, "guide");
    }

    public static File packZip() {
        return new File(Minecraft.getMinecraft().mcDataDir, BookFiles.PACK_ZIP);
    }

    /** Whether GuideNH has loaded every guide's pages (it loads them while the resources reload). */
    public static boolean pagesLoaded() {
        try {
            Collection<?> guides = guides();
            if (guides.isEmpty()) return false;
            for (Object guide : guides) {
                call(guide, "getPages");
            }
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    /** Throws when the pack or GuideNH is missing or nothing could be read: the stage fails then. */
    public Map<String, Object> export() throws Exception {
        long started = System.currentTimeMillis();
        File zip = packZip();
        if (!zip.isFile()) {
            throw new IllegalStateException("The guide pack is missing: no " + BookFiles.PACK_ZIP + " in the client. "
                + "The modpack's config release puts the newest GTNH-Guide-Pack there.");
        }
        Map<String, Object> pack = pack(zip);
        String guideNh = guideNhVersion();
        if (guideNh == null) throw new IllegalStateException("GuideNH is not loaded.");

        BookFiles.deleteTree(out);
        if (!out.mkdirs() && !out.isDirectory()) throw new IOException("Could not create " + out);

        List<Map<String, Object>> guideList = new ArrayList<Map<String, Object>>();
        List<Object> pageIndex = new ArrayList<Object>();
        int pageCount = 0;
        try {
            for (Object guide : guides()) {
                ResourceLocation guideId = (ResourceLocation) call(guide, "getId");
                String namespace = String.valueOf(call(guide, "getDefaultNamespace"));
                Map<String, Object> g = new LinkedHashMap<String, Object>();
                g.put("id", guideId.toString());
                g.put("namespace", namespace);
                g.put("folder", safeCall(guide, "getContentRootFolder"));
                Collection<?> pages;
                try {
                    pages = (Collection<?>) call(guide, "getPages");
                } catch (Throwable t) {
                    warn("guide " + guideId + ": pages not loaded (" + message(t) + ")");
                    g.put("pages", Integer.valueOf(0));
                    guideList.add(g);
                    continue;
                }
                List<Object> sorted = new ArrayList<Object>(pages);
                java.util.Collections.sort(sorted, new java.util.Comparator<Object>() {
                    @Override
                    public int compare(Object a, Object b) {
                        return String.valueOf(safeCall(a, "getId")).compareTo(String.valueOf(safeCall(b, "getId")));
                    }
                });
                int n = 0;
                for (Object page : sorted) {
                    Map<String, Object> entry = page(guide, guideId, namespace, page);
                    if (entry != null) {
                        pageIndex.add(entry);
                        n++;
                    }
                }
                g.put("pages", Integer.valueOf(n));
                guideList.add(g);
                pageCount += n;
            }
        } finally {
            closeLatex();
        }
        if (pageCount == 0) throw new IllegalStateException("GuideNH has no guide pages loaded (" + guideList.size() + " guides).");
        if (failedPages * 2 > pageCount + failedPages) {
            throw new IllegalStateException(failedPages + " of " + (pageCount + failedPages) + " guide pages could not be read.");
        }

        Map<String, Object> index = new LinkedHashMap<String, Object>();
        index.put("format", BookFiles.FORMAT);
        index.put("guideNhVersion", guideNh);
        index.put("pack", pack);
        index.put("language", language);
        index.put("license", "GTNH-Guide-Pack: CC BY-NC-SA 4.0");
        index.put("guides", guideList);
        index.put("pages", pageIndex);
        index.put("warnings", warnings);
        write("guide.json", GSON.toJson(index).getBytes("UTF-8"));

        Map<String, Object> info = new LinkedHashMap<String, Object>();
        info.put("guideNhVersion", guideNh);
        info.put("language", language);
        info.put("packVersion", pack.get("version"));
        info.put("packGameVersion", pack.get("gameVersion"));
        info.put("packFile", BookFiles.PACK_ZIP);
        info.put("packSha256", pack.get("sha256"));
        info.put("guides", Integer.valueOf(guideList.size()));
        info.put("pages", Integer.valueOf(pageCount));
        info.put("failedPages", Integer.valueOf(failedPages));
        info.put("assets", Integer.valueOf(assets.size()));
        info.put("assetBytes", Long.valueOf(assetBytes));
        info.put("latex", Integer.valueOf(latexCount));
        info.put("mermaid", Integer.valueOf(mermaidCount));
        info.put("itemRefs", Integer.valueOf(itemRefs));
        info.put("unresolvedRefs", Integer.valueOf(unresolved));
        info.put("tags", tagCounts);
        info.put("warnings", Integer.valueOf(warnings.size()));
        info.put("seconds", Long.valueOf((System.currentTimeMillis() - started) / 1000L));
        return info;
    }

    // ------------------------------------------------------------------------------------- pages

    private Map<String, Object> page(Object guide, ResourceLocation guideId, String namespace, Object page) {
        ResourceLocation id = (ResourceLocation) safeCall(page, "getId");
        if (id == null) return null;
        String file = BookFiles.pageFile(id.getResourceDomain(), id.getResourcePath());
        if (file == null) {
            warn("page " + id + ": unsafe path, skipped");
            return null;
        }
        String language = String.valueOf(safeCall(page, "getLanguage"));
        if (!"en_us".equalsIgnoreCase(language) && !this.language.equalsIgnoreCase(language)) warn("page " + id + ": language " + language);

        JsonObject json = new JsonObject();
        json.addProperty("id", id.toString());
        json.addProperty("guide", guideId.toString());
        json.addProperty("language", language);
        Object parseFailure = safeCall(page, "getParseFailureMessage");
        if (parseFailure != null) json.addProperty("parseError", String.valueOf(parseFailure));

        Object frontmatter = safeCall(page, "getFrontmatter");
        Object nav = frontmatter == null ? null : safeCall(frontmatter, "navigationEntry");
        JsonObject navigation = navigation(namespace, nav);
        if (navigation != null) json.add("navigation", navigation);
        JsonObject extra = new JsonObject();
        List<String> itemIds = new ArrayList<String>();
        Object props = frontmatter == null ? null : safeCall(frontmatter, "additionalProperties");
        if (props instanceof Map) {
            for (Map.Entry<?, ?> e : ((Map<?, ?>) props).entrySet()) {
                extra.add(String.valueOf(e.getKey()), BookFiles.toJson(e.getValue()));
                if ("item_ids".equals(e.getKey())) BookFiles.strings(e.getValue(), itemIds);
            }
        }
        json.add("frontmatter", extra);
        if (!itemIds.isEmpty()) {
            JsonArray keys = new JsonArray();
            for (String itemId : itemIds) {
                JsonObject ref = itemRef(namespace, itemId, null);
                if (ref != null) keys.add(ref);
            }
            json.add("itemKeys", keys);
        }

        Set<String> pageItems = new LinkedHashSet<String>();
        JsonElement tree;
        try {
            Object root = call(page, "getAstRoot");
            tree = BookFiles.stripTree(JsonParser.parseString(nodeJson(root)));
            List<Object> liveMermaid = new ArrayList<Object>();
            collectTags(root, "Mermaid", liveMermaid);
            int[] mermaidIndex = { 0 };
            annotate(tree, guide, id, namespace, pageItems, liveMermaid, mermaidIndex);
        } catch (Throwable t) {
            failedPages++;
            warn("page " + id + ": " + message(t));
            json.addProperty("error", message(t));
            Object source = safeCall(page, "getSource");
            json.addProperty("source", source == null ? "" : String.valueOf(source));
            writeQuietly(file, json);
            return null;
        }
        json.add("tree", tree);
        JsonObject formulas = new JsonObject();
        for (String formula : BookFiles.formulas(tree)) {
            JsonObject drawn = latex(formula, id);
            if (drawn != null) formulas.add(formula, drawn);
        }
        if (!formulas.entrySet().isEmpty()) json.add("formulas", formulas);
        writeQuietly(file, json);

        Map<String, Object> entry = new LinkedHashMap<String, Object>();
        entry.put("id", id.toString());
        entry.put("guide", guideId.toString());
        entry.put("file", file);
        String title = navigation != null && navigation.has("title") ? navigation.get("title").getAsString() : BookFiles.firstHeading(tree);
        entry.put("title", title);
        if (navigation != null) entry.put("navigation", GSON.fromJson(navigation, Map.class));
        if (json.has("itemKeys")) entry.put("itemKeys", GSON.fromJson(json.get("itemKeys"), List.class));
        if (extra.has("bindings")) entry.put("bindings", GSON.fromJson(extra.get("bindings"), Object.class));
        if (extra.has("categories")) entry.put("categories", GSON.fromJson(extra.get("categories"), Object.class));
        entry.put("items", new ArrayList<String>(pageItems));
        return entry;
    }

    private JsonObject navigation(String namespace, Object nav) {
        if (nav == null) return null;
        JsonObject o = new JsonObject();
        Object title = safeCall(nav, "title");
        if (title != null) o.addProperty("title", String.valueOf(title));
        Object parent = safeCall(nav, "parent");
        if (parent != null) o.addProperty("parent", String.valueOf(parent));
        Object position = safeCall(nav, "position");
        if (position instanceof Number) o.addProperty("position", (Number) position);
        Object iconItem = safeCall(nav, "iconItemId");
        if (iconItem != null) {
            Object meta = safeCall(nav, "iconItemMeta");
            String text = String.valueOf(iconItem) + (meta instanceof Number && ((Number) meta).intValue() > 0 ? ":" + meta : "");
            JsonObject ref = itemRef(namespace, text, null);
            if (ref != null) o.add("icon", ref);
        }
        Object texture = safeCall(nav, "iconTextureId");
        if (texture != null) o.addProperty("iconTexture", String.valueOf(texture));
        Object keywords = safeCall(nav, "keywords");
        if (keywords instanceof List && !((List<?>) keywords).isEmpty()) o.add("keywords", BookFiles.toJson(keywords));
        return o;
    }

    /** Walks a page tree in document order, adding item keys, picture files, LaTeX and Mermaid output to the tags. */
    private void annotate(JsonElement node, Object guide, ResourceLocation pageId, String namespace, Set<String> pageItems,
        List<Object> liveMermaid, int[] mermaidIndex) {
        if (node == null || !node.isJsonObject()) return;
        JsonObject o = node.getAsJsonObject();
        String type = BookFiles.string(o, "type");
        if ("image".equals(type)) {
            String url = BookFiles.string(o, "url");
            String asset = url == null ? null : asset(guide, pageId, url);
            if (asset != null) o.addProperty("asset", asset);
        } else if (BookFiles.isTag(o)) {
            String name = BookFiles.string(o, "name");
            if (name == null) name = "";
            Integer count = tagCounts.get(name);
            tagCounts.put(name, Integer.valueOf(count == null ? 1 : count.intValue() + 1));
            if (name.equals("Mermaid")) {
                Object live = mermaidIndex[0] < liveMermaid.size() ? liveMermaid.get(mermaidIndex[0]) : null;
                mermaidIndex[0]++;
                mermaid(o, live, guide, pageId);
            } else if (name.equals("Latex")) {
                JsonObject drawn = latex(BookFiles.attr(o, "formula"), pageId);
                if (drawn != null) o.add("latex", drawn);
            } else if (name.equals("pre")) {
                // Scene tags indented so far that they read as code: the files their src names, for the site.
                JsonObject files = new JsonObject();
                JsonElement kids = o.get("children");
                if (kids != null && kids.isJsonArray()) {
                    for (JsonElement c : kids.getAsJsonArray()) {
                        String text = c.isJsonObject() ? BookFiles.string(c.getAsJsonObject(), "value") : null;
                        if (text == null) continue;
                        java.util.regex.Matcher m = PRE_SRC.matcher(text);
                        while (m.find()) {
                            String asset = files.has(m.group(1)) ? null : asset(guide, pageId, m.group(1));
                            if (asset != null) files.addProperty(m.group(1), asset);
                        }
                    }
                }
                if (files.size() > 0) o.add("assets", files);
            } else {
                refs(o, name, namespace, pageItems);
                String src = BookFiles.attr(o, "src");
                if (src != null && !src.isEmpty()) {
                    String asset = asset(guide, pageId, src);
                    if (asset != null) o.addProperty("asset", asset);
                }
            }
        }
        JsonElement children = o.get("children");
        if (children != null && children.isJsonArray()) {
            for (JsonElement c : children.getAsJsonArray()) annotate(c, guide, pageId, namespace, pageItems, liveMermaid, mermaidIndex);
        }
    }

    /** The items and fluids a tag names: ItemLink/ItemImage/ItemGrid children/BlockImage/Recipe/NeiRecipeLink, Fluid*. */
    private void refs(JsonObject o, String name, String namespace, Set<String> pageItems) {
        String id = BookFiles.attr(o, "id");
        String ore = BookFiles.attr(o, "ore");
        boolean fluidTag = name.startsWith("Fluid");
        boolean itemTag = !fluidTag && (name.startsWith("Item") || name.startsWith("Block") || name.contains("Recipe"));
        if (itemTag && (id != null || ore != null)) {
            JsonObject ref = itemRef(namespace, id, ore);
            if (ref != null) {
                o.add("ref", ref);
                if (ref.has("item")) pageItems.add(ref.get("item").getAsString());
            }
        }
        if (fluidTag && id != null) {
            JsonObject ref = fluidRef(id);
            if (ref != null) o.add("ref", ref);
        }
        JsonObject fluids = null;
        for (String attr : new String[] { "fluid", "inputFluid", "outputFluid" }) {
            String f = BookFiles.attr(o, attr);
            if (f == null || f.trim().isEmpty() || fluidTag) continue;
            JsonObject ref = fluidRef(f);
            if (ref == null) continue;
            if (fluids == null) fluids = new JsonObject();
            fluids.add(attr, ref);
        }
        if (fluids != null) o.add("fluids", fluids);
    }

    /** {item, name[, nbt]} for a GuideNH item id ("mod:name:meta", with ore names), or {unresolved}. */
    private JsonObject itemRef(String namespace, String id, String ore) {
        itemRefs++;
        JsonObject ref = new JsonObject();
        try {
            Object resolved = callStatic(GN + "guide.compiler.GuideItemReferenceResolver", "resolveItemReference", namespace, id, ore);
            ItemStack stack = resolved == null ? null : (ItemStack) call(resolved, "stack");
            Object registry = stack == null || stack.getItem() == null ? null : Item.itemRegistry.getNameForObject(stack.getItem());
            if (registry != null) {
                ref.addProperty("item", BookFiles.itemKey(String.valueOf(registry), stack.getItemDamage()));
                try {
                    ref.addProperty("name", stack.getDisplayName());
                } catch (Throwable ignored) {
                }
                if (stack.stackTagCompound != null) ref.addProperty("nbt", stack.stackTagCompound.toString());
                return ref;
            }
        } catch (Throwable t) {
            if (unresolved < 5) warn("item " + (id != null ? id : "ore " + ore) + ": " + message(t));
        }
        unresolved++;
        ref.addProperty("unresolved", id != null ? id : "ore:" + ore);
        return ref;
    }

    private JsonObject fluidRef(String id) {
        JsonObject ref = new JsonObject();
        String name = id.trim();
        int colon = name.indexOf(':');
        Fluid fluid = FluidRegistry.getFluid(name);
        if (fluid == null && colon >= 0) fluid = FluidRegistry.getFluid(name.substring(colon + 1));
        if (fluid == null) {
            unresolved++;
            ref.addProperty("unresolved", name);
            return ref;
        }
        ref.addProperty("fluid", fluid.getName());
        try {
            ref.addProperty("name", fluid.getLocalizedName(new net.minecraftforge.fluids.FluidStack(fluid, 1000)));
        } catch (Throwable ignored) {
        }
        return ref;
    }

    // ------------------------------------------------------------------------------------- pictures

    /** Copies a picture or scene file the page refers to; returns its file name under books/guide/. */
    private String asset(Object guide, ResourceLocation pageId, String url) {
        if (url.isEmpty() || BookFiles.isExternal(url) || url.startsWith("#")) return null;
        String clean = url;
        int hash = clean.indexOf('#');
        if (hash >= 0) clean = clean.substring(0, hash);
        String known = assets.get(pageId.getResourceDomain() + "|" + resolveText(clean, pageId));
        if (known != null) return known;
        try {
            ResourceLocation assetId = (ResourceLocation) callStatic(GN + "guide.compiler.IdUtils", "resolveLink", clean, pageId);
            byte[] bytes = (byte[]) call(guide, "loadAsset", assetId);
            if (bytes == null) {
                warn("page " + pageId + ": missing file " + url);
                return null;
            }
            if (assetId.getResourcePath().endsWith(".json")) bytes = ponderTexts(bytes, language);
            String file = BookFiles.assetFile(assetId.getResourcePath(), bytes);
            if (!new File(out, file).isFile()) {
                write(file, bytes);
                assetBytes += bytes.length;
            }
            assets.put(pageId.getResourceDomain() + "|" + resolveText(clean, pageId), file);
            return file;
        } catch (Throwable t) {
            warn("page " + pageId + ": file " + url + ": " + message(t));
            return null;
        }
    }

    /** A ponder timeline with "text" beside each "textKey" and "label" beside each "labelKey", from the pack's lang. */
    static byte[] ponderTexts(byte[] bytes, String language) {
        try {
            JsonElement root = JsonParser.parseString(new String(bytes, "UTF-8"));
            if (!root.isJsonObject() || !root.getAsJsonObject().has("keyframes")) return bytes;
            translate(root, language);
            return GSON.toJson(root).getBytes("UTF-8");
        } catch (Throwable t) {
            return bytes;
        }
    }

    /** A key as GuideNH reads ponder text: its guides' own lang files, then the game's. */
    private static String guideText(String key, String language) {
        try {
            Object v = Class.forName(GN + "guide.internal.localization.GuideLanguageIndex").getMethod("getValue", String.class, String.class)
                .invoke(null, language, key);
            if (v instanceof String && !((String) v).isEmpty()) return (String) v;
        } catch (Throwable t) {
            // GuideNH changed: the game's lang only
        }
        return net.minecraft.client.resources.I18n.format(key);
    }

    private static void translate(JsonElement e, String language) {
        if (e.isJsonArray()) {
            for (JsonElement c : e.getAsJsonArray()) translate(c, language);
        } else if (e.isJsonObject()) {
            JsonObject o = e.getAsJsonObject();
            for (String[] k : new String[][] {{"textKey", "text"}, {"labelKey", "label"}}) {
                if (!o.has(k[0]) || o.has(k[1]) || !o.get(k[0]).isJsonPrimitive()) continue;
                String key = o.get(k[0]).getAsString();
                String said = guideText(key, language);
                if (said != null && !said.equals(key)) o.addProperty(k[1], said);
            }
            for (Map.Entry<String, JsonElement> c : o.entrySet()) translate(c.getValue(), language);
        }
    }

    private static String resolveText(String url, ResourceLocation pageId) {
        if (url.startsWith("/") || url.contains(":")) return url;
        String path = pageId.getResourcePath();
        int slash = path.lastIndexOf('/');
        return (slash < 0 ? "" : path.substring(0, slash + 1)) + url;
    }

    // ------------------------------------------------------------------------------------- LaTeX, Mermaid

    /** Draws the formula with GuideNH's site exporter (white, 2x scale): {src, width, height, depth, referenceHeight}. */
    private JsonObject latex(String formula, ResourceLocation pageId) {
        if (formula == null || formula.trim().isEmpty()) return null;
        try {
            if (latexExporter == null) {
                Class<?> registry = Class.forName(GN + "guide.siteexport.site.GuideSiteAssetRegistry");
                latexAssets = registry.getConstructor(Path.class).newInstance(out.toPath());
                latexExporter = Class.forName(GN + "guide.siteexport.site.GuideSiteLatexExporter").getConstructor(registry).newInstance(latexAssets);
                Object prefix = staticField(GN + "guide.siteexport.site.GuideSitePageAssetExporter", "ROOT_PREFIX");
                latexRootPrefix = prefix == null ? "" : String.valueOf(prefix);
            }
            Object exported = call(latexExporter, "export", formula, Integer.valueOf(0xFFFFFFFF), Float.valueOf(32f));
            if (exported == null) {
                warn("page " + pageId + ": LaTeX not drawn: " + formula);
                return null;
            }
            String src = String.valueOf(call(exported, "src"));
            if (src.startsWith(latexRootPrefix)) src = src.substring(latexRootPrefix.length());
            JsonObject l = new JsonObject();
            l.addProperty("src", src);
            l.addProperty("width", (Number) call(exported, "widthPx"));
            l.addProperty("height", (Number) call(exported, "heightPx"));
            l.addProperty("depth", (Number) call(exported, "depthPx"));
            l.addProperty("referenceHeight", (Number) call(exported, "referenceHeightPx"));
            l.addProperty("scale", Float.valueOf(32f));
            latexCount++;
            return l;
        } catch (Throwable t) {
            warn("page " + pageId + ": LaTeX " + formula + ": " + message(t));
            return null;
        }
    }

    private void closeLatex() {
        if (latexAssets == null) return;
        try {
            // Waits for the PNGs it writes in the background.
            call(latexAssets, "close");
        } catch (Throwable t) {
            warn("LaTeX pictures: " + message(t));
        }
    }

    /**
     * GuideNH's site layout of the diagram (an SVG canvas with edges and subgraphs, plus positioned label boxes),
     * saved as mermaid/<sha1>.html; the diagram's source stays on the node.
     */
    private void mermaid(JsonObject o, Object live, Object guide, ResourceLocation pageId) {
        String mm = GN + "guide.internal.mermaid.";
        try {
            String source = null;
            String src = BookFiles.attr(o, "src");
            if (src != null && !src.isEmpty()) {
                ResourceLocation assetId = (ResourceLocation) callStatic(GN + "guide.compiler.IdUtils", "resolveLink", src, pageId);
                byte[] data = (byte[]) call(guide, "loadAsset", assetId);
                if (data != null) source = (String) callStatic(mm + "MermaidSourceExtractor", "normalize", new String(data, "UTF-8"));
            }
            if (source == null && live != null) {
                source = (String) callStatic(mm + "MermaidSourceExtractor", "extractDiagramSource", call(live, "children"));
            }
            source = source == null ? "" : source.trim();
            if (source.isEmpty()) {
                warn("page " + pageId + ": empty Mermaid diagram");
                return;
            }
            JsonObject m = new JsonObject();
            m.addProperty("source", source);
            String kind = String.valueOf(callStatic(mm + "MermaidDiagramType", "detect", source));
            m.addProperty("kind", kind.toLowerCase(java.util.Locale.ROOT));
            String renderer = GN + "guide.siteexport.site.GuideSiteGraphRenderer";
            String html = null;
            if (kind.equals("MINDMAP")) {
                html = (String) callStatic(renderer, "renderMermaidTree", callStatic(mm + "mindmap.MindmapParser", "parse", source));
            } else if (kind.equals("FLOWCHART")) {
                html = (String) callStatic(renderer, "renderFlowchart", callStatic(mm + "flowchart.FlowchartParser", "parse", source));
            }
            if (html != null) {
                byte[] bytes = html.getBytes("UTF-8");
                String file = "mermaid/" + BookFiles.sha1(bytes) + ".html";
                write(file, bytes);
                m.addProperty("layout", file);
                mermaidCount++;
            }
            o.add("mermaid", m);
        } catch (Throwable t) {
            warn("page " + pageId + ": Mermaid: " + message(t));
        }
    }

    // ------------------------------------------------------------------------------------- GuideNH

    /** The language GuideNH shows its pages in. */
    private static String language() {
        try {
            return String.valueOf(callStatic(GN + "guide.internal.util.LangUtil", "getCurrentLanguage"));
        } catch (Throwable t) {
            String code = Minecraft.getMinecraft().gameSettings.language;
            return code == null ? "en_us" : code.toLowerCase(java.util.Locale.ROOT);
        }
    }

    private static Collection<?> guides() throws Exception {
        return (Collection<?>) callStatic(GN + "guide.internal.GuideRegistry", "getAll");
    }

    /** GuideNH's own JSON form of a node tree (its JsonWriter may be another copy of Gson than ours). */
    private static String nodeJson(Object root) throws Exception {
        for (Class<?> c = root.getClass(); c != null; c = c.getSuperclass()) {
            for (Method m : c.getDeclaredMethods()) {
                if (!m.getName().equals("toJson") || m.getParameterTypes().length != 1 || Modifier.isStatic(m.getModifiers())) continue;
                Constructor<?> ctor = m.getParameterTypes()[0].getConstructor(Writer.class);
                StringWriter text = new StringWriter();
                Object writer = ctor.newInstance(text);
                m.setAccessible(true);
                m.invoke(root, writer);
                call(writer, "flush");
                return text.toString();
            }
        }
        throw new NoSuchMethodException("toJson on " + root.getClass().getName());
    }

    /** MDX tags with this name, in document order. */
    private static void collectTags(Object node, String name, List<Object> found) {
        if (node == null) return;
        Object type = safeCall(node, "type");
        if (("mdxJsxFlowElement".equals(type) || "mdxJsxTextElement".equals(type)) && name.equals(safeCall(node, "name"))) found.add(node);
        Object children = safeCall(node, "children");
        if (children instanceof List) {
            for (Object c : (List<?>) children) collectTags(c, name, found);
        }
    }

    private static Map<String, Object> pack(File zip) throws IOException {
        Map<String, Object> pack;
        try (ZipFile z = new ZipFile(zip)) {
            ZipEntry meta = z.getEntry("pack.mcmeta");
            if (meta == null) throw new IOException(BookFiles.PACK_ZIP + " has no pack.mcmeta");
            try (InputStream in = z.getInputStream(meta)) {
                pack = BookFiles.packInfo(in);
            }
        }
        byte[] bytes = Files.readAllBytes(zip.toPath());
        pack.put("file", BookFiles.PACK_ZIP);
        pack.put("bytes", Long.valueOf(bytes.length));
        pack.put("sha256", BookFiles.sha256(bytes));
        if (pack.get("version") == null) GtnhCalcOracleMod.LOG.warn("The guide pack's pack.mcmeta names no pack_version.");
        return pack;
    }

    private static String guideNhVersion() {
        for (ModContainer mod : Loader.instance().getModList()) {
            Object instance = mod.getMod();
            if ("guidenh".equalsIgnoreCase(mod.getModId())
                || (instance != null && instance.getClass().getName().equals(GN + "GuideNH"))) {
                return mod.getVersion();
            }
        }
        return null;
    }

    // ------------------------------------------------------------------------------------- files

    private void writeQuietly(String file, JsonObject json) {
        try {
            write(file, GSON.toJson(json).getBytes("UTF-8"));
        } catch (IOException e) {
            warn(file + ": " + e);
        }
    }

    private void write(String file, byte[] bytes) throws IOException {
        File f = new File(out, file);
        File parent = f.getParentFile();
        if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IOException("Could not create " + parent);
        try (OutputStream s = new FileOutputStream(f)) {
            s.write(bytes);
        }
    }

    private void warn(String message) {
        if (warnings.size() < MAX_WARNINGS) warnings.add(message);
        else if (warnings.size() == MAX_WARNINGS) warnings.add("(more warnings left out)");
    }

    private static String message(Throwable t) {
        Throwable c = t;
        while ((c instanceof java.lang.reflect.InvocationTargetException || c instanceof java.util.concurrent.ExecutionException)
            && c.getCause() != null) {
            c = c.getCause();
        }
        return c.getClass().getSimpleName() + (c.getMessage() == null ? "" : ": " + c.getMessage());
    }
}
