// Site settings: version, compare and GUI scale on every tab, and on the questbook its theme and how
// quests are drawn. Not part of BetterQuesting; styled like its option screens.

import { Screen } from '../gui/screen.ts';
import { CanvasEmpty, Transform, Align, Rect } from '../gui/core.ts';
import { tex, col, themeList, currentTheme, setTheme } from '../gui/theme.ts';
import { PanelButton, PanelTextBox, CanvasTextured } from '../gui/widgets.ts';
import { tr } from '../gui/lang.ts';
import { itemIndexSource, hasItemIndex } from '../gui/items.ts';
import { book, view, type QuestState } from '../store.ts';
import { mapSettings } from './questCanvas.ts';
import { loadPrefs, savePrefs } from '../prefs.ts';
import { editing, startEditing, stopEditing } from '../edit/session.ts';
import { editMode, isEditBook, setEditMode } from '../edit/mode.ts';
import { EditsScreen } from './edits.ts';
import { CompareScreen, compareUi } from './compare.ts';
import { reviewHooks } from '../review/hooks.ts';
import { PopContextMenu } from '../gui/popup.ts';
import { bookOf } from '../books.ts';
import { compareStart } from '../tabs.ts';
import { version, isSnapshot, isDevSite, canChange, versionLabel, switchVersion } from '../version.ts';

const STATES: [QuestState, string][] = [
  ['UNLOCKED', 'Unlocked'],
  ['LOCKED', 'Locked'],
  ['UNCLAIMED', 'Rewards pending'],
  ['COMPLETED', 'Completed'],
  ['REPEATABLE', 'Repeatable'],
];

export class SettingsScreen extends Screen {
  title() {
    return 'Settings';
  }
  route() {
    const book = bookOf(this.parent);
    return book === 'questbook' ? '#/settings' : `#/settings/${book}`;
  }

  build() {
    const questbook = bookOf(this.parent) === 'questbook';
    const prefs = loadPrefs();
    const save = () => savePrefs(prefs);
    const bg = this.root.add(new CanvasTextured(new Transform(Align.FULL_BOX, [0, 0, 0, 0]), tex('panel_main')));
    const inner = bg.add(new CanvasEmpty(new Transform(Align.FULL_BOX, [16, 16, 16, 16])));
    inner.add(new PanelTextBox(new Transform(Align.TOP_EDGE, [0, 0, 0, -16]), '§lSite settings').setAlignment(1).setColor(col('text_header')));

    let y = 24;
    const row = (label: () => string, onClick: (b: PanelButton) => void) => {
      const b = inner.add(new PanelButton(Transform.at(Align.TOP_CENTER, -100, y, 200, 20), { text: label() }));
      b.onClick = () => {
        onClick(b);
        b.text = label();
        save();
      };
      y += 24;
      return b;
    };

    if (version.list.length > 1) {
      row(
        () => `Version: ${versionLabel()}`,
        (b) => {
          const t = b.transform;
          const menu = new PopContextMenu(new Rect(t.x(), t.y() + t.h(), t.w(), version.list.length * 16), true, () => this.closePopup());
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
    row(
      () => `GUI scale: ${this.host.scaleSetting === 0 ? `Auto (${this.host.scale})` : this.host.scaleSetting}`,
      () => {
        const max = this.host.maxScale();
        const next = this.host.scaleSetting >= max ? 0 : this.host.scaleSetting + 1;
        this.host.setScale(next);
        prefs.scale = next;
      },
    );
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
        if (editing.on) stopEditing();
        else void startEditing().then(() => this.host.refresh());
      },
    ).tooltipLines = ['Change the questbook here and download the changes', 'for a pull request. Edits are saved in this browser.'];
    const shown = bookOf(this.parent);
    if (isEditBook(shown) && canChange()) row(
      () => `Edit mode: ${editMode.on ? tr('gui.yes') : tr('gui.no')}`,
      () => {
        prefs.editMode = !editMode.on;
        void setEditMode(prefs.editMode).then(() => this.host.refresh());
      },
    );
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
    inner.add(new PanelTextBox(new Transform(Align.FULL_BOX, [0, y + 8, 0, 24]), info).setColor(col('text_main')));

    inner.add(new PanelButton(Transform.at(Align.BOTTOM_CENTER, -100, -16, 200, 16), { text: tr('gui.done'), onClick: () => this.host.back() }));
  }
}
