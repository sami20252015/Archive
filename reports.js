'use strict';
/* تقارير PDF: ترسمها الأداة صفحة صفحة، فتُضمن الهوامش والاتجاه والترقيم والعربية دون إنترنت */
const FONT = "'IBM Plex Sans Arabic', system-ui, sans-serif";
const MARGIN = 41, HEAD = 62, FOOT = 40, PAGES_PER_FILE = 120;
const INK = '#141c2f', MUTE = '#68728a', LINE = '#c9d1de', BRAND = '#0f5f66', SOFT = '#eef3f6';
const SHAPES = { table: 'كشف جدولي', card: 'بطاقة شخصية', case: 'تقرير قضية' };

const reportCfg = () => {
  if (!cfg.report) cfg.report = { sign: 'قسم المعلومات', secret: false, templates: [] };
  return cfg.report;
};
function fieldChoices(kind) {
  if (kind === 'mention') return [
    { id: 'x:by', label: 'ذكره' }, { id: 'x:no', label: 'رقم القضية' },
    ...live('mention').filter(f => f.type !== 'images').map(f => ({ id: 'm:' + f.k, label: f.label, f }))];
  const p = live('person').filter(f => f.type !== 'images');
  return [
    ...p.filter(f => f.type === 'photo' || f.k === 'name').sort(a => a.type === 'photo' ? -1 : 1).map(f => ({ id: 'p:' + f.k, label: f.label, f })),
    { id: 'x:no', label: 'رقم القضية' },
    ...p.filter(f => f.type !== 'photo' && f.k !== 'name').map(f => ({ id: 'p:' + f.k, label: f.label, f })),
    ...live('case').map(f => ({ id: 'c:' + f.k, label: f.label, f })),
    { id: 'x:count', label: 'عدد المذكورين' }];
}
const BUILTIN = () => [
  { name: 'كشف المفرج عنهم', shape: 'table', who: 'people', fields: ['p:photo', 'p:name', 'p:charge', 'p:stage', 'p:reldate', 'p:guarantors', 'p:phones'], mfields: ['m:photo', 'm:name', 'x:by'] },
  { name: 'كشف هواتف', shape: 'table', who: 'people', fields: ['p:photo', 'p:name', 'p:phones', 'p:village', 'p:district'], mfields: ['m:photo', 'm:name', 'm:phones', 'x:by'] },
  { name: 'ملف كامل', shape: 'card', who: 'both', fields: fieldChoices('person').map(c => c.id), mfields: fieldChoices('mention').map(c => c.id) }
];

/* بيانات التقرير من قائمة قضايا */
function itemsFromCases(list) {
  const people = [], mentions = [];
  for (const c of list) {
    c.accused.forEach(a => people.push({ c, a }));
    c.mentions.forEach(m => mentions.push({ c, m, by: c.accused.find(a => a.n === m.by) }));
  }
  return { people, mentions };
}
function itemsFromPeople(people) {
  const mentions = [];
  for (const { c, a } of people) c.mentions.filter(m => m.by === a.n).forEach(m => mentions.push({ c, m, by: a }));
  return { people, mentions };
}
const caseNo = c => c.no ? '\u200E' + c.no : c.orphan ? 'غير مربوط' : 'مسودة';
/* قيمة خانة: نص أو صورة */
function valueOf(ch, row) {
  const [src, k] = ch.id.split(':');
  if (src === 'r') return ch.f.type === 'photo' ? (row.data[k] ? { img: row.data[k].c } : '') : (ch.f.type === 'link' && asUrl(row.data[k])) || textOf(ch.f, row.data[k]);
  if (src === 'x') {
    if (k === 'no') return caseNo(row.c);
    if (k === 'by') return row.by ? row.by.data.name || '' : row.m.byName || '';
    return String(row.c.mentions.filter(m => m.by === row.a.n).length);
  }
  const data = src === 'c' ? row.c.shared : src === 'm' ? row.m.data : row.a ? row.a.data : null;
  if (!data) return '';
  if (ch.f.type === 'photo') return data[k] ? { img: data[k].c } : '';
  return (ch.f.type === 'link' && asUrl(data[k])) || textOf(ch.f, data[k]);
}

/* ===== محرك التخطيط ===== */
function layout(landscape) {
  const W = landscape ? 1754 : 1240, H = landscape ? 1240 : 1754;
  const ctx = document.createElement('canvas').getContext('2d');
  const top = MARGIN + HEAD, bottom = H - MARGIN - FOOT;
  const L = { W, H, top, bottom, width: W - 2 * MARGIN, pages: [], y: top };
  L.links = [];
  L.page = () => { L.pages.push([]); L.links.push([]); L.y = top; };
  L.add = op => L.pages[L.pages.length - 1].push(op);
  L.fresh = () => L.y === top;
  L.need = h_ => { if (L.y + h_ > bottom) L.page(); };
  L.measure = (t, size, bold) => { ctx.font = `${bold ? 700 : 400} ${size}px ${FONT}`; return ctx.measureText(t).width; };
  L.wrap = (text, width, size, bold) => {
    const out = [];
    for (const para of String(text).split('\n')) {
      let line = '';
      for (let word of para.split(' ')) {
        const next = line ? line + ' ' + word : word;
        if (L.measure(next, size, bold) <= width) { line = next; continue; }
        if (line) out.push(line);
        while (word.length > 1 && L.measure(word, size, bold) > width) {
          let n = word.length - 1;
          while (n > 1 && L.measure(word.slice(0, n), size, bold) > width) n--;
          out.push(word.slice(0, n)); word = word.slice(n);
        }
        line = word;
      }
      out.push(line);
    }
    return out;
  };
  return L;
}
const rect = (x, y, w, h_, fill, stroke) => g => { if (fill) { g.fillStyle = fill; g.fillRect(x, y, w, h_); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1; g.strokeRect(x + .5, y + .5, w, h_); } };
/* x هو الحافة اليمنى للنص */
const text = (t, x, y, size, color = INK, bold, align = 'right') => g => { g.font = `${bold ? 700 : 400} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align; g.direction = 'rtl'; g.textBaseline = 'middle'; g.fillText(t, x, y); };
const picture = (id, x, y, w, h_) => async (g, load) => {
  g.fillStyle = SOFT; g.fillRect(x, y, w, h_);
  const b = await load(id); if (!b) return;
  const k = Math.min(w / b.width, h_ / b.height);
  g.drawImage(b, x + (w - b.width * k) / 2, y + (h_ - b.height * k) / 2, b.width * k, b.height * k);
  b.close();
};
function heading(L, title, keep = 120, big) {
  if (L.y + keep > L.bottom) L.page();
  const h_ = big ? 52 : 40, size = big ? 28 : 22;
  L.add(rect(MARGIN, L.y, L.width, h_, big ? BRAND : SOFT));
  L.add(text(title, L.W - MARGIN - 14, L.y + h_ / 2, size, big ? '#fff' : BRAND, true));
  L.y += h_ + 10;
}

/* صف جدول قد يمتد لأكثر من صفحة. cells من اليمين إلى اليسار */
function tableRow(L, widths, cells, { size, fill, bold, labelFirst, right = L.W - MARGIN, repeat }) {
  const pad = 8, lh = Math.round(size * 1.55);
  const parts = cells.map((c, i) => c && c.img ? c : L.wrap(c || '', widths[i] - 2 * pad, size, bold || (labelFirst && i === 0)));
  const imgH = i => Math.round((widths[i] - 2 * pad) * 1.5);
  const imageNeed = Math.max(0, ...parts.map((p, i) => p.img ? imgH(i) + 2 * pad : 0));
  let done = 0;
  const total = Math.max(1, ...parts.map(p => p.img ? 1 : p.length));
  while (done < total) {
    const want = Math.max(done ? 0 : imageNeed, (total - done) * lh + 2 * pad);
    const whole = L.bottom - L.top - 60;
    if (L.y + want > L.bottom && (want <= whole || L.bottom - L.y < Math.max(3 * lh, done ? 0 : imageNeed))) { L.page(); if (repeat) repeat(); }
    const fit = Math.max(1, Math.floor((L.bottom - L.y - 2 * pad) / lh)), take = Math.min(fit, total - done);
    const h_ = Math.max(done ? 0 : imageNeed, take * lh + 2 * pad);
    let x = right;
    parts.forEach((p, i) => {
      const w = widths[i];
      L.add(rect(x - w, L.y, w, h_, fill || (labelFirst && i === 0 ? SOFT : null), LINE));
      if (p.img) { if (!done) L.add(picture(p.img, x - w + pad, L.y + pad, w - 2 * pad, imgH(i))); }
      else {
        const url = typeof cells[i] === 'string' && /^(https?:\/\/|geo:)\S+$/i.test(cells[i]) ? cells[i] : '';
        if (url) L.links[L.pages.length - 1].push({ x: x - w, y: L.y, w, h: h_, url });
        p.slice(done, done + take).forEach((t, n) => L.add(text(t, x - pad, L.y + pad + lh * n + lh / 2, size, url ? '#1d4ed8' : fill === BRAND ? '#fff' : labelFirst && i === 0 ? MUTE : INK, bold || (labelFirst && i === 0))));
      }
      x -= w;
    });
    L.y += h_; done += take;
  }
}

/* ===== الكشف الجدولي ===== */
function columnPlan(L0, choices, rows, width) {
  /* تُحذف الأعمدة الفارغة تماماً */
  const used = choices.filter(ch => rows.some(r => valueOf(ch, r)));
  for (const size of [21, 19, 17, 15]) {
    const serial = size * 2.6;
    const cols = used.map(ch => {
      if (ch.f && ch.f.type === 'photo') return { ch: { ...ch, label: 'الصورة' }, min: 96, nat: 104, fixed: true };
      let nat = L0.measure(ch.label, size, true), word = 0;
      for (const r of rows.slice(0, 250)) for (const line of String(valueOf(ch, r)).split('\n')) {
        nat = Math.max(nat, Math.min(L0.measure(line, size), 420));
        for (const w of line.split(' ')) word = Math.max(word, Math.min(L0.measure(w, size), 200));
      }
      const headWord = Math.max(...ch.label.split(' ').map(w => L0.measure(w, size, true)));
      return { ch, nat: nat + 20, min: Math.max(word, headWord, Math.min(nat, 60)) + 20 };
    });
    const min = cols.reduce((a, c) => a + c.min, serial), nat = cols.reduce((a, c) => a + c.nat, serial);
    if (min <= width || size === 15) return { cols, size, serial, min, nat };
  }
}
function tableSection(L, title, rows, plan) {
  const { cols, size, serial } = plan;
  if (!cols.length) return;
  const free = L.width - serial - cols.filter(c => c.fixed).reduce((a, c) => a + c.nat, 0);
  const flex = cols.filter(c => !c.fixed), sumNat = flex.reduce((a, c) => a + c.nat, 0), sumMin = flex.reduce((a, c) => a + c.min, 0);
  const width = c => c.fixed ? c.nat : sumNat <= free ? c.nat * free / sumNat : sumMin >= free ? c.min * free / sumMin : c.min + (c.nat - c.min) * (free - sumMin) / (sumNat - sumMin);
  const widths = [serial, ...cols.map(width)];
  const headRow = () => tableRow(L, widths, ['م', ...cols.map(c => c.ch.label)], { size, fill: BRAND, bold: true });
  heading(L, `${title} (${rows.length})`, 220);
  headRow();
  rows.forEach((r, i) => tableRow(L, widths, [String(i + 1), ...cols.map(c => valueOf(c.ch, r))], { size, repeat: headRow }));
  L.y += 16;
}

/* ===== البطاقة: صورة على اليسار وبيانات على اليمين ===== */
function profile(L, row, choices) {
  const photo = choices.find(c => c.f && c.f.type === 'photo' && valueOf(c, row));
  const pairs = choices.filter(c => !(c.f && c.f.type === 'photo')).map(c => [c.label, valueOf(c, row)]).filter(p => p[1]);
  const PW = 236, PH = 354;
  let limit = -1, page = L.pages.length;
  if (photo) {
    if (L.y + PH > L.bottom) L.page();
    page = L.pages.length;
    L.add(rect(MARGIN, L.y, PW, PH, null, LINE)); L.add(picture(valueOf(photo, row).img, MARGIN + 3, L.y + 3, PW - 6, PH - 6));
    limit = L.y + PH + 6;
  }
  for (const pair of pairs) {
    const beside = L.pages.length === page && L.y < limit;
    const w = L.width - (beside ? PW + 14 : 0), label = Math.min(230, w * .3);
    tableRow(L, [label, w - label], pair, { size: 20, labelFirst: true });
  }
  if (L.pages.length === page) L.y = Math.max(L.y, limit);
  L.y += 14;
}
function otherImages(L, row, data, scope) {
  imageGrid(L, live(scope).filter(f => f.type === 'images').flatMap(f => data[f.k] || []).map(x => x.id));
}
function imageGrid(L, ids) {
  if (!ids.length) return;
  const w = Math.floor((L.width - 20) / 3), h_ = Math.round(w * 1.1);
  heading(L, 'صور أخرى', h_ + 60);
  ids.forEach((id, i) => {
    if (i % 3 === 0) { if (i) L.y += h_ + 10; L.need(h_); }
    const x = L.W - MARGIN - w - (i % 3) * (w + 10);
    L.add(rect(x, L.y, w, h_, null, LINE)); L.add(picture(id, x + 3, L.y + 3, w - 6, h_ - 6));
  });
  L.y += h_ + 16;
}
function mentionTable(L, L0, title, rows, choices) {
  if (rows.length) tableSection(L, title, rows, columnPlan(L0, choices, rows, L.width));
}

/* items: {people, mentions}، opt: {shape, who, fields, mfields, orientation, images} */
function buildReport(items, opt) {
  const pickC = (kind, ids) => { const all = new Map(fieldChoices(kind).map(c => [c.id, c])); return ids.map(i => all.get(i)).filter(Boolean); };
  const fields = pickC('person', opt.fields), mfields = pickC('mention', opt.mfields);
  const wantP = opt.who !== 'mentions', wantM = opt.who !== 'people';
  const L0 = layout(false);
  let landscape = opt.orientation === 'landscape';
  if (opt.orientation === 'auto' && opt.shape === 'table') {
    const plans = [];
    if (wantP && items.people.length) plans.push(columnPlan(L0, fields, items.people, L0.width));
    if (wantM && items.mentions.length) plans.push(columnPlan(L0, mfields, items.mentions, L0.width));
    landscape = plans.some(p => p && (p.min > L0.width || p.nat > L0.width * 1.15 || p.size < 21));
  }
  const L = layout(landscape);
  L.page();
  if (opt.shape === 'table') {
    if (wantP && items.people.length) tableSection(L, 'المتهمون الأساسيون', items.people, columnPlan(L, fields, items.people, L.width));
    if (wantM && items.mentions.length) { if (!L.fresh()) L.page(); mentionTable(L, L, 'المذكورون', items.mentions, mfields); }
  } else if (opt.shape === 'card') {
    if (wantP) for (const row of items.people) {
      if (!L.fresh()) L.page();
      heading(L, `${row.a.data.name || '(بلا اسم)'}  —  ${caseNo(row.c)}`, 400, true);
      profile(L, row, fields);
      if (opt.images) otherImages(L, row, row.a.data, 'person');
      if (wantM) mentionTable(L, L, `من ذكرهم`, items.mentions.filter(m => m.c === row.c && m.by === row.a), mfields.filter(c => c.id !== 'x:by' && c.id !== 'x:no'));
    }
    const loose = items.mentions.filter(m => wantM && (!wantP || !items.people.some(p => p.c === m.c && p.a === m.by)));
    for (const row of loose) {
      if (!L.fresh()) L.page();
      heading(L, `${row.m.data.name || '(بلا اسم)'}  —  مذكور`, 400, true);
      profile(L, row, mfields);
      if (opt.images) otherImages(L, row, row.m.data, 'mention');
    }
  } else {
    const byCase = new Map();
    for (const p of items.people) { if (!byCase.has(p.c)) byCase.set(p.c, []); byCase.get(p.c).push(p); }
    for (const [c, people] of byCase) {
      if (!L.fresh()) L.page();
      heading(L, `القضية ${caseNo(c)}`, 300, true);
      const shared = fields.filter(f => f.id.startsWith('c:')).map(f => [f.label, valueOf(f, { c })]).filter(p => p[1]);
      if (shared.length) { heading(L, 'بيانات القضية'); shared.forEach(p => tableRow(L, [280, L.width - 280], p, { size: 20, labelFirst: true })); L.y += 14; }
      if (wantP) people.forEach((row, i) => {
        heading(L, `${i + 1}. ${row.a.data.name || '(بلا اسم)'}`, 420);
        profile(L, row, fields.filter(f => !f.id.startsWith('c:') && f.id !== 'x:no'));
        if (opt.images) otherImages(L, row, row.a.data, 'person');
      });
      if (wantM) mentionTable(L, L, 'المذكورون في القضية', items.mentions.filter(m => m.c === c && people.some(p => p.a === m.by)), mfields.filter(f => f.id !== 'x:no'));
    }
  }
  while (L.pages.length && !L.pages[L.pages.length - 1].length) { L.pages.pop(); L.links.pop(); }
  return L;
}

/* ===== رسم الصفحات وكتابة PDF ===== */
async function paint(L, index, meta) {
  const cv = document.createElement('canvas'); cv.width = L.W; cv.height = L.H;
  const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, L.W, L.H);
  const right = L.W - MARGIN, foot = L.H - MARGIN - 14;
  text(meta.title, right, MARGIN + 22, 28, INK, true)(g);
  text(meta.when, MARGIN, MARGIN + 22, 19, MUTE, false, 'left')(g);
  if (meta.secret) { rect(L.W / 2 - 55, MARGIN + 4, 110, 36, null, '#b3261e')(g); text('سـري', L.W / 2, MARGIN + 23, 22, '#b3261e', true, 'center')(g); }
  rect(MARGIN, MARGIN + HEAD - 14, L.width, 3, BRAND)(g);
  rect(MARGIN, L.H - MARGIN - FOOT + 8, L.width, 1, LINE)(g);
  text(meta.sign, right, foot, 19, INK, true)(g);
  text(`صفحة ${index + 1} من ${L.pages.length}`, MARGIN, foot, 19, MUTE, false, 'left')(g);
  const load = async id => { try { const r = await get('blobs', id); return r ? await createImageBitmap(new Blob([await open_(KEY, r)], { type: r.type })) : null; } catch (_) { return null; } };
  for (const op of L.pages[index]) await op(g, load);
  return cv;
}
function pdfFile(pages) {
  const chunks = [], offsets = []; let at = 0;
  const push = d => { if (typeof d === 'string') d = te.encode(d); chunks.push(d); at += d.length; };
  const obj = (n, body, stream) => {
    offsets[n] = at; push(`${n} 0 obj\n${body}\n`);
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  const notes = []; let next = 3 + pages.length * 3;
  const pdfText = u => encodeURI(decodeURI(u)).replace(/[()\\]/g, c => '\\' + c);
  pages.forEach((p, i) => {
    const n = 3 + i * 3, w = (p.w * 72 / 150).toFixed(2), h_ = (p.h * 72 / 150).toFixed(2), draw = `q ${w} 0 0 ${h_} 0 0 cm /I Do Q`;
    const mine = (p.links || []).map(l => {
      const id = next++, pt = v => (v * 72 / 150).toFixed(2);
      let uri; try { uri = pdfText(l.url); } catch (_) { uri = l.url.replace(/[^\x21-\x7e]|[()\\]/g, ''); }
      notes.push([id, `<</Type/Annot/Subtype/Link/Border[0 0 0]/Rect[${pt(l.x)} ${pt(p.h - l.y - l.h)} ${pt(l.x + l.w)} ${pt(p.h - l.y)}]/A<</S/URI/URI(${uri})>>>>`]);
      return `${id} 0 R`;
    });
    obj(n, `<</Type/Page/Parent 2 0 R${mine.length ? `/Annots[${mine.join(' ')}]` : ''}/MediaBox[0 0 ${w} ${h_}]/Resources<</XObject<</I ${n + 2} 0 R>>>>/Contents ${n + 1} 0 R>>`);
    obj(n + 1, `<</Length ${draw.length}>>`, draw);
    obj(n + 2, `<</Type/XObject/Subtype/Image/Width ${p.w}/Height ${p.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.jpg.length}>>`, p.jpg);
  });
  notes.forEach(([id, body]) => obj(id, body));
  const xref = at, size = next;
  push(`xref\n0 ${size}\n0000000000 65535 f \n` + Array.from({ length: size - 1 }, (_, i) => `${String(offsets[i + 1]).padStart(10, '0')} 00000 n \n`).join(''));
  push(`trailer\n<</Size ${size}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`);
  return chunks;
}
async function renderPart(L, from, to, meta, progress) {
  const pages = [];
  for (let i = from; i < to; i++) {
    progress(i - from + 1, to - from);
    const cv = await paint(L, i, meta);
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .86));
    pages.push({ links: L.links[i], w: cv.width, h: cv.height, jpg: new Uint8Array(await blob.arrayBuffer()) });
    cv.width = 1; cv.height = 1;
  }
  return pdfFile(pages);
}

/* ===== شاشة إعداد التقرير ===== */
let rep = null;
function reportScreen(items, back = home) {
  if (!user.canExport) return toast('ليس لديك صلاحية التصدير', 'warn');
  if (items) {
    if (!items.people.length && !items.mentions.length) return toast('لا توجد سجلات للتقرير', 'warn');
    const who = !items.people.length ? 'mentions' : 'people';
    rep = { items, back, title: who === 'mentions' ? 'كشف المذكورين' : 'كشف بيانات', shape: 'table', who, orientation: 'auto', images: true,
      fields: ['p:photo', 'p:name', 'p:age', 'p:phones', 'p:village', 'p:district', 'p:aorg', 'p:aplace'],
      mfields: ['m:photo', 'm:name', 'm:age', 'm:phones', 'm:class', 'x:by'] };
  }
  view = 'report'; ed = null;
  const set = reportCfg();
  const save = () => saveConfig();
  const redraw = () => { const y = scrollY; reportScreen(null); scrollTo(0, y); };
  const seg = (key, options) => h('div', { class: 'seg' }, options.map(([v, t]) => btn(t, () => { rep[key] = v; redraw(); }, rep[key] === v ? 'on' : '')));
  const picker = (label, kind, key) => {
    const all = fieldChoices(kind), chosen = rep[key].filter(id => all.some(c => c.id === id));
    const ordered = [...chosen.map(id => all.find(c => c.id === id)), ...all.filter(c => !chosen.includes(c.id))];
    const move = (i, d) => { const j = i + d; if (j < 0 || j >= chosen.length) return; [chosen[i], chosen[j]] = [chosen[j], chosen[i]]; rep[key] = chosen; redraw(); };
    return h('details', { class: 'card', open: rep.open === key ? '' : null, ontoggle: e => { if (e.target.open) rep.open = key; else if (rep.open === key) rep.open = null; } },
      h('summary', null, `${label} (${chosen.length})`),
      h('div', { class: 'row' }, btn('تحديد الكل', () => { rep[key] = ordered.map(c => c.id); redraw(); }, 's g'), btn('إلغاء الكل', () => { rep[key] = []; redraw(); }, 's g')),
      ordered.map((c, i) => h('div', { class: 'row pickrow' },
        h('label', { class: 'check g' }, h('input', { type: 'checkbox', checked: i < chosen.length, onchange: e => { rep[key] = e.target.checked ? [...chosen, c.id] : chosen.filter(x => x !== c.id); redraw(); } }), c.label),
        i < chosen.length ? [btn('▲', () => move(i, -1), 's x'), btn('▼', () => move(i, 1), 's x')] : null)));
  };
  const templates = [...BUILTIN(), ...set.templates];
  show(top_('تقرير PDF', rep.back),
    h('div', { class: 'card ok-card' }, `${rep.items.people.length} أساسي • ${rep.items.mentions.length} مذكور`),
    h('h3', null, 'القوالب المحفوظة'),
    h('div', { class: 'chips' }, templates.map(t => btn(t.name, () => { Object.assign(rep, { shape: t.shape, who: t.who, fields: [...t.fields], mfields: [...t.mfields], title: t.name }); redraw(); })),
      set.templates.length ? btn('🗑 حذف قالب', async () => { const n = await askText('اسم القالب المراد حذفه'); if (!n) return; set.templates = set.templates.filter(t => t.name !== clean(n)); await save(); redraw(); }, 's') : null),
    h('div', { class: 'card' }, h('label', { class: 'l' }, 'عنوان التقرير'), h('input', { type: 'text', value: rep.title, oninput: e => rep.title = e.target.value })),
    h('div', { class: 'card' }, h('label', { class: 'l' }, 'شكل التقرير'), seg('shape', Object.entries(SHAPES))),
    h('div', { class: 'card' }, h('label', { class: 'l' }, 'المحتوى'), seg('who', [['people', 'الأساسيون'], ['mentions', 'المذكورون'], ['both', 'الاثنان']])),
    rep.who !== 'mentions' ? picker('حقول الأساسيين والقضية', 'person', 'fields') : null,
    rep.who !== 'people' ? picker('حقول المذكورين', 'mention', 'mfields') : null,
    h('div', { class: 'card' }, h('label', { class: 'l' }, 'اتجاه الصفحة (A4)'), seg('orientation', [['auto', 'تلقائي'], ['portrait', 'عمودي'], ['landscape', 'أفقي']]),
      rep.shape !== 'table' ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: rep.images, onchange: e => rep.images = e.target.checked }), 'تضمين «الصور الأخرى» مع الصورة الشخصية') : null),
    h('div', { class: 'card' }, h('label', { class: 'l' }, 'التوقيع أسفل كل صفحة'), h('input', { type: 'text', value: set.sign, onchange: async e => { set.sign = clean(e.target.value); await save(); toast('تم حفظ التوقيع'); } }),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: set.secret, onchange: async e => { set.secret = e.target.checked; await save(); } }), 'وضع كلمة «سري» على كل صفحة')),
    h('div', { class: 'row' }, btn('حفظ هذه الاختيارات كقالب', async () => {
      const name = clean(await askText('اسم القالب', rep.title) || ''); if (!name) return;
      set.templates = [...set.templates.filter(t => t.name !== name), { name, shape: rep.shape, who: rep.who, fields: rep.fields, mfields: rep.mfields }];
      await save(); toast('تم حفظ القالب'); redraw();
    }, 's g')),
    h('div', { class: 'bar' }, btn('معاينة وإنشاء PDF', previewReport)));
}
async function previewReport() {
  if ((rep.who !== 'mentions' && !rep.fields.length) || (rep.who !== 'people' && !rep.mfields.length)) return toast('اختر حقلاً واحداً على الأقل', 'warn');
  showPdf(() => buildReport(rep.items, rep), rep.title, () => reportScreen(null));
}
async function showPdf(build, title, back) {
  if (!user.canExport) return toast('ليس لديك صلاحية التصدير', 'warn');
  view = 'preview';
  show(top_('المعاينة', back), h('div', { class: 'card' }, 'جاري تجهيز الصفحات…'));
  try {
    if (document.fonts) await Promise.all([400, 700].map(w => document.fonts.load(`${w} 20px 'IBM Plex Sans Arabic'`, 'أبجد'))).catch(() => {});
    const set = reportCfg(), L = build();
    if (!L.pages.length || !L.pages.some(p => p.length)) return show(top_('المعاينة', back), h('div', { class: 'card warn' }, 'لا يوجد محتوى حسب هذه الاختيارات.'));
    const meta = { title: clean(title) || 'تقرير', sign: set.sign, secret: set.secret, when: new Date().toLocaleString('ar-EG-u-nu-latn-ca-gregory', { dateStyle: 'short', timeStyle: 'short' }) };
    const first = await paint(L, 0, meta);
    first.className = 'sheet';
    const total = L.pages.length, parts = [];
    for (let i = 0; i < total; i += PAGES_PER_FILE) parts.push([i, Math.min(total, i + PAGES_PER_FILE)]);
    const time = stamp();
    show(top_('المعاينة', back),
      h('div', { class: 'card ok-card' }, `${total} صفحة • ${L.W > L.H ? 'أفقي' : 'عمودي'}`, parts.length > 1 ? h('div', { class: 'hint' }, `مقسم إلى ${parts.length} ملفات حتى لا يثقل الهاتف. الترقيم متصل.`) : null),
      parts.map(([a, b], i) => {
        const label = parts.length > 1 ? `⬇ الملف ${i + 1} (الصفحات ${a + 1}-${b})` : '⬇ تنزيل PDF';
        const button = btn(label, async () => {
          button.disabled = true;
          try {
            const chunks = await renderPart(L, a, b, meta, (n, of) => button.textContent = `جاري الرسم ${n} من ${of}…`);
            download(chunks, `report-${time}${parts.length > 1 ? '-' + (i + 1) : ''}.pdf`, 'application/pdf');
            button.textContent = '✓ ' + label.slice(2); button.className = 's g'; toast('تم إنشاء ملف PDF');
          } catch (e) { button.textContent = label; toast('تعذر: ' + (e.message || e)); }
          button.disabled = false;
        }, 'g');
        return h('div', { class: 'row' }, button);
      }),
      h('h3', null, 'الصفحة الأولى'), first);
  } catch (e) { toast('تعذر إعداد التقرير: ' + (e.message || e)); back(); }
}
