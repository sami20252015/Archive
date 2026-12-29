'use strict';
/* الروابط، البيانات المرجعية، التنبيهات، وسجل الشخص */

/* ===== الروابط ===== */
function asUrl(v) {
  const s = latin(clean(v)); if (!s) return '';
  const xy = s.match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,،]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (xy) return `https://maps.google.com/?q=${xy[1]},${xy[2]}`;
  if (/^https?:\/\/\S+$/i.test(s) || /^geo:-?[\d.]+,-?[\d.]+\S*$/i.test(s)) return s;
  if (/^(www\.|maps\.)\S+\.\S+$|^[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|net|org|gl|app|me|ye)(\/\S*)?$/i.test(s)) return 'https://' + s;
  return '';
}
async function openLink(value) {
  const url = asUrl(value);
  if (!url) return toast('الرابط غير صحيح', 'warn');
  if (!await ask('فتح رابط خارجي', `${url.slice(0, 120)}\nصاحب الموقع قد يعرف عنوان اتصالك ووقت الزيارة.`, 'فتح', 'warn')) return;
  h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', referrerpolicy: 'no-referrer' }).click();
}
function linkControl(data, f, set) {
  const input = h('input', { type: 'text', class: 'g', dir: 'ltr', inputmode: 'url', autocapitalize: 'none', placeholder: 'https://… أو 15.35,44.20', value: data[f.k] || '', oninput: e => set(e.target.value) });
  return h('div', null, h('div', { class: 'row' }, input, btn('فتح', () => openLink(input.value), 's x')),
    h('div', { class: 'row' }, btn('📍 موقعي الحالي', () => {
      if (!navigator.geolocation) return toast('تحديد الموقع غير متاح', 'warn');
      toast('جاري تحديد الموقع…', 'info');
      navigator.geolocation.getCurrentPosition(p => { input.value = `https://maps.google.com/?q=${p.coords.latitude.toFixed(6)},${p.coords.longitude.toFixed(6)}`; set(input.value); toast('تم تحديد الموقع', 'ok'); },
        () => toast('تعذر تحديد الموقع: فعّل GPS واسمح بالإذن', 'bad'), { enableHighAccuracy: true, timeout: 30000 });
    }, 's x')));
}

/* ===== السجلات المرجعية: محفوظة مشفرة مع القضايا، وتُميَّز بالحقل ref ===== */
let refs = [];
const RELIABILITY = ['مؤكد', 'محتمل', 'غير متحقق'];
function defaultRegisters() {
  const people = () => [F('name', 'الاسم', 'text', { fixed: true }), F('phones', 'الهواتف', 'multi'), F('info', 'المعلومات والتحريات', 'long'), F('location', 'الموقع', 'link'),
    F('photo', 'الصورة', 'photo'), F('images', 'صور أخرى', 'images'), F('source', 'المصدر'), F('trust', 'درجة الموثوقية', 'select', { options: [...RELIABILITY] })];
  return [{ id: 'merchants', name: 'التجار', fields: people() }, { id: 'smugglers', name: 'المهربين', fields: people() },
    { id: 'agencies', name: 'الجهات', fields: [F('name', 'اسم الجهة', 'text', { fixed: true }), F('phones', 'الهواتف', 'multi'), F('location', 'الموقع', 'link'), F('notes', 'ملاحظات', 'long')] }];
}
const registers = () => cfg.registers || [];
const canRef = () => user.role === 'admin' || !!user.canRef;
const regFields = r => r.fields.filter(f => !f.off);
const refsOf = id => refs.filter(x => x.ref === id);
const sealRef = async r => ({ id: r.id, ...await sealJSON(KEY, r) });
async function putRefs(save, remove = []) {
  const rows = [];
  for (const r of save) rows.push(await sealRef(r));
  await run('cases', 'readwrite', t => { const s = t.objectStore('cases'); rows.forEach(x => s.put(x)); remove.forEach(id => s.delete(id)); });
  const gone = new Set([...remove, ...save.map(r => r.id)]);
  refs = [...save, ...refs.filter(r => !gone.has(r.id))];
}
const refPhotoIds = (reg, data) => { const ids = []; for (const f of reg.fields) { const v = data[f.k]; if (v && f.type === 'photo') ids.push(v.o, v.c); if (v && f.type === 'images') v.forEach(x => ids.push(x.id)); } return ids; };

/* خيارات القوائم المغذاة من سجل مرجعي */
function optionsOf(f) {
  const own = f.options || [];
  if (!f.source) return own;
  const reg = registers().find(r => r.id === f.source.reg), field = reg && reg.fields.find(x => x.k === f.source.key);
  if (!field) return own;
  return [...new Set([...own, ...refsOf(reg.id).flatMap(r => textOf(field, r.data[field.k]).split('\n')).filter(Boolean)])].sort((a, b) => a.localeCompare(b, 'ar'));
}

/* ===== التنبيه عند مطابقة المرجعية ===== */
let refIndex = null, refIndexFor = null;
const phoneKeys = v => (latin(Array.isArray(v) ? v.flat().join(' | ') : String(v || '')).match(/\d[\d ]{5,}\d/g) || []).map(x => x.replace(/ /g, '').slice(-9)).filter(x => x.length >= 7);
function indexRefs() {
  if (refIndexFor === refs) return refIndex;
  const phones = new Map(), names = new Map();
  for (const r of refs) {
    const reg = registers().find(x => x.id === r.ref); if (!reg) continue;
    const name = norm(r.data.name); if (name.split(' ').length >= 2) names.set(name, r);
    for (const f of reg.fields) if (['multi', 'list', 'num'].includes(f.type) || /phone/.test(f.k)) for (const p of phoneKeys(r.data[f.k])) phones.set(p, r);
  }
  refIndexFor = refs;
  return refIndex = { phones, names };
}
function refMatches(data) {
  if (!canRef() || !refs.length) return [];
  const { phones, names } = indexRefs(), out = new Map();
  const n = norm(data.name); if (names.has(n)) out.set(names.get(n), 'الاسم مطابق');
  for (const [k, v] of Object.entries(data)) if (/phone|nums/.test(k) || (cfg.person.find(f => f.k === k) || {}).type === 'list') for (const p of phoneKeys(v)) if (phones.has(p)) out.set(phones.get(p), `الرقم ${p}`);
  return [...out].map(([r, why]) => ({ r, why, reg: registers().find(x => x.id === r.ref) }));
}
function refWarnings(data) {
  return refMatches(data).map(m => h('div', { class: 'sug ref' }, h('div', null, h('span', null, h('b', null, `⚠ وارد في سجل «${m.reg.name}»`), h('br'), `${m.r.data.name || ''} — ${m.why}`),
    btn('عرض', () => refPeek(m), 'x'))));
}
/* عرض سريع دون مغادرة ما تعمل عليه */
function refPeek({ r, reg }) {
  dialog({ title: r.data.name || reg.name, text: reg.name, body: h('table', { class: 'kv', style: 'text-align:right' }, regFields(reg).filter(f => textOf(f, r.data[f.k])).map(f => h('tr', null, h('th', null, f.label), h('td', null, textOf(f, r.data[f.k]))))), buttons: [['إغلاق', true]] });
}

/* ===== شاشات المرجعية ===== */
function registersScreen() {
  if (!canRef()) return toast('ليس لديك صلاحية', 'warn');
  view = 'registers'; ed = null;
  show(top_('البيانات المرجعية', home),
    registers().map(r => h('button', { type: 'button', class: 'menu', onclick: () => { query = ''; registerScreen(r.id); } }, h('span', { class: 'tc c5' }, icon('folder')), h('span', { class: 'g' }, h('b', null, r.name), h('small', null, `${refsOf(r.id).length} سجل`)))),
    isAdmin() ? h('div', { class: 'row' }, btn('➕ سجل مرجعي جديد', async () => {
      const name = clean(await askText('اسم السجل الجديد', '', 'مثال: المواقع، أرقام مهمة') || ''); if (!name) return;
      cfg.registers.push({ id: 'r' + uid(), name, fields: [F('name', 'الاسم', 'text', { fixed: true }), F('info', 'المعلومات', 'long')] });
      await saveConfig(); registersScreen(); toast('تم إنشاء السجل، أضف حقوله من «الحقول»', 'ok');
    }, 'g')) : null,
    nav('more'));
}
let regLimit = 50;
function registerScreen(id) {
  const reg = registers().find(r => r.id === id); if (!reg || !canRef()) return registersScreen();
  view = 'register'; ed = null;
  const scope = 'ref:' + id, box = h('div'), bar = h('div');
  filters[scope] = filters[scope] || {};
  let base = [], timer;
  const draw = () => {
    const words_ = norm(query).split(' ').filter(Boolean);
    base = refsOf(id).filter(r => { if (!words_.length) return true; const t = norm(regFields(reg).map(f => textOf(f, r.data[f.k])).join(' ')); return words_.every(w => t.includes(w)); }).map(r => ({ r, data: r.data }));
    const rows = applyFilters(scope, base);
    bar.replaceChildren(filterBar(scope, () => base, draw));
    box.replaceChildren(h('div', { class: 'hint' }, `${rows.length} سجل`),
      rows.length && user.canExport ? h('div', { class: 'row', style: 'margin:0 0 10px' }, btn('📄 كشف PDF', () => refReport(reg, rows, 'table'), 's g'), btn('بطاقات PDF', () => refReport(reg, rows, 'card'), 's g'), btn('Excel', () => refExcel(reg, rows), 's g')) : '',
      ...rows.slice(0, regLimit).map(({ r }) => h('div', { class: 'card item', onclick: () => refView(reg, r) }, avatar(r.data),
        h('div', { class: 'g' }, h('b', null, r.data.name || '(بلا اسم)'), h('div', { class: 'hint' }, [asList(r.data.phones).join('، '), r.data.trust].filter(x => typeof x === 'string' && x).join(' • '))),
        isAdmin() ? h('button', { type: 'button', class: 'del', 'aria-label': 'حذف', onclick: async e => { e.stopPropagation(); if (await deleteRefs(reg, [r])) draw(); } }, icon('trash')) : '')),
      rows.length > regLimit ? h('div', { class: 'row' }, btn(`عرض المزيد (${rows.length - regLimit})`, () => { regLimit += 50; draw(); }, 's g')) : '',
      isAdmin() && rows.length ? h('div', { class: 'row' }, btn(`حذف كل النتائج (${rows.length})`, async () => { if (await deleteRefs(reg, rows.map(x => x.r))) draw(); }, 'd g')) : '');
  };
  show(top_(reg.name, registersScreen),
    isAdmin() ? h('div', { class: 'row', style: 'margin:0 0 10px' }, btn('➕ إضافة', () => refEdit(reg, null), 'g'), btn('استيراد', () => refImport(reg), 's'), btn('الحقول', () => regFieldsScreen(reg), 's')) : null,
    h('input', { type: 'text', class: 'search', placeholder: 'ابحث…', value: query, oninput: e => { query = e.target.value; clearTimeout(timer); timer = setTimeout(draw, 250); } }),
    bar, box, nav('more'));
  draw();
}
async function deleteRefs(reg, list) {
  if (!isAdmin()) return false;
  if (!await ask('حذف نهائي', list.length === 1 ? `حذف «${list[0].data.name || 'بلا اسم'}»؟` : `حذف ${list.length} سجل؟`, 'حذف', 'del')) return false;
  await putRefs([], list.map(r => r.id));
  await dropBlobs(list.flatMap(r => refPhotoIds(reg, r.data)));
  toast('تم الحذف', 'del'); return true;
}
function refView(reg, r) {
  view = 'refview'; ed = null;
  const images = h('div', { class: 'wrap' });
  if (r.data.photo) images.append(thumb(r.data.photo.c));
  for (const f of regFields(reg)) if (f.type === 'images') for (const x of r.data[f.k] || []) images.append(thumb(x.id));
  show(top_(reg.name, () => registerScreen(reg.id)),
    h('div', { class: 'card' }, h('h2', null, r.data.name || '(بلا اسم)'), images,
      h('table', { class: 'kv' }, regFields(reg).filter(f => f.k !== 'name' && textOf(f, r.data[f.k])).map(f => h('tr', null, h('th', null, f.label),
        h('td', null, f.type === 'link' && asUrl(r.data[f.k]) ? btn('🔗 فتح الرابط', () => openLink(r.data[f.k]), 's x') : textOf(f, r.data[f.k])))))),
    isAdmin() ? h('div', { class: 'row' }, btn('تعديل', () => refEdit(reg, r), 'g'), btn('حذف', async () => { if (await deleteRefs(reg, [r])) registerScreen(reg.id); }, 'd')) : null);
}
function refEdit(reg, record) {
  if (!isAdmin()) return;
  view = 'refedit';
  const r = record ? JSON.parse(JSON.stringify(record)) : { id: uid(), ref: reg.id, data: {} };
  ed = { c: null, from: () => registerScreen(reg.id), step: 0, dirty: false, added: [], removed: [] };
  const draw = () => show(top_(record ? 'تعديل' : 'إضافة إلى ' + reg.name, leave), regFields(reg).map(f => control(f, r.data, draw)),
    h('div', { class: 'bar' }, btn('حفظ', async () => {
      const bad = regFields(reg).filter(f => f.type === 'date' && r.data[f.k] && r.data[f.k].raw);
      if (bad.length) return toast('صحّح التاريخ: ' + bad.map(f => f.label).join('، '), 'warn');
      if (!clean(r.data.name)) return toast('أدخل الاسم', 'warn');
      tidy(reg.fields, r.data); r.updated = Date.now();
      try { await putRefs([r]); await dropBlobs(ed.removed); ed = null; toast('تم الحفظ', 'ok'); registerScreen(reg.id); }
      catch (e) { toast('لم يتم الحفظ: ' + (e.message || e), 'bad'); }
    })));
  draw(); scrollTo(0, 0);
}

/* استيراد Excel إلى سجل مرجعي */
function refImport(reg) {
  pick('.xlsx', false, async ([file]) => {
    let sheets;
    try { sheets = await readXlsx(await file.arrayBuffer()); } catch (e) { return tell('تعذر قراءة الملف', e.message, 'bad'); }
    if (!sheets.length) return tell('الملف فارغ', 'لا توجد صفوف.');
    refMapping(reg, sheets, 0);
  });
}
function refMapping(reg, sheets, index) {
  view = 'refmapping';
  const rows = sheets[index].rows, at = Math.max(0, rows.findIndex(r => r.filter(Boolean).length >= 2)), head = rows[at], body = rows.slice(at + 1);
  const usable = regFields(reg).filter(f => !['photo', 'images', 'list'].includes(f.type));
  const map = head.map(t => { const hit = usable.find(f => norm(f.label) === norm(t)) || (/^(الاسم|اسم)/.test(clean(t)) && usable.find(f => f.k === 'name')); return hit ? hit.k : t ? '+' : ''; });
  show(top_('مطابقة الأعمدة', () => registerScreen(reg.id)),
    sheets.length > 1 ? h('div', { class: 'chips' }, sheets.map((s, i) => btn(s.name, () => refMapping(reg, sheets, i), i === index ? 'on' : ''))) : null,
    h('div', { class: 'card ok-card' }, `${body.length} صف`),
    head.map((t, i) => h('div', { class: 'card' }, h('label', { class: 'l' }, t || `عمود ${i + 1}`), h('div', { class: 'hint' }, 'مثال: ' + (body.map(r => r[i]).find(Boolean) || '(فارغ)').slice(0, 60)),
      h('select', { onchange: e => map[i] = e.target.value }, [['', '— تجاهل —'], ['+', '➕ حقل جديد بهذا الاسم'], ...usable.map(f => [f.k, f.label])].map(([v, l]) => h('option', { value: v, selected: v === map[i] ? '' : null }, l))))),
    h('div', { class: 'bar' }, btn('استيراد', async () => {
      if (!map.includes('name')) return toast('حدد عمود الاسم أولاً', 'warn');
      const used = map.filter(x => x && x !== '+');
      if (new Set(used).size !== used.length) return toast('اختر حقلاً مختلفاً لكل عمود', 'warn');
      const fields = map.map((k, i) => !k ? null : k === '+' ? F('f' + uid(), head[i] || `عمود ${i + 1}`) : reg.fields.find(f => f.k === k));
      const sig = d => norm(JSON.stringify(reg.fields.map(f => textOf(f, d[f.k]))));
      const fresh = fields.filter((f, i) => f && map[i] === '+');
      const all_ = [...reg.fields, ...fresh];
      const seen = new Set(refsOf(reg.id).map(r => sig(r.data)));
      const out = [], batch = uid(); let skipped = 0;
      for (const row of body) {
        const data = {};
        row.forEach((raw, i) => { if (raw && fields[i]) data[fields[i].k] = fields[i].type === 'link' ? raw : convert(fields[i], raw); });
        if (!clean(data.name) || (!fresh.length && seen.has(sig(data)))) { skipped++; continue; }
        if (!fresh.length) seen.add(sig(data));
        tidy(all_, data);
        out.push({ id: uid(), ref: reg.id, data, batch, updated: Date.now() });
      }
      if (!out.length) return tell('لا يوجد ما يُستورد', 'الصفوف مكررة أو بلا اسم.');
      if (!await ask('استيراد', `سيُضاف ${out.length} سجل${skipped ? `، ويُتجاوز ${skipped} (مكرر أو بلا اسم)` : ''}.`, 'استيراد', 'info')) return;
      try {
        reg.fields.push(...fresh); reg.lastBatch = batch; await saveConfig(); await putRefs(out);
        await tell('تم الاستيراد', `أضيف ${out.length} سجل.`, 'ok'); registerScreen(reg.id);
      } catch (e) { tell('لم يتم الاستيراد', String(e.message || e), 'bad'); }
    }), reg.lastBatch && refs.some(r => r.batch === reg.lastBatch) ? btn('تراجع عن السابق', async () => { if (await deleteRefs(reg, refs.filter(r => r.batch === reg.lastBatch))) registerScreen(reg.id); }, 'd') : null));
  scrollTo(0, 0);
}

/* تصدير المرجعية */
const refChoices = reg => regFields(reg).filter(f => f.type !== 'images').sort((a, b) => (b.type === 'photo') - (a.type === 'photo')).map(f => ({ id: 'r:' + f.k, label: f.label, f }));
async function refExcel(reg, rows) {
  if (!await ask('تصدير Excel', 'الملف المصدّر غير مشفر، احفظه بحرص.', 'تصدير', 'info')) return;
  toast('جاري التصدير…', 'info');
  try {
    const fields = regFields(reg).filter(f => f.type !== 'images'), out = [];
    for (const { data } of rows) {
      const cells = [];
      for (const f of fields) {
        if (f.type === 'photo') { const img = data[f.k] && await readBlob(data[f.k].c); cells.push(img ? { img } : ''); }
        else if (f.type === 'link' && asUrl(data[f.k])) cells.push({ t: 'فتح الرابط', url: asUrl(data[f.k]) });
        else cells.push(textOf(f, data[f.k]).slice(0, LIMIT));
      }
      out.push({ cells });
    }
    download([xlsx([{ name: reg.name.replace(/[\\/?*\[\]:]/g, ' ').slice(0, 31), head: fields.map(f => f.label), rows: out }])], `reference-${stamp()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    toast('تم التصدير', 'ok');
  } catch (e) { toast('تعذر التصدير: ' + (e.message || e), 'bad'); }
}
function refReport(reg, rows, shape) {
  const choices = refChoices(reg);
  const build = () => {
    if (shape === 'table') {
      const L0 = layout(false), plan = columnPlan(L0, choices, rows, L0.width);
      const L = layout(!!plan && (plan.min > L0.width || plan.nat > L0.width * 1.15 || plan.size < 21));
      L.page(); tableSection(L, reg.name, rows, columnPlan(L, choices, rows, L.width)); return L;
    }
    const L = layout(false); L.page();
    for (const row of rows) {
      if (!L.fresh()) L.page();
      heading(L, row.data.name || '(بلا اسم)', 400, true);
      profile(L, row, choices);
      imageGrid(L, regFields(reg).filter(f => f.type === 'images').flatMap(f => row.data[f.k] || []).map(x => x.id));
    }
    return L;
  };
  showPdf(build, reg.name, () => registerScreen(reg.id));
}

/* حقول السجل المرجعي */
function regFieldsScreen(reg) {
  if (!isAdmin()) return;
  view = 'regfields';
  const list = reg.fields, commit = async () => { await saveConfig(); regFieldsScreen(reg); };
  const label = h('input', { type: 'text', placeholder: 'اسم الحقل الجديد' });
  const types = Object.entries(TYPES).filter(([v]) => v !== 'calc');
  const type = h('select', null, types.map(([v, t]) => h('option', { value: v }, t)));
  const extra = h('input', { type: 'text', placeholder: 'للقائمة: الخيارات، وللجدول: الأعمدة (بفاصلة)' });
  const split = s => s.split(/[,،]/).map(clean).filter(Boolean);
  const holders = f => refsOf(reg.id).filter(r => r.data[f.k] !== undefined);
  show(top_('حقول ' + reg.name, () => registerScreen(reg.id)),
    h('div', { class: 'card' }, h('b', null, 'إضافة حقل'), h('div', { class: 'row' }, label), h('div', { class: 'row' }, type), h('div', { class: 'row' }, extra),
      h('div', { class: 'row' }, btn('➕ إضافة', () => {
        const l = clean(label.value), t = type.value, o = split(extra.value);
        if (!l) return toast('اكتب اسم الحقل', 'warn');
        if (t === 'select' && !o.length) return toast('اكتب الخيارات', 'warn');
        list.push(F('f' + uid(), l, t, t === 'select' ? { options: o } : t === 'list' ? { cols: o.length ? o : ['القيمة', 'البيان'] } : {})); commit();
      }, 'g'))),
    list.map((f, i) => h('div', { class: 'card' }, h('div', { class: 'row' }, h('span', { class: 'g' }, h('b', null, f.label), h('div', { class: 'hint' }, TYPES[f.type])),
      btn('▲', () => { if (i) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; commit(); } }, 's x'), btn('▼', () => { if (i < list.length - 1) { [list[i + 1], list[i]] = [list[i], list[i + 1]]; commit(); } }, 's x'),
      btn('تسمية', async () => { const t = clean(await askText('الاسم الجديد', f.label) || ''); if (t) { f.label = t; commit(); } }, 's x')),
      f.k === 'name' ? null : h('div', { class: 'row wrap' },
        ['photo', 'images'].includes(f.type) ? null : btn('تغيير النوع', async () => {
          const options = types.map(x => x[0]).filter(t => !['photo', 'images', 'list', f.type].includes(t));
          let to = options[0];
          if (!await dialog({ title: `تغيير نوع «${f.label}»`, body: h('select', { onchange: e => to = e.target.value }, options.map(t => h('option', { value: t }, TYPES[t]))), buttons: [['تغيير', () => true], ['إلغاء', null, 's']] })) return;
          const changed = holders(f).map(r => { const copy = JSON.parse(JSON.stringify(r)); copy.data[f.k] = to === 'link' ? textOf(f, r.data[f.k]) : convertValue(f, to, r.data[f.k]).value; return copy; });
          if (to === 'select') f.options = [...new Set(changed.map(r => r.data[f.k]).filter(Boolean))]; else delete f.options;
          delete f.cols; f.type = to; await putRefs(changed); commit();
        }, 's x'),
        btn('حذف', async () => {
          const used = holders(f);
          if (!await ask('حذف حقل', `حذف «${f.label}»؟${used.length ? ` ومعه بيانات ${used.length} سجل.` : ''}`, 'حذف', 'del')) return;
          const blobs = [];
          const changed = used.map(r => { const copy = JSON.parse(JSON.stringify(r)); const v = copy.data[f.k]; if (v && f.type === 'photo') blobs.push(v.o, v.c); if (v && f.type === 'images') v.forEach(x => blobs.push(x.id)); delete copy.data[f.k]; return copy; });
          reg.fields = reg.fields.filter(x => x !== f); await saveConfig(); await putRefs(changed); await dropBlobs(blobs); regFieldsScreen(reg);
        }, 'd x')))),
    h('div', { class: 'row' }, btn('تغيير اسم السجل', async () => { const t = clean(await askText('اسم السجل', reg.name) || ''); if (t) { reg.name = t; commit(); } }, 's g'),
      btn('حذف السجل كاملاً', async () => {
        const all_ = refsOf(reg.id);
        if (!await ask('حذف السجل المرجعي', `حذف «${reg.name}» ومعه ${all_.length} سجل؟`, 'حذف', 'del')) return;
        await putRefs([], all_.map(r => r.id)); await dropBlobs(all_.flatMap(r => refPhotoIds(reg, r.data)));
        cfg.registers = cfg.registers.filter(x => x !== reg); await saveConfig(); toast('تم الحذف', 'del'); registersScreen();
      }, 'd g')));
}
/* ربط قائمة اختيار بسجل مرجعي */
async function chooseSource(f) {
  const options = [['', '— بلا مصدر —'], ...registers().flatMap(r => regFields(r).filter(x => !['photo', 'images', 'list', 'link', 'long', 'date'].includes(x.type)).map(x => [r.id + '|' + x.k, `${r.name} ← ${x.label}`]))];
  let value = f.source ? f.source.reg + '|' + f.source.key : '';
  const ok = await dialog({ title: `مصدر قائمة «${f.label}»`, text: 'تظهر قيم السجل المرجعي خياراتٍ في هذا الحقل.', body: h('select', { onchange: e => value = e.target.value }, options.map(([v, l]) => h('option', { value: v, selected: v === value ? '' : null }, l))), buttons: [['حفظ', () => true], ['إلغاء', null, 's']] });
  if (!ok) return;
  if (value) { const [reg, key] = value.split('|'); f.source = { reg, key }; if (f.type !== 'select') { f.type = 'select'; f.options = []; } }
  else delete f.source;
  await saveConfig(); toast('تم الحفظ', 'ok'); fieldsScreen();
}

/* ===== سجل الشخص ===== */
function occurrencesOf(pid) {
  const asAccused = [], asMentioned = [];
  for (const c of cases) {
    for (const a of c.accused) if (a.pid === pid) asAccused.push({ c, a });
    for (const m of c.mentions) if (m.pid === pid) asMentioned.push({ c, m, by: c.accused.find(a => a.n === m.by) });
  }
  const when = x => (x.c.shared.cdate && x.c.shared.cdate.g) || '';
  asAccused.sort((x, y) => when(x).localeCompare(when(y))); asMentioned.sort((x, y) => when(x).localeCompare(when(y)));
  return { asAccused, asMentioned };
}
/* يغيّر هوية أشخاص محددين داخل نسخ من القضايا ثم يحفظها */
async function repid(change) {
  const touched = [];
  for (const c of cases) {
    if (![...c.accused, ...c.mentions].some(x => change(c, x) !== undefined)) continue;
    const copy = JSON.parse(JSON.stringify(c));
    [...c.accused, ...c.mentions].forEach((x, i) => { const pid = change(c, x); if (pid !== undefined) [...copy.accused, ...copy.mentions][i].pid = pid; });
    copy.updated = Date.now(); delete copy.batch; touched.push(copy);
  }
  await commitCases(touched);
}
function personScreen(pid, back = home) {
  view = 'person'; ed = null; computeAll();
  const { asAccused, asMentioned } = occurrencesOf(pid);
  if (!asAccused.length && !asMentioned.length) return back();
  const latest = asAccused.length ? asAccused[asAccused.length - 1].a.data : asMentioned[asMentioned.length - 1].m.data;
  const scope = asAccused.length ? 'person' : 'mention';
  const caseKeys = ['role', 'status', 'charge', 'seized', 'nums', '_arrive', ...FUGITIVE_HIDE];
  const table = (fields, data) => h('table', { class: 'kv' }, fields.filter(f => textOf(f, data[f.k])).map(f => h('tr', null, h('th', null, f.label),
    h('td', null, f.type === 'link' && asUrl(data[f.k]) ? btn('🔗 فتح الرابط', () => openLink(data[f.k]), 's x') : textOf(f, data[f.k])))));
  const said = asAccused.flatMap(({ c, a }) => c.mentions.filter(m => m.by === a.n).map(m => ({ c, m })));
  const again = () => personScreen(pid, back);
  const unlink = x => isAdmin() && asAccused.length + asMentioned.length > 1 ? btn('فك الربط', async () => {
    if (!await ask('فك الربط', 'هذا السجل لشخص آخر؟', 'فك', 'warn')) return;
    const fresh = uid(); await repid((c, y) => c.id === x.c.id && y === (x.a || x.m) ? fresh : undefined); toast('تم فك الربط', 'ok'); again();
  }, 's x') : null;
  show(top_('سجل الشخص', back),
    h('div', { class: 'card' }, h('div', { class: 'row' }, avatar(latest), h('div', { class: 'g' }, h('h2', null, latest.name || '(بلا اسم)'), h('div', { class: 'hint' }, `متهم في ${asAccused.length} • مذكور ${asMentioned.length}`))),
      table(live(scope).filter(f => f.k !== 'name' && !caseKeys.includes(f.k)), latest)),
    refWarnings(latest),
    h('div', { class: 'row' }, user.canExport ? btn('📄 تقرير PDF', () => personReport(pid, again), 'g') : null, btn('ربط بسجل آخر', () => linkPerson(pid, latest, again), 's')),
    asAccused.length ? h('h3', null, 'قضاياه كمتهم') : null,
    asAccused.map(x => h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', { class: 'g' }, `القضية \u200E${x.c.no || 'مسودة'}`), btn('فتح', () => edit(x.c, 2, x.c.accused.indexOf(x.a), again), 'x'), unlink(x)),
      table(live('case'), x.c.shared), table(live('person').filter(f => caseKeys.includes(f.k)), x.a.data))),
    said.length ? h('h3', null, `من ذكرهم (${said.length})`) : null,
    said.map(({ c, m }) => h('div', { class: 'card item', onclick: () => personScreen(m.pid, again) }, avatar(m.data), h('div', { class: 'g' }, h('b', null, m.data.name || ''), h('div', { class: 'hint' }, clean(m.data.said).slice(0, 80))), h('span', { class: 'pill' }, c.no ? '\u200E' + c.no : 'مسودة'))),
    asMentioned.length ? h('h3', null, 'أين ذُكر') : null,
    asMentioned.map(x => h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', { class: 'g' }, `ذكره: ${x.by ? x.by.data.name : x.m.byName || 'غير معروف'}`), h('span', { class: 'pill' }, x.c.no ? '\u200E' + x.c.no : x.c.orphan ? 'غير مربوط' : 'مسودة'), unlink(x)),
      table(live('mention').filter(f => f.k !== 'name'), x.m.data))));
  scrollTo(0, 0);
}
function linkPerson(pid, data, done) {
  view = 'link';
  const list = h('div');
  const people = new Map();
  for (const c of cases) for (const x of [...c.accused, ...c.mentions]) if (x.pid !== pid && !people.has(x.pid)) people.set(x.pid, { pid: x.pid, data: x.data, no: c.no });
  const draw = q => {
    const words_ = norm(q).split(' ').filter(Boolean);
    const found_ = [...people.values()].filter(p => { const n = norm(p.data.name); return words_.length && words_.every(w => n.includes(w)); }).slice(0, 30);
    list.replaceChildren(...found_.map(p => h('div', { class: 'card item' }, avatar(p.data), h('div', { class: 'g' }, h('b', null, p.data.name), h('div', { class: 'hint' }, [p.no ? '\u200E' + p.no : 'مسودة', asList(p.data.phones).join('، '), p.data.village].filter(x => typeof x === 'string' && x).join(' • '))),
      btn('هو نفسه', async () => { if (!await ask('ربط السجلين', `«${p.data.name}» هو نفس «${data.name}»؟`, 'ربط', 'info')) return; await repid((c, y) => y.pid === p.pid ? pid : undefined); toast('تم الربط', 'ok'); done(); }, 'x'))));
  };
  const first = clean(data.name).split(' ').slice(0, 2).join(' ');
  show(top_('ربط بسجل آخر', done), h('input', { type: 'text', class: 'search', value: first, placeholder: 'ابحث بالاسم…', oninput: e => draw(e.target.value) }), list);
  draw(first);
}
function personReport(pid, back) {
  const { asAccused, asMentioned } = occurrencesOf(pid);
  const latest = asAccused.length ? asAccused[asAccused.length - 1] : null;
  const build = () => {
    const L = layout(false); L.page();
    const data = latest ? latest.a.data : asMentioned[asMentioned.length - 1].m.data;
    const row = latest || asMentioned[asMentioned.length - 1];
    const kind = latest ? 'person' : 'mention';
    const skip = ['x:no', 'x:by', 'x:count', 'p:role', 'p:status', 'p:charge', 'p:seized', 'p:nums', ...FUGITIVE_HIDE.map(k => 'p:' + k)];
    heading(L, data.name || '(بلا اسم)', 400, true);
    profile(L, row, fieldChoices(kind).filter(c => !c.id.startsWith('c:') && !skip.includes(c.id)));
    imageGrid(L, live(kind).filter(f => f.type === 'images').flatMap(f => data[f.k] || []).map(x => x.id));
    const pairs = (choices, r) => choices.map(c => [c.label, valueOf(c, r)]).filter(p => p[1] && !p[1].img);
    const table = p => p.forEach(x => tableRow(L, [280, L.width - 280], x, { size: 20, labelFirst: true }));
    for (const x of asAccused) {
      heading(L, `متهم في القضية \u200E${x.c.no || 'مسودة'}`, 250);
      table(pairs(fieldChoices('person').filter(c => c.id.startsWith('c:') || ['p:role', 'p:status', 'p:charge', 'p:seized', 'p:nums', ...FUGITIVE_HIDE.map(k => 'p:' + k)].includes(c.id)), x)); L.y += 14;
    }
    const said = asAccused.flatMap(({ c, a }) => c.mentions.filter(m => m.by === a.n).map(m => ({ c, m, by: a })));
    const mf = fieldChoices('mention').filter(c => ['x:no', 'm:photo', 'm:name', 'm:said', 'm:phones', 'm:class'].includes(c.id));
    if (said.length) tableSection(L, 'من ذكرهم', said, columnPlan(L, mf, said, L.width));
    const by = fieldChoices('mention').filter(c => ['x:by', 'x:no', 'm:context', 'm:said', 'm:class'].includes(c.id));
    if (asMentioned.length) tableSection(L, 'أين ذُكر', asMentioned, columnPlan(L, by, asMentioned, L.width));
    return L;
  };
  showPdf(build, 'سجل شخص', back);
}

/* ===== اقتراح القيم المدخلة سابقاً أثناء الكتابة ===== */
function pastValues(f, col) {
  const count = new Map();
  const add = v => { const s = clean(Array.isArray(v) ? v[col] : v); if (s) count.set(s, (count.get(s) || 0) + 1); };
  const scan = data => { const v = data && data[f.k]; if (!v) return; if (f.type === 'multi' || f.type === 'list') v.forEach(add); else if (typeof v === 'string') add(v); };
  const list = ed && ed.c ? [ed.c, ...cases.filter(c => c.id !== ed.c.id)] : cases;
  for (const c of list) { scan(c.shared); c.accused.forEach(a => scan(a.data)); c.mentions.forEach(m => scan(m.data)); }
  refs.forEach(r => { if (canRef()) scan(r.data); });
  return [...count].sort((a, b) => b[1] - a[1]).map(x => x[0]);
}
const noSuggest = ['name', 'nid'];
function attachSuggest(input, f, col = 0) {
  if (noSuggest.includes(f.k)) return input;
  input.setAttribute('autocomplete', 'off');
  input._past = () => pastValues(f, col);
  return input;
}
let sugBox = null, sugAll = null;
const closeSuggest = () => { if (sugBox) sugBox.remove(); sugBox = null; };
function drawSuggest(input) {
  const q = norm(input.value);
  const hits = sugAll.filter(v => norm(v).includes(q) && norm(v) !== q).slice(0, 6);
  closeSuggest();
  if (!hits.length) return;
  sugBox = h('div', { class: 'past' }, hits.map(v => {
    const b = h('button', { type: 'button', onclick: () => { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); closeSuggest(); } }, v);
    b.addEventListener('mousedown', e => e.preventDefault()); /* حتى لا يفقد الحقل التركيز */
    return b;
  }));
  (input.closest('.row') || input).after(sugBox);
}
document.addEventListener('focusin', e => { if (e.target._past) { sugAll = e.target._past(); drawSuggest(e.target); } });
document.addEventListener('input', e => { if (e.target._past && e.isTrusted) { if (!sugAll) sugAll = e.target._past(); drawSuggest(e.target); } });
document.addEventListener('focusout', e => { if (e.target._past) setTimeout(() => { if (!document.activeElement || !document.activeElement._past) closeSuggest(); }, 150); });

/* ===== البحث: أين وُجدت الكلمة بالضبط ===== */
function searchHits(q) {
  const words = norm(q).split(' ').filter(Boolean);
  if (!words.length) return [];
  const digits = /^[\d\s+\-]{4,}$/.test(latin(q.trim())) ? latin(q).replace(/\D/g, '') : '';
  const day = /^\s*\d{1,4}[\/\-]\d{1,2}[\/\-]\d{1,4}\s*$/.test(latin(q)) ? (parseDate(q) || {}).g : '';
  const has = (t, w) => norm(t).includes(w);
  const whole = t => words.every(w => has(t, w)) || (digits && latin(t).replace(/[^\d\n]/g, '').includes(digits));
  const out = [];
  const owner = (info, pairs) => {
    /* pairs: [الحقل، القيمة، تاريخ] */
    const items = [];
    for (const [label, value, g] of pairs) for (const line of String(value || '').split('\n')) if (clean(line)) items.push({ label, value: clean(line), g });
    let found = items.filter(x => whole(x.value) || (day && x.g === day));
    if (!found.length && words.length > 1) {
      const all = items.map(x => x.value).join(' ');
      if (words.every(w => has(all, w))) found = items.filter(x => words.some(w => has(x.value, w)));
    }
    if (found.length) out.push({ ...info, items: found });
  };
  const pairs = (fields, data) => fields.map(f => [f.label, textOf(f, data[f.k]), f.type === 'date' && data[f.k] ? data[f.k].g : '']);
  for (const c of cases) {
    const group = c.orphan ? 'مذكور غير مربوط' : `القضية \u200E${c.no || 'مسودة'}`, base = { group, key: c.id };
    if (!c.orphan) owner({ ...base, name: 'بيانات القضية المشتركة', role: '', open: () => edit(c, 0, 0, home) },
      [['رقم القضية', c.no], ...pairs(live('case'), c.shared), ...c.files.map(f => ['ملف مرفق', f.name])]);
    c.accused.forEach((a, i) => owner({ ...base, name: a.data.name || '(بلا اسم)', role: 'متهم', photo: a.data.photo, open: () => edit(c, 2, i, home) }, pairs(live('person'), a.data)));
    c.mentions.forEach(m => {
      const i = c.accused.findIndex(a => a.n === m.by), by = i >= 0 ? c.accused[i].data.name : m.byName;
      owner({ ...base, name: m.data.name || '(بلا اسم)', role: by ? `مذكور، ذكره ${by}` : 'مذكور', photo: m.data.photo, open: () => i < 0 ? orphanCard(c) : edit(c, 3, i, home) }, pairs(live('mention'), m.data));
    });
  }
  if (canRef()) for (const r of refs) {
    const reg = registers().find(g => g.id === r.ref); if (!reg) continue;
    owner({ group: `المرجعية: ${reg.name}`, key: reg.id, name: r.data.name || '(بلا اسم)', role: '', photo: r.data.photo, open: () => refView(reg, r) }, pairs(regFields(reg), r.data));
  }
  return out;
}
/* مقطع قصير حول الكلمة من النصوص الطويلة */
function snippet(value, words) {
  if (value.length <= 160) return value;
  const n = norm(value), at = Math.max(0, ...words.map(w => n.indexOf(w)));
  const from = Math.max(0, at - 60);
  return (from ? '… ' : '') + value.slice(from, from + 160) + (from + 160 < value.length ? ' …' : '');
}
function marked(value, words) {
  let n = ''; const at = [];
  for (let i = 0; i < value.length; i++) for (const ch of value[i] === ' ' ? ' ' : norm(value[i])) { n += ch; at.push(i); }
  const on = new Set();
  for (const w of words) for (let p = n.indexOf(w); p >= 0; p = n.indexOf(w, p + w.length)) for (let i = at[p]; i <= at[p + w.length - 1]; i++) on.add(i);
  const out = [];
  for (let i = 0, j; i < value.length; i = j) {
    for (j = i + 1; j < value.length && on.has(j) === on.has(i); j++);
    out.push(on.has(i) ? h('mark', null, value.slice(i, j)) : value.slice(i, j));
  }
  return out;
}
function searchResults(q) {
  const hits = searchHits(q), words = norm(q).split(' ').filter(Boolean), groups = new Map();
  for (const x of hits) { if (!groups.has(x.key)) groups.set(x.key, []); groups.get(x.key).push(x); }
  const total = hits.reduce((a, x) => a + x.items.length, 0);
  if (!hits.length) return [h('div', { class: 'empty' }, icon('folder'), h('div', null, 'لا توجد نتائج'))];
  return [
    h('h3', null, `نتائج البحث: ${total} في ${groups.size} موضع`),
    user.canExport ? h('div', { class: 'row', style: 'margin:0 0 10px' }, btn('📄 PDF بالنتائج فقط', () => searchPdf(q), 'g'), btn('Excel بالنتائج', () => searchExcel(q), 's g')) : '',
    ...[...groups.values()].slice(0, 100).map(list => h('div', { class: 'card' }, h('div', { class: 'found-h' }, `في ${list[0].group}`),
      list.map(x => h('div', { class: 'found', onclick: x.open },
        h('div', null, h('b', null, x.name), x.role ? h('span', { class: 'hint' }, ' — ' + x.role) : ''),
        x.items.map(it => h('div', { class: 'hit' }, h('span', null, it.label + ': '), marked(snippet(it.value, words), words))))))),
    groups.size > 100 ? h('div', { class: 'hint' }, 'تظهر أول 100 موضع هنا، والتصدير يشمل الكل.') : ''
  ];
}
function searchPdf(q) {
  const hits = searchHits(q);
  const build = () => {
    const L = layout(true); L.page();
    const photos = hits.some(x => x.photo), widths = photos ? [60, 210, 100, 280, 230] : [60, 230, 300, 250];
    widths.push(L.width - widths.reduce((a, b) => a + b, 0));
    const head = ['م', 'في', ...(photos ? ['الصورة'] : []), 'صاحب السجل', 'الحقل', 'النتيجة'];
    const headRow = () => tableRow(L, widths, head, { size: 20, fill: BRAND, bold: true });
    heading(L, `نتائج البحث عن «${clean(q)}»`, 220, true);
    headRow();
    let n = 0;
    for (const x of hits) x.items.forEach((it, i) => tableRow(L, widths, [String(++n), x.group, ...(photos ? [i === 0 && x.photo ? { img: x.photo.c } : ''] : []), x.name + (x.role ? `\n${x.role}` : ''), it.label, it.value], { size: 20, repeat: headRow }));
    return L;
  };
  showPdf(build, `نتائج البحث: ${clean(q)}`, home);
}
async function searchExcel(q) {
  if (!await ask('تصدير Excel', 'الملف المصدّر غير مشفر، احفظه بحرص.', 'تصدير', 'info')) return;
  const rows = [];
  for (const x of searchHits(q)) for (const it of x.items) rows.push({ cells: [String(rows.length + 1), x.group, x.name, x.role, it.label, it.value] });
  download([xlsx([{ name: 'نتائج البحث', head: ['م', 'في', 'صاحب السجل', 'صفته', 'الحقل', 'النتيجة'], rows }])], `search-${stamp()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
