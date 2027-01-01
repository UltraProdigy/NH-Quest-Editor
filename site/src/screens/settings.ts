// Site settings: version, compare and GUI scale on every tab, and on the questbook its theme and how
// quests are drawn. Not part of BetterQuesting; styled like its option screens.

import { Screen } from '../gui/screen.ts';
import { CanvasEmpty, Transform, Align, Rect } from '../gui/core.ts';
import { tex, col, themeList, currentTheme, setTheme } from '../gui/theme.ts';
import { PanelButton, PanelTextBox, CanvasTextured, CanvasScrolling, PanelVScrollBar } from '../gui/widgets.ts';
import { tr } from '../gui/lang.ts';
import { itemIndexSource, hasItemIndex } from '../gui/items.ts';
import { book, view, type QuestState } from '../store.ts';
import { mapSettings } from './questCanvas.ts';
import { loadPrefs, savePrefs } from '../prefs.ts';
import { editing, startEditing, stopEditing } from '../edit/session.ts';
import { editMode, loadBookKit } from '../edit/mode.ts';
import { EditsScreen } from './edits.ts';
import { CompareScreen, compareUi } from './compare.ts';
import { reviewHooks } from '../review/hooks.ts';
import { PopContextMenu } from '../gui/popup.ts';
import { bookOf } from '../books.ts';
import { compareStart } from '../tabs.ts';
import { version, isSnapshot, isDevSite, canChange, versionLabel, switchVersion } from '../version.ts';
import { dataUrl, fetchJson } from '../gui/assets.ts';
import { language } from '../language.ts';
import { isPhone, phoneGui } from '../phoneMenu.ts';

const STATES: [QuestState, string][] = [
  ['UNLOCKED', 'Unlocked'],
  ['LOCKED', 'Locked'],
  ['UNCLAIMED', 'Rewards pending'],
  ['COMPLETED', 'Completed'],
  ['REPEATABLE', 'Repeatable'],
];

/** The translations' own names, by code, once asked for. */
let natives: Record<string, string> | null = null;
let askedNatives = false;
const languageName = (code: string | null) => (code ? (natives?.[code] ?? code) : 'English');

/** Opens the page again in the language now picked (a `?lang=` of the address no longer counts). */
function reopen() {
  const url = new URL(location.href);
  url.searchParams.delete('lang');
  history.replaceState(history.state, '', url.href);
  location.reload();
}

export class SettingsScreen extends Screen {
  title() {
    return 'Settings';
  }
  route() {
    const book = bookOf(this.parent);
    return book === 'questbook' ? '#/settings' : `#/settings/${book}`;
  }

  ownScale(W: number, H: number, dpr: number) {
    return W < H ? phoneGui(dpr) : null;
  }

  build() {
    const phone = isPhone();
    const questbook = bookOf(this.parent) === 'questbook';
    const prefs = loadPrefs();
    const save = () => savePrefs(prefs);
    const bg = this.root.add(new CanvasTextured(new Transform(Align.FULL_BOX, [0, 0, 0, 0]), tex('panel_main')));
    const inner = bg.add(new CanvasEmpty(new Transform(Align.FULL_BOX, [16, 16, 16, 16])));
    inner.add(new PanelTextBox(new Transform(Align.TOP_EDGE, [0, 0, 0, -16]), '§lSite settings').setAlignment(1).setColor(col('text_header')));

    // On phones the buttons are taller, and scroll.
    let y = phone ? 0 : 24;
    const list = phone ? inner.add(new CanvasScrolling(new Transform(Align.FULL_BOX, [0, 20, 0, 30]))) : null;
    const below = (b: PanelButton): [number, number] => {
      const t = b.transform;
      return list ? [list.transform.x() + t.x(), list.transform.y() + t.y() + t.h() - list.getScrollY()] : [t.x(), t.y() + t.h()];
    };
    const row = (label: () => string, onClick: (b: PanelButton) => void) => {
      const b = list
        ? list.add(new PanelButton(new Rect(0, y, list.transform.w() - 10, 26), { text: label() }))
        : inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, -100, y, 200, 20), { text: label() }));
      b.onClick = () => {
        onClick(b);
        b.text = label();
        save();
      };
      y += phone ? 30 : 24;
      return b;
    };

    if (version.list.length > 1) {
      row(
        () => `Version: ${versionLabel()}`,
        (b) => {
          const t = b.transform;
          const menu = new PopContextMenu(new Rect(...below(b), t.w(), version.list.length * 16), true, () => this.closePopup());
          for (const v of version.list) menu.addButton(v.id === version.id ? `§l${v.label}` : v.label, null, v.id === version.id ? null : () => switchVersion(v.id, questbook ? undefined : this.parent?.route()));
          this.openPopup(menu);
        },
      ).tooltipLines = ['The latest daily build, or a saved stable', 'version (view only).'];
      row(() => (version.vs && reviewHooks.active() ? `Comparing: ${reviewHooks.label()}...` : 'Compare versions...'), () => {
        compareStart(compareUi, bookOf(this.parent));
        this.host.show(new CompareScreen(this));
      }).tooltipLines = [
        'What changed in the quests and NEI recipes',
        'between two versions, and a changelog.',
      ];
    }

    const languages = version.list.find((v) => v.id === version.id)?.lang ?? [];
    if (languages.length) {
      if (!askedNatives) {
        askedNatives = true;
        void fetchJson<{ languages: { code: string; native: string }[] }>(dataUrl('lang/index.json'))
          .then((i) => {
            natives = Object.fromEntries(i.languages.map((l) => [l.code, l.native]));
            this.host.refresh();
          })
          .catch(() => (askedNatives = false));
      }
      const asked = new URLSearchParams(location.search).has('lang');
      row(
        () => `Language: ${languageName(language.wanted)}`,
        (b) => {
          const t = b.transform;
          const codes = [null, ...languages];
          const menu = new PopContextMenu(new Rect(...below(b), t.w(), codes.length * 16), true, () => this.closePopup());
          for (const c of codes) {
            const here = c === language.wanted;
            menu.addButton(here ? `§l${languageName(c)}` : languageName(c), null, here && !asked ? null : () => {
              prefs.lang = c ?? 'en';
              save();
              reopen();
            });
          }
          this.openPopup(menu);
        },
      ).tooltipLines = editing.on && language.wanted ? ['Edit mode shows English.'] : ['The game\'s text: items, quests and books.'];
    }

    const themes = themeList();
    if (questbook) row(
      () => `Theme: ${themes.find((t) => t.id === currentTheme())?.name ?? currentTheme()}`,
      () => {
        const i = themes.findIndex((t) => t.id === currentTheme());
        const next = themes[(i + 1) % themes.length];
        setTheme(next.id);
        prefs.theme = next.id;
      },
    );
    // A phone's screens choose their own.
    const scales = phone ? null : row(
      () => `GUI scale: ${this.host.scaleSetting === 0 ? `Auto (${this.host.scale})` : this.host.scale}`,
      () => {
        const min = this.host.minScale(), max = this.host.maxScale();
        const at = this.host.scaleSetting === 0 ? 0 : this.host.scale;
        const next = at === 0 ? min : at >= max ? 0 : at + 1;
        this.host.setScale(next);
        prefs.scale = next;
      },
    );
    if (scales) scales.active = this.host.scaleSetting !== 0 || this.host.minScale() < this.host.maxScale();
    if (questbook) row(
      () => `Show quests as: ${STATES.find((s) => s[0] === view.state)?.[1]}`,
      () => {
        const i = STATES.findIndex((s) => s[0] === view.state);
        view.state = STATES[(i + 1) % STATES.length][0];
        prefs.state = view.state;
      },
    );
    if (questbook) row(
      () => `Mark hidden quests: ${mapSettings.markHidden ? tr('gui.yes') : tr('gui.no')}`,
      () => {
        mapSettings.markHidden = !mapSettings.markHidden;
        prefs.markHidden = mapSettings.markHidden;
      },
    );
    if (questbook && canChange()) row(
      () => `Edit mode: ${editing.loading ? 'loading...' : editing.on ? tr('gui.yes') : tr('gui.no')}`,
      () => {
        prefs.editMode = !editing.on;
        editMode.on = prefs.editMode;
        // Edit mode works on the English texts.
        if (language.wanted) {
          save();
          return reopen();
        }
        if (editing.on) stopEditing();
        else void Promise.all([startEditing(), loadBookKit().catch(() => null)]).then(() => this.host.refresh());
      },
    ).tooltipLines = ['Change the questbook here and download the changes', 'for a pull request. Edits are saved in this browser.'];
    if (questbook && editing.on) row(() => 'Edits...', () => this.host.show(new EditsScreen(this)));
    if (questbook && canChange()) row(() => (reviewHooks.active() ? `Reviewing: ${reviewHooks.label()}...` : 'Review a pull request...'), () => reviewHooks.open(this)).tooltipLines = [
      'See what a modpack pull request changes in the',
      'questbook, with a checkbox for every change.',
    ];

    const src = book.source;
    const game = itemIndexSource();
    const info = [
      ...(isSnapshot() && isDevSite ? [`Saved version ${versionLabel()}: view only. Editing and review use the latest.`, ''] : []),
      `Quests: ${src.repo}${src.commit ? ` @ ${src.commit.slice(0, 7)}` : ''}${src.date ? ` (${src.date.slice(0, 10)})` : ''}`,
      hasItemIndex() ? `Items and icons: ${game?.dailyTag ?? 'unknown build'}` : 'Items and icons: not available yet',
      '',
      ...(questbook ? ['§7Hidden and secret quests are shown to everyone here, marked with an eye.'] : []),
      '§7Questbook textures from BetterQuesting (MIT). Minecraft assets belong to Mojang.',
    ].join('\n');
    if (list) {
      list.add(new PanelTextBox(new Rect(0, y + 4, list.transform.w() - 10, 0), info, true).setColor(col('text_main')));
      const bar = inner.add(new PanelVScrollBar(new Transform(Align.RIGHT_EDGE, [-8, 20, 0, 30])));
      list.scrollY = bar;
      bar.enabled = list.scrollBounds.rh > 0;
    } else inner.add(new PanelTextBox(new Transform(Align.FULL_BOX, [0, y + 8, 0, 24]), info).setColor(col('text_main')));

    inner.add(new PanelButton(Transform.at(Align.BOTTOM_CENTER, phone ? -80 : -100, phone ? -24 : -16, phone ? 160 : 200, phone ? 24 : 16), { text: tr('gui.done'), onClick: () => this.host.back() }));
  }
}
