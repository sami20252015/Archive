'use strict';
/* وضع المتهم، المدد، وترقية البيانات الأقدم */
const STATUS = ['رهن الإجراءات', 'محال', 'مفرج بالضمان', 'عائد من جهة الإحالة', 'فار'];
const ROLES = ['مشترك', 'مرتبط'];
const ARREST_KEYS = ['adate', 'arrive', 'aorg', 'aplace', 'ref', 'rdate', 'rno'];
const RELEASE_KEYS = ['reldate', 'dur3', 'stage', 'rorder', 'rby', 'guarantors', 'bailimg', 'relnotes'];
/* كل ما يخص حركة المتهم في قضية بعينها */
const FUGITIVE_HIDE = [...ARREST_KEYS, 'backdate', 'dur1', 'dur2', ...RELEASE_KEYS, 'hist'];
/* ما يُنقل إلى سجل الحركة عند إعادة الضبط (صور الضمانة تبقى متراكمة) */
const MOVE_KEYS = ['status', ...ARREST_KEYS, '_arrive', 'backdate', 'reldate', 'dur1', 'dur2', 'dur3', 'stage', '_stage', 'rorder', 'rby', 'guarantors', 'relnotes'];
/* تعتمد عليها الأداة: تُسمّى من جديد ولا تُحذف ولا يتغير نوعها */
const SYSTEM = ['name', 'cdate', 'status', 'role', 'adate', 'arrive', 'rdate', 'backdate', 'reldate', 'dur1', 'dur2', 'dur3', 'stage', 'hist'];
const asList = v => Array.isArray(v) ? v : v ? [String(v)] : [];

const dayNo = v => v && v.g ? Math.round(Date.parse(v.g) / 864e5) : null;
const todayNo = () => { const d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };
const released = s => s === 'مفرج بالضمان';
const neverHeld = d => d.status === 'فار' && dayNo(d.adate) === null && dayNo(d.reldate) === null && !(d._history || []).length;
const hasRelease = d => released(d.status) || RELEASE_KEYS.some(k => !['dur3', 'stage', 'bailimg'].includes(k) && d[k] && (!Array.isArray(d[k]) || d[k].length) && (k !== 'reldate' || d[k].g || d[k].raw));
function releaseStage(d) {
  const a = dayNo(d.adate), r = dayNo(d.rdate), b = dayNo(d.backdate), x = dayNo(d.reldate);
  if (x === null) return '';
  if (b !== null && x >= b) return 'بعد العودة من الإحالة';
  if (r !== null && r <= x) return 'من جهة الإحالة';
  return a !== null || r !== null ? 'من رهن الإجراءات' : '';
}
/* تُحدَّد من التواريخ، وإن نقصت بقي ما حدده المستخدم يدوياً */
function setStage(d) {
  if (!released(d.status) && dayNo(d.reldate) === null) { if (d.stage) d.stage = ''; delete d._stage; return; }
  const s = releaseStage(d);
  if (s) { d.stage = s; d._stage = 'auto'; }
  else if (d._stage === 'auto' || !d.stage) { d.stage = 'غير محدد'; delete d._stage; }
}
function moveText(m, i) {
  const t = (label, v) => v && (v.g || v.raw) ? `${label} ${dateText(v)}` : '';
  return `الحركة ${i + 1}: ` + [t('ضُبط', m.adate), t('أُحيل', m.rdate), m.ref ? `إلى ${m.ref}` : '', t('عاد', m.backdate), t('أُفرج', m.reldate), m.stage,
    m.dur1 ? `رهن الإجراءات ${m.dur1}` : '', m.dur2 ? `في جهة الإحالة ${m.dur2}` : '', m.dur3 ? `بعد العودة ${m.dur3}` : '',
    asList(m.guarantors).length ? 'الضامن: ' + asList(m.guarantors).map(g => Array.isArray(g) ? g.filter(Boolean).join(' - ') : g).join('، ') : '',
    m.rorder ? `أمر ${m.rorder}` : '', m.rby || '', m.relnotes || ''].filter(Boolean).join(' • ');
}

/* يحوّل الوضع تلقائياً عند توفر التاريخ، ولا يغيّر «فار» */
function autoStatus(d) {
  if (d.status === 'مفرج' || d.status === 'مفرج عنه') d.status = 'مفرج بالضمان';
  const s = d.status || '';
  if (s === 'فار') return;
  if (d.reldate && d.reldate.g) { if (!released(s)) d.status = 'مفرج بالضمان'; }
  else if (d.backdate && d.backdate.g) { if (['', 'رهن الإجراءات', 'محال'].includes(s)) d.status = 'عائد من جهة الإحالة'; }
  else if (d.rdate && d.rdate.g) { if (['', 'رهن الإجراءات'].includes(s)) d.status = 'محال'; }
  else if (d.adate && d.adate.g && !s) d.status = 'رهن الإجراءات';
}
function durations(d) {
  const out = { dur1: '', dur2: '', dur3: '' };
  if (neverHeld(d)) return out;
  const a = dayNo(d.adate), r = dayNo(d.rdate), b = dayNo(d.backdate), x = dayNo(d.reldate), now = todayNo();
  const show = (from, to, running, extra = 0) => { const n = to - from + extra; return n < 0 ? 'راجع التواريخ' : `${n} يوم${running ? ' (جارٍ)' : ''}`; };
  const early = x !== null && r !== null && b === null && r > x; /* أُفرج ثم أُحيل الملف لاحقاً */
  if (a !== null) {
    if (early) out.dur1 = show(a, x, false, 1);
    else if (r !== null) out.dur1 = show(a, r, false, 1);
    else if (x !== null) out.dur1 = show(a, x, false, 1);
    else if (!d.status || d.status === 'رهن الإجراءات') out.dur1 = show(a, now, true, 1);
  }
  if (r !== null && !early) {
    if (b !== null) out.dur2 = show(r, b);
    else if (x !== null) out.dur2 = show(r, x);
    else if (d.status === 'محال') out.dur2 = show(r, now, true);
  }
  if (b !== null) {
    if (x !== null) out.dur3 = show(b, x);
    else if (d.status === 'عائد من جهة الإحالة') out.dur3 = show(b, now, true);
  }
  return out;
}
function derive(data) {
  if (data.adate && data.adate.g && data._arrive !== 'manual') data.arrive = { ...data.adate };
  autoStatus(data);
  Object.assign(data, durations(data));
  setStage(data);
  data.hist = (data._history || []).map(moveText).join('\n');
}
let computedDay = 0;
function deriveCase(c) { c.accused.forEach(a => derive(a.data)); }
function computeAll(force) {
  if (!force && computedDay === todayNo()) return;
  cases.forEach(deriveCase); computedDay = todayNo(); cacheGen++;
}

/* ===== ترقية الأرشيف الأقدم: يُنقل الضبط والإحالة من القضية إلى كل متهم ===== */
async function migrate() {
  if (cfg.schema >= 5) return;
  const fresh = defaultFields().person, moved = [];
  for (const k of ARREST_KEYS) {
    const i = cfg.case.findIndex(f => f.k === k);
    if (i >= 0) moved.push(...cfg.case.splice(i, 1));
  }
  /* تضاف بعد التهمة: الدور، الوضع، ثم الضبط والإحالة */
  const have = new Map([...cfg.person, ...moved].map(f => [f.k, f]));
  const order = ['role', 'status', 'adate', 'arrive', 'aorg', 'aplace', 'ref', 'rdate', 'rno', 'dur1', 'backdate', 'dur2', 'reldate', 'dur3'];
  const arrest = have.get('arrest'), custody = have.get('custody');
  const block = order.map(k => have.get(k) || fresh.find(f => f.k === k));
  if (arrest) block[order.indexOf('arrive')] = { ...arrest, k: 'arrive', label: arrest.label === 'تاريخ القبض' ? 'تاريخ الإيصال' : arrest.label, off: false };
  const rest = cfg.person.filter(f => !order.includes(f.k) && f.k !== 'arrest');
  const at = rest.findIndex(f => f.k === 'charge');
  rest.splice(at < 0 ? rest.length : at + 1, 0, ...block);
  cfg.person = rest;
  if (custody) custody.off = true;

  const known = { 'مفرج عنه': 'مفرج بالضمان', 'بضمانة': 'مفرج بالضمان', 'فار': 'فار' };
  const changed = [];
  for (const c of cases) {
    for (const a of c.accused) {
      const d = a.data;
      if (d.custody && known[d.custody] && !d.status) d.status = known[d.custody];
      if (!d.role) d.role = 'مشترك';
      if (d.arrest !== undefined) { d.arrive = d.arrest; d._arrive = 'manual'; delete d.arrest; }
      if (d.status !== 'فار') for (const k of ARREST_KEYS) if (d[k] === undefined && c.shared[k] !== undefined) d[k] = JSON.parse(JSON.stringify(c.shared[k]));
      derive(d);
    }
    /* القضية التي كل أصحابها فارون تبقى بياناتها القديمة محفوظة ولا تُمسح */
    if (c.accused.some(a => a.data.status !== 'فار')) for (const k of ARREST_KEYS) delete c.shared[k];
    if (c.accused.length) changed.push(c);
  }
  if (cfg.report) {
    const fix = id => id === 'p:arrest' ? 'p:arrive' : ARREST_KEYS.includes(id.slice(2)) && id.startsWith('c:') ? 'p:' + id.slice(2) : id;
    cfg.report.templates.forEach(t => t.fields = t.fields.map(fix));
  }
  cfg.schema = 5;
  const rows = [];
  for (const c of changed) rows.push(await sealCase(c));
  const config = { id: 'config', ...await sealJSON(KEY, { fields: cfg, counters }) };
  await run(['meta', 'cases'], 'readwrite', t => { t.objectStore('meta').put(config); rows.forEach(r => t.objectStore('cases').put(r)); });
}

/* خانات المتهم داخل المحرر: تُحدَّث دون إعادة رسم حتى لا يضيع المؤشر */
function syncPerson(box, data) {
  derive(data);
  const never = neverHeld(data), rel = hasRelease(data);
  for (const k of FUGITIVE_HIDE) {
    const el = box.querySelector(`[data-k="${k}"]`); if (!el) continue;
    el.hidden = k === 'hist' ? !data.hist : RELEASE_KEYS.includes(k) ? !(rel || (k === 'bailimg' && asList(data[k]).length)) : never;
  }
  const stage = box.querySelector('[data-k=stage] select'); if (stage) stage.value = data.stage || '';
  const hist = box.querySelector('[data-k=hist] .calc'); if (hist) { hist.textContent = data.hist; hist.style.whiteSpace = 'pre-line'; }
  const status = box.querySelector('[data-k=status] select'); if (status) status.value = data.status || '';
  const arrive = box.querySelector('[data-k=arrive] input');
  if (arrive && arrive !== document.activeElement && data.arrive && data.arrive.h) { arrive.value = data.arrive.src === 'g' ? data.arrive.g : data.arrive.h; arrive.closest('[data-k]').querySelector('.hint').textContent = dateText(data.arrive); }
  for (const k of ['dur1', 'dur2', 'dur3']) { const el = box.querySelector(`[data-k=${k}] .calc`); if (el) el.textContent = data[k] || '—'; }
}
async function applyToOthers(a) {
  const others = ed.c.accused.filter(x => x !== a && x.data.role !== 'مرتبط' && x.data.status !== 'فار');
  if (!others.length) return toast('لا يوجد متهم مشترك آخر', 'warn');
  if (!await ask('تطبيق على البقية', `نسخ الوضع وبيانات الضبط والإحالة إلى: ${others.map(x => x.data.name || 'بلا اسم').join('، ')}؟\nلا يشمل المرتبطين ولا الفارين.`, 'تطبيق', 'info')) return;
  for (const x of others) {
    for (const k of [...ARREST_KEYS, 'status', 'backdate', 'reldate', '_arrive']) if (a.data[k] !== undefined && a.data[k] !== '') x.data[k] = JSON.parse(JSON.stringify(a.data[k]));
    derive(x.data);
  }
  ed.dirty = true; toast('تم التطبيق على البقية', 'ok');
}

async function rearrest(a) {
  const d = a.data;
  if (!await ask('إعادة ضبط', 'تُحفظ الحركة الحالية (الضبط والإحالة والإفراج والضامن) في «سجل الحركة»، وتُفرَّغ الخانات لإدخال الضبط الجديد.', 'متابعة', 'info')) return;
  const snap = {};
  for (const k of MOVE_KEYS) if (d[k] !== undefined) { snap[k] = JSON.parse(JSON.stringify(d[k])); delete d[k]; }
  (d._history = d._history || []).push(snap);
  d.status = 'رهن الإجراءات'; derive(d); ed.dirty = true; editor(); toast('أدخل تاريخ الضبط الجديد', 'info');
}
async function undoRearrest(a) {
  const d = a.data;
  if (!await ask('تراجع', 'تعود آخر حركة محفوظة، وتُمسح خانات الضبط الحالية.', 'تراجع', 'warn')) return;
  for (const k of MOVE_KEYS) delete d[k];
  Object.assign(d, d._history.pop()); derive(d); ed.dirty = true; editor();
}

/* الضامن المتكرر: يطابق بالهاتف أو الرقم الوطني أو الاسم */
const guarantorKeys = g => { const [n, p, id] = Array.isArray(g) ? g : [g]; return [n && 'n' + norm(n), p && 'p' + latin(clean(p)).replace(/\D/g, ''), id && 'i' + latin(clean(id))].filter(k => k && k.length > 3); };
function guarantorGroups() {
  const map = new Map();
  for (const c of cases) for (const a of c.accused) for (const g of asList(a.data.guarantors)) for (const k of guarantorKeys(g)) {
    if (!map.has(k)) map.set(k, { name: (Array.isArray(g) ? g[0] : g) || '', rows: new Map() });
    map.get(k).rows.set(c.id + ':' + a.n, { c, a });
  }
  const seen = new Set();
  return [...map.values()].filter(x => {
    if (new Set([...x.rows.values()].map(r => r.a.pid)).size < 2) return false;
    const id = [...x.rows.keys()].sort().join(); if (seen.has(id)) return false; seen.add(id); return true;
  });
}
function releaseNotes(a) {
  const d = a.data, out = [], x = dayNo(d.reldate), ad = dayNo(d.adate), r = dayNo(d.rdate), b = dayNo(d.backdate);
  if (released(d.status) && x === null) out.push('مفرج عنه دون تاريخ إفراج');
  if (x !== null && ad !== null && x < ad) out.push('تاريخ الإفراج قبل تاريخ الضبط');
  if (b !== null && r !== null && b < r) out.push('تاريخ العودة قبل تاريخ الإحالة');
  const mine = new Set(asList(d.guarantors).flatMap(guarantorKeys));
  if (mine.size) {
    const others = new Set();
    for (const c of cases) for (const o of c.accused) if (o.pid !== a.pid && asList(o.data.guarantors).some(g => guarantorKeys(g).some(k => mine.has(k)))) others.add(o.data.name || 'بلا اسم');
    if (others.size) out.push(`الضامن متكرر، ضمن أيضاً: ${[...others].slice(0, 5).join('، ')}`);
  }
  return out;
}
function guarantorScreen() {
  view = 'guarantors'; ed = null;
  show(top_('الضامنون المتكررون', home), ...guarantorGroups().map(g => h('div', { class: 'card' }, h('b', null, g.name),
    [...g.rows.values()].map(({ c, a }) => h('div', { class: 'row', onclick: () => edit(c, 2, c.accused.indexOf(a), guarantorScreen) }, h('span', { class: 'g' }, a.data.name || '(بلا اسم)'), h('span', { class: 'pill' }, c.no ? '\u200E' + c.no : 'مسودة'))))), nav('home'));
}
