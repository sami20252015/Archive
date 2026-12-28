'use strict';
/* وضع المتهم، المدد، وترقية البيانات الأقدم */
const STATUS = ['رهن الإجراءات', 'محال', 'مفرج', 'مفرج بالضمان', 'عائد من جهة الإحالة', 'فار'];
const ROLES = ['مشترك', 'مرتبط'];
const ARREST_KEYS = ['adate', 'arrive', 'aorg', 'aplace', 'ref', 'rdate', 'rno'];
const FUGITIVE_HIDE = [...ARREST_KEYS, 'backdate', 'reldate', 'dur1', 'dur2', 'dur3'];
/* تعتمد عليها الأداة: تُسمّى من جديد ولا تُحذف ولا يتغير نوعها */
const SYSTEM = ['name', 'cdate', 'status', 'role', 'adate', 'arrive', 'rdate', 'backdate', 'reldate', 'dur1', 'dur2', 'dur3'];
const asList = v => Array.isArray(v) ? v : v ? [String(v)] : [];

const dayNo = v => v && v.g ? Math.round(Date.parse(v.g) / 864e5) : null;
const todayNo = () => { const d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };
const released = s => s === 'مفرج' || s === 'مفرج بالضمان';

/* يحوّل الوضع تلقائياً عند توفر التاريخ، ولا يغيّر «فار» */
function autoStatus(d) {
  const s = d.status || '';
  if (s === 'فار') return;
  if (d.reldate && d.reldate.g) { if (!released(s)) d.status = 'مفرج'; }
  else if (d.backdate && d.backdate.g) { if (['', 'رهن الإجراءات', 'محال'].includes(s)) d.status = 'عائد من جهة الإحالة'; }
  else if (d.rdate && d.rdate.g) { if (['', 'رهن الإجراءات'].includes(s)) d.status = 'محال'; }
  else if (d.adate && d.adate.g && !s) d.status = 'رهن الإجراءات';
}
function durations(d) {
  const out = { dur1: '', dur2: '', dur3: '' };
  if (d.status === 'فار') return out;
  const a = dayNo(d.adate), r = dayNo(d.rdate), b = dayNo(d.backdate), x = dayNo(d.reldate), now = todayNo();
  const show = (from, to, running, extra = 0) => { const n = to - from + extra; return n < 0 ? 'راجع التواريخ' : `${n} يوم${running ? ' (جارٍ)' : ''}`; };
  if (a !== null) {
    if (r !== null) out.dur1 = show(a, r, false, 1);
    else if (x !== null) out.dur1 = show(a, x, false, 1);
    else if (!d.status || d.status === 'رهن الإجراءات') out.dur1 = show(a, now, true, 1);
  }
  if (r !== null) {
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

  const known = { 'مفرج عنه': 'مفرج', 'بضمانة': 'مفرج بالضمان', 'فار': 'فار' };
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
  const fugitive = data.status === 'فار';
  for (const k of FUGITIVE_HIDE) { const el = box.querySelector(`[data-k="${k}"]`); if (el) el.hidden = fugitive; }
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
