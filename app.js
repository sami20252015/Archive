'use strict';
const app = $('#app');
let KEY = null, user = null, users = [], cfg = null, counters = {}, cases = [];
let ed = null; /* {c, step, who, dirty, removed:[], added:[]} */
let view = 'home', query = '';
const live = s => cfg[s].filter(f => !f.off);

/* ===== دخول ===== */
async function boot() {
  if (!window.isSecureContext || !window.crypto.subtle) { app.textContent = 'افتح الأداة من رابط https وليس من ملف.'; return; }
  await openDB();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  users = ((await get('meta', 'users')) || { list: [] }).list;
  users.length ? loginScreen() : setupScreen();
}
function authCard(title, fields, action, onOk, extra) {
  const inputs = fields.map(([ph, type]) => h('input', { type, placeholder: ph, autocomplete: 'off', autocapitalize: 'none' }));
  const msg = h('div', { class: 'hint bad' });
  const form = h('form', { class: 'card', onsubmit: async ev => {
    ev.preventDefault(); msg.textContent = 'لحظة…';
    try { const err = await onOk(inputs.map(i => i.value)); msg.textContent = err || ''; }
    catch (e) { msg.textContent = 'تعذر: ' + (e.message || e); }
  } }, h('h2', null, title), inputs.map(i => h('div', { class: 'row' }, i)), h('div', { class: 'row' }, h('button', { class: 'g' }, action)), msg, extra);
  return form;
}
function setupScreen() {
  app.replaceChildren(authCard('إنشاء حساب المدير', [['اسم المستخدم', 'text'], ['كلمة السر (8 أحرف على الأقل)', 'password'], ['أعد كلمة السر', 'password']], 'إنشاء', async ([n, p, p2]) => {
    n = clean(n);
    if (!n || p.length < 8) return 'اكتب اسماً وكلمة سر من 8 أحرف على الأقل';
    if (p !== p2) return 'كلمتا السر غير متطابقتين';
    KEY = await newMasterKey();
    user = { name: n, role: 'admin', canExport: true, ...await wrapFor(KEY, p) };
    users = [user]; cfg = defaultFields(); cfg.schema = 5; cfg.registers = defaultRegisters(); refs = []; counters = {};
    await put('meta', { id: 'users', list: users });
    await saveConfig(); cases = []; home();
  }, h('div', { class: 'hint' }, 'تنبيه: إن نسيت كلمة السر ولا يوجد مدير آخر فلا يمكن استرجاع البيانات.', h('div', { class: 'row' }, btn('استرجاع من نسخة احتياطية', restore, 's')))));
}
function loginScreen() {
  app.replaceChildren(authCard('أرشيف القضايا', [['اسم المستخدم', 'text'], ['كلمة السر', 'password']], 'دخول', async ([n, p]) => {
    const u = users.find(x => x.name === clean(n));
    try { if (!u) throw 0; KEY = await unwrap(u, p); } catch (_) { return 'اسم المستخدم أو كلمة السر غير صحيحة'; }
    user = u; await loadAll(); home();
  }));
}
async function loadAll() {
  const c = await get('meta', 'config');
  const o = c ? await openJSON(KEY, c) : { fields: defaultFields(), counters: {} };
  cfg = o.fields; counters = o.counters;
  if (addNewFields(cfg)) await saveConfig();
  const rows = await Promise.all((await all('cases')).map(r => openJSON(KEY, r)));
  cases = rows.filter(r => !r.ref); refs = rows.filter(r => r.ref);
  if (!cfg.registers) { cfg.registers = defaultRegisters(); await saveConfig(); }
  cases.sort((a, b) => b.updated - a.updated || (a.order || 0) - (b.order || 0));
  await migrate();
  computeAll(true);
}
const saveConfig = async () => (cacheGen++, put('meta', { id: 'config', ...await sealJSON(KEY, { fields: cfg, counters }) }));

/* قفل تلقائي دون ضياع ما على الشاشة */
let lastTouch = Date.now();
['pointerdown', 'keydown'].forEach(t => addEventListener(t, () => lastTouch = Date.now(), true));
setInterval(() => { const min = applyLook().lock || 10; if (user && Date.now() - lastTouch > min * 60e3) lock(); }, 20000);
function lock() {
  if ($('#lock')) return;
  document.activeElement && document.activeElement.blur();
  app.inert = true;
  document.querySelectorAll('.modal').forEach(m => m.inert = true);
  const o = h('div', { id: 'lock' }, authCard(`مقفل — ${user.name}`, [['كلمة السر', 'password']], 'فتح', async ([p]) => {
    try { await unwrap(user, p); } catch (_) { return 'كلمة السر غير صحيحة'; }
    o.remove(); app.inert = false; document.querySelectorAll('.modal').forEach(m => m.inert = false); lastTouch = Date.now();
  }, h('div', { class: 'row' }, btn('خروج', async () => { if (!ed || !ed.dirty || await ask('خروج', 'التعديلات غير المحفوظة ستضيع.', 'خروج', 'del')) { ed = null; location.reload(); } }, 's'))));
  document.body.append(o);
}
addEventListener('beforeunload', e => { if (ed && ed.dirty) { e.preventDefault(); e.returnValue = ''; } });
/* زر الرجوع في أندرويد */
addEventListener('popstate', () => {
  if (!user) return;
  history.pushState(null, '');
  const m = document.querySelector('.modal'); if (m) return m.dismiss ? m.dismiss() : m.remove();
  if (ed) { if (ed.step > 0) { ed.step--; editor(); } else leave(); } else if (view !== 'home') home();
});

const top_ = (title, back) => h('div', { class: 'top' }, back ? h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'رجوع', onclick: back }, icon('back')) : h('span', { class: 'logo' }, icon('shield')), h('b', null, title), h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'قفل', onclick: lock }, icon('lock')));
function show(...nodes) { app.replaceChildren(...nodes.flat(2).filter(Boolean)); }
function nav(active) {
  const item = (key, label, ic, fn) => h('button', { type: 'button', class: active === key ? 'on' : '', onclick: fn }, icon(ic), h('span', null, label));
  return h('nav', { class: 'nav' }, item('home', 'الرئيسية', 'home', home), item('people', 'الأساسيين', 'user', () => peopleScreen(false)),
    h('button', { type: 'button', class: 'fab', 'aria-label': 'قضية جديدة', onclick: () => edit(null) }, icon('plus')),
    item('mentions', 'المذكورين', 'users', () => mentionsScreen()), item('more', 'المزيد', 'gear', moreScreen));
}

/* ===== الرئيسية والبحث ===== */
const searchCache = new WeakMap();
let cacheGen = 0;
function caseBlob(c) {
  const hit = searchCache.get(c);
  if (hit && hit.gen === cacheGen) return hit.text;
  const t = [c.no || 'مسودة', ...live('case').map(f => textOf(f, c.shared[f.k]))];
  c.accused.forEach(a => live('person').forEach(f => t.push(textOf(f, a.data[f.k]))));
  c.mentions.forEach(m => { t.push(m.byName || ''); live('mention').forEach(f => t.push(textOf(f, m.data[f.k]))); });
  c.files.forEach(f => t.push(f.name));
  const text = norm(t.join(' | '));
  searchCache.set(c, { gen: cacheGen, text });
  return text;
}
function found() { const w = norm(query).split(' ').filter(Boolean); return w.length ? cases.filter(c => { const b = caseBlob(c); return w.every(x => b.includes(x)); }) : cases; }
const caseCard = c => h('div', { class: 'card item', onclick: () => c.orphan ? orphanCard(c) : edit(c) },
  h('span', { class: 'av ' + (c.draft ? 'gold' : '') }, icon(c.orphan ? 'link' : 'folder')),
  h('div', { class: 'g' }, h('b', null, c.orphan ? c.mentions[0].data.name : c.accused.map(a => a.data.name).filter(Boolean).join('، ') || '(بلا أسماء)'),
    h('div', { class: 'hint' }, c.orphan ? 'مذكور غير مربوط' : [dateText(c.shared.cdate), `مذكورون: ${c.mentions.length}`, c.files.length ? `ملفات: ${c.files.length}` : ''].filter(Boolean).join(' • '))),
  h('span', { class: 'pill ' + (c.draft ? 'gold' : '') }, c.no ? '\u200E' + c.no : 'مسودة'));
function home() {
  if (!history.state) history.pushState({ app: 1 }, '');
  view = 'home'; ed = null; computeAll();
  const real = realCases(), all_ = real.flatMap(c => c.accused), by = list_ => all_.filter(a => list_.includes(a.data.status || '')).length;
  const openStatus = values => { query = ''; filters.people = values ? { 'p:status': { values } } : {}; listState.filter = 'all'; peopleScreen(false); };
  const list = h('div'), dash = h('div');
  const draw = () => {
    dash.hidden = !!query.trim();
    const r = query.trim() ? found() : real.slice(0, 5);
    list.replaceChildren(h('h3', null, query.trim() ? `نتائج البحث (${r.length})` : 'آخر القضايا'),
      query.trim() && r.length && user.canExport ? h('div', { class: 'row', style: 'margin:0 0 10px' }, btn('📄 تقرير PDF لهذه النتائج', () => reportScreen(itemsFromCases(r)), 'g')) : '', ...r.slice(0, 100).map(caseCard),
      r.length ? '' : h('div', { class: 'empty' }, icon('folder'), h('div', null, query.trim() ? 'لا توجد نتائج' : 'ابدأ بإضافة قضية أو استيراد قائمة')),
      r.length > 100 ? h('div', { class: 'hint' }, 'تظهر أول 100 نتيجة. ضيّق البحث.') : '');
    const w = norm(query).split(' ').filter(Boolean);
    if (w.length && canRef()) {
      const hits = refs.filter(x => { const reg = registers().find(g => g.id === x.ref); if (!reg) return false; const t = norm(regFields(reg).map(f => textOf(f, x.data[f.k])).join(' ')); return w.every(k => t.includes(k)); });
      if (hits.length) list.append(h('h3', null, `في البيانات المرجعية (${hits.length})`), ...hits.slice(0, 50).map(x => { const reg = registers().find(g => g.id === x.ref); return h('div', { class: 'card item', onclick: () => refView(reg, x) }, avatar(x.data), h('div', { class: 'g' }, h('b', null, x.data.name || ''), h('div', { class: 'hint' }, reg.name)), h('span', { class: 'pill gold' }, 'مرجعية')); }));
    }
  };
  let timer;
  const stat = (n, label, cls, fn) => h('button', { type: 'button', class: 'stat ' + cls, onclick: fn }, h('b', null, n.toLocaleString('en')), h('span', null, label));
  const tile = (label, ic, cls, fn) => h('button', { type: 'button', class: 'tile', onclick: fn }, h('span', { class: 'tc ' + cls }, icon(ic)), h('b', null, label));
  const last = h('div');
  get('meta', 'backed').then(b => {
    if (cases.length && user.role === 'admin' && (!b || Date.now() - b.time > 864e5)) last.replaceChildren(h('button', { type: 'button', class: 'banner', onclick: backupScreen }, icon('alert'), h('span', null, b ? `آخر نسخة احتياطية: ${new Date(b.time).toLocaleDateString('en-GB')}` : 'لم تأخذ نسخة احتياطية بعد'), h('b', null, 'انسخ الآن')));
  });
  dash.append(
    h('div', { class: 'stats three' }, stat(all_.length, 'الأساسيون', 'c1', () => openStatus()), stat(by(['رهن الإجراءات']), 'رهن الإجراءات', 'c5', () => openStatus(['رهن الإجراءات'])), stat(by(['محال']), 'المحالون', 'c2', () => openStatus(['محال'])),
      stat(by(['مفرج بالضمان']), 'المفرج عنهم', 'c6', () => openStatus(['مفرج بالضمان'])), stat(by(['عائد من جهة الإحالة']), 'العائدون', 'c3', () => openStatus(['عائد من جهة الإحالة'])), stat(by(['فار']), 'الفارون', 'c4', () => openStatus(['فار']))),
    by(['مفرج بالضمان']) ? h('div', { class: 'card' }, h('b', null, 'المفرج عنهم حسب المرحلة'), ['من رهن الإجراءات', 'من جهة الإحالة', 'بعد العودة من الإحالة', 'غير محدد'].map(st => {
      const n = all_.filter(x => { const d = x.data; return d.status === 'مفرج بالضمان' && d.stage === st; }).length;
      return n ? h('div', { class: 'row', onclick: () => { openStatus(['مفرج بالضمان']); filters.people['p:stage'] = { values: [st] }; peopleScreen(false); } }, h('span', { class: 'g' }, st), h('span', { class: 'pill' }, n)) : null;
    })) : '',
    guarantorGroups().length ? h('button', { type: 'button', class: 'banner', onclick: guarantorScreen }, icon('alert'), h('span', null, `ضامنون متكررون: ${guarantorGroups().length}`), h('b', null, 'عرضهم')) : '',
    by(['']) ? h('button', { type: 'button', class: 'banner', onclick: () => openStatus(['(فارغ)']) }, icon('info'), h('span', null, `بلا وضع: ${by([''])} اسم`), h('b', null, 'عرضهم')) : '',
    last,
    h('div', { class: 'grid' },
      tile('قضية جديدة', 'plus', 'c1', () => edit(null)), tile('الأساسيين', 'user', 'c2', () => peopleScreen(false)), tile('المذكورين', 'users', 'c3', () => mentionsScreen('linked')),
      tile('جمع الأسماء', 'link', 'c5', () => peopleScreen(true)), tile('استيراد', 'in', 'c6', importScreen), canRef() ? tile('المرجعية', 'folder', 'c2', registersScreen) : null, user.canExport ? tile('تصدير', 'out', 'c4', exportScreen) : null));
  show(top_('أرشيف القضايا'),
    h('div', { class: 'hello' }, 'مرحباً، ', h('b', null, user.name)),
    h('input', { type: 'text', class: 'search', placeholder: 'ابحث في كل شيء: اسم، رقم، هاتف…', value: query, oninput: e => { query = e.target.value; clearTimeout(timer); timer = setTimeout(draw, 250); } }),
    dash, list, nav('home'));
  draw();
  /* تجهيز البحث مسبقاً دون تجميد الشاشة */
  let i = 0;
  const warm = () => { if (view !== 'home') return; const end = Date.now() + 30; while (i < cases.length && Date.now() < end) caseBlob(cases[i++]); if (i < cases.length) setTimeout(warm, 10); };
  setTimeout(warm, 100);
}
function moreScreen() {
  view = 'more'; ed = null;
  const admin = user.role === 'admin', look = applyLook();
  const row = (label, sub, ic, cls, fn) => h('button', { type: 'button', class: 'menu', onclick: fn }, h('span', { class: 'tc ' + cls }, icon(ic)), h('span', { class: 'g' }, h('b', null, label), h('small', null, sub)));
  const choose = (label, key, options, current) => h('div', { class: 'card' }, h('label', { class: 'l' }, label), h('div', { class: 'seg' }, options.map(([v, t]) => btn(t, () => { setLook(key, v); moreScreen(); }, String(v) === String(current) ? 'on' : ''))));
  show(top_('المزيد', home),
    h('h3', null, 'البيانات'),
    canRef() ? row('البيانات المرجعية', 'تجار ومهربون وجهات…', 'folder', 'c5', registersScreen) : null,
    row('استيراد من Excel', 'أساسيين ومذكورين', 'in', 'c6', importScreen),
    user.canExport ? row('التصدير', 'Excel وتقارير PDF', 'out', 'c4', exportScreen) : null,
    admin ? row('الأعمدة والحقول', 'إضافة وتسمية وترتيب', 'columns', 'c2', fieldsScreen) : null,
    admin ? row('النسخ الاحتياطي', 'احفظ أرشيفك خارج الهاتف', 'shield', 'c1', backupScreen) : null,
    admin ? row('استرجاع نسخة', 'يستبدل البيانات الحالية', 'back', 'c3', restore) : null,
    admin ? row('تهيئة وحذف كل البيانات', 'حذف نهائي بكلمة السر', 'trash', 'c4', resetScreen) : null,
    h('h3', null, 'الحساب'),
    admin ? row('المستخدمون', 'إضافة وصلاحيات', 'users', 'c5', usersScreen) : null,
    row('كلمة سري', 'تغيير كلمة السر', 'lock', 'c2', myPassword),
    row('تسجيل الخروج', user.name, 'x', 'c4', () => location.reload()),
    h('h3', null, 'الإعدادات'),
    choose('المظهر', 'theme', [['light', 'فاتح'], ['dark', 'داكن']], document.documentElement.dataset.theme),
    choose('حجم الخط', 'size', [[15, 'صغير'], [16, 'متوسط'], [18, 'كبير']], look.size || 16),
    choose('القفل التلقائي', 'lock', [[5, '5 دقائق'], [10, '10'], [30, '30']], look.lock || 10),
    h('div', { class: 'hint center' }, 'الإصدار 7'), nav('more'));
}
function exportScreen() {
  view = 'exportMenu'; ed = null;
  const count = h('div', { class: 'hint' });
  const draw = () => count.textContent = `سيشمل التصدير ${found().length} سجل` + (query.trim() ? ' (حسب البحث)' : ' (الكل)');
  draw();
  show(top_('التصدير', home),
    h('div', { class: 'card' }, h('label', { class: 'l' }, 'تصدير جزء فقط؟ اكتب كلمة بحث'), h('input', { type: 'text', value: query, placeholder: 'اتركه فارغاً لتصدير الكل', oninput: e => { query = e.target.value; draw(); } }), count),
    h('div', { class: 'grid two' },
      h('button', { type: 'button', class: 'tile', onclick: doExport }, h('span', { class: 'tc c1' }, icon('columns')), h('b', null, 'ملف Excel')),
      h('button', { type: 'button', class: 'tile', onclick: () => reportScreen(itemsFromCases(found()), exportScreen) }, h('span', { class: 'tc c4' }, icon('folder')), h('b', null, 'تقرير PDF'))),
    nav('more'));
}

/* ===== محرر القضية ===== */
const STEPS = ['القضية', 'الأسماء', 'بياناتهم', 'المذكورون', 'الملفات', 'المراجعة'];
function edit(c, step = 0, who = 0, from = home) {
  view = 'edit';
  const copy = c ? JSON.parse(JSON.stringify(c)) : { id: uid(), no: '', draft: true, shared: {}, accused: [], mentions: [], files: [], next: 1, by: user.name };
  ed = { c: copy, from, step, who: Math.max(0, who), dirty: false, added: [], removed: [], isNew: !c, open: null };
  editor(); scrollTo(0, 0);
}
const touch = () => ed.dirty = true;
async function leave() {
  if (ed.dirty && !await ask('تعديلات غير محفوظة', 'الخروج دون حفظ؟', 'خروج دون حفظ', 'del', 'البقاء')) return;
  for (const id of ed.added) await del('blobs', id);
  const from = ed.from; ed = null; from();
}
function go(step) { ed.step = step; editor(); scrollTo(0, 0); }
function editor() {
  const c = ed.c, s = ed.step;
  show(top_(c.no ? `القضية \u200E${c.no}` : 'قضية جديدة', leave),
    h('div', { class: 'steps' }, STEPS.map((t, i) => h('button', { type: 'button', class: i === s ? 'on' : i < s ? 'done' : '', onclick: () => go(i) }, h('i', null, i + 1), h('span', null, t)))),
    [stepCase, stepNames, stepDetails, stepMentions, stepFiles, stepReview][s](),
    h('div', { class: 'bar' },
      s > 0 ? btn('السابق', () => go(s - 1), 's') : null,
      btn(c.draft ? 'حفظ مسودة' : 'حفظ', () => save(false), 's'),
      s < 5 ? btn('التالي', () => go(s + 1)) : btn('حفظ نهائي', () => save(true))));
}
/* Enter ينقل للحقل التالي */
addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT' || !ed || e.target.closest('form')) return;
  e.preventDefault();
  const list = [...(e.target.closest('.box') || app).querySelectorAll('input[type=text],textarea,select')];
  const n = list[list.indexOf(e.target) + 1];
  n ? n.focus() : e.target.blur();
});
const form = (scope, data, redraw, skip = []) => live(scope).filter(f => !skip.includes(f.k)).map(f => control(f, data, redraw));

function control(f, data, redraw) {
  const card = h('div', { class: 'card', 'data-k': f.k }, h('label', { class: 'l' }, f.label));
  if (f.type === 'calc') { card.append(h('div', { class: 'calc' }, data[f.k] || '—')); return card; }
  const set = v => { data[f.k] = v; touch(); };
  const text = (value, on, extra = {}) => h('input', { type: 'text', class: 'g', enterkeyhint: 'next', value: value || '', oninput: e => on(e.target.value), ...extra });
  if (f.type === 'link') card.append(linkControl(data, f, set));
  else if (f.type === 'long') card.append(h('textarea', { value: data[f.k] || '', oninput: e => set(e.target.value) }));
  else if (f.type === 'select') {
    const opts = optionsOf(f), v = data[f.k] || '';
    card.append(h('select', { onchange: e => set(e.target.value) }, ['', ...opts, ...(v && !opts.includes(v) ? [v] : [])].map(o => h('option', { value: o, selected: o === v ? '' : null }, o))));
  } else if (f.type === 'date') {
    const v = data[f.k], out = h('div', { class: 'hint' });
    const info = x => { out.className = 'hint ' + (x && x.h ? 'ok' : x && x.raw ? 'bad' : ''); out.textContent = x && x.h ? dateText(x) : x && x.raw ? 'تاريخ غير مكتمل أو غير صحيح' : 'مثال: 18/7/1448 أو 27/12/2026'; };
    const inp = text(v ? (v.raw || (v.src === 'g' ? v.g : v.h)) : '', t => { const x = t.trim() ? parseDate(t) || { raw: t } : undefined; set(x); info(x); }, { inputmode: 'text', dir: 'ltr' });
    info(v);
    card.append(h('div', { class: 'row' }, inp, btn('تصحيح', async () => {
      const x = data[f.k]; if (!x || !x.h) return toast('اكتب التاريخ أولاً');
      const other = x.src === 'h' ? 'g' : 'h';
      const t = await askText(`تصحيح التاريخ ${other === 'g' ? 'الميلادي' : 'الهجري'} (سنة-شهر-يوم)`, x[other]);
      if (t && /^\d{4}-\d\d-\d\d$/.test(latin(t.trim()))) { set({ ...x, [other]: latin(t.trim()) }); info(data[f.k]); }
    }, 's x')), out);
  } else if (f.type === 'multi' || f.type === 'list') {
    const cols = f.type === 'list' ? f.cols : [''];
    const box = h('div');
    const rows = () => data[f.k] && data[f.k].length ? data[f.k] : [f.type === 'list' ? cols.map(() => '') : ''];
    const draw = focus => {
      box.replaceChildren(...rows().map((row, i) => h('div', { class: 'row' },
        cols.map((col, j) => text(f.type === 'list' ? row[j] : row, t => {
          const a = rows().map(x => Array.isArray(x) ? [...x] : x);
          if (f.type === 'list') a[i][j] = t; else a[i] = t;
          set(a);
        }, { placeholder: col })),
        btn('✕', () => { const a = [...rows()]; a.splice(i, 1); set(a); draw(); }, 's x'))));
      if (focus) box.lastChild.querySelector('input').focus();
    };
    draw();
    card.append(box, h('div', { class: 'row' }, btn('➕ إضافة', () => { set([...rows(), f.type === 'list' ? cols.map(() => '') : '']); draw(true); }, 's')));
  } else if (f.type === 'photo') {
    const v = data[f.k];
    card.append(h('div', { class: 'row' },
      v ? thumb(v.c) : null,
      btn(v ? 'تغيير' : '📷 اختيار صورة', () => pick('image/*', false, async ([file]) => {
        const cropped = await cropDialog(file); if (!cropped) return;
        const o = await storeBlob(await shrink(file, 2000)), cid = await storeBlob(cropped);
        dropPhoto(data[f.k]); set({ o, c: cid }); redraw();
      }), 's'),
      v ? btn('حذف', () => { dropPhoto(v); set(undefined); redraw(); }, 's x') : null));
  } else if (f.type === 'images') {
    card.append(h('div', { class: 'wrap' }, (data[f.k] || []).map((x, i) => h('div', null, thumb(x.id), h('div', null, btn('✕', () => { ed.removed.push(x.id); const a = [...data[f.k]]; a.splice(i, 1); set(a); redraw(); }, 's x'))))),
      h('div', { class: 'row' }, btn('📷 إضافة صور', () => pick('image/*', true, async files => {
        const a = [...(data[f.k] || [])];
        for (const file of files) a.push({ id: await storeBlob(await shrink(file, 2000)) });
        set(a); redraw();
      }), 's')));
  } else card.append(text(data[f.k], set, f.type === 'num' ? { inputmode: 'numeric' } : {}));
  return card;
}

/* ===== الملفات والصور ===== */
function pick(accept, multiple, done) {
  const i = h('input', { type: 'file', accept: accept || null, multiple: multiple ? '' : null, onchange: () => { if (i.files.length) Promise.resolve(done([...i.files])).catch(e => toast('تعذر: ' + (e.message || e.name || e))); } });
  i.click();
}
async function storeBlob(blob) {
  const id = uid();
  await put('blobs', { id, type: blob.type, ...await seal(KEY, await blob.arrayBuffer()) });
  ed.added.push(id); return id;
}
async function readBlob(id) { const r = await get('blobs', id); return r ? new Uint8Array(await open_(KEY, r)) : null; }
async function blobUrl(id) { const r = await get('blobs', id); return URL.createObjectURL(new Blob([await open_(KEY, r)], { type: r.type })); }
function thumb(id) { const img = h('img', { class: 'th', alt: '' }); blobUrl(id).then(u => { img.onload = () => URL.revokeObjectURL(u); img.src = u; }).catch(() => {}); return img; }
function dropPhoto(v) { if (v) ed.removed.push(v.o, v.c); }
const canvasBlob = c => new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
async function shrink(file, max) {
  const b = await createImageBitmap(file), k = Math.min(1, max / Math.max(b.width, b.height));
  const c = h('canvas', { width: Math.round(b.width * k), height: Math.round(b.height * k) }), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height);
  return canvasBlob(c);
}
/* تحديد تقريبي للوجه: كاشف المتصفح إن وجد، وإلا أعلى منطقة بلون البشرة */
async function findFace(bmp) {
  if (window.FaceDetector) {
    try { const f = await new FaceDetector().detect(bmp); if (f.length) { const b = f.sort((a, b) => b.boundingBox.width - a.boundingBox.width)[0].boundingBox; return { x: b.x, y: b.y, w: b.width, h: b.height }; } } catch (_) {}
  }
  const k = 160 / Math.max(bmp.width, bmp.height), W = Math.max(1, Math.round(bmp.width * k)), H = Math.max(1, Math.round(bmp.height * k));
  const x = h('canvas', { width: W, height: H }).getContext('2d'); x.drawImage(bmp, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H).data, skin = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    const cb = 128 - .169 * r - .331 * g + .5 * b, cr = 128 + .5 * r - .419 * g - .081 * b;
    skin[i] = cb > 77 && cb < 127 && cr > 135 && cr < 175 && r > 60 ? 1 : 0;
  }
  let best = null;
  for (let s = 0; s < W * H; s++) {
    if (!skin[s]) continue;
    const q = [s]; skin[s] = 0; let x0 = W, x1 = 0, y0 = H, y1 = 0;
    for (let n = 0; n < q.length; n++) {
      const p = q[n], px = p % W, py = p / W | 0;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
      for (const o of [px > 0 ? p - 1 : -1, px < W - 1 ? p + 1 : -1, p - W, p + W]) if (o >= 0 && skin[o]) { skin[o] = 0; q.push(o); }
    }
    const score = q.length * (1.5 - y0 / H);
    if (q.length > W * H * .01 && (!best || score > best.score)) best = { score, x: x0 / k, y: y0 / k, w: (x1 - x0 + 1) / k, h: Math.min(y1 - y0 + 1, (x1 - x0 + 1) * 1.35) / k };
  }
  return best;
}
async function cropDialog(file) {
  const bmp = await createImageBitmap(file), face = await findFace(bmp);
  const cv = h('canvas', { class: 'crop', width: 400, height: 600 }), x = cv.getContext('2d');
  const min = Math.max(400 / bmp.width, 600 / bmp.height);
  let z = min, cx = bmp.width / 2, cy = bmp.height / 2;
  if (face) { z = Math.min(Math.max(min, 220 / face.w), min * 8); cx = face.x + face.w / 2; cy = face.y + face.h / 2 + 30 / z; }
  const slider = h('input', { type: 'range', min: 0, max: 100, style: 'width:100%', oninput: () => { z = min * Math.pow(8, slider.value / 100); draw(); } });
  slider.value = Math.log(z / min) / Math.log(8) * 100;
  const draw = () => {
    const w = 400 / z, hh = 600 / z;
    cx = Math.min(Math.max(cx, w / 2), bmp.width - w / 2); cy = Math.min(Math.max(cy, hh / 2), bmp.height - hh / 2);
    x.drawImage(bmp, cx - w / 2, cy - hh / 2, w, hh, 0, 0, 400, 600);
  };
  let drag = null;
  cv.onpointerdown = e => { drag = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = e => { if (!drag) return; const r = 400 / cv.clientWidth / z; cx -= (e.clientX - drag[0]) * r; cy -= (e.clientY - drag[1]) * r; drag = [e.clientX, e.clientY]; draw(); };
  cv.onpointerup = cv.onpointercancel = () => drag = null;
  draw();
  return new Promise(res => {
    const m = h('div', { class: 'modal' }, h('div', { class: 'box' }, h('b', null, 'اضبط الوجه داخل الإطار (4×6)'), h('div', { class: 'hint' }, 'اسحب للتحريك، والشريط للتكبير.'), cv, slider,
      h('div', { class: 'row' }, btn('موافق', async () => { const b = await canvasBlob(cv); m.remove(); res(b); }), btn('إلغاء', () => { m.remove(); res(null); }, 's'))));
    new MutationObserver((_, o) => { if (!m.isConnected) { o.disconnect(); res(null); } }).observe(document.body, { childList: true });
    document.body.append(m);
  });
}

/* ===== التعرف على الأشخاص ===== */
function occurrences() {
  const out = [];
  const list = [ed.c, ...cases.filter(c => c.id !== ed.c.id)];
  for (const c of list) {
    c.accused.forEach(a => out.push({ pid: a.pid, data: a.data, role: 'أساسي', c }));
    c.mentions.forEach(m => out.push({ pid: m.pid, data: m.data, role: 'مذكور', c }));
  }
  return out;
}
function similar(data, selfPid) {
  const name = norm(data.name).split(' ').filter(Boolean), nid = latin(clean(data.nid)), phones = asList(data.phones).map(p => latin(clean(p))).filter(p => p.length > 6);
  if (name.join('').length < 3 && !nid && !phones.length) return [];
  const groups = new Map();
  for (const o of occurrences()) {
    if (o.pid === selfPid) continue;
    const n = norm(o.data.name).split(' ');
    let why = '';
    if (nid && latin(clean(o.data.nid)) === nid) why = 'نفس الرقم الوطني';
    else if (phones.some(p => asList(o.data.phones).map(q => latin(clean(q))).includes(p))) why = 'نفس الهاتف';
    else if (name.length && name.join('').length >= 3 && (name.every(w => n.some(x => x.startsWith(w))) || (name.length > 1 && n[0] === name[0] && n[1] === name[1]))) why = 'اسم مشابه';
    if (!why) continue;
    const g = groups.get(o.pid) || { ...o, why, seen: [] };
    g.seen.push(o.c.orphan ? 'مذكور غير مربوط' : `${o.role} في \u200E${o.c.no || 'مسودة'}`); groups.set(o.pid, g);
  }
  return [...groups.values()].sort((a, b) => (a.why === 'اسم مشابه') - (b.why === 'اسم مشابه')).slice(0, 5);
}
/* اقتراحات: يقررها المستخدم، لا دمج تلقائي */
function suggestions(entry, scope, redraw) {
  const box = h('div');
  const draw = () => {
    const s = similar(entry.data, entry.pid);
    box.replaceChildren(...refWarnings(entry.data), ...(s.length ? [h('div', { class: 'sug' }, h('b', null, 'قد يكون مسجلاً سابقاً:'), s.map(o => h('div', null,
      o.data.photo ? thumb(o.data.photo.c) : null,
      h('span', null, h('b', null, o.data.name), ` — ${o.why}`, h('br'), [o.data.mother && `الأم: ${o.data.mother}`, o.data.dob && dateText(o.data.dob), asList(o.data.phones).join('، '), o.seen.join('، ')].filter(Boolean).join(' • ')),
      btn('هو نفسه', () => adopt(entry, o, scope).then(redraw), 'x'))))] : []));
  };
  draw();
  return { box, draw };
}
async function adopt(entry, o, scope) {
  entry.pid = o.pid;
  for (const f of live(scope)) {
    const v = o.data[f.k];
    if (v === undefined || (scope === 'mention' && ['rel', 'context', 'said', 'mnotes'].includes(f.k))) continue;
    if (['charge', 'seized', 'nums', 'status', 'role', '_arrive', ...FUGITIVE_HIDE].includes(f.k)) continue;
    if (textOf(f, entry.data[f.k]) && f.k !== 'name') continue;
    if (f.type === 'photo') entry.data[f.k] = { o: await copyBlob(v.o), c: await copyBlob(v.c) };
    else if (f.type === 'images') entry.data[f.k] = await Promise.all(v.map(async x => ({ id: await copyBlob(x.id) })));
    else entry.data[f.k] = JSON.parse(JSON.stringify(v));
  }
  touch(); toast('تم الربط ونُسخت بياناته. عدّل ما تغير.');
}
async function copyBlob(id) { const r = await get('blobs', id), nid = uid(); await put('blobs', { ...r, id: nid }); ed.added.push(nid); return nid; }

/* ===== الخطوات ===== */
function stepCase() {
  const dupe = h('div');
  const check = () => {
    const o = norm(ed.c.shared.orig), hit = o && cases.find(c => c.id !== ed.c.id && norm(c.shared.orig) === o);
    dupe.replaceChildren(...(hit ? [h('div', { class: 'card warn' }, `رقم الملف الأصلي مسجل من قبل في القضية \u200E${hit.no || 'مسودة'}`)] : []));
  };
  check();
  const box = h('div', { oninput: check }, h('h3', null, 'البيانات المشتركة لكل أصحاب الملف'), dupe, form('case', ed.c.shared, editor));
  return box;
}
function addAccused(focus) {
  ed.c.accused.push({ n: ed.c.next++, pid: uid(), data: { role: 'مشترك' } }); touch(); editor();
  if (focus) { const i = app.querySelectorAll('[data-name]'); i[i.length - 1].focus(); }
}
async function removeAccused(a) {
  const n = ed.c.mentions.filter(m => m.by === a.n).length;
  if (!await ask('حذف اسم', `حذف ${a.data.name || 'هذا الاسم'}${n ? ` ومعه ${n} من المذكورين` : ''}؟`, 'حذف', 'del')) return;
  for (const f of cfg.person) { const v = a.data[f.k]; if (v && f.type === 'photo') dropPhoto(v); if (v && f.type === 'images') v.forEach(x => ed.removed.push(x.id)); }
  ed.c.mentions.filter(m => m.by === a.n).forEach(dropMentionMedia);
  ed.c.mentions = ed.c.mentions.filter(m => m.by !== a.n);
  ed.c.accused = ed.c.accused.filter(x => x !== a);
  ed.c.files.forEach(f => f.owners = f.owners.filter(o => o !== a.n));
  ed.who = 0; touch(); editor();
}
function dropMentionMedia(m) { for (const f of cfg.mention) { const v = m.data[f.k]; if (v && f.type === 'photo') dropPhoto(v); if (v && f.type === 'images') v.forEach(x => ed.removed.push(x.id)); } }
function stepNames() {
  return h('div', null, h('h3', null, 'أصحاب الملف (المتهمون) — كل اسم في خانة'),
    ed.c.accused.map((a, i) => {
      const s = suggestions(a, 'person', editor);
      return h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', null, i + 1),
        h('input', { type: 'text', class: 'g', 'data-name': '1', value: a.data.name || '', placeholder: 'الاسم الرباعي واللقب', oninput: e => { a.data.name = e.target.value; touch(); s.draw(); } }),
        btn('✕', () => removeAccused(a), 's x')), s.box);
    }),
    h('div', { class: 'row' }, btn('➕ إضافة اسم', () => addAccused(true), 'g')));
}
function whoChips() {
  return h('div', { class: 'chips' }, ed.c.accused.map((a, i) => btn(`${a.data.name || 'اسم ' + (i + 1)}${live('person').filter(f => textOf(f, a.data[f.k])).length > 1 ? ' ✓' : ''}`, () => { ed.who = i; editor(); }, i === ed.who ? 'on' : '')));
}
function noNames() { return h('div', { class: 'card' }, 'أضف أسماء أصحاب الملف أولاً.', h('div', { class: 'row' }, btn('الذهاب إلى الأسماء', () => go(1)))); }
function stepDetails() {
  if (!ed.c.accused.length) return noNames();
  ed.who = Math.min(ed.who, ed.c.accused.length - 1);
  const a = ed.c.accused[ed.who], s = suggestions(a, 'person', editor);
  const fieldsBox = h('div', null, form('person', a.data, editor));
  const notes = h('div');
  const sync = () => { syncPerson(fieldsBox, a.data); notes.replaceChildren(...releaseNotes(a).map(t => h('div', { class: 'sug ref' }, '⚠ ' + t))); };
  const changed = e => {
    const card = e.target.closest('[data-k]'); if (!card) return;
    if (card.dataset.k === 'arrive') a.data._arrive = a.data.arrive ? 'manual' : '';
    sync();
  };
  sync();
  fieldsBox.addEventListener('input', changed); fieldsBox.addEventListener('change', changed);
  return h('div', { oninput: e => { if (e.target.closest('[data-k=name],[data-k=nid],[data-k=phones]')) s.draw(); } }, whoChips(), s.box, fieldsBox, notes,
    released(a.data.status) || (a.data.status === 'فار' && hasRelease(a.data)) ? h('div', { class: 'row', style: 'margin-bottom:8px' }, btn('🔁 أُعيد ضبطه', () => rearrest(a), 's g')) : null,
    (a.data._history || []).length ? h('div', { class: 'row', style: 'margin-bottom:8px' }, btn('↩ تراجع عن آخر إعادة ضبط', () => undoRearrest(a), 's g')) : null,
    ed.c.accused.length > 1 ? h('div', { class: 'row', style: 'margin-bottom:8px' }, btn('⧉ تطبيق الضبط والإحالة على البقية', () => applyToOthers(a), 's g')) : null,
    ed.who < ed.c.accused.length - 1 ? btn('المتهم التالي ⬅', () => { ed.who++; editor(); scrollTo(0, 0); }) : null);
}
function stepMentions() {
  if (!ed.c.accused.length) return noNames();
  ed.who = Math.min(ed.who, ed.c.accused.length - 1);
  const a = ed.c.accused[ed.who];
  return h('div', null, whoChips(), h('h3', null, `من ذكرهم ${a.data.name || ''} (جمع الاستدلالات)`),
    ed.c.mentions.filter(m => m.by === a.n).map(m => h('div', { class: 'card' }, h('div', { class: 'row' },
      h('span', { class: 'g', onclick: () => mentionDialog(m) }, h('b', null, m.data.name || '(بلا اسم)'), h('div', { class: 'hint' }, clean(m.data.said).slice(0, 90))),
      btn('تعديل', () => mentionDialog(m), 's x'),
      btn('✕', async () => { if (await ask('حذف', 'حذف هذا المذكور؟', 'حذف', 'del')) { dropMentionMedia(m); ed.c.mentions = ed.c.mentions.filter(x => x !== m); touch(); editor(); } }, 's x')))),
    h('div', { class: 'row' }, btn('➕ ذكر شخصاً', () => { const m = { id: uid(), by: a.n, pid: uid(), data: {} }; ed.c.mentions.push(m); touch(); mentionDialog(m); }, 'g')));
}
function mentionDialog(m) {
  const box = h('div', { class: 'box' }), modal = h('div', { class: 'modal' }, box);
  const close = () => { if (!textOf({ type: 'text' }, m.data.name) && !live('mention').some(f => f.type !== 'photo' && textOf(f, m.data[f.k]))) ed.c.mentions = ed.c.mentions.filter(x => x !== m); modal.remove(); editor(); };
  const draw = () => {
    const y = box.scrollTop, s = suggestions(m, 'mention', draw);
    box.replaceChildren(h('div', { oninput: e => { if (e.target.closest('[data-k=name],[data-k=phones]')) s.draw(); } }, form('mention', m.data, draw)),
      h('div', { class: 'row' }, btn('تم', close), btn('تم + مذكور آخر', () => { close(); const n = { id: uid(), by: m.by, pid: uid(), data: {} }; ed.c.mentions.push(n); mentionDialog(n); }, 's')));
    const first = box.querySelector('[data-k=name]'); if (first) first.after(s.box);
    box.scrollTop = y;
  };
  modal.dismiss = close;
  draw(); document.body.append(modal);
}
function stepFiles() {
  const c = ed.c;
  return h('div', null, h('h3', null, 'الملفات المرفقة — أرفق الملف مرة واحدة وحدد من يخصهم'),
    c.files.map(f => h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', { class: 'g', style: 'overflow-wrap:anywhere' }, f.name),
      btn('فتح', async () => openFile(f), 's x'), btn('✕', async () => { if (await ask('حذف', 'حذف الملف؟', 'حذف', 'del')) { ed.removed.push(f.id); c.files = c.files.filter(x => x !== f); touch(); editor(); } }, 's x')),
      c.accused.map(a => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.owners.includes(a.n), onchange: e => { f.owners = e.target.checked ? [...f.owners, a.n] : f.owners.filter(o => o !== a.n); touch(); } }), a.data.name || `اسم ${a.n}`)))),
    h('div', { class: 'row' }, btn('📎 إرفاق ملفات', () => pick('', true, async files => {
      for (const file of files) c.files.push({ id: await storeBlob(file), name: file.name, size: file.size, owners: c.accused.map(a => a.n) });
      touch(); editor();
    }), 'g')));
}
async function openFile(f) {
  const u = await blobUrl(f.id);
  h('a', { href: u, download: f.name }).click();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}
function stepReview() {
  const c = ed.c, items = [];
  const miss = (title, scope, data, to) => {
    const m = live(scope).filter(f => f.type !== 'calc' && !(FUGITIVE_HIDE.includes(f.k) && (RELEASE_KEYS.includes(f.k) ? !hasRelease(data) : neverHeld(data))) && !textOf(f, data[f.k]) && !(data[f.k] && (f.type === 'photo' || f.type === 'images')));
    if (m.length) items.push(h('div', { class: 'card', onclick: () => { to(); setTimeout(() => { const el = app.querySelector(`[data-k="${m[0].k}"]`); if (el) el.scrollIntoView({ block: 'center' }); }, 50); } },
      h('b', null, title), h('div', { class: 'hint' }, 'فارغ: ' + m.map(f => f.label).join('، '))));
  };
  miss('بيانات القضية', 'case', c.shared, () => go(0));
  c.accused.forEach((a, i) => miss(a.data.name || `اسم ${i + 1}`, 'person', a.data, () => { ed.who = i; go(2); }));
  return h('div', null,
    h('div', { class: 'card' }, `أصحاب الملف: ${c.accused.length} • المذكورون: ${c.mentions.length} • الملفات: ${c.files.length}`),
    h('h3', null, 'الحقول الفارغة (اضغط للانتقال)'), items.length ? items : h('div', { class: 'hint ok' }, 'لا توجد حقول فارغة.'),
    !ed.isNew && user.role === 'admin' ? h('div', { class: 'row' }, btn('حذف القضية', removeCase, 'd')) : null);
}
function badDates() {
  const bad = [];
  const scan = (scope, data) => live(scope).forEach(f => { if (f.type === 'date' && data[f.k] && data[f.k].raw) bad.push(f.label); });
  scan('case', ed.c.shared); ed.c.accused.forEach(a => scan('person', a.data)); ed.c.mentions.forEach(m => scan('mention', m.data));
  return bad;
}
let saving = false;
async function save(final) {
  if (saving) return;
  const c = ed.c, bad = badDates();
  if (bad.length) return toast('صحّح التاريخ: ' + bad.join('، '));
  if (final) {
    if (!c.shared.cdate) { go(0); return toast('أدخل تاريخ القضية'); }
    if (!c.accused.length || c.accused.some(a => !clean(a.data.name))) { go(1); return toast('أدخل اسم كل صاحب ملف'); }
  }
  saving = true;
  try {
    deriveCase(c); tidy(cfg.case, c.shared); c.accused.forEach(a => tidy(cfg.person, a.data)); c.mentions.forEach(m => tidy(cfg.mention, m.data));
    if (!c.no && c.shared.cdate) {
      const y = c.shared.cdate.h.slice(0, 4);
      counters[y] = (counters[y] || 0) + 1;
      c.no = `${y}-${pad(counters[y], 4)}`;
      await saveConfig();
    }
    if (final) c.draft = false;
    c.updated = Date.now(); c.editedBy = user.name;
    await put('cases', { id: c.id, ...await sealJSON(KEY, c) });
    for (const id of ed.removed) await del('blobs', id);
    const copy = JSON.parse(JSON.stringify(c)), i = cases.findIndex(x => x.id === c.id);
    if (i >= 0) cases.splice(i, 1);
    cases.unshift(copy);
    ed.removed = []; ed.added = []; ed.dirty = false; ed.isNew = false;
    toast(`تم الحفظ${c.no ? ' — رقم القضية \u200E' + c.no : ' كمسودة (الرقم يتولد بعد إدخال التاريخ)'}`);
    if (final) { const from = ed.from; ed = null; from(); } else editor();
  } catch (e) {
    toast(e && e.name === 'QuotaExceededError' ? 'مساحة الهاتف ممتلئة — لم يتم الحفظ' : 'لم يتم الحفظ: ' + (e && e.message || e));
  } finally { saving = false; }
}
async function removeCase() {
  if (!await ask('حذف القضية', 'حذف نهائي مع صورها وملفاتها.', 'حذف', 'del')) return;
  const stored = cases.find(c => c.id === ed.c.id), ids = [...ed.added];
  for (const c of [stored, ed.c]) {
    c.files.forEach(f => ids.push(f.id));
    for (const [scope, list] of [['person', c.accused], ['mention', c.mentions]]) for (const x of list) for (const f of cfg[scope]) {
      const v = x.data[f.k]; if (v && f.type === 'photo') ids.push(v.o, v.c); if (v && f.type === 'images') v.forEach(y => ids.push(y.id));
    }
  }
  await del('cases', stored.id);
  for (const id of new Set(ids)) await del('blobs', id);
  cases = cases.filter(c => c.id !== stored.id); ed = null; toast('تم حذف القضية', 'del'); home();
}

/* ===== التصدير على دفعات ===== */
function download(parts, name, type) {
  const u = URL.createObjectURL(new Blob(parts, { type }));
  h('a', { href: u, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(u), 120000);
}
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
const PART_BYTES = 100 * 1024 * 1024, PART_CASES = 1000;
/* أحجام الملفات دون تحميلها كلها في الذاكرة */
function blobSizes() {
  const m = new Map();
  return run('blobs', 'readonly', t => {
    t.objectStore('blobs').openCursor().onsuccess = e => { const c = e.target.result; if (c) { m.set(c.value.id, c.value.data.byteLength); c.continue(); } };
  }).then(() => m);
}
function caseMedia(c) {
  const ids = c.files.map(f => f.id);
  for (const [scope, list] of [['person', c.accused], ['mention', c.mentions]]) for (const x of list) for (const f of cfg[scope]) {
    const v = x.data[f.k];
    if (v && f.type === 'photo') ids.push(v.o, v.c);
    if (v && f.type === 'images') v.forEach(y => ids.push(y.id));
  }
  return ids;
}
function split(items, sizeOf, maxCount) {
  const out = []; let cur = [], size = 0;
  for (const it of items) {
    const n = sizeOf(it);
    if (cur.length && (size + n > PART_BYTES || cur.length >= maxCount)) { out.push(cur); cur = []; size = 0; }
    cur.push(it); size += n;
  }
  if (cur.length) out.push(cur);
  return out;
}
const mb = n => n < 1048576 ? 'أقل من 1 م.ب' : `${Math.round(n / 1048576)} م.ب`;
function partButtons(parts, label, make) {
  return parts.map((p, i) => {
    const b = btn(`⬇ ${label(p, i)}`, async () => {
      b.disabled = true; toast('جاري التجهيز…');
      try { await make(p, i); b.textContent = `✓ ${label(p, i)}`; b.className = 's'; }
      catch (e) { toast('تعذر: ' + (e.message || e.name || e)); }
      b.disabled = false;
    });
    return h('div', { class: 'row' }, b);
  });
}
async function doExport(custom) {
  computeAll();
  const list = (Array.isArray(custom) ? custom : found()).slice().sort((a, b) => String(a.no).localeCompare(String(b.no)));
  if (!list.length) return toast('لا توجد نتائج للتصدير');
  const withMedia = await ask('الصور والملفات', 'هل تريد تضمينها في التصدير؟', 'مع الصور', 'info', 'بيانات فقط');
  const sortDates = await ask('أعمدة الفرز', 'إضافة أعمدة تاريخ مستقلة للفرز في Excel؟', 'نعم', 'info', 'لا');
  view = 'export';
  show(top_('التصدير', home), h('div', { class: 'card' }, 'جاري الحساب…'));
  const sizes = withMedia ? await blobSizes() : new Map();
  const parts = split(list, c => caseMedia(c).reduce((a, id) => a + (sizes.get(id) || 0), 0), withMedia ? PART_CASES : 5000);
  const time = stamp();
  show(top_('التصدير', home),
    h('div', { class: 'card warn' }, `${list.length} قضية في ${parts.length} جزء. الملفات المصدّرة غير مشفرة. اضغط كل جزء، وانتظر اكتمال تنزيله قبل التالي.`),
    partButtons(parts, (p, i) => `الجزء ${i + 1} — ${p.length} قضية`, async (p, i) => {
      const x = await buildExport({ cases: p, allCases: cases, fields: cfg, readBlob: withMedia ? readBlob : async () => null });
      const out = [...x.media.values()].map(m => ({ name: m.path, data: m.data }));
      out.unshift({ name: 'archive.xlsx', data: xlsx(sheetsFrom(x, sortDates)) });
      const name = `excel-${time}-${i + 1}of${parts.length}`;
      if (!withMedia) download([out[0].data], name + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      else download(zip(out), name + '.zip', 'application/zip');
    }));
}

/* ===== النسخ الاحتياطي (يبقى مشفراً) ===== */
async function backupScreen() {
  view = 'backup';
  const backed = await get('meta', 'backed');
  show(top_('النسخ الاحتياطي', home),
    h('div', { class: 'card' }, backed ? `آخر نسخة: ${new Date(backed.time).toLocaleString('en-GB')}` : 'لا توجد نسخة سابقة',
      h('div', { class: 'row' }, btn('نسخة كاملة', () => planBackup(false), 'g')),
      backed ? h('div', { class: 'row' }, btn('الجديد فقط', () => planBackup(true), 's g')) : null,
      h('div', { class: 'hint' }, '«الجديد فقط» يحتوي كل البيانات، ومعها الصور والملفات المضافة بعد آخر نسخة. عند الاسترجاع تحتاجه مع النسخة الكاملة وكل ما بعدها، فلا تحذف القديم.')));
}
async function planBackup(onlyNew) {
  show(top_('النسخ الاحتياطي', backupScreen), h('div', { class: 'card' }, 'جاري الحساب…'));
  const sizes = await blobSizes(), before = new Set(onlyNew ? ((await get('meta', 'backed')) || {}).ids : []);
  const ids = [...sizes.keys()].filter(id => !before.has(id));
  const parts = split(ids, id => sizes.get(id), 5000);
  if (!parts.length) parts.push([]);
  const set = Date.now(), name = stamp(), done = new Set();
  const size = p => p.reduce((a, id) => a + sizes.get(id), 0);
  show(top_('النسخ الاحتياطي', backupScreen),
    h('div', { class: 'card warn' }, `${parts.length} جزء. نزّلها كلها، وانتظر اكتمال كل جزء، ثم تأكد من وجودها وانقلها خارج الهاتف.`),
    partButtons(parts, (p, i) => `الجزء ${i + 1} — ${mb(size(p))}`, async (p, i) => {
      const enc = r => ({ ...r, iv: b64(r.iv), data: b64(r.data) });
      const blobs = [];
      for (const id of p) blobs.push(await get('blobs', id));
      const o = { app: 'caseArchive', v: 2, set, part: i, blobs: blobs.map(b => ({ id: b.id, type: b.type, iv: b64(b.iv), len: b.data.byteLength })) };
      if (i === 0) Object.assign(o, { users, config: enc(await get('meta', 'config')), cases: (await all('cases')).map(enc), need: [...sizes.keys()] });
      const head = te.encode(JSON.stringify(o)), len = new Uint8Array(4);
      new DataView(len.buffer).setUint32(0, head.length);
      download([len, head, ...blobs.map(b => b.data)], `backup-${name}-${onlyNew ? 'new' : 'full'}-${i + 1}of${parts.length}.bak`, 'application/octet-stream');
      done.add(i);
      if (done.size === parts.length) { await put('meta', { id: 'backed', time: set, ids: [...sizes.keys()] }); toast('تم تنزيل كل الأجزاء'); }
    }));
}
function restore() {
  toast('حدد كل ملفات النسخة معاً');
  pick('', true, async files => {
    const read = [];
    for (const file of files) {
      try {
        const n = new DataView(await file.slice(0, 4).arrayBuffer()).getUint32(0);
        const o = JSON.parse(await file.slice(4, 4 + n).text());
        if (o.app !== 'caseArchive' || file.size !== 4 + n + o.blobs.reduce((a, b) => a + b.len, 0)) throw 0;
        read.push({ file, o, start: 4 + n });
      } catch (_) { return tell('ملف غير صالح', `الملف تالف أو ناقص أو ليس نسخة احتياطية: ${file.name}`, 'bad'); }
    }
    const main = read.filter(r => r.o.cases).sort((a, b) => (b.o.set || 0) - (a.o.set || 0))[0];
    if (!main) return tell('أجزاء ناقصة', 'ينقص الجزء الأول (1of) من النسخة.');
    const have = new Set(read.flatMap(r => r.o.blobs.map(b => b.id)));
    const need = main.o.need || [...have];
    const missing = need.filter(id => !have.has(id)).length;
    if (missing) return tell('أجزاء ناقصة', `تنقص أجزاء: ${missing} من الصور والملفات غير موجودة. حدد كل الأجزاء، ومعها النسخة الكاملة.`);
    if (!await ask('استرجاع نسخة', 'سيُستبدل كل ما في الأداة بمحتوى النسخة.', 'استرجاع', 'del')) return;
    toast('جاري الاسترجاع…');
    const wanted = new Set(need), dec = r => ({ ...r, iv: unb64(r.iv), data: unb64(r.data).buffer });
    /* الملفات أولاً، ثم تُستبدل البيانات دفعة واحدة */
    for (const r of read) {
      let p = r.start;
      for (const b of r.o.blobs) {
        if (wanted.has(b.id)) await put('blobs', { id: b.id, type: b.type, iv: unb64(b.iv), data: await r.file.slice(p, p + b.len).arrayBuffer() });
        p += b.len;
      }
    }
    await run(['meta', 'cases'], 'readwrite', t => {
      t.objectStore('meta').clear(); t.objectStore('cases').clear();
      t.objectStore('meta').put({ id: 'users', list: main.o.users }); t.objectStore('meta').put(dec(main.o.config));
      t.objectStore('meta').put({ id: 'backed', time: main.o.set || Date.now(), ids: need });
      main.o.cases.forEach(c => t.objectStore('cases').put(dec(c)));
    });
    for (const id of (await blobSizes()).keys()) if (!wanted.has(id)) await del('blobs', id);
    await tell('تم الاسترجاع', 'ادخل بكلمة سر النسخة.', 'ok'); ed = null; location.reload();
  });
}

/* ===== الحقول ===== */
let scopeTab = 'case';
function fieldsScreen() {
  view = 'fields';
  const list = cfg[scopeTab];
  const commit = async () => { await saveConfig(); fieldsScreen(); };
  const move = (i, d) => { const j = i + d; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; commit(); };
  const label = h('input', { type: 'text', placeholder: 'اسم الحقل الجديد' });
  const type = h('select', null, Object.entries(TYPES).filter(([v]) => v !== 'calc').map(([v, t]) => h('option', { value: v }, t)));
  const extra = h('input', { type: 'text', placeholder: 'للقائمة: الخيارات، وللجدول: أسماء الأعمدة (افصل بفاصلة)' });
  const split = s => s.split(/[,،]/).map(clean).filter(Boolean);
  show(top_('الأعمدة والحقول', moreScreen),
    h('div', { class: 'chips' }, [['case', 'المشتركة'], ['person', 'الخاصة بالمتهم'], ['mention', 'المذكور']].map(([k, t]) => btn(t, () => { scopeTab = k; fieldsScreen(); }, k === scopeTab ? 'on' : ''))),
    h('div', { class: 'card' }, h('b', null, 'إضافة حقل'), h('div', { class: 'row' }, label), h('div', { class: 'row' }, type), h('div', { class: 'row' }, extra),
      h('div', { class: 'row' }, btn('➕ إضافة', () => {
        const l = clean(label.value), t = type.value, o = split(extra.value);
        if (!l) return toast('اكتب اسم الحقل');
        if (t === 'select' && !o.length) return toast('اكتب الخيارات');
        list.push(F('f' + uid(), l, t, t === 'select' ? { options: o } : t === 'list' ? { cols: o.length ? o : ['القيمة', 'البيان'] } : {}));
        commit(); toast('أضيف الحقل في آخر القائمة');
      }, 'g'))),
    list.map((f, i) => h('div', { class: 'card', style: f.off ? 'opacity:.55' : null },
      h('div', { class: 'row' }, h('span', { class: 'g' }, h('b', null, f.label), h('div', { class: 'hint' }, TYPES[f.type] + (f.off ? ' — مخفي (بياناته محفوظة)' : ''))),
        btn('▲', () => move(i, -1), 's x'), btn('▼', () => move(i, 1), 's x'),
        btn('تسمية', async () => { const t = clean(await askText('الاسم الجديد', f.label) || ''); if (t) { f.label = t; commit(); } }, 's x'),
        ['text', 'select'].includes(f.type) && !SYSTEM.includes(f.k) ? btn('مصدر', () => chooseSource(f), 's x') : null,
        f.type === 'select' ? btn('خيارات', async () => { const t = await askText('الخيارات (افصل بفاصلة)', (f.options || []).join('، ')); if (t !== null) { f.options = split(t); commit(); } }, 's x') : null,
        f.fixed || ['name', 'cdate', 'status'].includes(f.k) ? null : btn(f.off ? 'إظهار' : 'إخفاء', () => { f.off = !f.off; commit(); }, 's x')),
      SYSTEM.includes(f.k) ? h('div', { class: 'hint' }, 'حقل أساسي: تقبل تسميته التغيير فقط') : h('div', { class: 'row wrap' },
        ['photo', 'images'].includes(f.type) ? null : btn('تغيير النوع', () => changeType(scopeTab, f), 's x'),
        scopeTab === 'mention' ? null : btn(scopeTab === 'case' ? 'نقل إلى الخاصة' : 'نقل إلى المشتركة', () => moveScope(scopeTab, f), 's x'),
        btn('حذف', () => deleteField(scopeTab, f), 'd x'))))
  );
}

/* ===== المستخدمون ===== */
const saveUsers = () => put('meta', { id: 'users', list: users });
function usersScreen() {
  view = 'users';
  show(top_('المستخدمون', moreScreen),
    authCard('مستخدم جديد', [['اسم المستخدم', 'text'], ['كلمة السر (8 أحرف على الأقل)', 'password']], 'إضافة', async ([n, p]) => {
      n = clean(n);
      if (!n || p.length < 8) return 'اسم وكلمة سر من 8 أحرف على الأقل';
      if (users.some(u => u.name === n)) return 'الاسم موجود';
      users.push({ name: n, role: 'entry', canExport: false, ...await wrapFor(KEY, p) });
      await saveUsers(); usersScreen();
    }),
    users.map(u => h('div', { class: 'card' }, h('b', null, u.name, u.role === 'admin' ? ' — مدير' : ''),
      u === user ? null : h('div', null,
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: u.role === 'admin', onchange: async e => { u.role = e.target.checked ? 'admin' : 'entry'; if (u.role === 'admin') u.canExport = true; await saveUsers(); usersScreen(); } }), 'مدير'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: u.canExport, onchange: async e => { u.canExport = e.target.checked; await saveUsers(); } }), 'يسمح له بالتصدير'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: u.role === 'admin' || u.canRef, onchange: async e => { u.canRef = e.target.checked; await saveUsers(); } }), 'يطّلع على البيانات المرجعية'),
        h('div', { class: 'row' }, btn('كلمة سر جديدة', async () => { const p = await askText('كلمة سر جديدة', '', '8 أحرف على الأقل'); if (!p) return; if (p.length < 8) return toast('قصيرة'); Object.assign(u, await wrapFor(KEY, p)); await saveUsers(); toast('تم'); }, 's'),
          btn('حذف', async () => { if (await ask('حذف مستخدم', 'حذف ' + u.name + '؟', 'حذف', 'del')) { users = users.filter(x => x !== u); await saveUsers(); usersScreen(); } }, 'd')))))
  );
}
function myPassword() {
  view = 'password';
  show(top_('تغيير كلمة السر', moreScreen), authCard('كلمة السر', [['الحالية', 'password'], ['الجديدة (8 أحرف على الأقل)', 'password']], 'تغيير', async ([a, b]) => {
    try { await unwrap(user, a); } catch (_) { return 'الحالية غير صحيحة'; }
    if (b.length < 8) return 'الجديدة قصيرة';
    Object.assign(user, await wrapFor(KEY, b)); await saveUsers(); toast('تم التغيير'); home();
  }));
}

boot().catch(e => app.textContent = 'خطأ في التشغيل: ' + (e.message || e));
