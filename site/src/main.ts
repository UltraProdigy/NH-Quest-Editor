import './style.css';
import { Host, type Screen } from './gui/screen.ts';
import { loadFont } from './gui/font.ts';
import { loadLang, tr } from './gui/lang.ts';
import { registerThemes, setTheme, setShowDependencyArrows, type ThemeJson } from './gui/theme.ts';
import { loadItems } from './gui/items.ts';
import { fetchJson, resourceUrl, dataUrl } from './gui/assets.ts';
import { boundLexica, boundPages, boundResearch, sameInLexica, withReader } from './guideEntry.ts';
import { loadVersions, isSnapshot, canChange, versionLabel, version, switchVersion } from './version.ts';
import { textLinks, itemLookup } from './gui/widgets.ts';
import { PopItemList, PopMessage } from './gui/popup.ts';
import { openLookup, RecipeScreen, type RecipeMode } from './nei/recipeScreen.ts';
import { NeiInventoryScreen, openNeiInventory } from './nei/inventoryScreen.ts';
import { neiItemUnder } from './neiHover.ts';
import { NeiBooks, overlays } from './neiBooks.ts';
import { splitString, plainText, setForceMonochrome } from './gui/text.ts';
import { loadQuestbook, loadVending, quest as getQuest, fullId, homeLine, view, questNbtFluid, questNbtSpecies, type QuestState } from './store.ts';
import { nbtFluidOf, nbtSpeciesOf, questTab, loadNei, itemIndexOf, itemKeyAt } from './nei/data.ts';
import { toggleItem } from './nei/bookmarks.ts';
import { installQuestTab } from './nei/quests.ts';
import { installStructureTab } from './neiStructures.ts';
import { QuestLinesScreen } from './screens/questLines.ts';
import { QuestScreen } from './screens/quest.ts';
import { SearchScreen } from './screens/search.ts';
import { SettingsScreen } from './screens/settings.ts';
import { PropertiesScreen } from './screens/properties.ts';
import { mapSettings } from './screens/questCanvas.ts';
import { setGameNames } from './screens/taskPanels.ts';
import { loadPrefs } from './prefs.ts';
import { setRefresh, editKey } from './edit/session.ts';
import { canEditBook, isEditBook, kit, resumeEditMode } from './edit/mode.ts';
import { EditsScreen } from './screens/edits.ts';
import { ReviewScreen, ReviewPickerScreen } from './screens/review.ts';
import { CompareScreen, compareUi } from './screens/compare.ts';
import { installReview } from './review/install.ts';
import { startReview } from './review/session.ts';
import { installTouchBar } from './touchbar.ts';
import { currentRoute, addressFor, showsRoute, normRoute, routeParts, previewMode } from './address.ts';
import { neiPageUnder, type HistoryState } from './tabs.ts';
import { loadPlace, placeOf, savePlace, type Spotted } from './lastPlace.ts';
import { neiSpot, toNeiSpot } from './nei/itemPanel.ts';
import { isPhone } from './phoneMenu.ts';
import { loadItemKeys, neiKey } from './itemKeys.ts';
import type { BookId, Page } from './routes.ts';
import { recipeOfPage } from './routes.ts';
import { installBooks, bookOf, eKey, isDraconicTablet, isLexica, isTinkersManual, isThaumonomicon, openBook, otherBook, questGuide, shownBooks, tabMemory, typing } from './books.ts';
import { NeiOptions } from './screens/neiOptions.ts';
import { installTabBar } from './tabBar.ts';
import { watchLoading, installPreview, PREVIEW_SCALE } from './preview.ts';
import { language, pickLanguage, translations } from './language.ts';

const SITE_TITLE = 'GTNH Questbook';
const canvas = document.getElementById('gui') as HTMLCanvasElement;
const status = document.getElementById('status')!;

async function start() {
  if (previewMode) watchLoading();
  await loadVersions(import.meta.env.BASE_URL);
  const siteTitle = isSnapshot() ? `${SITE_TITLE} ${versionLabel()}` : SITE_TITLE;
  const prefs = loadPrefs();
  // Edit mode and link previews show English.
  const listed = version.list.find((v) => v.id === version.id)?.lang ?? [];
  language.wanted = listed.length ? pickLanguage(listed, new URLSearchParams(location.search).get('lang'), prefs.lang, navigator.languages ?? [navigator.language]) : null;
  const shown = language.wanted && !previewMode && !(prefs.editMode && canChange()) ? language.wanted : null;
  const translating = shown ? translations().then(async (m) => ((await m.start(shown)) ? m : null)).catch(() => null) : null;
  const [, , themes] = await Promise.all([
    loadFont(),
    loadLang(['betterquesting', 'bq_standard']),
    fetchJson<ThemeJson[]>(resourceUrl('betterquesting:bq_themes.json')),
    loadQuestbook(),
    loadItems(),
    loadVending(),
  ]);
  await translating?.then((m) => m?.questbook()).catch(() => null);
  registerThemes(themes);
  // Themes shipped with the modpack (config/betterquesting/resources), copied in by the data build.
  try {
    const extra = await fetchJson<ThemeJson[]>(dataUrl('themes.json'));
    registerThemes(extra);
  } catch {
    // none
  }
  try {
    const names = await fetchJson<{ dimensions?: Record<string, string>; entities?: Record<string, string> }>(dataUrl('names.json'));
    setGameNames(names.dimensions, names.entities);
  } catch {
    // none
  }

  setTheme(prefs.theme);
  view.state = prefs.state as QuestState;
  mapSettings.markHidden = prefs.markHidden;
  setShowDependencyArrows(prefs.arrows);
  mapSettings.alwaysDrawImplicit = prefs.implicit;
  setForceMonochrome(prefs.mono);

  // Browser history follows the screens: opening a screen adds an entry, and closing it goes back
  // one, so the phone's back gesture and the site's own back buttons agree. Each entry the site
  // added counts how deep it is (history.state.depth); the first one is 0.
  const depth = () => (history.state as Partial<HistoryState> | null)?.depth ?? 0;
  // The screen under it is kept too, so a reload of settings opened over a recipe reopens that recipe.
  const entry = (s: Screen | null, d: number): HistoryState => ({ depth: d, under: s?.parent ? normRoute(s.parent.route()) : undefined });
  /** Set while the site goes back in the history itself, until the browser reports it. */
  let ownBack = false;
  /** Screens closed in this task (one Escape may close several): one step back for them all. */
  let backs = 0;
  /** Set while the screens follow the browser's back button (the history moved already). */
  let followingHistory = false;
  let touchBar: { update(): void } | null = null;
  const host = new Host(canvas, {
    onNavigate: (s, push, back) => {
      const hash = s.route();
      const title = s.title();
      document.title = title ? `${title} · ${siteTitle}` : siteTitle;
      tabMemory.seen(bookOf(s));
      touchBar?.update();
      if (followingHistory) return;
      if (back && depth() > 0) {
        // The parent's entry is the one before this screen's: step back to it.
        if (backs++ === 0) {
          queueMicrotask(() => {
            const n = Math.min(backs, depth());
            backs = 0;
            ownBack = true;
            history.go(-n);
          });
        }
        return;
      }
      if (!showsRoute(hash)) {
        if (push) history.pushState(entry(s, depth() + 1), '', addressFor(hash));
        else history.replaceState(entry(s, depth()), '', addressFor(hash));
      }
    },
  });
  touchBar = installTouchBar(host);
  host.setScale(previewMode ? PREVIEW_SCALE : prefs.scale);

  // Edit mode: screens rebuild after every change; Ctrl + Z / Ctrl + Y undo and redo.
  setRefresh(() => host.refresh());
  window.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement)?.closest?.('input,textarea,select')) return;
    if (editKey(e)) e.preventDefault();
  }, true);
  // Editing and review work on the latest questbook only; saved versions are view-only.
  await resumeEditMode();
  // Review mode: a modpack pull request (?pr=<number>, where editing is possible) or another
  // version compared with this one (?vs=<version>).
  // A ?vs= comparison that can't load shows its error over this version rather than failing the page.
  installReview(() => host.refresh(), () => {
    if (host.screen && !(host.screen instanceof CompareScreen)) host.show(new CompareScreen(host.screen));
  });

  host.navigateToLine = (from, lineId) => {
    let s: Screen | null = from;
    while (s && !(s instanceof QuestLinesScreen)) s = s.parent;
    if (s instanceof QuestLinesScreen) {
      host.show(s, false);
      const l = s.lineById(lineId);
      if (l) s.openQuestLine(l);
      host.notify(s);
    } else host.show(new QuestLinesScreen(null, lineId), true);
  };
  host.navigateToQuestOnMap = (from, questId, lineId) => {
    let s: Screen | null = from;
    while (s && !(s instanceof QuestLinesScreen)) s = s.parent;
    if (s instanceof QuestLinesScreen) {
      host.show(s, false);
      s.focusQuest(questId, lineId);
      host.notify(s);
    } else {
      const lines = new QuestLinesScreen(null, lineId ?? homeLine(questId)?.id, questId);
      host.show(lines, true);
    }
  };

  // NEI: left click on an item shows its recipes, right click its uses.
  nbtFluidOf.get = questNbtFluid;
  nbtSpeciesOf.get = questNbtSpecies;
  // A book's item that the version shown doesn't have: offer it in the latest, which the books are of.
  // Books write keys in lower case: one NEI doesn't find as written may be there under its registered name.
  const asRegistered = async (key: string) => {
    await loadItemKeys();
    return neiKey(key);
  };
  const absent = async (key: string) => isSnapshot() && itemIndexOf(await asRegistered(key)) === undefined;
  const notInVersion = (s: Screen, key: string, mode: RecipeMode) =>
    s.openPopup(new PopMessage(`Not in ${versionLabel()}`, () => s.closePopup(), {
      text: 'Open in latest', onClick: () => switchVersion('latest', `#/${mode}/${encodeURIComponent(key)}`),
    }));
  itemLookup.open = (key, mode, start) => {
    const from = host.screen;
    if (!from) return;
    void (async () => {
      if (await openLookup(from, key, mode, start)) return;
      const k = await asRegistered(key);
      if (host.screen !== from || from.popup) return;
      if (k !== key && (await openLookup(from, k, mode, start))) return;
      if (await absent(key)) notInVersion(from, key, mode);
    })();
  };
  // NEI's A key over quest items: bookmarks show in NEI's panel (E, or any recipe window).
  itemLookup.bookmark = (key, withCount) => {
    void loadNei().then(() => {
      const i = itemIndexOf(key);
      toggleItem(i !== undefined ? itemKeyAt(i) : key.replace(/#.*$/, ''), { withCount, amount: 1 });
    });
  };
  // NEI's BetterQuesting tab: quests that ask for or give an item; their names open them.
  installQuestTab();
  installStructureTab();
  questTab.open = (from, id) => host.show(new QuestScreen(from as Screen, id));
  itemLookup.variants = (title, stacks) => {
    const s = host.screen;
    if (s) s.openPopup(new PopItemList(title, stacks, () => s.closePopup()));
  };

  // Links inside quest descriptions.
  textLinks.questName = (id) => getQuest(id)?.name ?? null;
  textLinks.tooltip = (link) => {
    if (link.quest) {
      const q = getQuest(link.quest);
      if (!q) return null;
      const out = [q.name];
      const desc = plainText(q.desc, (id) => getQuest(id)?.name ?? null).trim();
      if (desc) {
        const lines = splitString(desc, 180);
        out.push(...lines.slice(0, 2).map((l) => '§7' + l));
        if (lines.length > 2) out.push('§7...');
      }
      out.push('§7' + tr('betterquesting.tooltip.quest_link.click'));
      return out;
    }
    return link.url ? ['§9' + link.url] : null;
  };
  textLinks.open = (link) => {
    if (link.quest && host.screen) host.navigateToQuestOnMap(host.screen, link.quest);
    else if (link.url) {
      const url = /^[a-z]+:/i.test(link.url) ? link.url : `https://${link.url}`;
      if (/^https?:/i.test(url)) window.open(url, '_blank', 'noopener');
    }
  };

  // The books' readers load with their first use.
  const guideReader = () => import('./guide/screen.ts');
  const thaumReader = () => import('./thaum/screen.ts');
  const lexicaReader = () => import('./lexica/screen.ts');
  const tinkersReader = () => import('./tinkers/screen.ts');
  const openComputersReader = () => import('./opencomputers/screen.ts');
  const heeReader = () => import('./hee/screen.ts');
  const witcheryReader = () => import('./witchery/screen.ts');
  const binnieReader = () => import('./binnie/screen.ts');
  const draconicReader = () => import('./draconic/screen.ts');
  installBooks({
    questbook: (from) => host.show(new QuestLinesScreen(from)),
    nei: openNeiInventory,
    guide: (from) =>
      void guideReader().then(
        ({ GuideScreen }) => {
          if (host.screen === from) host.show(new GuideScreen(from));
        },
        // A page open since before an update asks for a file that is gone: start again from the address.
        () => location.assign(addressFor('#/guide')),
      ),
    thaumonomicon: (from) =>
      void thaumReader().then(
        ({ ThaumScreen }) => {
          if (host.screen === from) host.show(new ThaumScreen(from));
        },
        () => location.assign(addressFor('#/thaumonomicon')),
      ),
    lexica: (from) =>
      void lexicaReader().then(
        ({ LexicaScreen }) => {
          if (host.screen === from) host.show(new LexicaScreen(from));
        },
        () => location.assign(addressFor('#/lexica')),
      ),
    tinkers: (from) =>
      void tinkersReader().then(
        ({ TinkersScreen }) => {
          if (host.screen === from) host.show(new TinkersScreen(from));
        },
        () => location.assign(addressFor('#/tinkers')),
      ),
    opencomputers: (from) =>
      void openComputersReader().then(
        ({ OpenComputersScreen }) => {
          if (host.screen === from) host.show(new OpenComputersScreen(from));
        },
        () => location.assign(addressFor('#/opencomputers')),
      ),
    hee: (from) =>
      void heeReader().then(
        ({ HeeScreen }) => {
          if (host.screen === from) host.show(new HeeScreen(from));
        },
        () => location.assign(addressFor('#/hee')),
      ),
    witchery: (from) =>
      void witcheryReader().then(
        ({ WitcheryScreen }) => {
          if (host.screen === from) host.show(new WitcheryScreen(from));
        },
        () => location.assign(addressFor('#/witchery')),
      ),
    binnie: (from) =>
      void binnieReader().then(
        ({ BinnieScreen }) => {
          if (host.screen === from) host.show(new BinnieScreen(from));
        },
        () => location.assign(addressFor('#/binnie')),
      ),
    draconic: (from) =>
      void draconicReader().then(
        ({ DraconicScreen }) => {
          if (host.screen === from) host.show(new DraconicScreen(from));
        },
        () => location.assign(addressFor('#/draconic')),
      ),
  });
  const openResearch = (from: Screen, key: string, page: number) =>
    void thaumReader().then((r) => r.openResearch(from, key, page), (e) => console.warn('Thaumonomicon:', e));
  const openEntry = (from: Screen, key: string, page: number) =>
    void lexicaReader().then((r) => r.openEntry(from, key, page)).catch((e) => console.warn('Lexica Botania:', e));
  // GuideNH's G key, which loads the books' indexes, and the books' links from quests, which don't.
  itemLookup.guide = (key) => {
    const from = host.screen, books = shownBooks();
    if (!from) return;
    // A book opens itself, rather than the guide's page about it.
    if (isThaumonomicon(key) && books.includes('thaumonomicon')) return openBook(from, 'thaumonomicon');
    if (isLexica(key) && books.includes('lexica')) return openBook(from, 'lexica');
    if (isDraconicTablet(key) && books.includes('draconic')) return openBook(from, 'draconic');
    if (isTinkersManual(key) && books.includes('tinkers')) return void tinkersReader().then((r) => r.openItem(from, key)).catch((e) => console.warn('Tinkers\' Construct:', e));
    void (async () => {
      if (books.includes('guide')) {
        const [{ openPage }, { loadGuide, itemPage }] = await Promise.all([guideReader(), import('./guide/data.ts')]);
        const to = itemPage(await loadGuide(), key);
        if (to && host.screen === from) openPage(from, to);
        if (to) return;
      }
      // An item without a page of the guide's has the Lexica's entry.
      if (books.includes('lexica')) await (await lexicaReader()).openItem(from, key);
      // Then a page of the Tinkers' Construct manuals, then of OpenComputers', then the Draconic Evolution tablet's entry.
      if (books.includes('tinkers') && host.screen === from) await (await tinkersReader()).openItem(from, key);
      if (books.includes('opencomputers') && host.screen === from) await (await openComputersReader()).openItem(from, key);
      if (books.includes('hee') && host.screen === from) await (await heeReader()).openItem(from, key);
      if (books.includes('witchery') && host.screen === from) await (await witcheryReader()).openItem(from, key);
      if (books.includes('binnie') && host.screen === from) await (await binnieReader()).openItem(from, key);
      if (books.includes('draconic') && host.screen === from) await (await draconicReader()).openItem(from, key);
    })().catch((e) => console.warn('G:', e));
  };
  const linksLoaded = (has: (id: string) => boolean) => {
    const s = host.screen;
    if (s instanceof QuestScreen && !s.popup && has(s.questId)) host.refresh();
  };
  questGuide.pages = (questId) => {
    if (previewMode || !shownBooks().includes('guide')) return [];
    return boundPages(questId, linksLoaded).map(([page, title]) => ({
      title,
      open: (from) => void guideReader().then(({ openPage }) => openPage(from, { page }), (e) => console.warn('Guide:', e)),
    }));
  };
  questGuide.research = (questId) => {
    if (previewMode || !shownBooks().includes('thaumonomicon')) return [];
    return boundResearch(questId, linksLoaded).map(([key, title, page]) => ({
      title, open: (from) => (key ? openResearch(from, key, page) : openBook(from, 'thaumonomicon')),
    }));
  };
  questGuide.lexica = (questId) => {
    if (previewMode || !shownBooks().includes('lexica')) return [];
    return boundLexica(questId, linksLoaded).map(([key, title, page]) => ({
      title, open: (from) => (key ? openEntry(from, key, page) : openBook(from, 'lexica')),
    }));
  };
  otherBook.ofResearch = (key, loaded) => {
    const [to] = shownBooks().includes('lexica') ? sameInLexica(key, (has) => has(key) && loaded()) : [];
    return to ? { title: 'Also in the Lexica Botania', open: (from) => openEntry(from, to[0], to[2]) } : null;
  };
  otherBook.ofLexica = (key) =>
    (key && shownBooks().includes('thaumonomicon') ? { title: 'Also in the Thaumonomicon', open: (from) => openResearch(from, key, 0) } : null);

  if (!previewMode) {
    // A saved version's NEI numbers its recipes otherwise than the books' lists do.
    const links = new NeiBooks(() => host.screen, (id) => !isSnapshot() && shownBooks().includes(id as BookId), (id, ...to) => (id === 'lexica' ? openEntry : openResearch)(...to));
    host.overlay = overlays([new NeiOptions(host), links]);
    installTabBar(host);
  }
  host.keyHook = (e, next) => {
    const s = host.screen;
    if (!s || e.ctrlKey || e.metaKey || e.altKey) return next();
    const k = e.key.toLowerCase();
    if (k === 'e') return eKey(s, next);
    const item = k === 'g' && !typing(s) ? neiItemUnder(s) : null;
    if (!item) return next();
    itemLookup.guide(item);
    return true;
  };

  /** The quest map, to open another screen over. */
  const map = (lineId?: string) => {
    const lines = new QuestLinesScreen(null, lineId);
    lines.host = host;
    return lines;
  };
  const inventory = () => {
    const nei = new NeiInventoryScreen(map());
    nei.host = host;
    return nei;
  };
  const lookup = (mode: RecipeMode) => async ([item, handler, page]: string[]) => {
    if (!item) return false;
    // Reuse the recipe screen chain when going back and forth in the browser history.
    const cur = host.screen;
    if (cur instanceof RecipeScreen && normRoute(cur.route()) === currentRoute()) return true;
    const recipe = recipeOfPage(page);
    const at = recipe !== undefined ? { handler, recipe } : { handler, page: Number(page) || undefined };
    if (await openLookup(map(), item, mode, at, false)) return true;
    const k = await asRegistered(item);
    if (k !== item && (await openLookup(map(), k, mode, at, false))) return true;
    if (!(await absent(item))) return false;
    const lines = map();
    host.show(lines, false);
    notInVersion(lines, item, mode);
    return true;
  };
  /** Why the quest map shows instead of the page asked for. */
  let sorry = '';
  // What each page of routes.ts opens. false: nothing by that name, so the quest map shows.
  const pages: Record<Page, (args: string[]) => boolean | Promise<boolean>> = {
    recipe: lookup('recipe'),
    usage: lookup('usage'),
    nei: () => {
      if (!(host.screen instanceof NeiInventoryScreen)) host.show(inventory(), false);
      return true;
    },
    quest: ([arg, sub]) => {
      const id = fullId(arg ?? '');
      if (!arg || !getQuest(id)) return false;
      const q = new QuestScreen(map(homeLine(id)?.id), id);
      if (sub === 'properties') {
        q.host = host;
        host.show(new PropertiesScreen(q, id), false);
      } else host.show(q, false);
      return true;
    },
    line: ([arg]) => {
      if (!arg) return false;
      host.show(map(fullId(arg)), false);
      return true;
    },
    search: ([arg]) => {
      host.show(new SearchScreen(map(), arg ?? ''), false);
      return true;
    },
    edits: () => {
      if (!canChange()) return false;
      host.show(new EditsScreen(map()), false);
      return true;
    },
    bookEdits: async ([arg]) => {
      const book = arg as BookId;
      if (!isEditBook(book) || !canEditBook(book) || !(await pages[book]([])) || !host.screen) return false;
      host.show(new (kit().BookEditsScreen)(host.screen, book), false);
      return true;
    },
    review: ([arg]) => {
      if (!canChange()) return false;
      const n = Number(arg);
      if (Number.isInteger(n) && n > 0) {
        if (host.screen instanceof ReviewScreen && host.screen.n === n) return true;
        host.show(new ReviewScreen(map(), n), false);
        void startReview(n);
      } else host.show(new ReviewPickerScreen(map()), false);
      return true;
    },
    guide: async (args) => shownBooks().includes('guide') && withReader(guideReader, ({ GuideScreen }) => {
      if (!(host.screen instanceof GuideScreen && normRoute(host.screen.route()) === currentRoute())) host.show(new GuideScreen(map(), args), false);
    }, () => (sorry = 'The guide could not load. Try its tab again in a moment.')),
    thaumonomicon: async (args) => shownBooks().includes('thaumonomicon') && withReader(thaumReader, ({ thaumAt }) => {
      if (!host.screen || normRoute(host.screen.route()) !== currentRoute()) host.show(thaumAt(host.screen, map, args), false);
    }, () => (sorry = 'The Thaumonomicon could not load. Try its tab again in a moment.')),
    lexica: async (args) => shownBooks().includes('lexica') && withReader(lexicaReader, ({ lexicaAt }) => {
      if (!host.screen || normRoute(host.screen.route()) !== currentRoute()) host.show(lexicaAt(host.screen, map, args), false);
    }, () => (sorry = 'The Lexica Botania could not load. Try its tab again in a moment.')),
    tinkers: async (args) => shownBooks().includes('tinkers') && withReader(tinkersReader, ({ tinkersAt }) => {
      if (!host.screen || normRoute(host.screen.route()) !== currentRoute()) host.show(tinkersAt(host.screen, map, args), false);
    }, () => (sorry = 'The Tinkers\' Construct manuals could not load. Try their tab again in a moment.')),
    opencomputers: async (args) => shownBooks().includes('opencomputers') && withReader(openComputersReader, ({ openComputersAt }) => {
      if (!host.screen || normRoute(host.screen.route()) !== currentRoute()) host.show(openComputersAt(host.screen, map, args), false);
    }, () => (sorry = 'The OpenComputers manual could not load. Try its tab again in a moment.')),
    hee: async (args) => shownBooks().includes('hee') && withReader(heeReader, ({ heeAt }) => {
      if (!host.screen || normRoute(host.screen.route()) !== currentRoute()) host.show(heeAt(host.screen, map, args), false);
    }, () => (sorry = 'The Ender Compendium could not load. Try its tab again in a moment.')),
    witchery: async (args) => shownBooks().includes('witchery') && withReader(witcheryReader, ({ witcheryAt }) => {
      if (!host.screen || normRoute(host.screen.route()) !== currentRoute()) host.show(witcheryAt(host.screen, map, args), false);
    }, () => (sorry = 'The Witchery books could not load. Try its tab again in a moment.')),
    binnie: async (args) => shownBooks().includes('binnie') && withReader(binnieReader, ({ binnieAt }) => {
      if (!host.screen || normRoute(host.screen.route()) !== currentRoute()) host.show(binnieAt(host.screen, map, args), false);
    }, () => (sorry = 'The databases could not load. Try its tab again in a moment.')),
    draconic: async (args) => shownBooks().includes('draconic') && withReader(draconicReader, ({ draconicAt }) => {
      if (!host.screen || normRoute(host.screen.route()) !== currentRoute()) host.show(draconicAt(host.screen, map, args), false);
    }, () => (sorry = 'The Draconic Evolution tablet could not load. Try its tab again in a moment.')),
    compare: ([arg]) => {
      if (host.screen instanceof CompareScreen) return true;
      if (arg === 'recipes' || arg === 'changelog') compareUi.tab = arg;
      host.show(new CompareScreen(map()), false);
      return true;
    },
    structure: async ([id, shape]) => __DEV_PAGES__ && withReader(() => import('./view3d/devScreen.ts'), ({ StructureScreen }) => {
      if (!host.screen || normRoute(host.screen.route()) !== currentRoute()) host.show(new StructureScreen(map(), id ?? '', Number(shape) || 0), false);
    }, () => (sorry = 'The 3D view could not load.')),
    settings: async ([arg]) => {
      const under = arg === 'nei' ? neiPageUnder(history.state) : null;
      if (under) {
        const { page, args } = routeParts(under);
        if ((await pages[page as Page](args)) && host.screen) {
          host.show(new SettingsScreen(host.screen), false);
          return true;
        }
      }
      host.show(new SettingsScreen(arg === 'nei' ? inventory() : map()), false);
      return true;
    },
  };
  const openRoute = async () => {
    const { page, args } = routeParts(currentRoute());
    if (Object.hasOwn(pages, page) && (await pages[page as Page](args))) return;
    const lines = map();
    host.show(lines, false);
    if (sorry) lines.openPopup(new PopMessage(sorry, () => lines.closePopup()));
    sorry = '';
  };
  window.addEventListener('popstate', () => {
    if (ownBack) {
      // Our own step back: the screen is shown already; the entry may name it differently.
      ownBack = false;
      const hash = host.screen?.route();
      if (hash && !showsRoute(hash)) history.replaceState(entry(host.screen, depth()), '', addressFor(hash));
      return;
    }
    // The browser's back button: when the entry is a screen we came from, close back to it so it
    // is as it was left (map position, scroll, tray); anything else is opened from its address.
    let n = 0;
    for (let s = host.screen?.parent ?? null; s; s = s.parent) {
      n++;
      if (normRoute(s.route()) === currentRoute()) {
        followingHistory = true;
        try {
          for (let i = 0; i < n; i++) host.back();
        } finally {
          followingHistory = false;
        }
        return;
      }
    }
    void openRoute();
  });
  // A phone opens the site where it was left: its front page gives way to the page last open.
  const place = isPhone() && !previewMode ? loadPlace() : null;
  if (place && currentRoute() === '#/' && !location.search && !history.state) {
    history.replaceState(null, '', addressFor(place.route));
  }
  if (place && normRoute(place.route) === currentRoute()) {
    if (place.spots.nei) toNeiSpot(place.spots.nei);
    await openRoute();
    for (let s: Screen | null = host.screen; s; s = s.parent) (s as Spotted).toSpot?.(place.spots);
  } else await openRoute();
  const keepPlace = () => {
    if (!isPhone() || previewMode) return;
    const now = placeOf(host.screen, neiSpot());
    // From another tab, the map's spot is still the last one.
    if (now) savePlace({ ...now, spots: { ...loadPlace()?.spots, ...now.spots } });
  };
  document.addEventListener('visibilitychange', () => document.hidden && keepPlace());
  window.addEventListener('pagehide', keepPlace);
  if (previewMode) installPreview(host);
  status.remove();
}

start().catch((e) => {
  console.error(e);
  status.textContent = `Failed to load the questbook: ${(e as Error).message}`;
});
