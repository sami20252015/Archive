'use strict';
/* أدوات، تواريخ، حقول، تشفير، تخزين */
const $ = s => document.querySelector(s);
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const k in attrs || {}) {
    const v = attrs[k];
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e[k] = v;
    else if (k === 'class') e.className = v;
    else if (k === 'value' || k === 'checked') e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat(3)) if (c !== null && c !== undefined && c !== false) e.append(c.nodeType ? c : String(c));
  return e;
}
const btn = (text, fn, cls) => h('button', { type: 'button', class: cls, onclick: fn }, text);
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), b => b.toString(16).padStart(2, '0')).join('');

/* تنظيف النصوص */
const latin = s => String(s).replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c));
const clean = s => String(s == null ? '' : s).replace(/[\u200e\u200f\u202a-\u202e]/g, '').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const norm = s => latin(clean(s)).replace(/[\u064B-\u0652\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/عبد ال/g, 'عبدال').toLowerCase();

/* التاريخ: أم القرى */
const hf = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
const pad = (n, l = 2) => String(n).padStart(l, '0');
function toH(d) { const p = {}; for (const x of hf.formatToParts(d)) p[x.type] = parseInt(x.value, 10); return { y: p.year, m: p.month, d: p.day }; }
const iso = (y, m, d) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
function hToG(y, m, d) {
  const approx = Date.UTC(622, 6, 19) + Math.round((y - 1) * 354.367 + (m - 1) * 29.5306 + d - 1) * 864e5;
  for (let i = -8; i <= 8; i++) {
    const t = new Date(approx + i * 864e5), x = toH(t);
    if (x.y === y && x.m === m && x.d === d) return t;
  }
  return null;
}
/* يقبل يوم/شهر/سنة أو سنة/شهر/يوم، والسنة أقل من 1700 تعد هجرية */
function parseDate(text) {
  const p = latin(text).trim().split(/[^0-9]+/).filter(Boolean);
  if (p.length !== 3) return null;
  let y, m, d;
  if (p[0].length === 4) [y, m, d] = p.map(Number); else if (p[2].length === 4) [d, m, y] = p.map(Number); else return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  if (y >= 1300 && y <= 1600) { const g = d <= 30 && hToG(y, m, d); return g ? { h: iso(y, m, d), g: g.toISOString().slice(0, 10), src: 'h' } : null; }
  if (y >= 1900 && y <= 2100) {
    const t = new Date(Date.UTC(y, m - 1, d));
    if (t.getUTCDate() !== d) return null;
    const x = toH(t);
    return { h: iso(x.y, x.m, x.d), g: iso(y, m, d), src: 'g' };
  }
  return null;
}
const dateText = v => !v ? '' : v.h ? `\u200E${v.h} هـ / \u200E${v.g} م` : (v.raw || '');

/* الحقول الافتراضية: [مفتاح، عنوان، نوع، إضافات] */
const F = (k, label, type = 'text', extra = {}) => ({ k, label, type, ...extra });
function defaultFields() {
  const sel = o => ({ options: o });
  return {
    case: [
      F('cdate', 'تاريخ القضية', 'date', { fixed: true }), F('orig', 'رقم الملف الأصلي'), F('ctype', 'نوع القضية'),
      F('facts', 'الوقائع باختصار', 'long'), F('cnotes', 'ملاحظات القضية', 'long')
    ],
    person: [
      F('name', 'الاسم الرباعي واللقب', 'text', { fixed: true }), F('kunya', 'الكنية'), F('mother', 'اسم الأم'), F('nid', 'الرقم الوطني', 'num'),
      F('age', 'العمر', 'num'), F('dob', 'تاريخ الميلاد', 'date'), F('pob', 'مكان الميلاد'), F('nat', 'الجنسية'),
      F('social', 'الحالة الاجتماعية', 'select', sel(['أعزب', 'متزوج', 'مطلق', 'أرمل'])), F('edu', 'المؤهل'), F('job', 'المهنة'), F('org', 'جهة العمل'),
      F('phones', 'الهواتف', 'multi'), F('addr', 'العنوان الأصلي'), F('home', 'السكن الحالي'), F('village', 'القرية'), F('district', 'المديرية'), F('gov', 'المحافظة'),
      F('charge', 'التهمة'), F('role', 'صفته في القضية', 'select', sel(['مشترك', 'مرتبط'])),
      F('status', 'وضع المتهم', 'select', sel(['رهن الإجراءات', 'محال', 'مفرج بالضمان', 'عائد من جهة الإحالة', 'فار'])),
      F('adate', 'تاريخ الضبط', 'date'), F('arrive', 'تاريخ الإيصال', 'date'), F('aorg', 'جهة الضبط'), F('aplace', 'مكان الضبط'),
      F('ref', 'جهة الإحالة'), F('rdate', 'تاريخ الإحالة', 'date'), F('rno', 'رقم مذكرة الإحالة'), F('dur1', 'مدة رهن الإجراءات', 'calc'),
      F('backdate', 'تاريخ العودة من جهة الإحالة', 'date'), F('dur2', 'المدة في جهة الإحالة', 'calc'),
      F('reldate', 'تاريخ الإفراج', 'date'), F('dur3', 'المدة بعد العودة', 'calc'),
      F('stage', 'مرحلة الإفراج', 'select', sel(['من رهن الإجراءات', 'من جهة الإحالة', 'بعد العودة من الإحالة', 'غير محدد'])),
      F('rorder', 'رقم أمر الإفراج'), F('rby', 'الجهة الآمرة بالإفراج'),
      F('guarantors', 'الضامنون', 'list', { cols: ['الاسم', 'الهاتف', 'الرقم الوطني', 'العنوان'] }),
      F('bailimg', 'صور الضمانة', 'images'), F('relnotes', 'ملاحظات الإفراج', 'long'), F('hist', 'سجل الحركة', 'calc'),
      F('priors', 'السوابق', 'multi'), F('seized', 'المضبوطات', 'multi'),
      F('nums', 'أرقام مهمة من محضر التصفح', 'list', { cols: ['الرقم', 'الاسم'] }),
      F('photo', 'الصورة الشخصية', 'photo'), F('images', 'صور أخرى', 'images')
    ],
    mention: [
      F('name', 'اسم المذكور', 'text', { fixed: true }), F('kunya', 'الكنية'), F('age', 'العمر', 'num'), F('class', 'التصنيف'), F('rel', 'صلته بالمتهم'), F('context', 'سياق ذكره'),
      F('said', 'نص ما قيل عنه', 'long'), F('phones', 'الهواتف', 'multi'), F('addr', 'العنوان الأصلي'), F('photo', 'الصورة', 'photo'), F('mnotes', 'ملاحظات', 'long')
    ]
  };
}
const TYPES = { text: 'نص قصير', long: 'نص طويل', num: 'رقم', date: 'تاريخ', select: 'قائمة اختيار', multi: 'عدة قيم', list: 'جدول صغير', photo: 'صورة شخصية', images: 'عدة صور', calc: 'محسوب تلقائياً', link: 'رابط أو موقع' };

/* إضافة الحقول الجديدة لأرشيف أقدم دون المساس بحقوله */
function addNewFields(fields) {
  const defs = defaultFields(); let changed = false;
  const groups = [];
  /* تُضاف كل مجموعة مرة واحدة، حتى لا يعود حقل حذفه المستخدم */
  if (!fields.registers) groups.push(['person', ['age', 'village', 'district', 'gov']], ['mention', ['age', 'class']]);
  if (!fields.relAdded) { groups.push(['person', ['stage', 'rorder', 'rby', 'guarantors', 'bailimg', 'relnotes', 'hist']]); fields.relAdded = true; changed = true; }
  for (const [scope, keys] of groups) for (const k of keys) {
    if (fields[scope].some(f => f.k === k)) continue;
    const list = defs[scope], after = list[list.findIndex(f => f.k === k) - 1];
    const at = fields[scope].findIndex(f => after && f.k === after.k);
    fields[scope].splice(at < 0 ? fields[scope].length : at + 1, 0, list.find(f => f.k === k));
    changed = true;
  }
  const st = fields.person.find(f => f.k === 'status');
  if (st && st.options && st.options.includes('مفرج')) { st.options = st.options.filter(o => o !== 'مفرج'); if (!st.options.includes('مفرج بالضمان')) st.options.push('مفرج بالضمان'); changed = true; }
  return changed;
}

/* القيمة كنص نظيف */
function textOf(f, v) {
  if (v === undefined || v === null) return '';
  if (f.type === 'date') return dateText(v);
  if (f.type === 'multi') return v.map(clean).filter(Boolean).join('\n');
  if (f.type === 'list') return v.map(r => r.map(clean).filter(Boolean).join(' - ')).filter(Boolean).join('\n');
  if (f.type === 'photo' || f.type === 'images') return '';
  if (f.type === 'num') return latin(clean(v));
  return clean(v);
}
function tidy(fields, data) {
  for (const f of fields) {
    let v = data[f.k];
    if (v === undefined) continue;
    const c = x => /phone|nid|num/.test(f.k + f.type) ? latin(clean(x)) : clean(x);
    if (f.type === 'multi') v = v.map(c).filter(Boolean);
    else if (f.type === 'list') v = v.map(r => r.map(x => latin(clean(x)))).filter(r => r.some(Boolean));
    else if (typeof v === 'string') v = c(v);
    data[f.k] = v;
  }
}

/* التشفير */
const te = new TextEncoder(), td = new TextDecoder();
const b64 = u => { let s = ''; u = new Uint8Array(u); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function kek(password, salt) {
  const base = await crypto.subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
}
const newMasterKey = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
async function wrapFor(master, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const w = await crypto.subtle.wrapKey('raw', master, await kek(password, salt), { name: 'AES-GCM', iv });
  return { salt: b64(salt), iv: b64(iv), key: b64(w) };
}
async function unwrap(u, password) {
  return crypto.subtle.unwrapKey('raw', unb64(u.key), await kek(password, unb64(u.salt)), { name: 'AES-GCM', iv: unb64(u.iv) }, 'AES-GCM', true, ['encrypt', 'decrypt']);
}
async function seal(key, buf) { const iv = crypto.getRandomValues(new Uint8Array(12)); return { iv, data: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, buf) }; }
const open_ = (key, r) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: r.iv }, key, r.data);
const sealJSON = (key, o) => seal(key, te.encode(JSON.stringify(o)));
const openJSON = async (key, r) => JSON.parse(td.decode(await open_(key, r)));

/* التخزين المحلي */
let db;
const STORES = ['meta', 'cases', 'blobs'];
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('caseArchive', 1);
    r.onupgradeneeded = () => STORES.forEach(s => r.result.createObjectStore(s, { keyPath: 'id' }));
    r.onsuccess = () => { db = r.result; res(); };
    r.onerror = () => rej(r.error);
  });
}
function run(stores, mode, fn) {
  return new Promise((res, rej) => {
    const t = db.transaction(stores, mode), q = fn(t);
    t.oncomplete = () => res(q && q.result);
    t.onerror = t.onabort = () => rej(t.error);
  });
}
const get = (s, id) => run(s, 'readonly', t => t.objectStore(s).get(id));
const all = s => run(s, 'readonly', t => t.objectStore(s).getAll());
const put = (s, v) => run(s, 'readwrite', t => t.objectStore(s).put(v));
const del = (s, id) => run(s, 'readwrite', t => t.objectStore(s).delete(id));
