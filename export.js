'use strict';
/* ZIP و Excel و تقرير HTML — بدون مكتبات */
const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let j = 0; j < 8; j++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c; } return t; })();
function crc32(b) { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }

/* files: [{name, data: Uint8Array|string}] */
function zip(files) {
  const parts = [], central = []; let off = 0;
  const head = (size, vals) => { const u = new Uint8Array(size), d = new DataView(u.buffer); for (const [p, n, v] of vals) n === 2 ? d.setUint16(p, v, true) : d.setUint32(p, v, true); return u; };
  for (const f of files) {
    const name = te.encode(f.name), data = typeof f.data === 'string' ? te.encode(f.data) : f.data, crc = crc32(data);
    const lh = head(30, [[0, 4, 0x04034b50], [4, 2, 20], [6, 2, 0x0800], [12, 2, 33], [14, 4, crc], [18, 4, data.length], [22, 4, data.length], [26, 2, name.length]]);
    const ch = head(46, [[0, 4, 0x02014b50], [4, 2, 20], [6, 2, 20], [8, 2, 0x0800], [14, 2, 33], [16, 4, crc], [20, 4, data.length], [24, 4, data.length], [28, 2, name.length], [42, 4, off]]);
    parts.push(lh, name, data); central.push(ch, name); off += 30 + name.length + data.length;
  }
  const cs = central.reduce((a, b) => a + b.length, 0);
  const end = head(22, [[0, 4, 0x06054b50], [8, 2, files.length], [10, 2, files.length], [12, 4, cs], [16, 4, off]]);
  return [...parts, ...central, end];
}

const X = s => String(s).replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = n => { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
const LIMIT = 32000;

/* sheet: {name, head:[], rows:[{cells:[string|{t,url}|{t,loc}|{img}|{date}]}]} */
function xlsx(sheets) {
  const NS = 'http://schemas.openxmlformats.org/', R = NS + 'officeDocument/2006/relationships', XH = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const rels = a => XH + `<Relationships xmlns="${NS}package/2006/relationships">` + a.map((r, i) => `<Relationship Id="rId${i + 1}" Type="${R}/${r[0]}" Target="${X(r[1])}"${r[2] ? ' TargetMode="External"' : ''}/>`).join('') + '</Relationships>';
  const files = [], overrides = []; let media = 0;
  const part = (p, type, data) => { files.push({ name: p, data }); overrides.push(`<Override PartName="/${p}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`); };

  sheets.forEach((s, si) => {
    const links = [], external = [], images = [];
    let xml = '', r = 1;
    const cell = (c, v, style) => {
      const ref = colName(c) + r;
      if (v && v.date) return `<c r="${ref}" s="3"><v>${Date.parse(v.date) / 864e5 + 25569}</v></c>`;
      if (v && v.img) { images.push({ c, r: r - 1, data: v.img }); return `<c r="${ref}" s="1"/>`; }
      if (v && typeof v === 'object') {
        if (v.url) external.push({ ref, url: v.url }); else if (v.loc) links.push(`<hyperlink ref="${ref}" location="${X(v.loc)}" display="${X(v.t)}"/>`);
        style = v.url || v.loc ? 2 : style; v = v.t;
      }
      if (v === '' || v == null) return '';
      return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${X(v)}</t></is></c>`;
    };
    const widths = s.head.map(t => /^تاريخ(?!.*للفرز)/.test(t) ? 38 : Math.min(40, Math.max(14, t.length + 4)));
    xml += `<row r="1">${s.head.map((t, c) => cell(c, t, 4)).join('')}</row>`;
    for (const row of s.rows) {
      r++;
      const hasImg = row.cells.some(v => v && v.img);
      xml += `<row r="${r}"${hasImg ? ' ht="96" customHeight="1"' : ''}>${row.cells.map((v, c) => cell(c, v, 1)).join('')}</row>`;
    }
    const last = colName(s.head.length - 1) + r;
    external.forEach((l, i) => links.push(`<hyperlink ref="${l.ref}" r:id="rId${i + 1}"/>`));
    const sheetRels = external.map(l => ['hyperlink', l.url, true]);
    let drawing = '';
    if (images.length) {
      drawing = `<drawing r:id="rId${sheetRels.length + 1}"/>`;
      sheetRels.push(['drawing', `../drawings/drawing${si + 1}.xml`]);
      const anchors = [], dr = [];
      images.forEach((im, i) => {
        media++;
        files.push({ name: `xl/media/image${media}.jpeg`, data: im.data });
        dr.push(['image', `../media/image${media}.jpeg`]);
        anchors.push(`<xdr:oneCellAnchor><xdr:from><xdr:col>${im.c}</xdr:col><xdr:colOff>47625</xdr:colOff><xdr:row>${im.r}</xdr:row><xdr:rowOff>47625</xdr:rowOff></xdr:from><xdr:ext cx="723900" cy="1085850"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 2}" name="p${i}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`);
      });
      part(`xl/drawings/drawing${si + 1}.xml`, 'drawing', XH + `<xdr:wsDr xmlns:xdr="${NS}drawingml/2006/spreadsheetDrawing" xmlns:a="${NS}drawingml/2006/main" xmlns:r="${R}">${anchors.join('')}</xdr:wsDr>`);
      files.push({ name: `xl/drawings/_rels/drawing${si + 1}.xml.rels`, data: rels(dr) });
    }
    part(`xl/worksheets/sheet${si + 1}.xml`, 'spreadsheetml.worksheet', XH + `<worksheet xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${R}"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${xml}</sheetData><autoFilter ref="A1:${last}"/>${links.length ? `<hyperlinks>${links.join('')}</hyperlinks>` : ''}<pageSetup orientation="landscape"/>${drawing}</worksheet>`);
    if (sheetRels.length) files.push({ name: `xl/worksheets/_rels/sheet${si + 1}.xml.rels`, data: rels(sheetRels) });
  });

  part('xl/workbook.xml', 'spreadsheetml.sheet.main', XH + `<workbook xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${R}"><bookViews><workbookView/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${X(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${sheets.map((s, i) => `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${X(s.name)}'!$A$1:$${colName(s.head.length - 1)}$${s.rows.length + 1}</definedName>`).join('')}</definedNames></workbook>`);
  part('xl/styles.xml', 'spreadsheetml.styles', XH + `<styleSheet xmlns="${NS}spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Arial"/></font><font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF14433D"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1" readingOrder="2"/></xf><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf><xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs></styleSheet>`);
  files.push({ name: 'xl/_rels/workbook.xml.rels', data: rels([...sheets.map((s, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`]), ['styles', 'styles.xml']]) });
  files.push({ name: '_rels/.rels', data: rels([['officeDocument', 'xl/workbook.xml']]) });
  files.unshift({ name: '[Content_Types].xml', data: XH + `<Types xmlns="${NS}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/>${overrides.join('')}</Types>` });
  const chunks = zip(files), out = new Uint8Array(chunks.reduce((a, b) => a + b.length, 0));
  let p = 0; for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}

/* ===== بناء بيانات التصدير ===== */
const safeName = s => (clean(s).replace(/[\\/:*?"<>|#%\n]+/g, ' ').trim() || 'file').slice(-80);
const relUrl = p => p.split('/').map(encodeURIComponent).join('/');

/* env: {cases (المختارة), allCases, fields, readBlob(id)->Uint8Array, sortDates} */
async function buildExport(env) {
  const { cases, fields } = env, media = new Map(), used = new Set();
  const live = s => fields[s].filter(f => !f.off);
  async function addFile(id, folder, name) {
    if (media.has(id)) return media.get(id);
    const data = await env.readBlob(id);
    if (!data) return null;
    const dot = name.lastIndexOf('.'), stem = safeName(dot > 0 ? name.slice(0, dot) : name), ext = dot > 0 ? name.slice(dot) : '';
    let path = `${folder}/${stem}${ext}`;
    for (let i = 2; used.has(path); i++) path = `${folder}/${stem} ${i}${ext}`;
    used.add(path); const m = { path, data }; media.set(id, m); return m;
  }
  /* أين ورد كل شخص (من كل القاعدة) */
  const seen = new Map();
  for (const c of env.allCases) {
    const add = (pid, role) => { if (c.orphan) return; if (!seen.has(pid)) seen.set(pid, []); seen.get(pid).push({ id: c.id, text: `${role} في \u200E${c.no || 'مسودة'}` }); };
    c.accused.forEach(a => add(a.pid, 'أساسي'));
    c.mentions.forEach(m => add(m.pid, 'مذكور'));
  }
  const others = (pid, caseId) => [...new Set((seen.get(pid) || []).filter(x => x.id !== caseId).map(x => x.text))].join('\n');

  const people = [], mentions = [];
  for (const c of cases) {
    const folder = c.no || c.id;
    const files = [];
    for (const f of c.files) { const m = await addFile(f.id, `files/${folder}`, f.name); if (m) files.push({ ...f, path: m.path }); }
    const media_ = async (scope, data, label) => {
      const out = {};
      for (const f of live(scope)) {
        const v = data[f.k];
        if (f.type === 'photo' && v) {
          const o = await addFile(v.o, `images/${folder}`, `${label} ${f.label}.jpg`);
          out[f.k] = { thumb: await env.readBlob(v.c), path: o && o.path };
        }
        if (f.type === 'images' && v) {
          out[f.k] = [];
          for (const [i, x] of v.entries()) { const m = await addFile(x.id, `images/${folder}`, `${label} ${f.label} ${i + 1}.jpg`); if (m) out[f.k].push(m.path); }
        }
      }
      return out;
    };
    for (const a of c.accused) {
      const code = `${c.no || c.id}-م${a.n}`;
      people.push({ c, a, code, media: await media_('person', a.data, `${a.n} ${a.data.name || ''}`), files: files.filter(f => f.owners.includes(a.n)), also: others(a.pid, c.id) });
    }
    for (const [i, m] of c.mentions.entries()) {
      const by = c.accused.find(a => a.n === m.by) || (c.orphan ? { data: { name: m.byName } } : undefined);
      mentions.push({ c, m, by, code: by && by.n ? `${c.no || c.id}-م${by.n}` : '', media: await media_('mention', m.data, `مذكور ${i + 1} ${m.data.name || ''}`), also: others(m.pid, c.id) });
    }
  }
  return { people, mentions, media, live };
}

function sheetsFrom(x, sortDates) {
  const caseF = x.live('case'), sheet = (name, scope, list, lead, tail) => {
    const fs = x.live(scope), cols = [];
    for (const l of lead) cols.push(l);
    const addField = (f, src) => {
      if (f.type === 'photo') {
        cols.push({ t: f.label, v: r => r.media[f.k] && r.media[f.k].thumb ? { img: r.media[f.k].thumb } : '' });
        cols.push({ t: `رابط ${f.label}`, v: r => r.media[f.k] && r.media[f.k].path ? { t: 'فتح الصورة', url: relUrl(r.media[f.k].path) } : '' });
      } else if (f.type === 'images') {
        const n = Math.max(0, ...list.map(r => (r.media[f.k] || []).length));
        for (let i = 0; i < n; i++) cols.push({ t: `${f.label} ${i + 1}`, v: r => (r.media[f.k] || [])[i] ? { t: `صورة ${i + 1}`, url: relUrl(r.media[f.k][i]) } : '' });
      } else {
        cols.push({ t: f.label, v: r => textOf(f, src(r)[f.k]) });
        if (f.type === 'date' && sortDates) cols.push({ t: `${f.label} (للفرز)`, v: r => src(r)[f.k] && src(r)[f.k].g ? { date: src(r)[f.k].g } : '' });
      }
    };
    fs.filter(f => f.k === 'name').forEach(f => addField(f, r => (r.a || r.m).data));
    caseF.forEach(f => addField(f, r => r.c.shared));
    fs.filter(f => f.k !== 'name').forEach(f => addField(f, r => (r.a || r.m).data));
    tail.forEach(t => cols.push(t));
    const rows = [];
    for (const r of list) {
      r.row = rows.length + 2;
      const cells = cols.map(c => c.v(r));
      /* النص الأطول من حد الخلية يكمل في صفوف تالية */
      const long = cells.map(v => typeof v === 'string' && v.length > LIMIT ? v.match(new RegExp(`[\\s\\S]{1,${LIMIT}}`, 'g')) : null);
      const n = Math.max(1, ...long.map(l => l ? l.length : 1));
      for (let i = 0; i < n; i++) rows.push({ cells: cells.map((v, k) => long[k] ? (long[k][i] || '') : i === 0 ? v : k < lead.length ? v : '') });
    }
    return { name, head: cols.map(c => c.t), rows };
  };

  /* أرقام صفوف الأساسيين تحسب أولاً لربط المذكورين بها */
  const nFiles = Math.max(0, ...x.people.map(p => p.files.length));
  const fileCols = Array.from({ length: nFiles }, (_, i) => ({ t: `ملف ${i + 1}`, v: r => r.files[i] ? { t: r.files[i].name, url: relUrl(r.files[i].path) } : '' }));
  const first = sheet('الأساسيين', 'person', x.people,
    [{ t: 'الرمز', v: r => r.code }, { t: 'رقم القضية', v: r => r.c.no || (r.c.orphan ? 'غير مربوط' : 'مسودة') }],
    [{ t: 'عدد المذكورين', v: r => String(r.c.mentions.filter(m => m.by === r.a.n).length) }, ...fileCols, { t: 'ورد أيضاً في', v: r => r.also }]);
  const rowOf = new Map(x.people.map(p => [p.code, p.row]));
  const second = sheet('المذكورين', 'mention', x.mentions,
    [{ t: 'رمز من ذكره', v: r => rowOf.has(r.code) ? { t: r.code, loc: `'الأساسيين'!A${rowOf.get(r.code)}` } : r.code },
      { t: 'ذكره', v: r => r.by ? r.by.data.name || '' : '' }, { t: 'رقم القضية', v: r => r.c.no || (r.c.orphan ? 'غير مربوط' : 'مسودة') }],
    [{ t: 'ورد أيضاً في', v: r => r.also }]);
  return [first, second];
}

/* تقرير HTML للطباعة والقراءة */
function htmlReport(x, title) {
  const e = X, br = s => e(s).replace(/\n/g, '<br>');
  const table = (scope, data) => '<table>' + x.live(scope).filter(f => textOf(f, data[f.k])).map(f => `<tr><th>${e(f.label)}</th><td>${br(textOf(f, data[f.k]))}</td></tr>`).join('') + '</table>';
  const pics = (scope, media) => x.live(scope).map(f => {
    const m = media[f.k];
    if (f.type === 'photo' && m && m.thumb) return `<img src="data:image/jpeg;base64,${b64(m.thumb)}">`;
    return '';
  }).join('');
  const links = paths => paths.map(p => `<a href="${relUrl(p.path)}">${e(p.name)}</a>`).join('');
  const extra = (scope, media) => links(x.live(scope).flatMap(f => f.type === 'photo' && media[f.k] && media[f.k].path ? [{ path: media[f.k].path, name: f.label }] : f.type === 'images' && media[f.k] ? media[f.k].map((path, i) => ({ path, name: `${f.label} ${i + 1}` })) : []));
  const cards = x.people.map(p => {
    const said = x.mentions.filter(m => m.c === p.c && m.m.by === p.a.n);
    const about = x.mentions.filter(m => m.m.pid === p.a.pid && m.m.by !== undefined);
    return `<section><header>${pics('person', p.media)}<div><h2>${e(p.a.data.name || '')}</h2><p>${e(p.code)}</p>${p.also ? `<p class="also">${br(p.also)}</p>` : ''}</div></header>
<h3>بيانات القضية</h3>${table('case', p.c.shared)}<h3>بياناته</h3>${table('person', p.a.data)}
${said.length ? `<h3>من ذكرهم (${said.length})</h3>` + said.map(m => `<div class="m">${pics('mention', m.media)}${table('mention', m.m.data)}${extra('mention', m.media)}</div>`).join('') : ''}
${about.length ? '<h3>من ذكره</h3>' + about.map(m => `<div class="m"><b>${e(m.by ? m.by.data.name : '')}</b> — ${e(m.c.no || 'مسودة')}<br>${br(clean(m.m.data.said))}</div>`).join('') : ''}
<div class="files">${links(p.files)}${extra('person', p.media)}</div></section>`;
  }).join('');
  const free = x.mentions.filter(m => m.c.orphan).map(m => `<div class="m"><b>ذكره: ${e(m.by.data.name || '—')}</b>${table('mention', m.m.data)}</div>`).join('');
  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)}</title><style>
body{font-family:system-ui,Arial,sans-serif;background:#eef1f0;color:#17211f;margin:0;padding:12px}main{max-width:820px;margin:auto}
section{background:#fff;border-radius:12px;padding:16px;margin-bottom:16px;border-top:6px solid #14433d}
header{display:flex;gap:14px;align-items:flex-start}img{width:100px;height:150px;object-fit:cover;border-radius:8px}h2{margin:0}h3{color:#14433d;border-bottom:2px solid #d5dddb;padding-bottom:4px}
table{width:100%;border-collapse:collapse;margin:4px 0}th,td{border:1px solid #d5dddb;padding:6px 8px;text-align:right;vertical-align:top;overflow-wrap:anywhere}th{width:34%;background:#f3f6f5}
.m{border:1px solid #d5dddb;border-radius:8px;padding:8px;margin-bottom:8px}.also{color:#8a5a00}.files a{display:inline-block;margin:4px 0 0 10px}
@media print{body{background:#fff;padding:0}section{break-before:page}section:first-of-type{break-before:auto}}</style></head><body><main><h1>${e(title)}</h1>${cards}${free ? `<section><h2>مذكورون غير مربوطين</h2>${free}</section>` : ''}</main></body></html>`;
}
