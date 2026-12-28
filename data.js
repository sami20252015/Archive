'use strict';
/* قوائم الأشخاص، جمع القضايا، ربط المذكورين، الاستيراد من Excel */
const realCases = () => cases.filter(c => !c.orphan);
const orphans = () => cases.filter(c => c.orphan);
const newCase = () => ({ id: uid(), no: '', draft: true, shared: {}, accused: [], mentions: [], files: [], next: 1, by: user.name, updated: Date.now() });
const sealCase = async c => ({ id: c.id, ...await sealJSON(KEY, c) });
/* حفظ وحذف مجموعة سجلات في عملية واحدة */
async function commitCases(save, remove = []) {
  const rows = [];
  for (const c of save) rows.push(await sealCase(c));
  await run('cases', 'readwrite', t => { const s = t.objectStore('cases'); rows.forEach(r => s.put(r)); remove.forEach(id => s.delete(id)); });
  const gone = new Set([...remove, ...save.map(c => c.id)]);
  cases = [...save, ...cases.filter(c => !gone.has(c.id))];
}

/* ===== قائمة الأساسيين ===== */
const listState = { filter: 'all', limit: 50, select: false, picked: new Set(), tab: 'linked' };
function searchBox(draw) {
  let timer;
  return h('input', { type: 'text', class: 'search', placeholder: 'ابحث بالاسم أو الهاتف أو المنطقة…', value: query, oninput: e => { query = e.target.value; clearTimeout(timer); timer = setTimeout(() => { listState.limit = 50; draw(); }, 250); } });
}
const words = () => norm(query).split(' ').filter(Boolean);
const matches = (fields, data, extra) => { const w = words(); if (!w.length) return true; const t = norm([extra, ...fields.map(f => textOf(f, data[f.k]))].join(' ')); return w.every(x => t.includes(x)); };
const avatar = data => data.photo ? thumb(data.photo.c) : h('span', { class: 'av' }, (clean(data.name) || '؟')[0]);
const moreButton = (total, draw) => total > listState.limit ? h('div', { class: 'row' }, btn(`عرض المزيد (${total - listState.limit})`, () => { listState.limit += 50; draw(); }, 's g')) : null;

function peopleScreen(select) {
  view = 'people'; ed = null; computeAll();
  if (select !== undefined) { listState.select = select; listState.picked.clear(); listState.limit = 50; }
  const box = h('div'), foot = h('div'), bar = h('div');
  let shownRows = [], baseRows = [];
  const keyOf = r => r.c.id + ':' + r.a.n;
  const picked = () => realCases().flatMap(c => c.accused.map(a => ({ c, a }))).filter(r => listState.picked.has(keyOf(r)));
  const refresh = () => { listState.picked.clear(); peopleScreen(); };
  const need = fn => () => { const rows = picked(); if (!rows.length) return toast('حدد اسماً على الأقل', 'warn'); fn(rows); };
  const draw = () => {
    const fs = live('person'), cf = live('case');
    baseRows = [];
    for (const c of realCases()) {
      if (listState.filter === 'draft' && !c.draft) continue;
      if (listState.filter === 'done' && c.draft) continue;
      const shared = words().length ? cf.map(f => textOf(f, c.shared[f.k])).join(' ') : '';
      for (const a of c.accused) if (matches(fs, a.data, `${c.no} ${shared}`)) baseRows.push({ c, a });
    }
    const rows = shownRows = applyFilters('people', baseRows);
    bar.replaceChildren(filterBar('people', () => baseRows, () => { listState.limit = 50; draw(); }));
    box.replaceChildren(h('div', { class: 'hint' }, `${rows.length} اسم`),
      !listState.select && rows.length && user.canExport ? h('div', { class: 'row', style: 'margin:0 0 10px' }, btn('📄 تقرير PDF', () => reportScreen(itemsFromPeople(rows), () => peopleScreen()), 's g'), btn('Excel', () => exportRows(rows), 's g')) : '',
      ...rows.slice(0, listState.limit).map(({ c, a }) => {
        const key = c.id + ':' + a.n, on = listState.picked.has(key), d = a.data;
        return h('div', { class: 'card item' + (on ? ' picked' : ''), onclick: () => {
          if (!listState.select) return edit(c, 2, c.accused.indexOf(a), () => peopleScreen());
          on ? listState.picked.delete(key) : listState.picked.add(key); draw();
        } }, listState.select ? h('span', { class: 'tick' }, on ? icon('ok') : null) : avatar(d),
          h('div', { class: 'g' }, h('b', null, d.name || '(بلا اسم)'),
            h('div', { class: 'hint' }, [d.status, d.dur1 && d.status === 'رهن الإجراءات' ? d.dur1 : '', d.role === 'مرتبط' ? 'مرتبط' : '', asList(d.phones).join('، '), d.village, d.district].filter(x => typeof x === 'string' && x).join(' • ')),
            h('span', { class: 'pill ' + (c.draft ? 'gold' : '') }, c.no ? '\u200E' + c.no : 'مسودة'),
            refMatches(d).length ? h('span', { class: 'pill gold' }, '⚠ في المرجعية') : null),
          !listState.select ? h('button', { type: 'button', class: 'del rec', 'aria-label': 'سجل الشخص', onclick: e => { e.stopPropagation(); personScreen(a.pid, () => peopleScreen()); } }, icon('user')) : null,
          !listState.select && isAdmin() ? h('button', { type: 'button', class: 'del', 'aria-label': 'حذف', onclick: async e => { e.stopPropagation(); if (await deleteAccused([{ c, a }])) draw(); } }, icon('trash')) : null);
      }), ...[moreButton(rows.length, draw)].filter(Boolean));
    const n = listState.picked.size;
    foot.replaceChildren(...(listState.select ? [h('div', { class: 'bar many' },
      btn(`تحديد الكل (${rows.length})`, () => { rows.forEach(r => listState.picked.add(keyOf(r))); draw(); }, 's'),
      btn('إلغاء التحديد', () => { listState.picked.clear(); draw(); }, 's'),
      btn('تعديل جماعي', need(async r => { if (await bulkEdit(r)) refresh(); })),
      btn('جمع في قضية', mergePicked),
      user.canExport ? btn('تقرير PDF', need(r => reportScreen(itemsFromPeople(r), () => peopleScreen()))) : null,
      user.canExport ? btn('Excel', need(r => exportRows(r))) : null,
      isAdmin() ? btn(`حذف (${n})`, need(async r => { if (await deleteAccused(r)) refresh(); }), 'd') : null,
      btn('إنهاء', () => peopleScreen(false), 's'))] : [nav('people')]));
  };
  show(top_('المتهمون الأساسيون', home),
    searchBox(draw),
    h('div', { class: 'chips' }, [['all', 'الكل'], ['draft', 'مسودات'], ['done', 'مكتملة']].map(([k, t]) => btn(t, () => { listState.filter = k; listState.limit = 50; peopleScreen(); }, listState.filter === k ? 'on' : '')),
      listState.select ? null : btn('✔ تحديد', () => peopleScreen(true))),
    bar, box, foot);
  draw();
}

/* ===== جمع الأسماء في قضية ===== */
async function mergePicked() {
  const ids = [...new Set([...listState.picked].map(k => k.split(':')[0]))];
  if (ids.length < 2) return toast('اختر اسمين على الأقل من قضيتين مختلفتين', 'warn');
  const list = ids.map(id => cases.find(c => c.id === id)).filter(Boolean)
    .sort((a, b) => (a.no ? 0 : 1) - (b.no ? 0 : 1) || String(a.no).localeCompare(String(b.no)) || (a.order || 0) - (b.order || 0));
  const total = list.reduce((n, c) => n + c.accused.length, 0), numbered = list.filter(c => c.no);
  const note = `ستصبح قضية واحدة فيها ${total} أسماء مع مذكوريهم وملفاتهم.` + (numbered.length > 1 ? ` يبقى الرقم \u200E${numbered[0].no} وتُلغى أرقام البقية.` : '');
  if (!await ask('جمع في قضية واحدة', note, 'جمع')) return;
  const target = JSON.parse(JSON.stringify(list[0]));
  /* الحقول المشتركة المختلفة: المستخدم يختار */
  for (const f of cfg.case) {
    const found = new Map();
    for (const c of list) { const t = textOf(f, c.shared[f.k]); if (t && !found.has(t)) found.set(t, c.shared[f.k]); }
    let value = [...found.values()][0];
    if (found.size > 1) {
      let chosen = 0;
      const body = h('div', { class: 'choices' }, [...found.keys()].map((t, i) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'pick', checked: i === 0, onchange: () => chosen = i }), t)));
      const ok = await dialog({ title: `اختر: ${f.label}`, text: 'القيم مختلفة بين الأسماء', kind: 'warn', body, buttons: [['اعتماد', () => true], ['إلغاء الجمع', false, 's']] });
      if (!ok) return;
      value = [...found.values()][chosen];
    }
    if (value !== undefined) target.shared[f.k] = JSON.parse(JSON.stringify(value));
  }
  for (const source of list.slice(1)) {
    const c = JSON.parse(JSON.stringify(source)), map = new Map();
    for (const a of c.accused) { map.set(a.n, target.next); a.n = target.next++; target.accused.push(a); }
    c.mentions.forEach(m => { m.by = map.get(m.by); target.mentions.push(m); });
    c.files.forEach(f => { f.owners = f.owners.map(o => map.get(o)).filter(Boolean); target.files.push(f); });
  }
  target.draft = list.every(c => c.draft);
  target.updated = Date.now(); delete target.batch;
  await commitCases([target], ids.filter(id => id !== target.id));
  listState.select = false; listState.picked.clear();
  toast(target.shared.cdate ? 'تم جمع الأسماء في قضية واحدة' : 'تم الجمع. أدخل تاريخ القضية ليتولد رقمها', 'ok');
  edit(target, 0, 0, () => peopleScreen());
}

/* ===== المذكورون ===== */
function mentionsScreen(tab, select) {
  view = 'mentions'; ed = null;
  if (tab) { listState.tab = tab; listState.limit = 50; listState.mselect = false; listState.mpicked = new Set(); }
  if (select !== undefined) { listState.mselect = select; listState.mpicked = new Set(); }
  if (!listState.mpicked) listState.mpicked = new Set();
  const box = h('div'), bar = h('div'), foot = h('div'), un = orphans().length;
  let baseRows = [];
  const draw = () => {
    const fs = live('mention'), free = listState.tab === 'free';
    baseRows = [];
    for (const c of free ? orphans() : realCases()) for (const m of c.mentions) {
      const by = c.accused.find(a => a.n === m.by);
      const who = by ? by.data.name : m.byName;
      if (matches(fs, m.data, `${who || ''} ${c.no}`)) baseRows.push({ c, m, by, who });
    }
    const rows = applyFilters('mentions', baseRows), sel = listState.mselect, set = listState.mpicked;
    const picked = () => rows.filter(r => set.has(r.m.id));
    bar.replaceChildren(filterBar('mentions', () => baseRows, () => { listState.limit = 50; draw(); }));
    box.replaceChildren(h('div', { class: 'hint' }, `${rows.length} مذكور`),
      !sel && rows.length && user.canExport ? h('div', { class: 'row', style: 'margin:0 0 10px' }, btn('📄 تقرير PDF لهذه القائمة', () => reportScreen({ people: [], mentions: rows.map(({ c, m, by }) => ({ c, m, by })) }, () => mentionsScreen()), 's g')) : '',
      ...rows.slice(0, listState.limit).map(({ c, m, by, who }) => h('div', { class: 'card item' + (sel && set.has(m.id) ? ' picked' : ''), onclick: () => {
          if (sel) { set.has(m.id) ? set.delete(m.id) : set.add(m.id); return draw(); }
          free ? orphanCard(c) : edit(c, 3, c.accused.indexOf(by), () => mentionsScreen());
        } },
        sel ? h('span', { class: 'tick' }, set.has(m.id) ? icon('ok') : null) : avatar(m.data),
        h('div', { class: 'g' }, h('b', null, m.data.name || '(بلا اسم)'), h('div', { class: 'hint' }, `ذكره: ${who || 'غير معروف'}`, m.data.class ? ` • ${m.data.class}` : '')),
        h('span', { class: 'pill ' + (free ? 'gold' : '') }, free ? 'ربط' : c.no ? '\u200E' + c.no : 'مسودة'),
        !sel ? h('button', { type: 'button', class: 'del rec', 'aria-label': 'سجل الشخص', onclick: e => { e.stopPropagation(); personScreen(m.pid, () => mentionsScreen()); } }, icon('user')) : null,
        refMatches(m.data).length ? h('span', { class: 'pill gold' }, '⚠') : null,
        !sel && isAdmin() ? h('button', { type: 'button', class: 'del', 'aria-label': 'حذف', onclick: async e => { e.stopPropagation(); if (await deleteMentions([{ c, m }])) mentionsScreen(); } }, icon('trash')) : null)), ...[moreButton(rows.length, draw)].filter(Boolean));
    foot.replaceChildren(...(sel ? [h('div', { class: 'bar many' },
      btn(`تحديد الكل (${rows.length})`, () => { rows.forEach(r => set.add(r.m.id)); draw(); }, 's'),
      btn('إلغاء التحديد', () => { set.clear(); draw(); }, 's'),
      btn(`حذف (${set.size})`, async () => { if (!picked().length) return toast('حدد مذكوراً على الأقل', 'warn'); if (await deleteMentions(picked())) mentionsScreen(undefined, false); }, 'd'),
      btn('إنهاء', () => mentionsScreen(undefined, false), 's'))] : [nav('mentions')]));
  };
  show(top_('المذكورون', home), searchBox(draw),
    h('div', { class: 'chips' }, btn('المربوطون', () => mentionsScreen('linked'), listState.tab === 'linked' ? 'on' : ''), btn(`غير المربوطين (${un})`, () => mentionsScreen('free'), listState.tab === 'free' ? 'on' : ''),
      listState.mselect || !isAdmin() ? null : btn('✔ تحديد', () => mentionsScreen(undefined, true))),
    bar, box, foot);
  draw();
}
function orphanCard(c) {
  view = 'orphan';
  const m = c.mentions[0], list = h('div');
  const people = [];
  for (const k of realCases()) for (const a of k.accused) people.push({ c: k, a, n: norm(a.data.name) });
  const want = norm(m.byName);
  const score = p => !want ? 0 : p.n === want ? 3 : p.n.startsWith(want + ' ') || want.startsWith(p.n + ' ') ? 2 : want.split(' ').filter(w => p.n.split(' ').includes(w)).length >= 2 ? 1 : 0;
  let q = '';
  const draw = () => {
    const w = norm(q).split(' ').filter(Boolean);
    const shown = w.length ? people.filter(p => w.every(x => p.n.includes(x))) : people.filter(score).sort((a, b) => score(b) - score(a));
    list.replaceChildren(h('h3', null, w.length ? 'نتائج البحث' : 'المرشحون حسب الاسم'),
      ...(shown.length ? shown.slice(0, 30).map(p => h('div', { class: 'card item' }, avatar(p.a.data), h('div', { class: 'g' }, h('b', null, p.a.data.name), h('div', { class: 'hint' }, [p.c.no ? '\u200E' + p.c.no : 'مسودة', p.a.data.village, (p.a.data.phones || [])[0]].filter(Boolean).join(' • '))), btn('ربط', () => link(p), 'x'))) : [h('div', { class: 'hint' }, 'لا يوجد. ابحث باسم المتهم.')]));
  };
  const link = async p => {
    if (!await ask('ربط المذكور', `ربط «${m.data.name}» بالمتهم «${p.a.data.name}»؟`, 'ربط', 'info')) return;
    const target = JSON.parse(JSON.stringify(p.c));
    target.mentions.push({ ...m, byName: undefined, by: p.a.n });
    target.updated = Date.now();
    await commitCases([target], [c.id]);
    toast('تم الربط', 'ok'); mentionsScreen('free');
  };
  show(top_('ربط مذكور', () => mentionsScreen('free')),
    h('div', { class: 'card' }, h('h2', null, m.data.name), h('table', { class: 'kv' }, h('tr', null, h('th', null, 'ذكره'), h('td', null, m.byName || '—')),
      live('mention').filter(f => f.k !== 'name' && textOf(f, m.data[f.k])).map(f => h('tr', null, h('th', null, f.label), h('td', null, textOf(f, m.data[f.k]))))),
      h('div', { class: 'row' }, btn('حذف هذا السجل', async () => { if (await ask('حذف', `حذف «${m.data.name}» نهائياً؟`, 'حذف', 'del')) { await commitCases([], [c.id]); toast('تم الحذف', 'del'); mentionsScreen('free'); } }, 'd'))),
    h('input', { type: 'text', class: 'search', placeholder: 'ابحث عن المتهم بالاسم…', oninput: e => { q = e.target.value; draw(); } }), list);
  draw();
}

/* ===== قراءة ملف Excel ===== */
async function unzip(buf) {
  const d = new DataView(buf), u = new Uint8Array(buf);
  let e = u.length - 22;
  while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('الملف ليس بصيغة xlsx');
  const count = d.getUint16(e + 10, true), files = new Map();
  let p = d.getUint32(e + 16, true);
  for (let i = 0; i < count; i++) {
    const method = d.getUint16(p + 10, true), size = d.getUint32(p + 20, true), nl = d.getUint16(p + 28, true), skip = d.getUint16(p + 30, true) + d.getUint16(p + 32, true), at = d.getUint32(p + 42, true);
    const name = td.decode(u.subarray(p + 46, p + 46 + nl));
    const start = at + 30 + d.getUint16(at + 26, true) + d.getUint16(at + 28, true);
    files.set(name, { method, data: u.subarray(start, start + size) });
    p += 46 + nl + skip;
  }
  return async name => {
    const f = files.get(name); if (!f) return null;
    if (!f.method) return td.decode(f.data);
    return new Response(new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  };
}
async function readXlsx(buf) {
  const file = await unzip(buf), xml = s => new DOMParser().parseFromString(s, 'application/xml');
  const tags = (n, t) => Array.from(n.getElementsByTagNameNS('*', t));
  const textIn = n => tags(n, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
  const ss = await file('xl/sharedStrings.xml'), shared = ss ? tags(xml(ss), 'si').map(textIn) : [];
  const book = await file('xl/workbook.xml'), rels = await file('xl/_rels/workbook.xml.rels');
  if (!book || !rels) throw new Error('الملف ليس بصيغة xlsx');
  const targets = new Map(tags(xml(rels), 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const sheets = [];
  for (const s of tags(xml(book), 'sheet')) {
    const id = s.getAttribute('r:id'), target = targets.get(id); if (!target) continue;
    const content = await file(target.startsWith('/') ? target.slice(1) : 'xl/' + target); if (!content) continue;
    const rows = [];
    for (const row of tags(xml(content), 'row')) {
      const out = []; let next = 0;
      for (const c of tags(row, 'c')) {
        const ref = c.getAttribute('r');
        let col = next;
        if (ref) { col = 0; for (const ch of ref.match(/^[A-Z]+/)[0]) col = col * 26 + ch.charCodeAt(0) - 64; col--; }
        next = col + 1;
        const type = c.getAttribute('t'), v = tags(c, 'v')[0];
        let val = type === 'inlineStr' ? textIn(c) : v ? v.textContent : '';
        if (type === 's') val = shared[+val] || '';
        else if (!type && val && /e/i.test(val)) val = String(Number(val));
        out[col] = clean(val);
      }
      if (out.some(Boolean)) rows.push(Array.from(out, x => x || ''));
    }
    if (rows.length) sheets.push({ name: s.getAttribute('name'), rows });
  }
  return sheets;
}

/* ===== الاستيراد ===== */
const TEMPLATES = {
  person: ['الاسم', 'العمر', 'المهنة', 'رقم الهاتف', 'السكن', 'القرية', 'المديرية', 'المحافظة', 'جهة الضبط', 'مكان الضبط', 'وضع المتهم'],
  mention: ['اسم صاحب الأقوال', 'اسم المذكور', 'العمر', 'العنوان', 'رقم الهاتف', 'التصنيف', 'معلومات أخرى']
};
const SYNONYMS = {
  person: { 'p:name': ['الاسم', 'اسم المتهم', 'الاسم الكامل'], 'p:age': ['العمر', 'السن'], 'p:job': ['المهنة', 'العمل'], 'p:phones': ['رقم الهاتف', 'الهاتف', 'التلفون', 'رقم التلفون', 'الجوال'], 'p:home': ['السكن', 'السكن الحالي'], 'p:addr': ['العنوان', 'العنوان الأصلي'], 'p:village': ['القرية'], 'p:district': ['المديرية'], 'p:gov': ['المحافظة'], 'p:aorg': ['جهة الضبط'], 'p:aplace': ['مكان الضبط'], 'p:status': ['وضع المتهم', 'الوضع'] },
  mention: { by: ['اسم صاحب الأقوال', 'صاحب الأقوال', 'ذكره'], 'p:name': ['اسم المذكور', 'المذكور', 'الاسم'], 'p:age': ['العمر', 'السن'], 'p:addr': ['العنوان', 'السكن'], 'p:phones': ['رقم الهاتف', 'الهاتف', 'التلفون'], 'p:class': ['التصنيف'], 'p:mnotes': ['معلومات أخرى', 'ملاحظات'] }
};
function targets(kind) {
  const usable = f => !['photo', 'images', 'list', 'calc'].includes(f.type);
  const out = [['', '— تجاهل هذا العمود —'], ['new', '➕ إنشاء حقل جديد بهذا الاسم']];
  if (kind === 'mention') out.push(['by', 'اسم صاحب الأقوال']);
  cfg[kind].filter(usable).forEach(f => out.push(['p:' + f.k, f.label]));
  if (kind === 'person') cfg.case.filter(usable).forEach(f => out.push(['c:' + f.k, f.label + ' (القضية)']));
  return out;
}
function guess(kind, header) {
  const h_ = norm(header);
  const known = new Set(targets(kind).map(t => t[0]));
  for (const [k, names] of Object.entries(SYNONYMS[kind])) if (known.has(k) && names.some(n => norm(n) === h_)) return k;
  const hit = targets(kind).find(([k, label]) => k && k !== 'new' && norm(label.replace(' (القضية)', '')) === h_);
  return hit ? hit[0] : h_ ? 'new' : '';
}
function convert(f, raw) {
  if (f.type === 'multi') return raw.split(/[\n\/\\،,;؛|]+| - /).map(x => latin(clean(x))).filter(Boolean);
  if (f.type === 'date') {
    if (/^\d{4,5}(\.\d+)?$/.test(raw) && +raw > 20000) return parseDate(new Date((Math.floor(+raw) - 25569) * 864e5).toISOString().slice(0, 10)) || { raw };
    return parseDate(raw) || { raw };
  }
  return f.type === 'num' ? latin(raw) : raw;
}
function downloadTemplate(kind) {
  const name = kind === 'person' ? 'الأساسيين' : 'المذكورين';
  download([xlsx([{ name, head: TEMPLATES[kind], rows: [] }])], `template-${kind}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
async function importScreen() {
  view = 'import'; ed = null;
  const last = await get('meta', 'lastImport');
  const tile = (title, sub, kind, ic) => h('button', { type: 'button', class: 'tile wide', onclick: () => pick('.xlsx', false, async ([file]) => {
    let sheets;
    try { sheets = await readXlsx(await file.arrayBuffer()); } catch (e) { return tell('تعذر قراءة الملف', e.message, 'bad'); }
    if (!sheets.length) return tell('الملف فارغ', 'لا توجد صفوف في الملف.');
    mappingScreen(kind, sheets, 0);
  }) }, h('span', { class: 'tc ' + ic }, icon('in')), h('b', null, title), h('small', null, sub));
  show(top_('الاستيراد من Excel', home),
    h('div', { class: 'card warn' }, 'استورد الأساسيين أولاً، ثم المذكورين، حتى يُربطوا بهم تلقائياً.'),
    tile('① استيراد الأساسيين', 'كل صف يصبح مسودة مستقلة', 'person', 'c1'),
    tile('② استيراد المذكورين', 'يربطهم باسم صاحب الأقوال', 'mention', 'c2'),
    h('h3', null, 'قوالب فارغة'),
    h('div', { class: 'row' }, btn('قالب الأساسيين', () => downloadTemplate('person'), 's g'), btn('قالب المذكورين', () => downloadTemplate('mention'), 's g')),
    last ? h('div', { class: 'card' }, `آخر استيراد: ${last.count} سجل — ${new Date(last.time).toLocaleString('en-GB')}`, h('div', { class: 'row' }, btn('تراجع عن آخر استيراد', () => undoImport(last), 'd g'))) : null,
    nav('more'));
}
function mappingScreen(kind, sheets, index) {
  view = 'mapping';
  const rows = sheets[index].rows;
  const headAt = Math.max(0, rows.findIndex(r => r.filter(Boolean).length >= 2));
  const head = rows[headAt], body = rows.slice(headAt + 1);
  const map = head.map(t => guess(kind, t));
  const skip = { on: true };
  const opts = targets(kind);
  show(top_('مطابقة الأعمدة', importScreen),
    sheets.length > 1 ? h('div', { class: 'chips' }, sheets.map((s, i) => btn(s.name, () => mappingScreen(kind, sheets, i), i === index ? 'on' : ''))) : null,
    h('div', { class: 'card ok-card' }, h('b', null, `${body.length} صف في الملف`), h('div', { class: 'hint' }, 'راجع مقابل كل عمود، ثم اضغط «معاينة».')),
    head.map((t, i) => h('div', { class: 'card' }, h('label', { class: 'l' }, t || `عمود ${i + 1}`), h('div', { class: 'hint' }, 'مثال: ' + (body.map(r => r[i]).find(Boolean) || '(فارغ)').slice(0, 60)),
      h('select', { onchange: e => map[i] = e.target.value }, opts.map(([v, l]) => h('option', { value: v, selected: v === map[i] ? '' : null }, l))))),
    h('label', { class: 'card check' }, h('input', { type: 'checkbox', checked: true, onchange: e => skip.on = e.target.checked }), 'تجاوز المكرر تماماً (الاسم والهاتف وبقية القيم)'),
    h('div', { class: 'bar' }, btn('معاينة', () => preview(kind, head, body, map, skip.on))));
  scrollTo(0, 0);
}
const signature = (kind, data, shared, by) => norm(JSON.stringify([by || '', ...cfg[kind].map(f => textOf(f, data[f.k])), ...(shared ? cfg.case.map(f => textOf(f, shared[f.k])) : [])]));
function buildRows(kind, head, body, map, skip) {
  /* الحقول الجديدة تُنشأ مؤقتاً وتثبت عند التأكيد */
  const fresh = [];
  const fields = map.map((t, i) => {
    if (!t || t === 'by') return null;
    if (t === 'new') { const f = F('f' + uid(), head[i] || `عمود ${i + 1}`); fresh.push(f); return { scope: kind, f }; }
    const scope = t[0] === 'c' ? 'case' : kind;
    return { scope, f: cfg[scope].find(f => f.k === t.slice(2)) };
  });
  const seen = new Set();
  if (skip) for (const c of cases) {
    if (kind === 'person') c.accused.forEach(a => seen.add(signature(kind, a.data, c.shared)));
    else c.mentions.forEach(m => { const by = c.accused.find(a => a.n === m.by); seen.add(signature(kind, m.data, null, by ? by.data.name : m.byName)); });
  }
  const out = []; let empty = 0, dup = 0, badDate = 0;
  for (const r of body) {
    const data = {}, shared = {}; let by = '';
    r.forEach((raw, i) => {
      if (!raw) return;
      if (map[i] === 'by') { by = raw; return; }
      const t = fields[i]; if (!t) return;
      const v = convert(t.f, raw); if (v && v.raw) badDate++;
      (t.scope === 'case' ? shared : data)[t.f.k] = v;
    });
    if (!clean(data.name)) { empty++; continue; }
    const sig = signature(kind, data, kind === 'person' ? shared : null, by);
    if (skip && seen.has(sig)) { dup++; continue; }
    if (skip) seen.add(sig);
    out.push({ data, shared, by });
  }
  return { out, empty, dup, badDate, fresh, used: fields.filter(Boolean) };
}
/* فهرس الأساسيين بالاسم للربط */
function accusedIndex() {
  const m = new Map();
  for (const c of realCases()) for (const a of c.accused) { const n = norm(a.data.name); if (!m.has(n)) m.set(n, []); m.get(n).push({ c, a }); }
  return m;
}
async function preview(kind, head, body, map, skip) {
  if (!map.includes('p:name')) return toast('حدد عمود الاسم أولاً', 'warn');
  const used = map.filter(t => t && t !== 'new');
  if (new Set(used).size !== used.length) return toast('لا توجد أعمدة مكررة المطابقة: اختر حقلاً مختلفاً لكل عمود', 'warn');
  const res = buildRows(kind, head, body, map, skip);
  if (!res.out.length) return tell('لا يوجد ما يُستورد', `صفوف بلا اسم: ${res.empty} • مكررة: ${res.dup}`);
  const stat = (n, t, c) => h('div', { class: 'stat ' + c }, h('b', null, n), h('span', null, t));
  const stats = [stat(res.out.length, 'سيُضاف', 'c1')];
  if (res.dup) stats.push(stat(res.dup, 'مكرر متجاوز', 'c3'));
  if (res.empty) stats.push(stat(res.empty, 'بلا اسم', 'c4'));
  if (kind === 'mention') {
    const idx = accusedIndex(); let ok = 0;
    res.out.forEach(r => { if ((idx.get(norm(r.by)) || []).length === 1) ok++; });
    stats.push(stat(ok, 'سيُربط', 'c2'), stat(res.out.length - ok, 'غير مربوط', 'c3'));
  } else {
    const count = new Map(); let same = 0;
    for (const c of realCases()) c.accused.forEach(a => count.set(norm(a.data.name), 1));
    res.out.forEach(r => { const n = norm(r.data.name); if (count.has(n)) same++; count.set(n, 1); });
    if (same) stats.push(stat(same, 'أسماء متشابهة (تُضاف دون دمج)', 'c3'));
  }
  if (res.badDate) stats.push(stat(res.badDate, 'تاريخ غير مفهوم', 'c4'));
  const all_ = [...res.used.map(t => t.f)];
  const sample = res.out.slice(0, 3).map(r => h('div', { class: 'card' }, h('table', { class: 'kv' },
    kind === 'mention' ? h('tr', null, h('th', null, 'ذكره'), h('td', null, r.by || '—')) : null,
    all_.map(f => { const v = textOf(f, r.data[f.k] !== undefined ? r.data[f.k] : r.shared[f.k]); return v ? h('tr', null, h('th', null, f.label), h('td', null, v)) : null; }))));
  view = 'mapping';
  show(top_('المعاينة', importScreen), h('div', { class: 'stats' }, stats), h('h3', null, 'أول السجلات'), sample,
    h('div', { class: 'bar' }, btn(`استيراد ${res.out.length}`, () => doImport(kind, res)), btn('إلغاء', importScreen, 's')));
  scrollTo(0, 0);
}
let importing = false;
async function doImport(kind, res) {
  if (importing) return; importing = true;
  try {
    toast('جاري الاستيراد…', 'info');
    for (const t of res.used) t.f.off = false;
    if (res.fresh.length) cfg[kind].push(...res.fresh);
    await saveConfig();
    const batch = uid(), time = Date.now(), save = new Map();
    if (kind === 'person') {
      res.out.forEach((r, i) => {
        const c = newCase();
        Object.assign(c, { shared: r.shared, batch, imported: time, updated: time, order: time + i / 1e4, next: 2 });
        c.accused.push({ n: 1, pid: uid(), data: { role: 'مشترك', ...r.data } });
        deriveCase(c);
        save.set(c.id, c);
      });
    } else {
      const idx = accusedIndex();
      res.out.forEach((r, i) => {
        const hit = idx.get(norm(r.by)) || [], m = { id: uid(), pid: uid(), batch, data: r.data };
        if (hit.length === 1) {
          const id = hit[0].c.id;
          const c = save.get(id) || JSON.parse(JSON.stringify(hit[0].c));
          c.mentions.push({ ...m, by: hit[0].a.n });
          save.set(id, c);
        } else {
          const c = newCase();
          Object.assign(c, { orphan: true, batch, imported: time, updated: time, order: time + i / 1e4 });
          c.mentions.push({ ...m, by: 0, byName: r.by });
          save.set(c.id, c);
        }
      });
    }
    const list = [...save.values()];
    await commitCases(list);
    await put('meta', { id: 'lastImport', batch, time, count: res.out.length });
    document.querySelectorAll('.toast').forEach(t => t.remove());
    await tell('تم الاستيراد', `أضيف ${res.out.length} سجل بنجاح.`, 'ok');
    kind === 'person' ? peopleScreen(false) : mentionsScreen(list.some(c => c.orphan) ? 'free' : 'linked');
  } catch (e) {
    tell('لم يتم الاستيراد', e && e.name === 'QuotaExceededError' ? 'مساحة الهاتف ممتلئة.' : String(e && e.message || e), 'bad');
  } finally { importing = false; }
}
async function undoImport(last) {
  if (!await ask('تراجع عن الاستيراد', 'ستُحذف السجلات المستوردة التي لم تعدّلها بعد.', 'تراجع', 'del')) return;
  const remove = [], save = []; let kept = 0;
  for (const c of cases) {
    if (c.batch === last.batch) { if (c.updated === c.imported && !c.mentions.some(m => m.batch !== last.batch)) remove.push(c.id); else kept++; continue; }
    if (c.mentions.some(m => m.batch === last.batch)) { const k = JSON.parse(JSON.stringify(c)); k.mentions = k.mentions.filter(m => m.batch !== last.batch); save.push(k); }
  }
  await commitCases(save, remove);
  await del('meta', 'lastImport');
  await tell('تم التراجع', kept ? `بقي ${kept} سجل لأنك عدّلته أو ربطت به بيانات بعد الاستيراد.` : 'حُذف ما أضيف في آخر استيراد.', 'ok');
  importScreen();
}
