package dev.gtnhplanner.calcoracle.books;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.JsonPrimitive;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Every name, text and recipe here is made up; the classes stand in for Botania's, which are told apart by name. */
class LexicaBookTest {

    static final String TEXT = "Made up &lwords&r about a made up pond.<br>And <br>more of them.";
    static final String TAGLINE = "A pond, made up";

    public static class Knowledge {

        public final String id;

        Knowledge(String id) {
            this.id = id;
        }
    }

    public static class Category implements Comparable<Category> {

        final String key;
        final int priority;
        public final List<Entry> entries = new ArrayList<Entry>();

        Category(String key, int priority, Entry... entries) {
            this.key = key;
            this.priority = priority;
            this.entries.addAll(Arrays.asList(entries));
        }

        public String getUnlocalizedName() {
            return key;
        }

        public Object getIcon() {
            return "somemod:textures/gui/" + priority + ".png";
        }

        public int getSortingPriority() {
            return priority;
        }

        @Override
        public int compareTo(Category o) {
            return o.priority - priority;
        }
    }

    public static class Entry implements Comparable<Entry> {

        public final String unlocalizedName;
        public final List<Object> pages = new ArrayList<Object>();
        private final List<Object> extraDisplayedRecipes = new ArrayList<Object>();
        boolean first;

        Entry(String name, Object... pages) {
            this.unlocalizedName = name;
            this.pages.addAll(Arrays.asList(pages));
        }

        // As Botania's own entries: the field has the short name only.
        public String getUnlocalizedName() {
            return "madeup.entry." + unlocalizedName;
        }

        public String getTagline() {
            return "madeup.tagline." + unlocalizedName;
        }

        public Object getIcon() {
            return "icon_" + unlocalizedName;
        }

        public Knowledge getKnowledgeType() {
            return new Knowledge("minecraft");
        }

        public boolean isPriority() {
            return first;
        }

        public boolean isVisible() {
            return true;
        }

        @Override
        public int compareTo(Entry o) {
            return unlocalizedName.compareTo(o.unlocalizedName);
        }
    }

    public static class AddonEntry extends Entry {

        AddonEntry(String name, Object... pages) {
            super(name, pages);
        }

        public String getSubtitle() {
            return "[Some Addon]";
        }

        @Override
        public Knowledge getKnowledgeType() {
            return new Knowledge("alfheim");
        }

        @Override
        public boolean isVisible() {
            return false;
        }
    }

    public static class BrokenEntry extends Entry {

        BrokenEntry(String name) {
            super(name);
        }

        @Override
        public Object getIcon() {
            throw new IllegalStateException("made up page words nobody may see");
        }
    }

    public abstract static class Page {

        final String key;

        Page(String key) {
            this.key = key;
        }

        public String getUnlocalizedName() {
            return key;
        }
    }

    public static class PageText extends Page {

        PageText(String key) {
            super(key);
        }
    }

    public static class PageLoreText extends PageText {

        PageLoreText(String key) {
            super(key);
        }
    }

    public static class PageImage extends Page {

        Object resource = "somemod:textures/gui/entries/pond.png";

        PageImage(String key) {
            super(key);
        }
    }

    public static class PageOfSomeAddon extends Page {

        PageOfSomeAddon(String key) {
            super(key);
        }
    }

    public static class PageShedding extends Page {

        Object entityConstructor;
        Object shedStack = "feather";

        PageShedding(String key) {
            super(key);
            entityConstructor = Pond.class.getConstructors()[0];
        }
    }

    public static class Pond {

        public Pond() {}
    }

    public static class Multiblock {

        public List<Object> materials = new ArrayList<Object>(Arrays.<Object>asList("rock*5", "lapis*4"));
        public List<Object> components = Arrays.<Object>asList(new int[] { 0, 0, 0, 0 }, new int[] { -1, 1, 0, 2 });

        public int getXSize() {
            return 3;
        }

        public int getYSize() {
            return 2;
        }

        public int getZSize() {
            return 1;
        }
    }

    public static class PageMultiblock extends Page {

        Object mb = new Multiblock();

        PageMultiblock(String key) {
            super(key);
        }
    }

    public static class PageTerrasteel extends Page {

        PageTerrasteel(String key) {
            super(key);
        }
    }

    public static class PagePetalRecipe extends Page {

        List<Object> recipes;

        PagePetalRecipe(String key, Object... recipes) {
            super(key);
            this.recipes = Arrays.asList(recipes);
        }
    }

    public static class PageRuneRecipe extends PagePetalRecipe {

        PageRuneRecipe(String key, Object... recipes) {
            super(key, recipes);
        }
    }

    public static class PageManaInfusionRecipe extends PagePetalRecipe {

        PageManaInfusionRecipe(String key, Object... recipes) {
            super(key, recipes);
        }
    }

    public static class PageElvenRecipe extends PagePetalRecipe {

        PageElvenRecipe(String key, Object... recipes) {
            super(key, recipes);
        }
    }

    public static class PageCraftingRecipe extends PagePetalRecipe {

        PageCraftingRecipe(String key, Object... recipes) {
            super(key, recipes);
        }
    }

    /** An addon's own page on top of a known one. */
    public static class PageFancyCrafting extends PageCraftingRecipe {

        PageFancyCrafting(String key, Object... recipes) {
            super(key, recipes);
        }
    }

    public static class PageLudicrousRecipe extends Page {

        Object recipe;

        PageLudicrousRecipe(String key, Object recipe) {
            super(key);
            this.recipe = recipe;
        }
    }

    public static class PageBrew extends PageLudicrousRecipe {

        PageBrew(String key, Object recipe) {
            super(key, recipe);
        }

        public String getSecondUnlocalizedName() {
            return key + "b";
        }
    }

    public static class Recipe {

        final Object output;
        final List<Object> inputs;

        Recipe(Object output, Object... inputs) {
            this.output = output;
            this.inputs = Arrays.asList(inputs);
        }

        public Object getOutput() {
            return output;
        }

        public List<Object> getInputs() {
            return inputs;
        }
    }

    public static class ManaRecipe extends Recipe {

        final int mana;
        final String with;

        ManaRecipe(Object output, Object input, int mana, String with) {
            super(output, input);
            this.mana = mana;
            this.with = with;
        }

        public Object getInput() {
            return inputs.get(0);
        }

        public int getManaToConsume() {
            return mana;
        }

        public int getManaUsage() {
            return mana;
        }

        public boolean isAlchemy() {
            return "alchemy".equals(with);
        }

        public boolean isConjuration() {
            return "conjuration".equals(with);
        }

        public ManaRecipe getBrew() {
            return this;
        }

        public String getKey() {
            return "pondwater";
        }

        public String getUnlocalizedName() {
            return "madeup.brew.pondwater";
        }
    }

    public static class BrokenRecipe extends Recipe {

        BrokenRecipe() {
            super("x");
        }

        @Override
        public Object getOutput() {
            throw new IllegalStateException("made up page words nobody may see");
        }
    }

    private static final class FakeGame implements LexicaBook.Game {

        final Map<String, String> lang = new HashMap<String, String>();
        final Map<String, Collection<?>> live = new HashMap<String, Collection<?>>();

        FakeGame() {
            lang.put("madeup.category.a", "Ponds");
            lang.put("madeup.category.b", "Streams");
            lang.put("madeup.entry.pond", "The Pond");
            lang.put("madeup.entry.lake", "The Lake");
            lang.put("madeup.entry.dam", "The Dam");
            lang.put("madeup.tagline.pond", TAGLINE);
            lang.put("madeup.brew.pondwater", "Pond Water");
            lang.put("madeup.page.pond0", TEXT);
            lang.put("madeup.page.pond1", "Caption.");
        }

        @Override
        public String translate(String key) {
            String text = lang.get(key);
            return text == null ? key : text;
        }

        @Override
        public JsonElement ingredient(Object x) {
            if (x == null) return JsonNull.INSTANCE;
            JsonObject o = new JsonObject();
            String[] parts = String.valueOf(x).split("\\*");
            o.addProperty("item", "somemod:" + parts[0]);
            if (parts.length > 1) o.addProperty("n", Integer.valueOf(parts[1]));
            return o;
        }

        @Override
        public JsonArray ingredients(Object list) {
            JsonArray a = new JsonArray();
            if (list != null) for (Object x : (Collection<?>) list) a.add(ingredient(x));
            return a;
        }

        @Override
        public void crafting(JsonObject o, Object recipe) {
            o.add("out", ingredient(((Recipe) recipe).output));
            o.add("in", ingredients(((Recipe) recipe).inputs));
        }

        @Override
        public JsonArray brewContainers(Object recipe) {
            JsonArray a = new JsonArray();
            a.add(ingredient("vial"));
            return a;
        }

        @Override
        public JsonObject terrasteel() {
            JsonObject o = new JsonObject();
            o.addProperty("mana", Integer.valueOf(7));
            return o;
        }

        @Override
        public String entity(Class<?> type) {
            return type.getSimpleName();
        }

        @Override
        public JsonObject component(Object component) {
            int[] c = (int[]) component;
            return json("{'at':[" + c[0] + "," + c[1] + "," + c[2] + "],'block':'somemod:rock','meta':" + c[3] + "}").getAsJsonObject();
        }

        @Override
        public JsonArray itemsOf(Object entry) {
            JsonArray a = new JsonArray();
            if (((Entry) entry).unlocalizedName.equals("pond")) a.add(new JsonPrimitive("somemod:pond"));
            return a;
        }

        @Override
        public Collection<?> live(String type) {
            return live.get(type);
        }

        @Override
        public Collection<?> similar(String type, Object recipe) {
            return live.get(type);
        }
    }

    @TempDir
    Path dir;

    private final FakeGame game = new FakeGame();

    private LexicaBook book;
    private LexicaRights rights;

    private JsonObject build(boolean withText, Entry... entries) throws Exception {
        LexicaRightsTest.FakeJars jars = new LexicaRightsTest.FakeJars();
        jars.langs.put("Botania", game.lang);
        rights = withText ? new LexicaRights(jars) : null;
        book = new LexicaBook(game, rights);
        return book.build(Collections.singletonList(new Category("madeup.category.a", 1, entries)), Arrays.asList(entries));
    }

    private JsonObject page(JsonObject built, int number) {
        return built.getAsJsonArray("entries").get(0).getAsJsonObject().getAsJsonArray("pages").get(number).getAsJsonObject();
    }

    private static JsonElement json(String s) {
        return JsonParser.parseString(s.replace('\'', '"'));
    }

    private File folder() {
        return new File(dir.toFile(), "lexica");
    }

    private int write(JsonObject built, boolean withText) throws Exception {
        if (withText) {
            built.add("langFiles", rights.langFiles());
            return rights.write(folder(), "lexica.json", built, LexicaRightsTest.NOTICE, book.textsRead());
        }
        return ThaumFiles.write(folder(), "lexica.json", built, LexicaBook.TEXT, false, book.textsRead());
    }

    @Test
    void entriesInTheBooksOrderByTheirGetters() throws Exception {
        Entry pond = new Entry("pond", new PageText("madeup.page.pond0"));
        pond.first = true;
        pond.extraDisplayedRecipes.add("algae");
        Entry lake = new AddonEntry("lake"), dam = new Entry("dam"), lost = new Entry("lost");
        book = new LexicaBook(game, null);
        JsonObject built = book.build(
            Arrays.asList(new Category("madeup.category.a", 1, pond, lake), new Category("madeup.category.b", 9, dam)), Arrays.asList(pond, lake, dam, lost));
        assertEquals(json("[{'key':'madeup.category.b','name':'Streams','icon':'somemod:textures/gui/9.png','priority':9},"
            + "{'key':'madeup.category.a','name':'Ponds','icon':'somemod:textures/gui/1.png','priority':1}]"), built.get("categories"));
        JsonArray entries = built.getAsJsonArray("entries");
        assertEquals("madeup.entry.dam", entries.get(0).getAsJsonObject().get("key").getAsString());
        assertEquals(json("{'key':'madeup.entry.lake','cat':1,'name':'The Lake','tagline':{'lang':'madeup.tagline.lake','missing':true},"
            + "'icon':{'item':'somemod:icon_lake'},'type':'alfheim','hidden':true,'from':'[Some Addon]','pages':[]}"), entries.get(1));
        assertEquals(json("{'key':'madeup.entry.pond','cat':1,'name':'The Pond','tagline':{'lang':'madeup.tagline.pond','length':" + TAGLINE.length() + "},"
            + "'icon':{'item':'somemod:icon_pond'},'type':'minecraft','first':true,'items':['somemod:pond'],'extra':[{'item':'somemod:algae'}],"
            + "'pages':[{'t':'text','lang':'madeup.page.pond0','length':" + TEXT.length() + ",'codes':{'&l':1,'&r':1,'br':2}}]}"), entries.get(2));
        assertEquals(1, book.orphans);
        assertEquals(1, book.hidden);
        assertEquals(1, book.taglines);
    }

    @Test
    void onlyAnAddonsNameIsWrittenAsWhereAnEntryIsFrom() throws Exception {
        String[][] cases = { { "[Some Addon]", "[Some Addon]" }, { "[Some Addon x Other Addon x Third]", "[Some Addon x Other Addon x Third]" },
            { "Made up words about a pond", "?" }, { "[Made up words about a pond]", "?" } };
        for (String[] c : cases) {
            JsonObject built = build(false, new AddonEntry("pond") {

                @Override
                public String getSubtitle() {
                    return c[0];
                }
            });
            assertEquals(c[1], built.getAsJsonArray("entries").get(0).getAsJsonObject().get("from").getAsString());
        }
    }

    @Test
    void everyKindOfPage() throws Exception {
        game.live.put("petal", Collections.emptyList());
        JsonObject built = build(false, new Entry("pond", new PageLoreText("madeup.page.pond0"), new PageImage("madeup.page.pond1"),
            new PageShedding("madeup.page.none"), new PageMultiblock("madeup.page.pond1"), new PageTerrasteel("madeup.page.pond1"),
            new PageOfSomeAddon("madeup.page.pond1"), new PagePetalRecipe("madeup.page.pond1")));
        assertEquals("lore", page(built, 0).get("t").getAsString());
        assertEquals(json("{'t':'image','lang':'madeup.page.pond1','length':8,'texture':'somemod:textures/gui/entries/pond.png'}"), page(built, 1));
        assertEquals(json("{'t':'shedding','lang':'madeup.page.none','missing':true,'entity':'Pond','item':{'item':'somemod:feather'}}"), page(built, 2));
        assertEquals(json("{'t':'multiblock','lang':'madeup.page.pond1','length':8,'size':[3,2,1],"
            + "'blocks':[{'item':'somemod:rock','n':5},{'item':'somemod:lapis','n':4}],"
            + "'components':[{'at':[0,0,0],'block':'somemod:rock','meta':0},{'at':[-1,1,0],'block':'somemod:rock','meta':2}]}"), page(built, 3));
        assertEquals(json("[{'mana':7}]"), page(built, 4).get("recipes"));
        // Not known: named and counted, never a failure.
        assertEquals("unknown", page(built, 5).get("t").getAsString());
        assertEquals(PageOfSomeAddon.class.getName(), page(built, 5).get("class").getAsString());
        assertEquals(1, book.unknownPages);
        assertEquals(Collections.singletonMap(PageOfSomeAddon.class.getName(), Integer.valueOf(1)), book.pageClasses);
        assertEquals(0, book.failedPages);
        assertEquals(1, book.emptyPages);
    }

    @Test
    void recipesInFull() throws Exception {
        Recipe petal = new Recipe("flower", "petal", "petal"), grid = new Recipe("pump", "iron", null);
        ManaRecipe rune = new ManaRecipe("rune", "stone", 5200, null), plain = new ManaRecipe("steel", "iron", 3000, null);
        ManaRecipe alchemy = new ManaRecipe("mud", "dirt", 120, "alchemy"), conjuration = new ManaRecipe("mud*2", "mud", 200, "conjuration");
        for (String type : new String[] { "petal", "rune", "mana", "elven", "brew", "crafting", "extreme" }) {
            game.live.put(type, Arrays.asList(petal, grid, rune, plain, alchemy, conjuration));
        }
        JsonObject built = build(false, new Entry("pond", new PagePetalRecipe("k.0", petal), new PageRuneRecipe("k.1", rune),
            new PageManaInfusionRecipe("k.2", plain, alchemy, conjuration), new PageElvenRecipe("k.3", petal), new PageBrew("k.4", rune),
            new PageCraftingRecipe("k.5", grid), new PageLudicrousRecipe("k.6", grid), new PageFancyCrafting("k.7", grid)));
        assertEquals(json("[{'out':{'item':'somemod:flower'},'in':[{'item':'somemod:petal'},{'item':'somemod:petal'}]}]"), page(built, 0).get("recipes"));
        assertEquals(json("[{'out':{'item':'somemod:rune'},'in':[{'item':'somemod:stone'}],'mana':5200}]"), page(built, 1).get("recipes"));
        assertEquals(json("[{'out':{'item':'somemod:steel'},'in':[{'item':'somemod:iron'}],'mana':3000},"
            + "{'out':{'item':'somemod:mud'},'in':[{'item':'somemod:dirt'}],'mana':120,'with':'alchemy'},"
            + "{'out':{'item':'somemod:mud','n':2},'in':[{'item':'somemod:mud'}],'mana':200,'with':'conjuration'}]"), page(built, 2).get("recipes"));
        assertEquals("elven", page(built, 3).get("t").getAsString());
        assertEquals(json("{'t':'brew','lang':'k.4','missing':true,'top':{'lang':'k.4b','missing':true},'recipes':[{'brew':'pondwater','name':'Pond Water',"
            + "'in':[{'item':'somemod:stone'}],'mana':5200,'containers':[{'item':'somemod:vial'}]}]}"), page(built, 4));
        JsonElement crafting = json("[{'out':{'item':'somemod:pump'},'in':[{'item':'somemod:iron'},null]}]");
        assertEquals(crafting, page(built, 5).get("recipes"));
        assertEquals("extreme", page(built, 6).get("t").getAsString());
        assertEquals(crafting, page(built, 6).get("recipes"));
        // An addon's page on a known one is read like it, and counted.
        assertEquals("crafting", page(built, 7).get("t").getAsString());
        assertEquals(1, book.pageClasses.size());
        assertEquals(0, book.unknownPages);
        assertTrue(book.deadPerType.isEmpty());
    }

    @Test
    void recipesTheGameNoLongerHasAreMarked() throws Exception {
        ManaRecipe gone = new ManaRecipe("steel", "iron", 3000, null), again = new ManaRecipe("mud", "dirt", 120, null);
        game.live.put("mana", Arrays.asList(new ManaRecipe("steel", "iron", 9000, null), new ManaRecipe("mud", "dirt", 120, null)));
        JsonObject built = build(false, new Entry("pond", new PageManaInfusionRecipe("k.0", gone, again), new PageElvenRecipe("k.1", gone)));
        JsonArray mana = page(built, 0).getAsJsonArray("recipes");
        assertFalse(mana.get(0).getAsJsonObject().get("registered").getAsBoolean());
        assertFalse(mana.get(1).getAsJsonObject().has("registered"));
        assertEquals(1, book.readded);
        // No list to check against: nothing is called dead, and it says so.
        assertFalse(page(built, 1).getAsJsonArray("recipes").get(0).getAsJsonObject().has("registered"));
        assertEquals("elven: live recipes not found", book.warnings.get(0).getAsString());
        assertEquals(Collections.singletonMap("mana", Integer.valueOf(1)), book.deadPerType);
    }

    @Test
    void whatFailsIsCountedAndSkipped() throws Exception {
        Recipe good = new Recipe("flower", "petal");
        game.live.put("petal", Collections.singletonList(good));
        JsonObject built = build(false, new Entry("pond", new PagePetalRecipe("k.0", new BrokenRecipe(), good), "not a page", new PageText("madeup.page.pond0")),
            new BrokenEntry("wreck"));
        assertEquals(1, page(built, 0).getAsJsonArray("recipes").size());
        assertEquals(json("{'t':'failed'}"), page(built, 1));
        assertEquals("text", page(built, 2).get("t").getAsString());
        assertEquals(Arrays.asList(1, 1, 1, 1), Arrays.asList(book.entries, book.failedEntries, book.failedPages, book.failedRecipes));
        assertFalse(book.warnings.toString().contains("nobody may see"));
        write(built, false);

        ThaumFiles.Problem none = assertThrows(ThaumFiles.Problem.class, () -> build(false, new BrokenEntry("wreck")));
        assertEquals("No entry could be read (1 entries failed).", none.getMessage());
    }

    @Test
    void withTheSwitchOffNoTextIsWritten() throws Exception {
        JsonObject built = build(false, new Entry("pond", new PageText("madeup.page.pond0"), new PageText("Words where a key belongs")));
        assertTrue(write(built, false) > 0);
        String file = new String(Files.readAllBytes(new File(folder(), "lexica.json").toPath()), StandardCharsets.UTF_8);
        for (String text : new String[] { "Made up", TAGLINE, "<br>", "\"text\":", "Words where" }) assertFalse(file.contains(text), text);
        assertFalse(built.get("pageText").getAsBoolean());
        assertEquals(1, book.literalTexts);
    }

    @Test
    void withTheSwitchOnTextAndTaglinesAreWritten() throws Exception {
        JsonObject built = build(true, new Entry("pond", new PageText("madeup.page.pond0"), new PageBrew("madeup.page.pond1", null)));
        write(built, true);
        JsonObject read = JsonParser.parseString(new String(Files.readAllBytes(new File(folder(), "lexica.json").toPath()), StandardCharsets.UTF_8)).getAsJsonObject();
        assertTrue(read.get("pageText").getAsBoolean());
        assertEquals(TEXT, page(read, 0).get("text").getAsString());
        assertEquals("Caption.", page(read, 1).get("text").getAsString());
        assertEquals(TAGLINE, read.getAsJsonArray("entries").get(0).getAsJsonObject().getAsJsonObject("tagline").get("text").getAsString());
        assertFalse(read.getAsJsonArray("entries").get(0).getAsJsonObject().has("by"));
    }

    @Test
    void anAddonsEntrySaysWhoseItIs() throws Exception {
        LexicaRightsTest.FakeJars jars = new LexicaRightsTest.FakeJars();
        jars.langs.put("Avaritia", game.lang);
        rights = new LexicaRights(jars);
        book = new LexicaBook(game, rights);
        Entry pond = new Entry("pond", new PageText("madeup.page.pond1"), new PageImage("madeup.page.pond1"));
        JsonObject built = book.build(Collections.singletonList(new Category("madeup.category.a", 1, pond)), Collections.singletonList(pond));
        assertEquals("Avaritia", built.getAsJsonArray("entries").get(0).getAsJsonObject().get("by").getAsString());
        assertEquals(json("{'t':'text','lang':'madeup.page.pond1','length':8,'text':'Caption.','by':'Avaritia','file':0}"), page(built, 0));
        assertEquals(Arrays.asList("somemod:textures/gui/1.png", "somemod:textures/gui/entries/pond.png"),
            LexicaRights.named(built.getAsJsonArray("categories"), built.getAsJsonArray("entries")));
        write(built, true);
    }

    @Test
    void aBookWithTextInItIsDeletedWhileTheSwitchIsOff() throws Exception {
        String[] leaks = { "{'name':'one<br>two'}", "{'text':'Hm.'}", "{'name':'x " + TAGLINE + "'}", "{'name':'a b c d e f g h i'}", "{'icon':'data:image/png;base64,x'}" };
        for (String leak : leaks) {
            build(false, new Entry("pond", new PageText("madeup.page.pond0")));
            ThaumFiles.Problem problem = assertThrows(ThaumFiles.Problem.class, () -> write(json(leak).getAsJsonObject(), false), leak);
            assertFalse(problem.getMessage().contains(TAGLINE));
            assertFalse(folder().exists(), leak);
        }
        // Text built with the switch on doesn't pass with it off.
        JsonObject withText = build(true, new Entry("pond", new PageText("madeup.page.pond0")));
        assertThrows(ThaumFiles.Problem.class, () -> write(withText, false));
        assertFalse(folder().exists());
    }

    @Test
    void aCaptionThatIsAlsoANameMayBeShown() throws Exception {
        game.lang.put("madeup.entry.pond", "The Quite Deep Pond");
        game.lang.put("madeup.page.pond1", "Quite Deep Pond");
        JsonObject built = build(false, new Entry("pond", new PageMultiblock("madeup.page.pond1")));
        write(built, false);
        assertEquals(Collections.singletonList(TAGLINE), book.textsRead());
    }
}
