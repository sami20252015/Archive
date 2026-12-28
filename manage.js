'use strict';
/* التصفية، التعديل الجماعي، الحذف، التهيئة، وإدارة الحقول */
const filters = { people: {}, mentions: {} };
const EMPTY = '(فارغ)';
const filterChoices = scope => scope.startsWith('ref:') ? refChoices(registers().find(r => r.id === scope.slice(4))) : fieldChoices(scope === 'people' ? 'person' : 'mention');
const isDate = ch => ch.f && ch.f.type === 'date';
function filterValues(ch, row) {
  const v = valueOf(ch, row);
  if (v && v.img) return ['توجد صورة'];
  if (!v) return [EMPTY];
  return ch.f && (ch.f.type === 'multi' || ch.f.type === 'list') ? v.split('\n') : [v.replace(/\n/g, ' ')];
}
const rawOf = (ch, row) => { const [src, k] = ch.id.split(':'); return (src === 'r' ? row.data : src === 'c' ? row.c.shared : src === 'm' ? row.m.data : row.a.data)[k]; };
function passes(ch, cond, row) {
  if (cond.from !== undefined || cond.to !== undefined) {
    const n = isDate(ch) ? (rawOf(ch, row) || {}).g : parseInt(latin(valueOf(ch, row)), 10);
    if (n === undefined || n === '' || Number.isNaN(n)) return false;
    if (cond.from !== undefined && n < cond.from) return false;
    if (cond.to !== undefined && n > cond.to) return false;
  }
  return !cond.values || filterValues(ch, row).some(v => cond.values.includes(v));
}
function applyFilters(scope, rows, skip) {
  const active = filterChoices(scope).filter(ch => filters[scope][ch.id] && ch.id !== skip);
  return active.length ? rows.filter(r => active.every(ch => passes(ch, filters[scope][ch.id], r))) : rows;
}
function filterBar(scope, rows, redraw) {
  const active = filterChoices(scope).filter(ch => filters[scope][ch.id]);
  const desc = c => c.values ? (c.values.length > 2 ? `${c.values.length} قيم` : c.values.join('، ')) : `${c.from !== undefined ? 'من ' + c.from : ''} ${c.to !== undefined ? 'إلى ' + c.to : ''}`;
  return h('div', { class: 'wrap', style: 'margin-bottom:8px' },
    btn(`⏷ تصفية${active.length ? ' (' + active.length + ')' : ''}`, () => filterDialog(scope, rows(), redraw), 's'),
    active.map(ch => btn(`${ch.label}: ${desc(filters[scope][ch.id])} ✕`, () => { delete filters[scope][ch.id]; redraw(); }, 'chip')),
    active.length > 1 ? btn('مسح الكل', () => { filters[scope] = {}; redraw(); }, 's') : null);
}
function filterDialog(scope, rows, redraw) {
  const box = h('div', { class: 'box' }), modal = h('div', { class: 'modal' }, box);
  const close = () => { modal.remove(); redraw(); };
  modal.dismiss = close;
  const fields = () => box.replaceChildren(h('h2', null, 'تصفية حسب'),
    ...filterChoices(scope).map(ch => h('button', { type: 'button', class: 'menu', onclick: () => values(ch) }, h('span', { class: 'g' }, h('b', null, ch.label)), filters[scope][ch.id] ? h('span', { class: 'pill gold' }, 'مفعّلة') : null)),
    h('div', { class: 'row' }, btn('إغلاق', close, 's g')));
  const values = ch => {
    const base = applyFilters(scope, rows, ch.id), count = new Map();
    for (const r of base) for (const v of new Set(filterValues(ch, r))) count.set(v, (count.get(v) || 0) + 1);
    const all = [...count.keys()].sort((a, b) => String(a).localeCompare(String(b), 'ar', { numeric: true }));
    const current = filters[scope][ch.id] || {};
    const chosen = new Set(current.values || []);
    const ranged = isDate(ch) || (ch.f && (ch.f.type === 'num' || ch.f.type === 'calc'));
    const shown = v => current.from !== undefined || current.to !== undefined ? '' : v;
    const from = h('input', { type: 'text', placeholder: 'من', value: current.from === undefined ? '' : current.from, dir: 'ltr' });
    const to = h('input', { type: 'text', placeholder: 'إلى', value: current.to === undefined ? '' : current.to, dir: 'ltr' });
    const list = h('div', { class: 'vals' });
    let q = '';
    const visible = () => all.filter(v => norm(v).includes(norm(q)));
    const draw = () => list.replaceChildren(...visible().slice(0, 300).map(v => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: chosen.has(v), onchange: e => e.target.checked ? chosen.add(v) : chosen.delete(v) }), h('span', { class: 'g' }, v), h('span', { class: 'pill' }, count.get(v)))),
      ...(visible().length > 300 ? [h('div', { class: 'hint' }, 'تظهر أول 300 قيمة، استخدم البحث.')] : []));
    const bound = t => { if (!t.trim()) return undefined; if (isDate(ch)) { const d = parseDate(t); return d ? d.g : null; } const n = parseInt(latin(t), 10); return Number.isNaN(n) ? null : n; };
    box.replaceChildren(h('h2', null, ch.label),
      ranged ? h('div', null, h('div', { class: 'row' }, from, to), h('div', { class: 'hint' }, isDate(ch) ? 'مدى التاريخ: هجري أو ميلادي. أو أشّر على القيم.' : 'مدى رقمي (مثلاً عدد الأيام). أو أشّر على القيم.')) : '',
      h('input', { type: 'text', class: 'search', placeholder: 'ابحث في القيم…', oninput: e => { q = e.target.value; draw(); } }),
      h('div', { class: 'row' }, btn('تأشير الظاهر', () => { visible().forEach(v => chosen.add(v)); draw(); }, 's g'), btn('إلغاء التأشير', () => { chosen.clear(); draw(); }, 's g')),
      list,
      h('div', { class: 'row' }, btn('تطبيق', () => {
        const cond = {};
        if (ranged) { const a = bound(from.value), b = bound(to.value); if (a === null || b === null) return toast('قيمة المدى غير صحيحة', 'warn'); if (a !== undefined) cond.from = a; if (b !== undefined) cond.to = b; }
        if (chosen.size) cond.values = [...chosen];
        if (Object.keys(cond).length) filters[scope][ch.id] = cond; else delete filters[scope][ch.id];
        close();
      }, 'g'), btn('رجوع', fields, 's')));
    draw();
  };
  fields(); document.body.append(modal);
}

/* ===== الحذف ===== */
const isAdmin = () => user.role === 'admin';
function photoIds(scope, data) {
  const ids = [];
  for (const f of cfg[scope]) { const v = data[f.k]; if (v && f.type === 'photo') ids.push(v.o, v.c); if (v && f.type === 'images') v.forEach(x => ids.push(x.id)); }
  return ids;
}
const orphanOf = (m, byName) => { const c = newCase(); c.orphan = true; c.mentions.push({ ...m, by: 0, byName }); return c; };
async function dropBlobs(ids) { if (!ids.length) return; await run('blobs', 'readwrite', t => ids.forEach(id => t.objectStore('blobs').delete(id))); }
/* rows: [{c, a}]. من ذكرهم المتهم ينتقلون إلى غير المربوطين */
async function deleteAccused(rows) {
  if (!isAdmin()) { toast('الحذف للمدير فقط', 'warn'); return false; }
  const one = rows.length === 1;
  if (!await ask('حذف نهائي', `${one ? `حذف «${rows[0].a.data.name || 'بلا اسم'}»` : `حذف ${rows.length} اسم`}؟\nمن ذكرهم ينتقلون إلى «غير المربوطين». القضية التي لا يبقى فيها متهم تُحذف مع ملفاتها. لا يمكن التراجع.`, 'حذف', 'del')) return false;
  const byCase = new Map();
  for (const { c, a } of rows) { if (!byCase.has(c.id)) byCase.set(c.id, new Set()); byCase.get(c.id).add(a.n); }
  const save = [], remove = [], blobs = [];
  for (const [id, gone] of byCase) {
    const c = JSON.parse(JSON.stringify(cases.find(x => x.id === id)));
    const names = new Map(c.accused.map(a => [a.n, a.data.name]));
    c.accused.filter(a => gone.has(a.n)).forEach(a => blobs.push(...photoIds('person', a.data)));
    c.mentions.filter(m => gone.has(m.by)).forEach(m => save.push(orphanOf(m, names.get(m.by))));
    c.mentions = c.mentions.filter(m => !gone.has(m.by));
    c.accused = c.accused.filter(a => !gone.has(a.n));
    c.files.forEach(f => f.owners = f.owners.filter(o => !gone.has(o)));
    if (!c.accused.length) { blobs.push(...c.files.map(f => f.id)); remove.push(id); }
    else { c.updated = Date.now(); delete c.batch; save.push(c); }
  }
  await commitCases(save, remove); await dropBlobs(blobs);
  toast(one ? 'تم الحذف' : `تم حذف ${rows.length}`, 'del'); return true;
}
/* rows: [{c, m}] */
async function deleteMentions(rows) {
  if (!isAdmin()) { toast('الحذف للمدير فقط', 'warn'); return false; }
  const one = rows.length === 1;
  if (!await ask('حذف نهائي', `${one ? `حذف المذكور «${rows[0].m.data.name || 'بلا اسم'}»` : `حذف ${rows.length} مذكور`}؟ لا يمكن التراجع.`, 'حذف', 'del')) return false;
  const byCase = new Map();
  for (const { c, m } of rows) { if (!byCase.has(c.id)) byCase.set(c.id, new Set()); byCase.get(c.id).add(m.id); }
  const save = [], remove = [], blobs = [];
  for (const [id, gone] of byCase) {
    const c = JSON.parse(JSON.stringify(cases.find(x => x.id === id)));
    c.mentions.filter(m => gone.has(m.id)).forEach(m => blobs.push(...photoIds('mention', m.data)));
    c.mentions = c.mentions.filter(m => !gone.has(m.id));
    if (c.orphan && !c.mentions.length) remove.push(id); else { c.updated = Date.now(); delete c.batch; save.push(c); }
  }
  await commitCases(save, remove); await dropBlobs(blobs);
  toast(one ? 'تم الحذف' : `تم حذف ${rows.length}`, 'del'); return true;
}

/* ===== تعديل جماعي ===== */
async function bulkEdit(rows) {
  const fields = live('person').filter(f => !['photo', 'images', 'list', 'calc'].includes(f.type) && f.k !== 'name');
  let f = fields.find(x => x.k === 'status') || fields[0], value = '';
  const area = h('div');
  const input = () => {
    value = '';
    area.replaceChildren(f.type === 'select' ? h('select', { onchange: e => value = e.target.value }, ['', ...optionsOf(f)].map(o => h('option', { value: o }, o || '— اختر —')))
      : h('input', { type: 'text', placeholder: f.type === 'date' ? 'مثال: 18/7/1448' : 'القيمة الجديدة', oninput: e => value = e.target.value }));
  };
  input();
  const body = h('div', null, h('select', { onchange: e => { f = fields.find(x => x.k === e.target.value); input(); } }, fields.map(x => h('option', { value: x.k, selected: x === f ? '' : null }, x.label))), h('div', { class: 'row' }, area));
  area.className = 'g';
  if (!await dialog({ title: `تعديل ${rows.length} اسم`, text: 'اختر الحقل والقيمة الجديدة', body, buttons: [['تطبيق', () => true], ['إلغاء', null, 's']] })) return false;
  if (!clean(value)) return toast('اكتب القيمة أو اخترها', 'warn');
  let v = clean(value);
  if (f.type === 'date') { v = parseDate(v); if (!v) return toast('التاريخ غير صحيح', 'warn'); }
  else if (f.type === 'multi') v = [v];
  else if (f.type === 'num') v = latin(v);
  const byCase = new Map();
  for (const { c, a } of rows) { if (!byCase.has(c.id)) byCase.set(c.id, new Set()); byCase.get(c.id).add(a.n); }
  const save = [];
  for (const [id, set] of byCase) {
    const c = JSON.parse(JSON.stringify(cases.find(x => x.id === id)));
    for (const a of c.accused.filter(x => set.has(x.n))) { a.data[f.k] = JSON.parse(JSON.stringify(v)); if (f.k === 'arrive') a.data._arrive = 'manual'; derive(a.data); }
    c.updated = Date.now(); delete c.batch; save.push(c);
  }
  await commitCases(save); cacheGen++;
  toast(`تم تعديل ${rows.length} اسم`, 'ok'); return true;
}

/* تصدير Excel للأسماء الظاهرة أو المحددة فقط */
function exportRows(rows) {
  const byCase = new Map();
  for (const { c, a } of rows) { if (!byCase.has(c.id)) byCase.set(c.id, { c, set: new Set() }); byCase.get(c.id).set.add(a.n); }
  return doExport([...byCase.values()].map(({ c, set }) => ({ ...c, accused: c.accused.filter(a => set.has(a.n)), mentions: c.mentions.filter(m => set.has(m.by)) })));
}

/* ===== التهيئة الكاملة ===== */
async function resetScreen() {
  if (!isAdmin()) return;
  view = 'reset';
  let all_ = false;
  const pass = h('input', { type: 'password', placeholder: 'كلمة سرك للتأكيد' });
  show(top_('تهيئة التطبيق', moreScreen),
    h('div', { class: 'card warn' }, h('b', null, 'حذف نهائي لا يمكن التراجع عنه'), h('div', { class: 'hint' }, 'خذ نسخة احتياطية أولاً إن كنت قد تحتاج البيانات.'), h('div', { class: 'row' }, btn('أخذ نسخة احتياطية', backupScreen, 's g'))),
    h('div', { class: 'card' },
      h('label', { class: 'check' }, h('input', { type: 'radio', name: 'r', checked: true, onchange: () => all_ = false }), 'حذف البيانات فقط: القضايا والمرجعية (يبقى المستخدمون والحقول والقوالب)'),
      h('label', { class: 'check' }, h('input', { type: 'radio', name: 'r', onchange: () => all_ = true }), 'تهيئة كاملة (كأن التطبيق جديد)'),
      h('div', { class: 'row' }, pass),
      h('div', { class: 'row' }, btn('حذف نهائي', async () => {
        try { await unwrap(user, pass.value); } catch (_) { return toast('لم يتم: كلمة السر غير صحيحة', 'bad'); }
        if (!await ask('تأكيد أخير', all_ ? 'سيُحذف كل شيء بما فيه الحسابات.' : `ستُحذف كل البيانات (${cases.length + refs.length} سجل).`, 'نعم، احذف', 'del')) return;
        if (all_) {
          await run(STORES, 'readwrite', t => STORES.forEach(s => t.objectStore(s).clear()));
          location.reload(); return;
        }
        counters = {};
        await saveConfig();
        await run(['meta', 'cases', 'blobs'], 'readwrite', t => { t.objectStore('cases').clear(); t.objectStore('blobs').clear(); t.objectStore('meta').delete('lastImport'); t.objectStore('meta').delete('backed'); });
        cases = []; refs = []; query = ''; filters.people = {}; filters.mentions = {};
        toast('تم حذف كل البيانات', 'del'); home();
      }, 'd g'))));
}

/* ===== إدارة الحقول: حذف، تغيير النوع، نقل ===== */
function fieldHolders(scope) {
  if (scope === 'case') return cases.map(c => ({ c, data: c.shared }));
  return cases.flatMap(c => (scope === 'person' ? c.accused : c.mentions).map(x => ({ c, data: x.data })));
}
async function saveTouched(set) {
  const list = [...set];
  list.forEach(c => { c.updated = Date.now(); delete c.batch; });
  const rows = [];
  for (const c of list) rows.push(await sealCase(c));
  cacheGen++;
  const config = { id: 'config', ...await sealJSON(KEY, { fields: cfg, counters }) };
  await run(['meta', 'cases'], 'readwrite', t => { t.objectStore('meta').put(config); rows.forEach(r => t.objectStore('cases').put(r)); });
}
function forgetInTemplates(id, replacement) {
  if (!cfg.report) return;
  for (const t of cfg.report.templates) for (const key of ['fields', 'mfields']) t[key] = replacement ? t[key].map(x => x === id ? replacement : x) : t[key].filter(x => x !== id);
}
const fieldId = (scope, k) => ({ case: 'c:', person: 'p:', mention: 'm:' })[scope] + k;
async function deleteField(scope, f) {
  const holders = fieldHolders(scope), used = holders.filter(x => { const v = x.data[f.k]; return v && (!Array.isArray(v) || v.length); });
  if (!await ask('حذف حقل', `حذف «${f.label}» نهائياً؟\n${used.length ? `ستُحذف معه بيانات ${used.length} سجل.` : 'لا توجد فيه بيانات.'}`, 'حذف', 'del')) return;
  const touched = new Set(), blobs = [];
  for (const x of holders) if (x.data[f.k] !== undefined) {
    const v = x.data[f.k];
    if (v && f.type === 'photo') blobs.push(v.o, v.c);
    if (v && f.type === 'images') v.forEach(y => blobs.push(y.id));
    delete x.data[f.k]; touched.add(x.c);
  }
  cfg[scope] = cfg[scope].filter(x => x !== f);
  forgetInTemplates(fieldId(scope, f.k));
  await saveTouched(touched); await dropBlobs(blobs);
  toast('تم حذف الحقل', 'del'); fieldsScreen();
}
function convertValue(old, type, v) {
  const s = textOf(old, v);
  if (!s) return { value: type === 'multi' ? [] : '' };
  if (type === 'date') { const d = old.type === 'date' ? v : parseDate(s); return d && d.h ? { value: d } : { value: { raw: s }, bad: true }; }
  if (type === 'num') { const n = latin(s).replace(/,/g, ''); return /^-?\d+(\.\d+)?$/.test(n) ? { value: n } : { value: s, bad: true }; }
  if (type === 'multi') return { value: s.split(/\n|،|,/).map(clean).filter(Boolean) };
  if (type === 'long') return { value: s };
  return { value: s.replace(/\n/g, '، ') };
}
async function changeType(scope, f) {
  if (['photo', 'images'].includes(f.type)) return toast('لا يمكن تغيير نوع حقل الصور', 'warn');
  let type = f.type === 'text' ? 'select' : 'text';
  const options = ['text', 'long', 'num', 'date', 'select', 'multi'].filter(t => t !== f.type);
  const body = h('select', { onchange: e => type = e.target.value }, options.map(t => h('option', { value: t, selected: t === type ? '' : null }, TYPES[t])));
  if (!options.includes(type)) type = options[0];
  if (!await dialog({ title: `تغيير نوع «${f.label}»`, text: `النوع الحالي: ${TYPES[f.type]}`, body, buttons: [['متابعة', () => true], ['إلغاء', null, 's']] })) return;
  const holders = fieldHolders(scope).filter(x => x.data[f.k] !== undefined);
  const results = holders.map(x => ({ x, ...convertValue(f, type, x.data[f.k]) }));
  const bad = results.filter(r => r.bad).length;
  let list = [];
  if (type === 'select') {
    list = [...new Set(results.map(r => r.value).filter(Boolean))];
    if (list.length > 100) return tell('قيم كثيرة', `في الحقل ${list.length} قيمة مختلفة، ولا تصلح قائمة اختيار.`);
    const t = await askText('خيارات القائمة', [...new Set([...list, ...(f.options || [])])].join('، '), 'افصل بفاصلة. القيم الحالية مضافة.');
    if (t === null) return;
    list = t.split(/[,،]/).map(clean).filter(Boolean);
  }
  if (bad && !await ask('قيم لا تتحول', `${bad} قيمة لا تصلح للنوع الجديد. ستبقى كما هي لتصححها.`, 'متابعة')) return;
  const touched = new Set();
  results.forEach(r => { r.x.data[f.k] = r.value; touched.add(r.x.c); });
  f.type = type; delete f.options; delete f.cols;
  if (type === 'select') f.options = list;
  await saveTouched(touched); toast('تم تغيير النوع', 'ok'); fieldsScreen();
}
async function moveScope(scope, f) {
  const to = scope === 'case' ? 'person' : 'case';
  if (to === 'case' && ['photo', 'images', 'list'].includes(f.type)) return toast('هذا النوع لا يصلح للبيانات المشتركة', 'warn');
  if (!await ask('نقل الحقل', to === 'person' ? `نقل «${f.label}» ليصبح خاصاً بكل متهم؟ تُنسخ قيمته إلى أصحاب كل قضية.` : `نقل «${f.label}» إلى المشتركة؟ إن اختلفت القيمة بين متهمي قضية فستُجمع كلها في نص واحد.`, 'نقل', 'info')) return;
  const touched = new Set();
  for (const c of cases) {
    if (to === 'person') {
      const v = c.shared[f.k];
      if (v === undefined || !c.accused.length) continue;
      c.accused.forEach(a => a.data[f.k] = JSON.parse(JSON.stringify(v))); delete c.shared[f.k];
    } else {
      const values = c.accused.map(a => a.data[f.k]).filter(v => v !== undefined && textOf(f, v));
      if (!values.length) continue;
      const texts = [...new Set(values.map(v => textOf(f, v)))];
      c.shared[f.k] = texts.length === 1 ? values[0] : f.type === 'multi' ? values.flat() : f.type === 'date' ? { raw: texts.join('، ') } : texts.join('، ');
      c.accused.forEach(a => delete a.data[f.k]);
    }
    touched.add(c);
  }
  cfg[scope] = cfg[scope].filter(x => x !== f); cfg[to].push(f);
  forgetInTemplates(fieldId(scope, f.k), fieldId(to, f.k));
  await saveTouched(touched); toast('تم نقل الحقل', 'ok'); fieldsScreen();
}
