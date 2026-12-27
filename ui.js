'use strict';
/* الأيقونات والرسائل والحوارات والمظهر */
const ICONS = {
  home: 'M3 11.5 12 4l9 7.5M5.5 10v10h13V10M10 20v-6h4v6', plus: 'M12 5v14M5 12h14',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c1.5-4 4.5-5 8-5s6.5 1 8 5',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 19c1-3.5 3.5-4.5 6.5-4.5s5.500 1 6.500 4.500M16 4.500a3.200 3.200 0 0 1 0 6.200M17 14.800c2.400.400 3.900 1.700 4.500 4.200',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  in: 'M12 3v12M7 10l5 5 5-5M4 20h16', out: 'M12 15V3M7 8l5-5 5 5M4 20h16',
  columns: 'M4 4h16v16H4zM9.500 4v16M14.500 4v16', shield: 'M12 3 5 6v6c0 4.500 3 7.500 7 9 4-1.500 7-4.500 7-9V6zM9 12l2 2 4-4',
  gear: 'M12 15.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM12 2v3M12 19v3M2 12h3M19 12h3M4.900 4.900 7 7M17 17l2.100 2.100M4.900 19.100 7 17M17 7l2.100-2.100',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3', back: 'M9 5l7 7-7 7', ok: 'M5 13l4 4L19 7', x: 'M6 6l12 12M18 6 6 18',
  alert: 'M12 4 2.500 20h19zM12 10v4M12 17.200v.100', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13', info: 'M12 11v6M12 7.500v.100M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z'
};
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', ICONS[name] || ICONS.info); s.append(p); return s;
}
function toast(msg, kind) {
  if (!kind) kind = /تعذر|لم |ممتلئة|تالف/.test(msg) ? 'bad' : /حذف/.test(msg) ? 'del' : /صحّح|أدخل|اكتب|لا توجد|قصيرة/.test(msg) ? 'warn' : /تم|أضيف/.test(msg) ? 'ok' : 'info';
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = h('div', { class: 'toast ' + kind, role: 'status' }, h('span', { class: 'ti' }, icon({ ok: 'ok', bad: 'x', del: 'trash', warn: 'alert', info: 'info' }[kind])), h('span', null, msg), h('i'));
  t.onclick = () => t.remove();
  document.body.append(t); setTimeout(() => t.remove(), 3400);
}
/* حوار عام: يرجع قيمة الزر المضغوط */
function dialog({ title, text, kind = 'info', body, buttons }) {
  return new Promise(res => {
    const done = v => { m.remove(); res(v); };
    const m = h('div', { class: 'modal dlg' }, h('div', { class: 'box' },
      h('div', { class: 'badge ' + kind }, icon(kind === 'del' ? 'trash' : kind === 'warn' ? 'alert' : kind === 'ok' ? 'ok' : 'info')),
      h('h2', null, title), text ? h('p', null, text) : null, body || null,
      h('div', { class: 'row' }, buttons.map(([label, value, cls]) => btn(label, () => done(typeof value === 'function' ? value() : value), 'g ' + (cls || ''))))));
    m.dismiss = () => done(null);
    document.body.append(m);
  });
}
const ask = async (title, text, yes = 'نعم', kind = 'warn', no = 'إلغاء') => !!await dialog({ title, text, kind, buttons: [[yes, true, kind === 'del' ? 'd' : ''], [no, false, 's']] });
const tell = (title, text, kind = 'warn') => dialog({ title, text, kind, buttons: [['حسناً', true]] });
function askText(title, value = '', text) {
  const i = h('input', { type: 'text', value });
  const p = dialog({ title, text, body: i, buttons: [['حفظ', () => i.value], ['إلغاء', null, 's']] });
  i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); i.closest('.box').querySelector('button').click(); } };
  i.focus();
  return p;
}
function applyLook() {
  let p = {}; try { p = JSON.parse(localStorage.getItem('look') || '{}'); } catch (_) {}
  document.documentElement.dataset.theme = p.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.style.fontSize = (p.size || 16) + 'px';
  return p;
}
function setLook(k, v) { const p = applyLook(); p[k] = v; try { localStorage.setItem('look', JSON.stringify(p)); } catch (_) {} applyLook(); }
applyLook();
