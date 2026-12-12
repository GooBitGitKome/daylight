import { isRecord, valueText } from './value';
import { DEFAULT_LANGUAGE, LANGUAGE_INFO, LANGUAGES, Language, locale, parseLanguage, setLanguage, subscribeLanguage, t, translate } from './i18n';
import React from 'preact/compat';
import { createRoot } from 'preact/compat/client';
type Root = ReturnType<typeof createRoot>;
import { ItemView, MarkdownRenderChild, Notice, Platform, Plugin, PluginSettingTab, Setting, WorkspaceLeaf, addIcon, parseYaml, requestUrl, requireApiVersion } from 'obsidian';
import { Daylight } from './Daylight';
import { DaylightStore } from './store';
import { dayKey, moveDay, validDay } from './model';
import { DAYLIGHT_ICON, DAYLIGHT_ICON_SVG } from './icon';
import { DEFAULT_ROOT, storageRoot } from './storage';
import { DEFAULT_REMINDER_MINUTES, isReminderMinute, parseReminderMinute } from './event';
import { startEventReminders } from './reminders';
import { isReminderTone, REMINDER_TONES, ReminderSound, type ReminderTone } from './reminder-sound';
import { CalendarFeed, CalendarSource, calendarUrl, DEFAULT_CALENDAR_COLOR, isGoogleWebLink } from './calendar';

const timerHost = window;

const VIEW_TYPE = 'daylight';
interface DaylightSettings {
  openOnStartup: boolean; rootFolder: string; sortOrderGap: number; language: Language;
  defaultReminderMinutes: number; reminderSound: boolean;
  reminderTone: ReminderTone; reminderVolume: number;
  calendars: CalendarSource[];
}
const DEFAULT_SETTINGS: DaylightSettings = {
  openOnStartup: false, rootFolder: DEFAULT_ROOT, sortOrderGap: 10000, language: DEFAULT_LANGUAGE,
  defaultReminderMinutes: DEFAULT_REMINDER_MINUTES, reminderSound: true,
  reminderTone: 'original', reminderVolume: 100,
  calendars: [],
};

function parseCalendars(value: unknown): CalendarSource[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).filter(row => typeof row.url === 'string').map(row => ({
    name: typeof row.name === 'string' ? row.name : '', url: String(row.url),
    color: typeof row.color === 'string' && /^#[0-9a-f]{6}$/i.test(row.color) ? row.color : DEFAULT_CALENDAR_COLOR,
  }));
}

class DaylightSettingTab extends PluginSettingTab {
  constructor(private dashboard: DaylightPlugin) { super(dashboard.app, dashboard); }
  private soundPreferenceSave = Promise.resolve();
  getSettingDefinitions() {
    return [
      { name: translate(this.dashboard.settings.language, 'language'), desc: '', render: (setting: Setting) => this.renderLanguage(setting) },
      { name: t("Daylightフォルダの配置場所"), desc: t("Vault内の配置場所です。保存するとタスク・予定・プロジェクト・テンプレートをまとめて移動します。例: Daylight / etc/Daylight"), render: (setting: Setting) => this.renderRoot(setting) },
      { name: t("ソートオーダーの間隔"), desc: t("新規タスクや状態を変更したタスクを末尾に追加するときの間隔です。1以上の整数を指定してください。既存の順序は変更しません。"), render: (setting: Setting) => this.renderGap(setting) },
      { name: t("起動時にDaylightを開く"), desc: t("Obsidianの起動後、専用タブをホーム画面として表示します。開いているノートは保持します。HearthやHomepageの起動時表示はオフにしてください。"), render: (setting: Setting) => this.renderStartup(setting) },
      { name: t("既定のリマインダー"), desc: t("予定の開始何分前に通知するかを設定します。0は開始時刻です。"), render: (setting: Setting) => this.renderReminderMinutes(setting) },
      { name: t("リマインダーの通知"), desc: '', render: (setting: Setting) => this.renderReminderNotification(setting) },
      { name: t("通知音の種類"), desc: '', render: (setting: Setting) => this.renderReminderTone(setting) },
      { name: t("通知音の音量"), desc: '', render: (setting: Setting) => this.renderReminderVolume(setting) },
      ...this.dashboard.settings.calendars.map((calendar, index) => ({ name: calendar.name || t("カレンダー {0}", index + 1), desc: t("Googleカレンダーの「iCal形式の非公開URL」を入力します。予定をタイムラインに表示し、今日の予定を通知の対象にします。"), render: (setting: Setting) => this.renderCalendar(setting, index) })),
      { name: t("カレンダーを追加"), desc: t("登録したURLにだけ接続し、15分ごとと画面に戻ったときに予定を取得します。URLを登録しない限り外部とは通信しません。"), render: (setting: Setting) => this.renderAddCalendar(setting) },
    ];
  }
  // Obsidian versions before 1.13 still need the imperative renderer.
  display() {
    this.containerEl.empty();
    for (const definition of this.getSettingDefinitions()) {
      definition.render(new Setting(this.containerEl).setName(definition.name).setDesc(definition.desc));
    }
  }
  private refresh() {
    if (requireApiVersion('1.13.0')) this.update();
    else this.display();
  }
  private renderLanguage(setting: Setting) {
    const language = this.dashboard.settings.language;
    setting
      .addDropdown(dropdown => {
        // Build this plugin's list explicitly, even if the host supplied options.
        dropdown.selectEl.replaceChildren();
        dropdown.selectEl.setAttribute('data-daylight-setting', 'language');
        dropdown.selectEl.setAttribute('aria-label', `Daylight · ${translate(language, 'language')}`);
        for (const id of LANGUAGES) dropdown.addOption(id, LANGUAGE_INFO[id].name);
        dropdown.setValue(language).onChange(async value => {
          if (!LANGUAGES.includes(value as Language)) return;
          const previous = this.dashboard.settings.language;
          this.dashboard.settings.language = parseLanguage(value);
          try { await this.dashboard.saveSettings(); this.refresh(); }
          catch { this.dashboard.settings.language = previous; dropdown.setValue(previous); new Notice(t("設定を保存できませんでした。")); }
        });
      });
  }
  private renderRoot(setting: Setting) {
    let root = this.dashboard.settings.rootFolder;
    setting
      .addText(text => text.setPlaceholder('Daylight').setValue(root).onChange(value => {root=value;}))
      .addButton(button => button.setButtonText(t("保存して移動")).onClick(async () => {
        button.setDisabled(true);
        try {await this.dashboard.changeRootFolder(root);new Notice(t("Daylightフォルダの配置場所を保存しました。"));this.refresh();}
        catch(error) {new Notice((error as Error).message);}
        finally {button.setDisabled(false);}
      }));
  }
  private renderGap(setting: Setting) {
    let gap = String(this.dashboard.settings.sortOrderGap);
    setting
      .addText(text => text.setValue(gap).onChange(value => { gap = value; }))
      .addButton(button => button.setButtonText(t("保存")).onClick(async () => {
        const value = Number(gap);
        if (!/^\d+$/.test(gap.trim()) || !Number.isSafeInteger(value) || value < 1) { new Notice(t("間隔には1以上の整数を入力してください。")); return; }
        const previous = this.dashboard.settings.sortOrderGap;
        this.dashboard.settings.sortOrderGap = value;
        try { await this.dashboard.saveSettings(); new Notice(t("ソートオーダーの間隔を保存しました。")); }
        catch { this.dashboard.settings.sortOrderGap = previous; new Notice(t("設定を保存できませんでした。")); }
      }));
  }
  private renderStartup(setting: Setting) {
    setting
        .addToggle(toggle => toggle.setValue(this.dashboard.settings.openOnStartup).onChange(async value => {
          const previous = this.dashboard.settings.openOnStartup;
          this.dashboard.settings.openOnStartup = value;
          try { await this.dashboard.saveSettings(); }
          catch (error) {
            this.dashboard.settings.openOnStartup = previous; toggle.setValue(previous);
            console.error(t("Daylight: 設定の保存に失敗しました。"), error);
            new Notice(t("設定を保存できませんでした。もう一度お試しください。"));
          }
        }));
  }
  private renderReminderMinutes(setting: Setting) {
    let minutes = String(this.dashboard.settings.defaultReminderMinutes);
    setting
      .addText(text => text.setValue(minutes).onChange(value => { minutes = value; }))
      .addButton(button => button.setButtonText(t("保存")).onClick(async () => {
        const value = parseReminderMinute(minutes);
        if (!isReminderMinute(value)) {
          new Notice(t("リマインダーは0分以上の整数で入力してください。"));
          return;
        }
        const previous = this.dashboard.settings.defaultReminderMinutes;
        button.setDisabled(true);
        this.dashboard.settings.defaultReminderMinutes = value;
        try {
          await this.dashboard.saveSettings();
          new Notice(t("既定のリマインダーを保存しました。"));
        } catch {
          this.dashboard.settings.defaultReminderMinutes = previous;
          new Notice(t("設定を保存できませんでした。"));
        } finally {
          button.setDisabled(false);
        }
      }));
  }
  private renderReminderNotification(setting: Setting) {
    const label = t("通知音");
    setting.setDesc(label).addToggle(toggle => {
      toggle.toggleEl.setAttribute('aria-label', label);
      toggle.setValue(this.dashboard.settings.reminderSound).onChange(async value => {
        const previous = this.dashboard.settings.reminderSound;
        toggle.setDisabled(true);
        this.dashboard.settings.reminderSound = value;
        try { await this.dashboard.saveSettings(); }
        catch {
          this.dashboard.settings.reminderSound = previous;
          toggle.setValue(previous);
          new Notice(t("設定を保存できませんでした。"));
        } finally { toggle.setDisabled(false); }
      });
    });
    setting.addButton(button => button.setButtonText(t("通知を試す")).onClick(() => {
      void this.dashboard.showEventReminder(t("リマインダーのテスト"), Date.now(), true);
    }));
  }
  private renderReminderTone(setting: Setting) {
    setting.addDropdown(dropdown => {
      dropdown.selectEl.setAttribute('aria-label', t("通知音の種類"));
      for (const [tone, preset] of Object.entries(REMINDER_TONES)) dropdown.addOption(tone, t(preset.label));
      dropdown.setValue(this.dashboard.settings.reminderTone).onChange(value => {
        if (isReminderTone(value)) this.saveSoundPreference('reminderTone', value, previous => dropdown.setValue(previous));
      });
    });
  }
  private renderReminderVolume(setting: Setting) {
    setting.addSlider(slider => {
      slider.sliderEl.setAttribute('aria-label', t("通知音の音量"));
      slider.setLimits(0, 100, 1).setValue(this.dashboard.settings.reminderVolume);
      slider.sliderEl.addEventListener('change', () => {
        this.saveSoundPreference('reminderVolume', slider.getValue(), previous => slider.setValue(previous));
      });
    });
  }
  private saveSoundPreference<K extends 'reminderTone' | 'reminderVolume'>(
    key: K, value: DaylightSettings[K], restore: (previous: DaylightSettings[K]) => void,
  ) {
    this.soundPreferenceSave = this.soundPreferenceSave.then(async () => {
      const previous = this.dashboard.settings[key];
      this.dashboard.settings[key] = value;
      try { await this.dashboard.saveSettings(); }
      catch {
        this.dashboard.settings[key] = previous;
        restore(previous);
        new Notice(t("設定を保存できませんでした。"));
      }
    });
  }
  private renderCalendar(setting: Setting, index: number) {
    const draft = { ...this.dashboard.settings.calendars[index] };
    setting
      .addText(text => text.setPlaceholder(t("カレンダー名")).setValue(draft.name).onChange(value => { draft.name = value; }))
      .addText(text => { text.inputEl.type = 'password'; text.setPlaceholder('https://calendar.google.com/calendar/ical/…/basic.ics').setValue(draft.url).onChange(value => { draft.url = value; }); })
      .addColorPicker(picker => picker.setValue(draft.color).onChange(value => { draft.color = value; }))
      .addButton(button => button.setButtonText(t("保存")).onClick(async () => {
        if (!/^(https?|webcal):\/\/\S+$/i.test(draft.url.trim())) { new Notice(t("https:// で始まるiCalのURLを入力してください。")); return; }
        if (isGoogleWebLink(draft.url)) { new Notice(t("Googleカレンダーの「iCal形式の非公開URL」を指定してください（…/calendar/ical/…/basic.ics）。")); return; }
        await this.saveCalendars(this.dashboard.settings.calendars.map((row, i) => i === index ? { ...draft, url: draft.url.trim() } : row), t("カレンダーを保存しました。"));
      }))
      .addExtraButton(button => button.setIcon('trash-2').setTooltip(t("削除")).onClick(() => void this.saveCalendars(this.dashboard.settings.calendars.filter((_, i) => i !== index))));
  }
  private renderAddCalendar(setting: Setting) {
    setting.addButton(button => button.setButtonText(t("カレンダーを追加")).onClick(() => {
      this.dashboard.settings.calendars = [...this.dashboard.settings.calendars, { name: '', url: '', color: DEFAULT_CALENDAR_COLOR }];
      this.refresh();
    }));
  }
  private async saveCalendars(next: CalendarSource[], message?: string) {
    const previous = this.dashboard.settings.calendars;
    this.dashboard.settings.calendars = next;
    try { await this.dashboard.saveSettings(); if (message) new Notice(message); this.refresh(); }
    catch { this.dashboard.settings.calendars = previous; new Notice(t("設定を保存できませんでした。")); }
  }
}
class Boundary extends React.Component<{ children: React.ReactNode }, { error: boolean }> {
  state = { error: false };
  private stopLanguage: (() => void) | null = null;
  componentDidMount() { this.stopLanguage = subscribeLanguage(() => this.forceUpdate()); }
  componentWillUnmount() { this.stopLanguage?.(); }
  static getDerivedStateFromError() { return { error: true }; }
  componentDidCatch(error: Error) { console.error('Daylight:', error); }
  render() { return this.state.error ? <p className="daylight-error" role="alert">{t("表示できませんでした。ビューを開き直してください。")}</p> : this.props.children; }
}
function render(root: Root, store: DaylightStore, calendar: CalendarFeed, date: string | null = null) {
  root.render(<Boundary><Daylight store={store} initialDate={date} calendar={calendar} /></Boundary>);
}
class DaylightView extends ItemView {
  private root: Root | null = null;
  constructor(leaf: WorkspaceLeaf, private store: DaylightStore, private calendar: CalendarFeed) { super(leaf); }
  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return 'Daylight'; }
  getIcon() { return DAYLIGHT_ICON; }
  async onOpen() {
    this.contentEl.empty(); this.contentEl.addClass('daylight-host');
    this.root = createRoot(this.contentEl); render(this.root, this.store, this.calendar);
  }
  async onClose() { this.root?.unmount(); this.root = null; }
}
class DaylightEmbed extends MarkdownRenderChild {
  private root: Root | null = null;
  constructor(el: HTMLElement, private store: DaylightStore, private calendar: CalendarFeed, private date: string | null) { super(el); }
  onload() { this.containerEl.addClass('daylight-host', 'daylight-embed'); this.root = createRoot(this.containerEl); render(this.root, this.store, this.calendar, this.date); }
  onunload() { this.root?.unmount(); this.root = null; }
}
export default class DaylightPlugin extends Plugin {
  store!: DaylightStore;
  private readonly reminderAudio = new ReminderSound();
  private readonly calendar = new CalendarFeed(async url => (await requestUrl({ url })).text, timerHost);
  private calendarKey = '';
  private openCommand: import('obsidian').Command | null = null;
  settings: DaylightSettings = { ...DEFAULT_SETTINGS };
  async onload() {
    addIcon(DAYLIGHT_ICON, DAYLIGHT_ICON_SVG);
    const rawSaved: unknown = await this.loadData();
    const saved = isRecord(rawSaved) ? rawSaved : {};
    this.settings = {
      openOnStartup: typeof saved.openOnStartup === 'boolean' ? saved.openOnStartup : DEFAULT_SETTINGS.openOnStartup,
      rootFolder: typeof saved.rootFolder === 'string' ? storageRoot(saved.rootFolder) : DEFAULT_SETTINGS.rootFolder,
      sortOrderGap: typeof saved.sortOrderGap === 'number' && Number.isSafeInteger(saved.sortOrderGap) && saved.sortOrderGap > 0 ? saved.sortOrderGap : DEFAULT_SETTINGS.sortOrderGap,
      language: parseLanguage(saved.language),
      defaultReminderMinutes: isReminderMinute(saved.defaultReminderMinutes) ? saved.defaultReminderMinutes : DEFAULT_SETTINGS.defaultReminderMinutes,
      reminderSound: typeof saved.reminderSound === 'boolean' ? saved.reminderSound : DEFAULT_SETTINGS.reminderSound,
      reminderTone: isReminderTone(saved.reminderTone) ? saved.reminderTone : DEFAULT_SETTINGS.reminderTone,
      reminderVolume: typeof saved.reminderVolume === 'number' && Number.isInteger(saved.reminderVolume) && saved.reminderVolume >= 0 && saved.reminderVolume <= 100
        ? saved.reminderVolume : DEFAULT_SETTINGS.reminderVolume,
      calendars: parseCalendars(saved.calendars),
    };
    if (saved && Object.hasOwn(saved,'enableKanban')) await this.saveData(this.settings);
    setLanguage(this.settings.language);
    this.addSettingTab(new DaylightSettingTab(this));
    this.store = new DaylightStore(this.app, this, this.settings.rootFolder);
    this.store.sortOrderGap = this.settings.sortOrderGap;
    this.store.language = this.settings.language;
    this.store.defaultReminderMinutes = this.settings.defaultReminderMinutes;
    setLanguage(this.settings.language);
    const audioWindows = new WeakSet<Window>();
    const prepareAudioOnInteraction = (win: Window) => {
      if (audioWindows.has(win)) return;
      audioWindows.add(win);
      const prepare = () => { if (this.settings.reminderSound) this.reminderAudio.prepare(win); };
      this.registerDomEvent(win, 'pointerup', prepare, { capture: true });
      this.registerDomEvent(win, 'keydown', prepare, { capture: true });
    };
    prepareAudioOnInteraction(timerHost);
    this.app.workspace.iterateAllLeaves(leaf => prepareAudioOnInteraction(leaf.getContainer().win));
    this.registerEvent(this.app.workspace.on('window-open', (_, win) => prepareAudioOnInteraction(win)));
    this.register(() => this.reminderAudio.close());
    // Calendar events from today and tomorrow can fall within a reminder window; all-day ones are skipped.
    const reminderItems = () => [...this.calendar.itemsFor(dayKey()), ...this.calendar.itemsFor(moveDay(dayKey(), 1))];
    this.register(startEventReminders(timerHost, this.store, (title, start) => { void this.showEventReminder(title, start); }, { items: reminderItems, subscribe: this.calendar.subscribe }));
    this.registerDomEvent(timerHost, 'focus', () => this.calendar.refreshIfStale());
    this.registerView(VIEW_TYPE, leaf => new DaylightView(leaf, this.store, this.calendar));
    const openInNewTab = async () => {
      const leaf = this.app.workspace.getLeaf('tab');
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
      await this.app.workspace.revealLeaf(leaf);
    };
    const openExisting = async (targetWindow?: Window | null) => {
      const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
      const existing = targetWindow
        ? leaves.find(leaf => leaf.getContainer?.().win === targetWindow)
        : leaves[0];
      if (existing) {
        await this.app.workspace.revealLeaf(existing);
        return;
      }
      await openInNewTab();
    };
    this.addRibbonIcon(DAYLIGHT_ICON, 'Daylight', evt => {
      if (evt?.metaKey || evt?.ctrlKey) void openInNewTab();
      else void openExisting(evt?.view ?? timerHost.activeWindow ?? timerHost);
    });
    this.openCommand = { id: 'open-daylight', name: t("ダッシュボードを新しいタブで開く"), callback: () => void openInNewTab() };
    this.addCommand(this.openCommand);
    let active = true;
    let readyFrame = 0;
    this.register(() => {
      active = false;
      if (readyFrame && typeof cancelAnimationFrame === 'function') timerHost.cancelAnimationFrame(readyFrame);
      this.calendar.stop();
    });
    const markReady = () => { this.store.markReady(); this.applyCalendars(); };
    const finishStartup = () => {
      if (!active) return;
      if (typeof requestAnimationFrame !== 'function') { markReady(); return; }
      readyFrame = timerHost.requestAnimationFrame(() => {
        if (!active) return;
        readyFrame = timerHost.requestAnimationFrame(() => {
          readyFrame = 0;
          if (active) markReady();
        });
      });
    };
    this.app.workspace.onLayoutReady(async () => {
      if (!active) return;
      // Vault files may not be available during onload. Register the view first
      // so Obsidian can restore it, then install folders once layout is ready.
      try {
        await this.store.storage.ensure();
      } catch (error) {
        console.error(t("Daylight: フォルダの初期化に失敗しました。"), error);
        if (active) new Notice(t("Daylightフォルダを準備できませんでした。設定の配置場所と書き込み権限を確認してください。"));
      }
      if (active) await this.store.prepareStartup();
      if (active && this.settings.openOnStartup) {
        await openExisting().catch(error => {
          console.error(t("Daylight: 起動時の表示に失敗しました。"), error);
          new Notice(t("Daylightを開けませんでした。コマンドから開き直してください。"));
        });
      }
      finishStartup();
    });
    for (const language of ['vault-dashboard', 'daylight']) this.registerMarkdownCodeBlockProcessor(language, (source, el, ctx) => {
      try {
        const parsed: unknown = source.trim() ? parseYaml(source) : {};
        const config = isRecord(parsed) ? parsed : {};
        const requested = config?.date;
        let date: string | null = null;
        if (requested === 'today') date = null;
        else if (requested !== undefined) {
          // The parser may return a Date for unquoted YAML dates.
          const raw = requested instanceof Date ? requested.toISOString().slice(0, 10) : valueText(requested);
          if (!validDay(raw)) throw new Error(t("日付は YYYY-MM-DD で指定してください。"));
          date = raw;
        } else {
          const daily = ctx.sourcePath.match(/^daily_notes\/01_daily\/(\d{4}-\d{2}-\d{2})\.md$/)?.[1];
          date = daily && validDay(daily) ? daily : null;
        }
        ctx.addChild(new DaylightEmbed(el, this.store, this.calendar, date));
      } catch (e) { el.createEl('p', { cls: 'daylight-error', text: (e as Error).message }); }
    });
  }
  async saveSettings() {
    await this.saveData(this.settings);
    this.store.sortOrderGap = this.settings.sortOrderGap;
    this.store.language = this.settings.language;
    this.store.defaultReminderMinutes = this.settings.defaultReminderMinutes;
    setLanguage(this.settings.language);
    if (this.openCommand) this.openCommand.name = t("ダッシュボードを新しいタブで開く");
    this.store.invalidate();
    this.applyCalendars();
  }
  /** Re-fetch only when the subscribed URLs or their display changed, and never before startup. */
  private applyCalendars() {
    if (!this.store.isReady()) return;
    const sources = this.settings.calendars.filter(source => calendarUrl(source.url));
    const key = JSON.stringify(sources);
    if (key === this.calendarKey) return;
    this.calendarKey = key;
    void this.calendar.configure(sources);
  }
  async showEventReminder(title: string, start: number, test = false) {
    const dateAndTime = new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeStyle: 'short' }).format(start);
    const body = t("開始日時 {0}", dateAndTime);
    const documents = new Set([timerHost.document]);
    this.app.workspace.iterateAllLeaves(leaf => {
      const { doc, win } = leaf.getContainer();
      if (!win.closed) documents.add(doc);
    });
    for (const target of documents) {
      const message = createFragment(fragment => {
        fragment.createEl('strong', { text: title });
        fragment.createEl('br');
        fragment.appendText(body);
      });
      const { containerEl } = new Notice(message, 10000);
      // Notice starts in the focused window. Moving its element preserves its
      // own dismissal and timeout while displaying it in the intended window.
      if (containerEl.ownerDocument === target) continue;
      let host = target.body.querySelector(':scope > .notice-container');
      if (!host) {
        const createdHost = target.body.createDiv('notice-container');
        const cleanup = new MutationObserver(() => {
          if (createdHost.childElementCount) return;
          cleanup.disconnect();
          createdHost.remove();
        });
        cleanup.observe(createdHost, { childList: true });
        host = createdHost;
      }
      host.appendChild(containerEl);
    }

    if (this.settings.reminderSound) {
      this.reminderAudio.play(timerHost.activeWindow ?? timerHost, this.settings.reminderTone, this.settings.reminderVolume);
    }
    if (!Platform.isMacOS) return;
    const SystemNotification = timerHost.Notification;
    try {
      const permission = test && SystemNotification?.permission === 'default'
        ? await SystemNotification.requestPermission()
        : SystemNotification?.permission;
      if (!SystemNotification || permission !== 'granted') {
        if (test) new Notice(t("macOSの通知設定でObsidianの通知を許可してください。"));
        return;
      }
      const notification = new SystemNotification(title, { body, silent: true });
      if (test) notification.addEventListener('error', () => new Notice(t("macOSの通知を表示できませんでした。")));
    } catch {
      if (test) new Notice(t("macOSの通知を表示できませんでした。"));
    }
  }
  async changeRootFolder(value: string) {
    const next=storageRoot(value),previous=this.settings.rootFolder;
    if(next===previous)return;
    await this.store.relocateRoot(next,async()=>{
      this.settings.rootFolder=next;
      try {await this.saveSettings();}
      catch(error) {this.settings.rootFolder=previous;throw error;}
    });
  }
}
