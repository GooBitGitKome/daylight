import { uiRequire } from './preact-runtime';
import * as i18n from '../src/i18n';
i18n.setLanguage('ja');
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import path from 'node:path';
import React from 'preact/compat';
import { renderToStaticMarkup } from 'preact-render-to-string';
import { dateTime, dayKey, Item, moveDay } from '../src/model';
import { DatePicker } from '../src/DatePicker';

test('closed date picker does not scan items to calculate calendar counts', () => {
  const items = new Proxy([] as Item[], { get(target, key, receiver) {
    if (key === 'filter') throw new Error('calendar counted items while closed');
    return Reflect.get(target, key, receiver);
  } });
  const calendarItems = () => { throw new Error('calendar expanded feed events while closed'); };
  const html = renderToStaticMarkup(React.createElement(DatePicker, {day:'2026-11-06', today:'2026-11-06', items, calendarItems, onChange:()=>{}}));
  assert.ok(html.includes('日付を選択'));
});

test('Preact renders timeline, inline state menus, project and carried-over kanban cards without network or Obsidian runtime', async () => {
  const result = await build({entryPoints:[path.resolve('src/Daylight.tsx')], bundle:true, write:false, format:'cjs', platform:'node', external:['./i18n','obsidian','preact','preact/*']});
  const module={exports:{} as any};const require=createRequire(path.join(process.cwd(),'package.json'));
  vm.runInNewContext(result.outputFiles[0].text,{module,exports:module.exports,require:(id:string)=>id==='./i18n'?i18n:id==='obsidian'?{Notice:class{},Modal:class{}}:uiRequire(id,require),console,Intl,Date});
  const base:Item={path:'notes/T.md',title:'実装タスク',kind:'task',status:'on_going',targetDate:'2026-11-06',start:dateTime('2026-11-06T09:00:00'),end:dateTime('2026-11-06T10:00:00'),due:null,projectPath:'notes/P.md',projectLabel:'研究',archived:false};
  const rows=[base,{...base,path:'notes/E.md',kind:'event',title:'研究ミーティング'}, {...base,path:'notes/P.md',title:'研究',kind:'project',start:null,end:null}, {...base,path:'notes/Old.md',title:'前日のタスク',targetDate:'2026-11-05',start:null,end:null},
    {...base,path:'notes/Done.md',title:'本日完了したタスク',status:'done',targetDate:'2026-11-01',completedAt:dateTime('2026-11-06T12:07:00')},
    {...base,path:'notes/Cancelled.md',kind:'event',title:'中止した予定',status:'cancelled'}, {...base,path:'notes/Hold.md',kind:'event',title:'保留した予定',status:'on_hold'}];
  const store={subscribe:()=>()=>{},snapshot:()=>1,items:()=>rows};
  const html=renderToStaticMarkup(React.createElement(module.exports.Daylight,{store,initialDate:'2026-11-06'}));
  for(const text of ['タイムライン','研究ミーティング','実装タスク','前日のタスク','プロジェクト','進行中','保留']) assert.ok(html.includes(text),text);
  assert.ok(html.includes('aria-label="タスクを追加"'));
  assert.ok(html.includes('aria-label="プロジェクトを追加"'));
  assert.ok(html.includes('daylight-slot-task'));assert.ok(html.includes('daylight-slot-event'));
  assert.ok(html.includes('aria-label="日付を選択"'));
  assert.ok(html.includes('aria-haspopup="dialog"'));
  assert.ok(!html.includes('type="date"'));
  assert.ok(!html.includes('iframe'));assert.ok(!html.includes('<script'));
  assert.ok(html.includes('中止した予定'));assert.ok(html.includes('保留した予定'));
  assert.ok(html.includes('本日完了したタスク'));assert.ok(html.includes('aria-label="タスクのカンバン"'));
  assert.ok(!html.includes('daylight-task-list'));assert.ok(!html.includes('daylight-carryover'));
});


test('task and project composers render the appropriate fields with Command+Enter submit', async () => {
  const result = await build({entryPoints:[path.resolve('src/CreateModal.tsx')],bundle:true,write:false,format:'cjs',platform:'node',external:['./i18n','obsidian','preact','preact/*']});
  const module={exports:{} as any}, require=createRequire(path.join(process.cwd(),'package.json'));
  vm.runInNewContext(result.outputFiles[0].text,{module,exports:module.exports,require:(id:string)=>id==='./i18n'?i18n:id==='obsidian'?{Notice:class{},Modal:class{}}:uiRequire(id,require),console,Intl,Date});
  const store={items:()=>[]};
  const task=renderToStaticMarkup(React.createElement(module.exports.CreateForm,{store,kind:'task',day:'2026-11-08',close:()=>{}}));
  for(const label of ['予定日（空欄で未定）','開始','終了','締切','親タスク','作成','キャンセル']) assert.ok(task.includes(label),label);
  assert.ok(task.includes('value="2026-11-08"')); assert.ok(task.includes('aria-keyshortcuts="Meta+Enter"'));
  const project=renderToStaticMarkup(React.createElement(module.exports.CreateForm,{store,kind:'project',close:()=>{}}));
  for(const label of ['親プロジェクト','作業場所','ゴール','メモ']) assert.ok(project.includes(label),label);
  assert.ok(!project.includes('datetime-local'));
});

test('kanban always renders, hides hold/cancelled columns, and preserves task scope', async () => {
  const result=await build({entryPoints:[path.resolve('src/Daylight.tsx'),path.resolve('src/Kanban.tsx')],outdir:'unused',bundle:true,write:false,format:'cjs',platform:'node',external:['./i18n','obsidian','preact','preact/*']});
  const require=createRequire(path.join(process.cwd(),'package.json'));
  const modules=result.outputFiles.map(output=>{const module={exports:{} as any};vm.runInNewContext(output.text,{module,exports:module.exports,require:(id:string)=>id==='./i18n'?i18n:id==='obsidian'?{Notice:class{},Modal:class{}}:uiRequire(id,require),console,Intl,Date});return module.exports;});
  const base:Item={path:'notes/A.md',title:'作業A',kind:'task',status:'todo',targetDate:'2026-11-08',start:null,end:null,due:null,projectPath:null,projectLabel:'',archived:false};
  const rows=[base,{...base,path:'notes/B.md',status:'on_going'}, {...base,path:'notes/C.md',status:'done',completedAt:dateTime('2026-11-08T10:00:00')}, {...base,path:'notes/H.md',status:'on_hold'}, {...base,path:'notes/X.md',status:'cancelled'}, {...base,path:'notes/Old.md',targetDate:'2026-11-07'}, {...base,path:'notes/Event.md',kind:'event'}] as Item[];
  const store={subscribe:()=>()=>{},snapshot:()=>1,items:()=>rows};
  const html=renderToStaticMarkup(React.createElement(modules[0].Daylight,{store,initialDate:'2026-11-08'}));
  for(const label of ['未着手のタスク','進行中のタスク','完了のタスク','保留・中止を表示']) assert.ok(html.includes(label),label);
  assert.ok(!html.includes('aria-label="保留のタスク"')); assert.ok(!html.includes('aria-label="中止のタスク"'));
  assert.ok(!html.includes('daylight-view-switch')); assert.ok(!html.includes('タスクの表示形式'));
  assert.ok(!html.includes('daylight-task-list'));
  const day=modules[1].kanbanTasks(rows,'2026-11-08','day');
  assert.equal(day.length,6); assert.equal(new Set(day.map((i:Item)=>i.path)).size,6); assert.ok(!day.some((i:Item)=>i.kind==='event'));
  assert.equal(modules[1].kanbanTasks(rows,'2026-11-08','ongoing').length,1);
});

test('kanban exposes play/stop and only completed work has an HH:mm duration',async()=>{
  const result=await build({entryPoints:[path.resolve('src/Kanban.tsx')],bundle:true,write:false,format:'cjs',platform:'node',external:['./i18n','obsidian','preact','preact/*']});
  const module={exports:{} as any},require=createRequire(path.join(process.cwd(),'package.json'));
  vm.runInNewContext(result.outputFiles[0].text,{module,exports:module.exports,require:(id:string)=>id==='./i18n'?i18n:id==='obsidian'?{Notice:class{}}:uiRequire(id,require),console,Intl,Date});
  const base:Item={path:'notes/T.md',title:'開始前',kind:'task',status:'todo',targetDate:'',start:null,end:null,due:null,projectPath:null,projectLabel:'研究',archived:false};
  const items=[base,{...base,path:'notes/R.md',title:'実行中',status:'on_going',taskStart:dateTime('2026-11-09T09:00:00'),taskEnd:null}, {...base,path:'notes/D.md',title:'作業済み',status:'done',taskStart:dateTime('2026-11-09T09:00:00'),taskEnd:dateTime('2026-11-09T10:25:59')}];
  const html=renderToStaticMarkup(React.createElement(module.exports.Kanban,{items,store:{},onSelect:()=>{}}));
  assert.ok(html.includes('開始前の作業を開始'));assert.ok(html.includes('実行中の作業を終了'));assert.ok(!html.includes('作業済みの作業を開始'));
  assert.ok(!html.includes('予定 2026-'));
  assert.ok(html.includes('daylight-kanban-work-times'));
  assert.ok(html.includes('aria-label="作業開始">09:00</time>'));
  assert.ok(html.includes('aria-label="作業終了">10:25</time>'));
  assert.ok(html.includes('aria-label="作業終了未設定">--:--</span>'));
  assert.equal((html.match(/作業時間/g)||[]).length,1);assert.ok(html.includes('作業時間 01:25'));assert.ok(!html.includes('経過時間'));
  assert.ok(html.includes('実行中の作業を一時停止'));

  const paused:Item={...base,path:'notes/P.md',title:'中断中',status:'on_going',taskStart:dateTime('2026-11-09T09:00:00'),taskEnd:dateTime('2026-11-09T09:30:00'),taskSessions:[{start:dateTime('2026-11-09T09:00:00')!,end:dateTime('2026-11-09T09:30:00')!}]};
  const multi:Item={...base,path:'notes/M.md',title:'複数回',status:'done',taskStart:dateTime('2026-11-09T09:00:00'),taskEnd:dateTime('2026-11-09T14:25:00'),taskSessions:[{start:dateTime('2026-11-09T09:00:00')!,end:dateTime('2026-11-09T09:30:00')!},{start:dateTime('2026-11-09T13:30:00')!,end:dateTime('2026-11-09T14:25:00')!}]};
  const multiHtml=renderToStaticMarkup(React.createElement(module.exports.Kanban,{items:[paused,multi],store:{},onSelect:()=>{}}));
  assert.ok(multiHtml.includes('中断中の作業を再開'));
  assert.ok(multiHtml.includes('中断中の作業を終了'));
  assert.ok(multiHtml.includes('作業時間 00:30'));
  assert.ok(multiHtml.includes('/ 計2回'));
  assert.ok(multiHtml.includes('aria-label="作業開始">09:00</time>'));
  assert.ok(multiHtml.includes('aria-label="作業終了">14:25</time>'));
  assert.ok(multiHtml.includes('作業時間 01:25'));
});

test('parent card shows only direct children while child cards stay in their own status columns',async()=>{
  const result=await build({entryPoints:[path.resolve('src/Kanban.tsx')],bundle:true,write:false,format:'cjs',platform:'node',external:['./i18n','obsidian','preact','preact/*']});
  const module={exports:{} as any},require=createRequire(path.join(process.cwd(),'package.json'));
  vm.runInNewContext(result.outputFiles[0].text,{module,exports:module.exports,require:(id:string)=>id==='./i18n'?i18n:id==='obsidian'?{Notice:class{}}:uiRequire(id,require),console,Intl,Date});
  const base:Item={path:'notes/P.md',title:'親タスク',kind:'task',status:'todo',targetDate:'',start:null,end:null,due:null,projectPath:null,projectLabel:'',archived:false};
  const child={...base,path:'notes/C.md',title:'進行中の子',status:'on_going',parentTaskPath:base.path};
  const hidden={...base,path:'notes/H.md',title:'範囲外の子',status:'done',parentTaskPath:base.path};
  const grandchild={...base,path:'notes/G.md',title:'孫タスク',parentTaskPath:child.path};
  const html=renderToStaticMarkup(React.createElement(module.exports.Kanban,{items:[base,child],allItems:[base,child,hidden,grandchild],store:{},onSelect:()=>{}}));
  assert.ok(html.includes('サブタスク 1/2'));assert.ok(html.includes('サブタスク 0/1'));assert.ok(html.includes('範囲外の子'));assert.ok(html.includes('aria-label="完了"'));
  assert.equal((html.match(/class="daylight-kanban-card"/g)||[]).length,2);
  assert.equal((html.match(/>進行中の子<\//g)||[]).length,2);
  assert.ok(html.includes('daylight-child-row'));assert.ok(!html.includes('aria-label="保留のタスク"'));
});

test('phone board stacks status columns while iPad and desktop keep the horizontal layout',async()=>{
  const result=await build({entryPoints:[path.resolve('src/Kanban.tsx')],bundle:true,write:false,format:'cjs',platform:'node',external:['./i18n','obsidian','preact','preact/*']});
  const module={exports:{} as any},require=createRequire(path.join(process.cwd(),'package.json'));
  const Platform={isPhone:true,isTablet:false};
  vm.runInNewContext(result.outputFiles[0].text,{module,exports:module.exports,require:(id:string)=>id==='./i18n'?i18n:id==='obsidian'?{Notice:class{},Platform}:uiRequire(id,require),console,Intl,Date});
  const render=()=>renderToStaticMarkup(React.createElement(module.exports.Kanban,{items:[],store:{},onSelect:()=>{}}));
  assert.ok(render().includes('class="daylight-kanban daylight-kanban-phone"'));
  Platform.isPhone=false;Platform.isTablet=true;assert.ok(!render().includes('daylight-kanban-phone'));
  Platform.isTablet=false;assert.ok(!render().includes('daylight-kanban-phone'));
});

test('each status column provides an add action and the composer uses its initial status',async()=>{
  const result=await build({entryPoints:[path.resolve('src/Kanban.tsx'),path.resolve('src/CreateModal.tsx')],outdir:'unused',bundle:true,write:false,format:'cjs',platform:'node',external:['./i18n','obsidian','preact','preact/*']});
  const require=createRequire(path.join(process.cwd(),'package.json'));
  const modules=result.outputFiles.map(out=>{const module={exports:{} as any};vm.runInNewContext(out.text,{module,exports:module.exports,require:(id:string)=>id==='./i18n'?i18n:id==='obsidian'?{Notice:class{},Modal:class{}}:uiRequire(id,require),console,Intl,Date});return module.exports;});
  const html=renderToStaticMarkup(React.createElement(modules[0].Kanban,{items:[],store:{},onSelect:()=>{},onAddTask:()=>{}}));
  for(const label of ['未着手','進行中','完了'])assert.ok(html.includes(`aria-label="${label}にタスクを追加"`));
  for(const initialStatus of ['todo','on_going','done','on_hold','cancelled']) {
    const form=renderToStaticMarkup(React.createElement(modules[1].CreateForm,{store:{items:()=>[]},kind:'task',day:'2026-11-09',initialStatus,close:()=>{}}));
    const option = form.match(/<option\b[^>]*>/g)?.find(tag => tag.includes(`value="${initialStatus}"`));
    assert.match(option ?? '', /\bselected(?:=""|(?=[\s>]))/);assert.ok(form.includes('value="2026-11-09"'));
  }
});

test('Daylight renders a stable loading screen until store startup readiness completes', async () => {
  const result = await build({entryPoints:[path.resolve('src/Daylight.tsx')], bundle:true, write:false, format:'cjs', platform:'node', external:['./i18n','obsidian','preact','preact/*']});
  const module = { exports: {} as any }, require = createRequire(path.join(process.cwd(), 'package.json'));
  vm.runInNewContext(result.outputFiles[0].text, { module, exports: module.exports, require: (id: string) => id === './i18n' ? i18n : id === 'obsidian' ? { Notice: class {}, Modal: class {} } : uiRequire(id, require), console, Intl, Date });
  let ready = false;
  const store = { subscribe: () => () => {}, snapshot: () => 1, language: 'ja', isReady: () => ready, items: (): Item[] => { throw new Error('items should not be read before ready'); } };
  const loadingHtml = renderToStaticMarkup(React.createElement(module.exports.Daylight, { store, initialDate: '2026-11-06' }));
  assert.ok(loadingHtml.includes('daylight-is-loading'));
  assert.ok(loadingHtml.includes('読み込み中…'));
  assert.ok(!loadingHtml.includes('タイムライン'));
  assert.ok(!loadingHtml.includes('daylight-kanban'));

  ready = true;
  store.items = () => [];
  const readyHtml = renderToStaticMarkup(React.createElement(module.exports.Daylight, { store, initialDate: '2026-11-06' }));
  assert.ok(readyHtml.includes('daylight-is-loading'));
  assert.ok(readyHtml.includes('daylight-pending'));
  assert.ok(readyHtml.includes('タイムライン'));
});

test('TaskProperties places project directly under status and renders structured session inputs', async () => {
  const result = await build({entryPoints:[path.resolve('src/TaskProperties.tsx')],bundle:true,write:false,format:'cjs',platform:'node',external:['./i18n','obsidian','preact','preact/*']});
  const module = {exports:{} as any}, require = createRequire(path.join(process.cwd(),'package.json'));
  vm.runInNewContext(result.outputFiles[0].text,{module,exports:module.exports,require:(id:string)=>id==='./i18n'?i18n:id==='obsidian'?{parseYaml:JSON.parse,stringifyYaml:JSON.stringify}:uiRequire(id,require),console,Intl,Date});
  const item:Item = {path:'notes/T.md',title:'タスク',kind:'task',status:'on_going',targetDate:'2026-11-09',start:null,end:null,due:null,projectPath:'notes/P.md',projectLabel:'研究',archived:false};
  const projectItem:Item = {path:'notes/P.md',title:'研究',kind:'project',status:'on_going',targetDate:'',start:null,end:null,due:null,projectPath:null,projectLabel:'',archived:false};
  const store = {items:()=>[item,projectItem],loadTask:async()=>({path:item.path,properties:{},types:{}}),updateTask:async()=>({path:item.path})};

  const multiHtml = renderToStaticMarkup(React.createElement(module.exports.TaskProperties,{
    item, store, revision:1, onSaved:()=>{},
    initialSnapshot:{path:item.path,types:{},properties:{
      tags:['task'], status:'on_going', project:'[[notes/P]]',
      task_sessions:['2026-11-09T09:00:00..2026-11-09T09:30:00','2026-11-09T13:30:00..'],
    }},
  }));
  const titleIdx = multiHtml.indexOf('aria-label="タイトル"');
  const statusIdx = multiHtml.indexOf('aria-label="状態"');
  const projectIdx = multiHtml.indexOf('aria-label="プロジェクト"');
  const completedIdx = multiHtml.indexOf('aria-label="完了日時"');
  const targetDateIdx = multiHtml.indexOf('aria-label="予定日"');
  assert.ok(titleIdx >= 0 && titleIdx < statusIdx && projectIdx > statusIdx && projectIdx < completedIdx && completedIdx < targetDateIdx);
  assert.ok(multiHtml.includes('aria-label="タイトル"'));
  assert.ok(multiHtml.includes('value="タスク"'));
  assert.ok(multiHtml.includes('maxlength="120"'));

  for (const text of [
    'daylight-sessions-field',
    'aria-label="セッション1の開始"',
    'value="2026-11-09T09:00"',
    'aria-label="セッション1の終了"',
    'value="2026-11-09T09:30"',
    'aria-label="セッション1を削除"',
    'aria-label="セッション2の開始"',
    'value="2026-11-09T13:30"',
    'aria-label="セッション2の終了"',
    '＋ セッションを追加',
    '作業時間 00:30',
  ]) assert.ok(multiHtml.includes(text), text);
  assert.ok(!multiHtml.includes('aria-label="作業セッション"'));

  const legacyHtml = renderToStaticMarkup(React.createElement(module.exports.TaskProperties,{
    item, store, revision:1, onSaved:()=>{},
    initialSnapshot:{path:item.path,types:{},properties:{
      tags:['task'], status:'done', task_start:'2026-11-09T10:00:00', task_end:'2026-11-09T11:15:00',
    }},
  }));
  assert.ok(legacyHtml.includes('aria-label="セッション1の開始"'));
  assert.ok(legacyHtml.includes('value="2026-11-09T10:00"'));
  assert.ok(legacyHtml.includes('value="2026-11-09T11:15"'));
  assert.ok(legacyHtml.includes('作業時間 01:15'));
});

test('English dashboard and composers translate fixed labels and Japanese can be restored', async () => {
  const result = await build({entryPoints:['src/Daylight.tsx','src/CreateModal.tsx','src/EventModal.tsx','src/DeleteNoteModal.tsx','src/TaskProperties.tsx'],outdir:'unused',bundle:true,write:false,format:'cjs',platform:'node',external:['./i18n','obsidian','preact','preact/*']});
  const require = createRequire(path.join(process.cwd(),'package.json'));
  const modules = result.outputFiles.map(output => {
    const module = {exports:{} as any};
    vm.runInNewContext(output.text,{module,exports:module.exports,require:(id:string)=>id==='./i18n'?i18n:id==='obsidian'?{Notice:class{},Modal:class{},parseYaml:JSON.parse,stringifyYaml:JSON.stringify}:uiRequire(id,require),Intl,Date,console});
    return module.exports;
  });
  const get = (name:string) => modules.find(module=>module[name])[name];
  const store = {subscribe:()=>()=>{},snapshot:()=>1,items:()=>[],defaultReminderMinutes:10,language:'en'};
  const eventProps = { store, seed: { title: '', start: '2026-11-13T09:00', end: '2026-11-13T10:00', status: 'todo', projectPath: '', memo: '' }, close: () => {} };
  const row:Item = {path:'T.md',title:'Example',kind:'task',status:'todo',targetDate:'',start:null,end:null,due:null,projectPath:null,projectLabel:'',archived:false};
  i18n.setLanguage('en');
  try {
    const nodes = [
      React.createElement(get('Daylight'),{store,initialDate:'2026-11-13'}),
      ...(['task','project'] as const).map(kind=>React.createElement(get('CreateForm'),{store,kind,close:()=>{}})),
      React.createElement(get('EventForm'), eventProps),
      React.createElement(get('DeleteNoteForm'),{store,item:row,snapshot:{path:row.path,kind:'task',content:''},close:()=>{},onDeleted:()=>{}}),
      React.createElement(get('TaskProperties'),{item:row,store,revision:1,onSaved:()=>{},initialSnapshot:{path:row.path,types:{},properties:{tags:['task'],status:'on_going',task_sessions:['2026-11-13T09:00:00..2026-11-13T09:30:00']}}}),
    ];
    for(const node of nodes) assert.doesNotMatch(renderToStaticMarkup<any>(node), /[ぁ-んァ-ン一-龯]/);
    const html = renderToStaticMarkup<any>(nodes[0]);
    assert.ok(html.includes('Timeline'));
    assert.ok(html.includes(i18n.t('未着手')));
    assert.ok(renderToStaticMarkup<any>(nodes[5]).includes('Add session'));
    assert.ok(renderToStaticMarkup<any>(nodes[5]).includes('Title'));
    const reminderForm = renderToStaticMarkup<any>(nodes[3]);
    assert.match(reminderForm, /role="switch" checked/);
    assert.match(reminderForm.match(/<input[^>]*daylight-reminder-offset[^>]*>/)?.[0] ?? '', /value="2026-11-13T08:50"/);
    assert.match(reminderForm, /10 min before/);
    assert.match(reminderForm.match(/<button[^>]*daylight-reminder-remove[^>]*>/)?.[0] ?? '', /aria-label="Remove reminder 1"/);
    const paused = renderToStaticMarkup<any>(React.createElement(get('EventForm'), {
      ...eventProps, seed: { ...eventProps.seed, remindersEnabled: false, reminderMinutes: [30, 10] },
    }));
    assert.match(paused, /role="switch"/);
    assert.doesNotMatch(paused, /daylight-reminder-(offset|remove|add)/);
    const multiple = renderToStaticMarkup<any>(React.createElement(get('EventForm'), {
      ...eventProps, seed: { ...eventProps.seed, reminderMinutes: [4461, 2] },
    }));
    assert.match(multiple, /3d 2h 21 min before/);
    assert.match(multiple, />2 min before</);
    for (const language of ['zh-CN', 'ko', 'zh-TW', 'es', 'de', 'fr', 'pt-BR'] as const) {
      store.language = language;
      i18n.setLanguage(language);
      for (const node of nodes) {
        const translated = renderToStaticMarkup<any>(node);
        assert.ok(translated.length > 0);
        assert.doesNotMatch(translated, /[ぁ-んァ-ン]/, language);
      }
      const translated = renderToStaticMarkup<any>(nodes[0]);
      const expected = { 'zh-CN':['时间线','未开始','回收站'], ko:['타임라인','시작 전','휴지통'], 'zh-TW':['時間軸','尚未開始','垃圾桶'], es:['Cronología','Pendiente','papelera'], de:['Zeitleiste','Offen','Papierkorb'], fr:['Chronologie','À faire','corbeille'], 'pt-BR':['Linha do tempo','A fazer','lixeira'] }[language];
      assert.ok(translated.includes(expected[0]), language);
      assert.ok(translated.includes(expected[1]), language);
      assert.ok(renderToStaticMarkup<any>(nodes[4]).includes(expected[2]), language);
    }
    i18n.setLanguage('ja');
    assert.ok(renderToStaticMarkup<any>(nodes[1]).includes('予定日（空欄で未定）'));
  } finally { i18n.setLanguage('ja'); }
});

test('card context menu offers work controls only for unfinished tasks and marks the current status',async()=>{
  const result=await build({entryPoints:[path.resolve('src/Kanban.tsx')],bundle:true,write:false,format:'cjs',platform:'node',external:['./i18n','obsidian','preact','preact/*']});
  const module={exports:{} as {cardMenuEntries:(item:Item,canDelete:boolean)=>({action:string;status?:string;checked?:boolean})[]}},require=createRequire(path.join(process.cwd(),'package.json'));
  vm.runInNewContext(result.outputFiles[0].text,{module,exports:module.exports,require:(id:string)=>id==='./i18n'?i18n:id==='obsidian'?{Notice:class{}}:uiRequire(id,require),console,Intl,Date});
  const layout=(item:Item,canDelete=true)=>module.exports.cardMenuEntries(item,canDelete).map(e=>e.action==='status'?`${e.status}${e.checked?'*':''}`:e.action).join(' ');
  const base:Item={path:'notes/T.md',title:'T',kind:'task',status:'todo',targetDate:'',start:null,end:null,due:null,projectPath:null,projectLabel:'',archived:false};
  const statuses=(current:string)=>['todo','on_going','done','on_hold','cancelled'].map(s=>s===current?`${s}*`:s).join(' ');
  assert.equal(layout(base),`open tab separator start separator ${statuses('todo')} separator delete`);
  const running={...base,status:'on_going',taskSessions:[{start:dateTime('2026-11-09T09:00:00')!,end:null}]};
  assert.equal(layout(running),`open tab separator pause finish separator ${statuses('on_going')} separator delete`);
  const paused={...base,status:'on_going',taskSessions:[{start:dateTime('2026-11-09T09:00:00')!,end:dateTime('2026-11-09T09:30:00')!}]};
  assert.equal(layout(paused),`open tab separator start finish separator ${statuses('on_going')} separator delete`);
  assert.equal(layout({...base,status:'done'}),`open tab separator ${statuses('done')} separator delete`);
  assert.equal(layout({...base,status:'cancelled'},false),`open tab separator ${statuses('cancelled')}`);
});

test('subtask rows detach outside card centres, re-parent on valid centres and cancel over their own parent',async()=>{
  const result=await build({entryPoints:[path.resolve('src/Kanban.tsx')],bundle:true,write:false,format:'cjs',platform:'node',external:['./i18n','obsidian','preact','preact/*']});
  type Entry={action:string;status?:string;checked?:boolean};
  const module={exports:{} as {cardMenuEntries:(item:Item,canDelete:boolean)=>Entry[];subtaskDrop:(items:Item[],child:Item,target:Item,fraction:number)=>string}},require=createRequire(path.join(process.cwd(),'package.json'));
  vm.runInNewContext(result.outputFiles[0].text,{module,exports:module.exports,require:(id:string)=>id==='./i18n'?i18n:id==='obsidian'?{Notice:class{}}:uiRequire(id,require),console,Intl,Date});
  const base:Item={path:'notes/P.md',title:'P',kind:'task',status:'todo',targetDate:'',start:null,end:null,due:null,projectPath:null,projectLabel:'',archived:false};
  const child={...base,path:'notes/C.md',parentTaskPath:base.path};
  const grandchild={...base,path:'notes/G.md',parentTaskPath:child.path};
  const other={...base,path:'notes/X.md'};
  const items=[base,child,grandchild,other];
  const drop=(target:Item,fraction:number)=>module.exports.subtaskDrop(items,child,target,fraction);
  assert.equal(drop(base,0.5),'none');assert.equal(drop(base,0.1),'none');assert.equal(drop(child,0.5),'none');
  assert.equal(drop(other,0.5),'reparent');
  assert.equal(drop(other,0.1),'detach');assert.equal(drop(other,0.9),'detach');
  assert.equal(drop(grandchild,0.5),'detach');
  const actions=(item:Item)=>module.exports.cardMenuEntries(item,true).map(e=>e.action);
  assert.ok(actions(child).includes('detach'));assert.ok(!actions(base).includes('detach'));
});

test('calendar events of the selected day render as read-only timeline slots and all-day chips, with refresh status',async()=>{
  const result=await build({entryPoints:[path.resolve('src/Daylight.tsx')],bundle:true,write:false,format:'cjs',platform:'node',external:['./i18n','obsidian','preact','preact/*']});
  const module={exports:{} as any};const require=createRequire(path.join(process.cwd(),'package.json'));
  vm.runInNewContext(result.outputFiles[0].text,{module,exports:module.exports,require:(id:string)=>id==='./i18n'?i18n:id==='obsidian'?{Notice:class{},Modal:class{}}:uiRequire(id,require),console,Intl,Date});
  const today=moveDay(dayKey(),12);
  const meeting:Item={path:'calendar:0:m@google.com:1',title:'Design review',kind:'event',status:'todo',targetDate:today,start:dateTime(`${today}T10:00:00`),end:dateTime(`${today}T13:00:00`),due:null,projectPath:null,projectLabel:'Work',archived:false,calendar:{name:'Work',color:'#ff0000',link:'https://calendar.google.com/calendar/r/day/2026/12/11'}};
  const holiday:Item={...meeting,path:'calendar:0:h@google.com:2',title:'Holiday',allDay:true,start:dateTime(`${today}T00:00:00`),end:dateTime(`${moveDay(today,1)}T00:00:00`)};
  const calendar={subscribe:()=>()=>{},snapshot:()=>1,itemsFor:(day:string)=>day===today?[meeting,holiday]:[],enabled:true,loading:false,fetchedAt:dateTime(`${dayKey()}T09:15:00`),error:'',refresh:async()=>{}};
  const store={subscribe:()=>()=>{},snapshot:()=>1,items:()=>[]};
  const html=renderToStaticMarkup(React.createElement(module.exports.Daylight,{store,calendar,initialDate:today}));
  assert.ok(html.includes('daylight-slot-calendar'));assert.ok(html.includes('Design review'));
  assert.ok(html.includes('--daylight-state:#ff0000'));
  assert.ok(!html.includes('Design reviewの状態'),'calendar events have no status selector');
  assert.match(html,/class="daylight-allday-chip"[^>]*>Holiday</);
  assert.ok(!/daylight-slot[^"]*"[^>]*title="Holiday/.test(html),'all-day events are not drawn as timeline blocks');
  assert.ok(html.includes('aria-label="カレンダーを再取得"'));assert.ok(html.includes('09:15'));
  const other=renderToStaticMarkup(React.createElement(module.exports.Daylight,{store,calendar,initialDate:moveDay(today,1)}));
  assert.ok(!other.includes('Design review'));assert.ok(!other.includes('Holiday'));
});
