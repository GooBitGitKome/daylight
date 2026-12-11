import { locale, subscribeLanguage, t, useLanguage } from './i18n';
import React, { useLayoutEffect, useRef, useState } from 'preact/compat';
import { createRoot } from 'preact/compat/client';
type Root = ReturnType<typeof createRoot>;
import { Modal, Notice, setIcon } from 'obsidian';
import { DaylightStore } from './store';
import { EventInput, EventSnapshot, KEEP_PROJECT, MINUTE_MS, isReminderMinute, validateEvent } from './event';
import { dateTime, dayKey, isActive, isStatus, STATUS, timeLabel } from './model';
import { submitOnCommandEnter } from './shortcuts';

function trashIcon(element: HTMLSpanElement | null) {
  if (element) setIcon(element, 'trash-2');
}

function plusIcon(element: HTMLSpanElement | null) {
  if (element) setIcon(element, 'plus');
}

function reminderLead(minutes: number): string {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  const remaining = minutes % 60;
  const language = locale();
  const format = (value: number, unit: string, unitDisplay: 'narrow' | 'short' = 'narrow') =>
    new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay }).format(value);
  return t("{0}前", [
    days && format(days, 'day'),
    hours && format(hours, 'hour'),
    (remaining || !minutes) && format(remaining, 'minute', 'short'),
  ].filter(Boolean).join(' '));
}

export function EventForm({ store, seed, close, snapshot }: { store: DaylightStore; seed: EventInput; close: () => void; snapshot?: EventSnapshot }) {
  useLanguage();
  const [input, setInput] = useState(seed), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [remindersEnabled, setRemindersEnabled] = useState(seed.remindersEnabled !== false && seed.reminderMinutes?.length !== 0);
  const [reminders, setReminders] = useState<(number | null)[] | undefined>(seed.reminderMinutes?.length ? seed.reminderMinutes : undefined);
  const reminderRows = reminders ?? [store.defaultReminderMinutes];
  const reminderSection = useRef<HTMLFieldSetElement>(null);
  const pendingReminderFocus = useRef<number | 'switch' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const saving = useRef(false);
  const projects = store.items().filter(i => i.kind === 'project' && ((!i.archived && isActive(i)) || i.path === seed.projectPath));
  const set = (key: Exclude<keyof EventInput, 'reminderMinutes' | 'remindersEnabled'>, value: string) => { setInput(prev => ({ ...prev, [key]: value })); setError(''); };
  const changeReminders = (values: (number | null)[] | undefined) => { setReminders(values); setError(''); };
  useLayoutEffect(() => {
    const target = pendingReminderFocus.current;
    if (target === null) return;
    pendingReminderFocus.current = null;
    if (target === 'switch') reminderSection.current?.querySelector<HTMLInputElement>('[role="switch"]')?.focus();
    else reminderSection.current?.querySelectorAll<HTMLInputElement>('.daylight-reminder-offset')[target]?.focus();
  }, [reminderRows.length, remindersEnabled]);
  const start = dateTime(input.start), end = dateTime(input.end);
  const rangeError = start !== null && end !== null && end <= start ? t("終了日時は開始日時より後にしてください。") : '';
  return <form className="daylight-app daylight-composer" onKeyDownCapture={e=>submitOnCommandEnter(e,saving.current||confirmDelete)} onSubmit={e => { void (async () => {
    e.preventDefault(); if (saving.current||confirmDelete) return;
    const minutes = reminders?.map(value => value ?? NaN);
    const changed = { ...input, remindersEnabled, reminderMinutes: remindersEnabled ? minutes : minutes?.filter(isReminderMinute) };
    try { validateEvent(changed); } catch (e) { setError((e as Error).message); return; }
    saving.current = true; setBusy(true); setError('');
    try {
      if (snapshot) await store.updateEvent(snapshot,changed); else await store.createEvent(changed);
      new Notice(snapshot ? t("予定を更新しました。") : t("予定を追加しました。")); close();
    }
    catch (e) { setError((e as Error).message); saving.current = false; setBusy(false); }
  })(); }}>
    <fieldset disabled={busy} className="daylight-event-fields">
    <label className="daylight-form-field daylight-title-field"><span>{t("タイトル")}</span><input autoFocus required maxLength={120} value={input.title} onChange={e => set('title',e.currentTarget.value)} placeholder={t("予定のタイトル")} /></label>
    <div className="daylight-form-times">
      <label className="daylight-form-field"><span>{t("開始")}</span><input type="datetime-local" required step={60} value={input.start} onChange={e => set('start',e.currentTarget.value)} /></label>
      <label className="daylight-form-field"><span>{t("終了")}</span><input type="datetime-local" required step={60} value={input.end} onChange={e => set('end',e.currentTarget.value)} /></label>
    </div>
    {rangeError && <p className="daylight-error" role="alert">{rangeError}</p>}
    <label className="daylight-form-field"><span>{t("繰り返し")}</span><select value={input.repeat ?? ''} onChange={e => set('repeat',e.currentTarget.value)}>
      {input.repeat && !['daily','weekdays','weekly'].includes(input.repeat) && <option value={input.repeat}>{input.repeat}</option>}
      <option value="">{t("繰り返さない")}</option><option value="daily">{t("毎日")}</option><option value="weekdays">{t("平日（月〜金）")}</option><option value="weekly">{t("毎週")}</option>
    </select></label>
    <div className="daylight-form-times">
      <label className="daylight-form-field"><span>{t("プロジェクト")}</span><select value={input.projectPath} onChange={e => set('projectPath',e.currentTarget.value)}><option value="">{t("未設定")}</option>
        {seed.projectPath === KEEP_PROJECT && <option value={KEEP_PROJECT}>{snapshot?.projectLabel || t("現在の設定")}</option>}
        {seed.projectPath && seed.projectPath !== KEEP_PROJECT && !projects.some(p => p.path === seed.projectPath) && <option value={seed.projectPath}>{snapshot?.projectLabel || seed.projectPath}</option>}
        {projects.map(p => <option key={p.path} value={p.path}>{p.title}</option>)}</select></label>
      <label className="daylight-form-field"><span>{t("状態")}</span><select value={input.status} onChange={e => set('status',e.currentTarget.value)}>
        {!isStatus(input.status) && <option value={input.status}>{input.status || t("未設定")}</option>}
        {Object.entries(STATUS).map(([value,state]) => <option key={value} value={value}>{state.label}</option>)}</select></label>
    </div>
    <fieldset className="daylight-reminder-fields" ref={reminderSection}>
      <label className="daylight-reminder-header">
        <span>{t("リマインダー")}</span>
        <span className="daylight-reminder-switch">
          <input type="checkbox" role="switch" checked={remindersEnabled} onChange={e => {
            setRemindersEnabled(e.currentTarget.checked);
            setError('');
          }} />
          <span className="daylight-reminder-track" aria-hidden="true" />
        </span>
      </label>
      {remindersEnabled && <div className="daylight-reminder-list">
        {reminderRows.map((minutes, index) => {
          const time = start !== null && minutes !== null ? start - minutes * MINUTE_MS : NaN;
          const day = dayKey(time);
          return <div className="daylight-reminder-row" key={index}>
          <input className="daylight-reminder-offset" type="datetime-local" max={input.start || undefined} step={60} required disabled={start === null}
            value={day ? `${day}T${timeLabel(time)}` : ''} aria-label={t("リマインダー{0}の通知日時", index + 1)}
            onInput={e => {
              const selected = dateTime(e.currentTarget.value);
              const offset = start !== null && selected !== null ? (start - selected) / MINUTE_MS : null;
              changeReminders(reminderRows.map((minute, i) => i === index ? offset : minute));
            }} />
          <span className="daylight-reminder-lead">{isReminderMinute(minutes) && reminderLead(minutes)}</span>
          <button className="daylight-reminder-remove" type="button" aria-label={t("リマインダー{0}を削除", index + 1)} title={t("リマインダー{0}を削除", index + 1)}
            onClick={() => {
              const remaining = reminderRows.filter((_, i) => i !== index);
              pendingReminderFocus.current = remaining.length ? Math.min(index, remaining.length - 1) : 'switch';
              if (!remaining.length) setRemindersEnabled(false);
              changeReminders(remaining.length ? remaining : undefined);
            }}><span ref={trashIcon} aria-hidden="true" /></button>
        </div>;
        })}
        <button className="daylight-reminder-add" type="button" disabled={start === null} onClick={() => {
          pendingReminderFocus.current = reminderRows.length;
          changeReminders([...reminderRows, null]);
        }}><span ref={plusIcon} aria-hidden="true" />{t("リマインダーを追加")}</button>
      </div>}
    </fieldset>
    {snapshot?.notes && <div className="daylight-existing-notes">{snapshot.notes}</div>}
    <label className="daylight-form-field"><span>{snapshot ? t("メモを追記") : t("メモ")}</span><textarea rows={3} value={input.memo} onChange={e => set('memo',e.currentTarget.value)} /></label>
    {error && <p className="daylight-error" role="alert">{error}</p>}
    {confirmDelete && <div className="daylight-delete-confirm" role="alert"><p>{t("予定ノートをゴミ箱に移します。")}</p><button type="button" onClick={() => setConfirmDelete(false)}>{t("戻る")}</button><button type="button" className="daylight-delete" onClick={() => { void (async () => {
      if (!snapshot || saving.current) return;
      saving.current=true;setBusy(true);setError('');
      try { await store.deleteEvent(snapshot);new Notice(t("予定をゴミ箱に移しました。"));close(); }
      catch (e) { setError((e as Error).message);saving.current=false;setBusy(false); }
    })(); }}>{t("削除する")}</button></div>}
    <div className="daylight-form-actions">
      {snapshot && !confirmDelete && <button className="daylight-delete daylight-delete-start" type="button" onClick={() => setConfirmDelete(true)}>{t("削除")}</button>}
      <button type="button" disabled={busy} onClick={close}>{t("キャンセル")}</button><button className="daylight-create" type="submit" aria-keyshortcuts="Meta+Enter" title="⌘ Enter" disabled={busy || !!rangeError || confirmDelete}>{busy ? t("処理中…") : snapshot ? t("保存") : t("作成")}</button>
    </div>
    </fieldset>
  </form>;
}

class EventModal extends Modal {
  private root: Root | null = null;
  private stopLanguage: (() => void) | null = null;
  constructor(private store: DaylightStore, private seed?: EventInput, private path?: string) { super(store.app); }
  async onOpen() {
    this.setTitle(this.path ? t("予定を編集") : t("予定を追加"));
    this.stopLanguage = subscribeLanguage(() => { this.setTitle(this.path ? t("予定を編集") : t("予定を追加")); }); this.modalEl.addClass('daylight-event-modal');
    this.root = createRoot(this.contentEl);
    if (this.path) {
      this.root.render(<p className="daylight-event-loading">{t("読み込み中…")}</p>);
      try {
        const snapshot = await this.store.loadEvent(this.path);
        this.root?.render(<EventForm store={this.store} seed={snapshot.input} snapshot={snapshot} close={() => this.close()} />);
      } catch (e) { this.root?.render(<div className="daylight-app daylight-composer"><p className="daylight-error" role="alert">{(e as Error).message}</p><button onClick={() => this.close()}>{t("閉じる")}</button></div>); }
    } else if (this.seed) this.root.render(<EventForm store={this.store} seed={this.seed} close={() => this.close()} />);
  }
  onClose() { this.stopLanguage?.(); this.stopLanguage = null; this.root?.unmount(); this.root = null; this.contentEl.empty(); }
}
export function openEventModal(store: DaylightStore, range: { start: string; end: string }, projectPath = '') {
  new EventModal(store, { ...range, projectPath, title: '', status: 'todo', memo: '' }).open();
}
export function openEditEventModal(store: DaylightStore, path: string) { new EventModal(store, undefined, path).open(); }
