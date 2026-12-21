/* אתר הבית, גרסה 2: מסך "היום", קניות עם קבועים, ומטלות לעריכה.
   נפתח מיד ממה ששמור בטלפון, ומתרענן ברקע מול הגיליון. */
(function () {
  'use strict';

  const CFG = window.APP_CONFIG || {};
  const API = CFG.API_URL || '';
  const POLL_MS = Math.max(3, Number(CFG.POLL_SECONDS) || 4) * 1000;
  const TOKEN_KEY = 'shop_token_v1';
  const LIST_KEY = 'shop_list_v1';
  const TAB_KEY = 'home_tab_v2';
  const CACHE_KEY = 'home_cache_v2';
  const $ = (id) => document.getElementById(id);

  const P = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.5 12h12L22 7H6"/>',
    chore: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 9l2 2 4-4M8 16h8"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    img: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 9"/>',
    swap: '<path d="M7 7h11l-3-3M17 17H6l3 3"/>'
  };
  const ic = (k) => '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + P[k] + '</svg>';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const CE = { 'ירקות ופירות': '🥬', 'מוצרי חלב וביצים': '🥛', 'לחם ומאפים': '🍞', 'בשר עוף ודגים': '🍗', 'קפואים': '🧊', 'יבשים ושימורים': '🥫', 'תבלינים ורטבים': '🧂', 'חטיפים ומתוקים': '🍫', 'משקאות': '🥤', 'ניקיון ובית': '🧽', 'טואלטיקה ופארם': '🧴', 'חיות מחמד': '🐾', 'כלי בית וחד פעמי': '🍽️', 'כלי עבודה ותיקונים': '🔧', 'אלקטרוניקה וחשמל': '🔌', 'אחר': '📌' };
  const REPEATS = [['', 'פעם אחת'], ['daily', 'כל יום'], ['weekly', 'כל שבוע'], ['every:14', 'כל שבועיים'], ['monthly', 'כל חודש'], ['yearly', 'כל שנה']];
  const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

  function store(op, key, val) {
    try {
      if (op === 'get') return localStorage.getItem(key);
      if (op === 'set') localStorage.setItem(key, val);
      if (op === 'del') localStorage.removeItem(key);
    } catch (e) { /* מצב פרטי */ }
    return null;
  }

  /* ---------- מצב ---------- */
  let token = null;
  let D = null; // הנתונים מהשרת
  let listId = store('get', LIST_KEY) || '';
  let tab = store('get', TAB_KEY) || 'today';
  let shopView = 'list', storeF = '', regEdit = false, cartOpen = false, choreF = 'all';
  let busy = 0, pollTimer = null, failures = 0, loading = false, again = false;
  let sheetItem = null;
  const imgCache = new Map();

  /* ---------- תאריכים ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const ds = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => (D && D.today) || ds(new Date());
  const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return ds(new Date(y, m - 1, d + n, 12)); };
  const dow = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12).getDay(); };
  function pretty(s) {
    if (!s) return 'בלי תאריך';
    const t = today();
    if (s === t) return 'היום';
    if (s === addDays(t, 1)) return 'מחר';
    if (s === addDays(t, -1)) return 'אתמול';
    const [, m, d] = s.split('-').map(Number);
    return 'יום ' + DAYS[dow(s)] + ' ' + d + '.' + m;
  }

  /* ---------- הודעות ---------- */
  let toastTimer, undoFn = null;
  function toast(msg, undo) {
    $('toastT').textContent = msg;
    undoFn = undo || null;
    $('undo').classList.toggle('hidden', !undo);
    $('toast').classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').classList.add('hidden'); undoFn = null; }, undo ? 5000 : 2800);
  }
  $('undo').addEventListener('click', () => { const f = undoFn; undoFn = null; $('toast').classList.add('hidden'); if (f) f(); });

  function setSync(kind) {
    const s = $('sync');
    s.classList.toggle('wait', kind === 'wait');
    s.classList.toggle('off', kind === 'off');
    $('syncT').textContent = kind === 'wait' ? 'מתעדכן...' : kind === 'off' ? 'אין חיבור' : 'מעודכן';
  }

  /* ---------- שרת ---------- */
  function readToken() {
    const m = /(?:^#|&)t=([A-Za-z0-9]{32,128})/.exec(location.hash);
    if (m) { store('set', TOKEN_KEY, m[1]); return m[1]; }
    return store('get', TOKEN_KEY);
  }

  async function api(action, data) {
    const body = JSON.stringify(Object.assign({ action: action, token: token }, data || {}));
    // בלי Content-Type מיוחד, כדי שהדפדפן לא יחסום את הבקשה ל Apps Script
    const res = await fetch(API, { method: 'POST', body: body, redirect: 'follow', cache: 'no-store' });
    if (!res.ok) throw new Error('http ' + res.status);
    const out = await res.json();
    if (!out.ok && out.error === 'auth') { logout(true); throw new Error('auth'); }
    return out;
  }

  function saveCache() {
    if (!D) return;
    try { store('set', CACHE_KEY, JSON.stringify({ t: token.slice(-8), d: D })); } catch (e) { /* מלא */ }
  }
  function readCache() {
    try {
      const c = JSON.parse(store('get', CACHE_KEY) || 'null');
      if (c && c.t === token.slice(-8) && c.d) return c.d;
    } catch (e) { /* פגום */ }
    return null;
  }

  async function load() {
    if (loading) { again = true; return; }
    loading = true;
    try {
      const out = await api('today', { listId: listId });
      if (!out.ok) {
        if (out.error === 'unknown_action') throw new Error('old_server');
        throw new Error(out.error || 'today');
      }
      if (busy === 0) {
        D = out;
        listId = out.listId;
        store('set', LIST_KEY, listId);
        saveCache();
        draw();
      } else again = true;
      failures = 0;
      setSync(busy ? 'wait' : 'ok');
    } finally {
      loading = false;
      if (again && busy === 0) { again = false; load().catch(() => {}); }
    }
  }

  function schedulePoll() {
    clearTimeout(pollTimer);
    const wait = failures ? Math.min(POLL_MS * (failures + 1), 30000) : POLL_MS;
    pollTimer = setTimeout(poll, wait);
  }

  async function poll() {
    if (!token) return;
    if (document.hidden) return;
    try {
      if (busy === 0 && D) {
        const out = await api('rev', { listId: listId });
        if (!out.ok || out.rev !== D.rev || (D.admin && out.homeRev && out.homeRev !== D.homeRev)) await load();
      }
      failures = 0;
      if (busy === 0) setSync('ok');
    } catch (e) {
      if (!token) return;
      failures++;
      setSync('off');
    }
    schedulePoll();
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && token) { clearTimeout(pollTimer); poll(); }
  });

  /** פעולה: משנים מיד על המסך, שולחים, ובסוף טוענים שוב מהגיליון */
  function act(action, data, local, okMsg, undo) {
    if (local) { local(); draw(); saveCache(); }
    busy++;
    setSync('wait');
    if (okMsg) toast(okMsg, undo);
    return api(action, data)
      .then((out) => { if (!out.ok) throw new Error(out.error || action); return out; })
      .catch((e) => {
        if (e.message !== 'auth') toast(errText(e.message));
        throw e;
      })
      .finally(() => {
        busy--;
        if (busy === 0) load().catch(() => setSync('off'));
      });
  }

  function errText(code) {
    if (code === 'exists') return 'המוצר הזה כבר בקבועים';
    if (code === 'empty') return 'חסר שם';
    if (code === 'not_found') return 'זה כבר השתנה, מרענן';
    if (code === 'forbidden') return 'אין הרשאה לזה';
    return 'לא נשמר, אין חיבור כרגע. כדאי לנסות שוב';
  }

  /* ---------- כניסה ---------- */
  function showLogin(message) {
    $('app').classList.add('hidden');
    $('login').classList.remove('hidden');
    if (message) toast(message);
  }

  function logout(expired) {
    token = null;
    store('del', TOKEN_KEY);
    store('del', CACHE_KEY);
    clearTimeout(pollTimer);
    showLogin(expired ? 'הקישור לא בתוקף. שולחים לבוט "קישור" ומקבלים קישור עדכני.' : '');
  }

  $('loginBtn').addEventListener('click', () => {
    const v = $('loginInput').value.trim();
    const m = /t=([A-Za-z0-9]{32,128})/.exec(v) || /^([A-Za-z0-9]{32,128})$/.exec(v);
    if (!m) { toast('זה לא נראה כמו הקישור מהבוט'); return; }
    store('set', TOKEN_KEY, m[1]);
    location.hash = 't=' + m[1];
    start();
  });

  /* ---------- עזרים לתצוגה ---------- */
  const items = () => (D && D.items) || [];
  const openItems = () => items().filter((i) => !i.bought);
  const chores = () => (D && D.chores) || [];
  const regs = () => (D && D.regulars) || [];
  const people = () => (D && D.people) || [];
  const me = () => (people().find((p) => p.me) || {}).phone || '';
  const partner = () => people().find((p) => !p.me);
  const isAdmin = () => !!(D && D.admin);
  function whoName(w) {
    if (!w || w === 'both') return 'שנינו';
    const p = people().find((x) => x.phone === w);
    return p ? (p.me ? 'אני' : p.name) : 'שנינו';
  }
  const repName = (r) => { const x = REPEATS.find((q) => q[0] === r); if (x) return x[1]; const m = /^every:(\d+)$/.exec(r || ''); return m ? 'כל ' + m[1] + ' ימים' : ''; };
  const inList = (name) => openItems().some((i) => i.name.trim() === name.trim());
  const choresDue = () => chores().filter((c) => c.due && c.due <= today());

  /* ---------- מסכים ---------- */
  function drawNav() {
    $('app').classList.toggle('solo', !isAdmin());
    $('nav').classList.toggle('hidden', !isAdmin());
    if (!isAdmin()) return;
    const late = choresDue().length;
    const T = [['today', 'home', 'היום'], ['shop', 'cart', 'קניות'], ['chores', 'chore', 'מטלות']];
    $('nav').innerHTML = T.map(([k, i, n]) => '<button type="button" data-t="' + k + '" class="' + (tab === k ? 'on' : '') + '"' + (tab === k ? ' aria-current="page"' : '') + '>' + ic(i) + n + (k === 'chores' && late ? '<em>' + late + '</em>' : '') + '</button>').join('');
  }

  function choreRow(c) {
    const t = today();
    const late = c.due && c.due < t;
    const meta = [whoName(c.who), late ? 'באיחור, ' + pretty(c.due) : (c.due && c.due !== t ? pretty(c.due) : ''), c.time, c.repeat ? repName(c.repeat) : ''].filter(Boolean).join(' · ');
    return '<div class="row' + (late ? ' late' : '') + '"><button type="button" class="chk sq" data-done="' + esc(c.id) + '" aria-label="סימון שבוצע: ' + esc(c.text) + '">' + ic('check') + '</button>' +
      '<button type="button" class="main" data-ce="' + esc(c.id) + '">' + esc(c.text) + '<small>' + esc(meta) + '</small></button></div>';
  }

  function itemRow(i) {
    const sub = (i.brand ? esc(i.brand) : '') + (i.deal ? (i.brand ? ' · ' : '') + '<span class="deal">מבצע: ' + esc(i.deal) + '</span>' : '') + (i.img ? (i.brand || i.deal ? ' · ' : '') + '📷' : '');
    return '<div class="row' + (i.bought ? ' bought' : '') + '"><button type="button" class="chk' + (i.bought ? ' on' : '') + '" data-buy="' + esc(i.id) + '" aria-label="' + (i.bought ? 'החזרה לרשימה: ' : 'סימון שנקנה: ') + esc(i.name) + '">' + ic('check') + '</button>' +
      '<button type="button" class="main" data-ie="' + esc(i.id) + '">' + esc(i.name) + (sub ? '<small>' + sub + '</small>' : '') + '</button>' +
      (i.qty && i.qty !== '1' ? '<span class="qty">' + esc(i.qty) + '</span>' : '') + '</div>';
  }

  function drawToday() {
    const h = new Date().getHours();
    const hi = h < 5 ? 'לילה טוב' : h < 12 ? 'בוקר טוב' : h < 17 ? 'צהריים טובים' : h < 21 ? 'ערב טוב' : 'לילה טוב';
    const name = (D.user && D.user.name) || '';
    const t = today();
    const [, mm, dd] = t.split('-').map(Number);
    const td = choresDue().sort((a, b) => (a.due + (a.time || '99')) < (b.due + (b.time || '99')) ? -1 : 1);
    const op = openItems();
    const evs = D.events || [];
    let s = '<h2>' + hi + (name ? ', ' + esc(name) : '') + '</h2><p class="hello">יום ' + DAYS[dow(t)] + ' ' + dd + '.' + mm + '</p>';
    s += '<div class="cnt"><button type="button" class="c-cal" data-go="todayCal"><b>' + evs.length + '</b><span>ביומן היום</span></button>' +
      '<button type="button" class="c-chore" data-t="chores"><b>' + td.length + '</b><span>מטלות להיום</span></button>' +
      '<button type="button" class="c-shop" data-t="shop"><b>' + op.length + '</b><span>חסר בבית</span></button></div>';
    s += '<h3 id="todayCal">ביומן היום</h3>';
    s += evs.length ? '<div class="list">' + evs.map((e) => '<div class="row"><time>' + esc(e.allDay ? 'כל היום' : e.start) + '</time><span class="dot" data-c="' + esc(e.color || '') + '"></span><div class="main">' + esc(e.title) + '<small>' + esc((e.end ? 'עד ' + e.end + ' · ' : '') + (e.cal === 'shared' ? 'יומן משותף' : 'היומן שלי')) + '</small></div></div>').join('') + '</div>' : '<div class="empty">אין אירועים היום</div>';
    s += '<h3>מטלות להיום<button type="button" data-t="chores">לכל המטלות</button></h3>';
    s += td.length ? '<div class="list">' + td.map(choreRow).join('') + '</div>' : '<div class="empty">אין מטלות להיום</div>';
    s += '<h3>ברשימת הקניות<button type="button" data-t="shop">לרשימה</button></h3>';
    s += op.length ? '<div class="pills">' + op.slice(0, 8).map((i) => '<span>' + esc(i.name) + '</span>').join('') + (op.length > 8 ? '<span>ועוד ' + (op.length - 8) + '</span>' : '') + '</div>' : '<div class="empty">הרשימה ריקה</div>';
    return s;
  }

  function drawShop() {
    let s = '';
    if (D.lists && D.lists.length > 1) {
      s += '<select class="listsel" id="listSel" aria-label="בחירת רשימה">' + D.lists.map((l) => '<option value="' + esc(l.id) + '"' + (l.id === D.listId ? ' selected' : '') + '>' + esc(l.name + (l.mine ? '' : ' 👥')) + '</option>').join('') + '</select>';
    }
    if (isAdmin()) s += '<div class="seg"><button type="button" data-sv="list" class="' + (shopView === 'list' ? 'on' : '') + '">הרשימה (' + openItems().length + ')</button><button type="button" data-sv="regs" class="' + (shopView === 'regs' ? 'on' : '') + '">קבועים</button></div>';
    if (isAdmin() && shopView === 'regs') return s + drawRegs();
    s += '<form class="add" id="quick" autocomplete="off"><input id="qName" maxlength="80" placeholder="מה להוסיף?" enterkeyhint="done" aria-label="מוצר חדש"><button type="submit" aria-label="הוספה">' + ic('plus') + '</button></form>';
    const op = openItems();
    const stores = (D.stores || []).filter((st) => op.some((i) => i.store === st));
    if (storeF && stores.indexOf(storeF) < 0) storeF = '';
    if (stores.length > 1) s += '<div class="chips"><button type="button" data-sf="" class="' + (!storeF ? 'on' : '') + '">הכל</button>' + stores.map((st) => '<button type="button" data-sf="' + esc(st) + '" class="' + (storeF === st ? 'on' : '') + '">' + esc(st) + '</button>').join('') + '</div>';
    const shown = op.filter((i) => !storeF || i.store === storeF);
    if (!shown.length) s += '<div class="empty">הרשימה ריקה. אפשר להוסיף למעלה' + (isAdmin() ? ', מהקבועים' : '') + ' או בבוט.</div>';
    (D.categories || []).forEach((c) => {
      const g = shown.filter((i) => i.cat === c);
      if (g.length) s += '<div class="cat">' + (CE[c] || '📌') + ' ' + esc(c) + '</div><div class="list">' + g.map(itemRow).join('') + '</div>';
    });
    const b = items().filter((i) => i.bought);
    if (b.length) {
      s += '<section class="cart"><button type="button" id="cartT" aria-expanded="' + cartOpen + '"><span>בעגלה (' + b.length + ')</span>' + ic('down') + '</button>' +
        (cartOpen ? '<div class="list">' + b.map(itemRow).join('') + '<button type="button" class="del" id="clear">לנקות את מה שבעגלה</button></div>' : '') + '</section>';
    }
    return s;
  }

  function drawRegs() {
    let s = '<div class="tools"><p>' + (regEdit ? 'לוחצים על מוצר כדי לשנות או למחוק' : 'לחיצה מוסיפה לרשימה') + '</p><button type="button" class="ghost' + (regEdit ? ' on' : '') + '" id="regEdit">' + ic('pen') + (regEdit ? 'סיום' : 'עריכה') + '</button></div>';
    const R = regs();
    if (!R.length) s += '<div class="empty">עוד אין קבועים</div>';
    (D.categories || []).forEach((c) => {
      const g = R.filter((r) => r.cat === c);
      if (!g.length) return;
      s += '<div class="cat">' + (CE[c] || '📌') + ' ' + esc(c) + '</div><div class="regs' + (regEdit ? ' edit' : '') + '">' + g.map((r) => {
        const on = inList(r.name);
        return '<button type="button" data-r="' + esc(r.id) + '" class="' + (on && !regEdit ? 'in' : '') + '">' + (regEdit ? ic('pen') : on ? ic('check') : ic('plus')) + esc(r.name) + '</button>';
      }).join('') + '</div>';
    });
    s += '<h3></h3><div class="regs"><button type="button" class="new" id="regNew">' + ic('plus') + 'קבוע חדש</button></div>';
    return s;
  }

  function drawChores() {
    const pt = partner();
    const F = [['all', 'הכל'], [me(), 'שלי']].concat(pt ? [[pt.phone, 'של ' + pt.name]] : []).concat([['both', 'משותף']]);
    let s = '<div class="chips">' + F.map(([k, n]) => '<button type="button" data-cf="' + esc(k) + '" class="' + (choreF === k ? 'on' : '') + '">' + esc(n) + '</button>').join('') + '</div>';
    const t = today(), week = addDays(t, 7), tom = addDays(t, 1);
    const list = chores().filter((c) => choreF === 'all' || c.who === choreF).sort((a, b) => ((a.due || '9') + (a.time || '99')) < ((b.due || '9') + (b.time || '99')) ? -1 : 1);
    const G = [['באיחור', (c) => c.due && c.due < t], ['היום', (c) => c.due === t], ['מחר', (c) => c.due === tom], ['השבוע', (c) => c.due > tom && c.due <= week], ['בהמשך', (c) => !c.due || c.due > week]];
    if (!list.length) s += '<div class="empty">אין מטלות פתוחות</div>';
    G.forEach(([n, f]) => { const g = list.filter(f); if (g.length) s += '<div class="cat">' + n + '</div><div class="list">' + g.map(choreRow).join('') + '</div>'; });
    s += '<p class="note">הבוט ממשיך להזכיר מטלות בטלגרם כמו קודם.</p>';
    return s;
  }

  function draw() {
    if (!D) return;
    if (!isAdmin()) tab = 'shop';
    drawNav();
    $('scr').innerHTML = tab === 'today' ? drawToday() : tab === 'shop' ? drawShop() : drawChores();
    $('title').textContent = tab === 'today' ? 'הבית שלנו' : tab === 'shop' ? (isAdmin() ? 'קניות' : (D.listName || 'קניות')) : 'מטלות';
    if (sheetItem && $('sheet').classList.contains('open') && !items().some((i) => i.id === sheetItem.id)) closeSheet();
  }

  function setTab(t) {
    tab = t;
    store('set', TAB_KEY, t);
    draw();
    window.scrollTo(0, 0);
  }

  /* ---------- גיליון ---------- */
  function openSheet(html, bind) {
    $('pan').innerHTML = '<div class="grab"></div>' + html;
    $('sheet').classList.add('open');
    if (bind) bind();
  }
  function closeSheet() { $('sheet').classList.remove('open'); sheetItem = null; }
  $('sheet').addEventListener('click', (e) => { if (e.target === $('sheet')) closeSheet(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeSheet(); $('imgBox').classList.add('hidden'); } });

  const opt = (arr, v) => arr.map((x) => { const [k, n] = Array.isArray(x) ? x : [x, x]; return '<option value="' + esc(k) + '"' + (k === v ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('');
  function segBtns(id, arr, v) { return '<div class="opts" id="' + id + '">' + arr.map(([k, n]) => '<button type="button" data-v="' + esc(k) + '" class="' + (k === v ? 'on' : '') + '">' + esc(n) + '</button>').join('') + '</div>'; }
  function bindSeg(id) { $(id).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; $(id).querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); }); }
  const segVal = (id) => { const b = $(id).querySelector('.on'); return b ? b.dataset.v : ''; };
  function bindDel(onSure) {
    const b = $('delB');
    if (!b) return;
    b.addEventListener('click', () => {
      if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'בטוח? ללחוץ שוב'; return; }
      onSure();
    });
  }
  const peopleOpts = () => people().map((p) => [p.phone, p.me ? 'אני' : p.name]).concat([['both', 'שנינו']]);

  function choreSheet(c) {
    const isNew = !c;
    const v0 = c || { text: '', who: me() || 'both', due: today(), time: '', repeat: '' };
    const reps = REPEATS.some((r) => r[0] === v0.repeat) ? REPEATS : REPEATS.concat([[v0.repeat, repName(v0.repeat)]]);
    openSheet('<h2>' + (isNew ? 'מטלה חדשה' : 'עריכת מטלה') + '</h2><form class="f" id="cf" autocomplete="off">' +
      '<label>מה צריך לעשות<input id="cText" maxlength="80" value="' + esc(v0.text) + '" placeholder="למשל לתלות כביסה"></label>' +
      '<label>על מי' + segBtns('cWho', peopleOpts(), v0.who || 'both') + '</label>' +
      '<div class="two"><label>תאריך<input id="cDue" type="date" value="' + esc(v0.due) + '"></label><label>שעה (לא חובה)<input id="cTime" type="time" value="' + esc(v0.time) + '"></label></div>' +
      '<label>חוזרת<select id="cRep">' + opt(reps, v0.repeat || '') + '</select></label>' +
      '<button class="go" type="submit">' + (isNew ? 'הוספה' : 'שמירה') + '</button>' +
      (isNew ? '' : '<button class="del" id="delB" type="button">מחיקת המטלה</button>') + '</form>', () => {
      bindSeg('cWho');
      $('cf').addEventListener('submit', (e) => {
        e.preventDefault();
        const text = $('cText').value.trim();
        if (!text) { $('cText').focus(); return; }
        const v = { text: text, who: segVal('cWho') || 'both', due: $('cDue').value || today(), time: $('cTime').value, repeat: $('cRep').value };
        closeSheet();
        if (isNew) {
          act('choreAdd', v, () => D.chores.push(Object.assign({ id: 'tmp' + Date.now() }, v)), 'המטלה נוספה').catch(() => {});
        } else {
          act('choreEdit', Object.assign({ id: c.id }, v), () => Object.assign(c, v), 'נשמר').catch(() => {});
        }
      });
      bindDel(() => {
        closeSheet();
        const copy = Object.assign({}, c);
        act('choreDelete', { id: c.id }, () => { D.chores = D.chores.filter((x) => x.id !== c.id); }, 'המטלה נמחקה', () => {
          act('choreAdd', { text: copy.text, who: copy.who, due: copy.due, time: copy.time, repeat: copy.repeat }, () => D.chores.push(copy), 'המטלה חזרה').catch(() => {});
        }).catch(() => {});
      });
    });
  }

  function itemSheet(it) {
    const isNew = !it;
    const v0 = it || { name: '', qty: '1', brand: '', store: 'סופר', cat: '' };
    sheetItem = it || null;
    const cats = [['', 'לבחירה אוטומטית']].concat((D.categories || []).map((c) => [c, (CE[c] || '📌') + ' ' + c]));
    openSheet('<h2>' + (isNew ? 'מוצר חדש' : 'עריכת מוצר') + '</h2><form class="f" id="if" autocomplete="off">' +
      '<label>שם<input id="iName" maxlength="80" value="' + esc(v0.name) + '"></label>' +
      '<div class="two"><label>כמות<input id="iQty" maxlength="20" value="' + esc(v0.qty) + '"></label><label>מותג<input id="iBrand" maxlength="40" value="' + esc(v0.brand) + '" placeholder="לא חובה"></label></div>' +
      '<div class="two"><label>חנות<select id="iStore">' + opt(D.stores || ['סופר'], v0.store) + '</select></label><label>קטגוריה<select id="iCat">' + opt(isNew ? cats : cats.slice(1), v0.cat) + '</select></label></div>' +
      '<button class="go" type="submit">' + (isNew ? 'הוספה לרשימה' : 'שמירה') + '</button>' +
      (isNew ? '' : '<div class="two"><button type="button" class="ghost" id="iPhoto">' + ic('cam') + 'צילום</button>' +
        (it.img ? '<button type="button" class="ghost" id="iShow">' + ic('img') + 'תמונה</button>' : '<button type="button" class="ghost" id="iAlt">' + ic('swap') + 'אין במדף?</button>') + '</div>' +
        (it.img ? '<button type="button" class="ghost" id="iAlt">' + ic('swap') + 'אין במדף? הצעה לחלופה</button>' : '') +
        '<div id="altBox" class="alt hidden"></div>' +
        '<button class="del" id="delB" type="button">הסרה מהרשימה</button>') + '</form>', () => {
      $('if').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = $('iName').value.trim();
        if (!name) { $('iName').focus(); return; }
        const v = { name: name, qty: $('iQty').value.trim() || '1', brand: $('iBrand').value.trim(), store: $('iStore').value, cat: $('iCat').value };
        closeSheet();
        if (isNew) {
          act('add', { listId: D.listId, name: v.name, qty: v.qty, brand: v.brand, store: v.store, category: v.cat },
            () => D.items.push(Object.assign({ id: 'tmp' + Date.now(), bought: false, img: '', deal: '' }, v, { cat: v.cat || 'אחר' })), 'נוסף לרשימה').catch(() => {});
        } else {
          act('edit', { itemId: it.id, name: v.name, qty: v.qty, brand: v.brand, store: v.store, category: v.cat }, () => Object.assign(it, v), 'נשמר').catch(() => {});
        }
      });
      if (isNew) return;
      bindDel(() => {
        closeSheet();
        const copy = Object.assign({}, it);
        act('remove', { itemId: it.id }, () => { D.items = D.items.filter((x) => x.id !== it.id); }, 'הוסר מהרשימה', () => {
          act('add', { listId: D.listId, name: copy.name, qty: copy.qty, brand: copy.brand, store: copy.store, category: copy.cat }, () => D.items.push(copy), 'חזר לרשימה').catch(() => {});
        }).catch(() => {});
      });
      $('iPhoto').addEventListener('click', () => $('photoInput').click());
      if ($('iShow')) $('iShow').addEventListener('click', () => showImg(it.img));
      $('iAlt').addEventListener('click', () => askAlt(it));
    });
  }

  function regSheet(r) {
    const isNew = !r;
    const v0 = r || { name: '', cat: 'ירקות ופירות', store: 'סופר', brand: '' };
    openSheet('<h2>' + (isNew ? 'קבוע חדש' : 'עריכת קבוע') + '</h2><form class="f" id="rf" autocomplete="off">' +
      '<label>שם<input id="rName" maxlength="80" value="' + esc(v0.name) + '"></label>' +
      '<label>מותג<input id="rBrand" maxlength="40" value="' + esc(v0.brand) + '" placeholder="לא חובה"></label>' +
      '<div class="two"><label>קטגוריה<select id="rCat">' + opt((D.categories || []).map((c) => [c, (CE[c] || '📌') + ' ' + c]), v0.cat) + '</select></label><label>חנות<select id="rStore">' + opt(D.stores || ['סופר'], v0.store) + '</select></label></div>' +
      '<button class="go" type="submit">' + (isNew ? 'הוספה לקבועים' : 'שמירה') + '</button>' +
      (isNew ? '' : '<button class="del" id="delB" type="button">הסרה מהקבועים</button>') + '</form>', () => {
      $('rf').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = $('rName').value.trim();
        if (!name) { $('rName').focus(); return; }
        const v = { name: name, brand: $('rBrand').value.trim(), cat: $('rCat').value, store: $('rStore').value };
        closeSheet();
        const data = { name: v.name, brand: v.brand, category: v.cat, store: v.store };
        if (isNew) act('regAdd', data, () => D.regulars.push(Object.assign({ id: 'tmp' + Date.now() }, v)), 'נוסף לקבועים').catch(() => {});
        else act('regEdit', Object.assign({ id: r.id }, data), () => Object.assign(r, v), 'נשמר').catch(() => {});
      });
      bindDel(() => {
        closeSheet();
        const copy = Object.assign({}, r);
        act('regDelete', { id: r.id }, () => { D.regulars = D.regulars.filter((x) => x.id !== r.id); }, 'הוסר מהקבועים', () => {
          act('regAdd', { name: copy.name, brand: copy.brand, category: copy.cat, store: copy.store }, () => D.regulars.push(copy), 'חזר לקבועים').catch(() => {});
        }).catch(() => {});
      });
    });
  }

  function pickSheet() {
    openSheet('<h2>מה להוסיף?</h2><div class="pick"><button type="button" id="pItem" class="c-shop"><span class="av">' + ic('cart') + '</span>מוצר לקניות</button><button type="button" id="pChore" class="c-chore"><span class="av">' + ic('chore') + '</span>מטלה</button></div>', () => {
      $('pItem').addEventListener('click', () => itemSheet(null));
      $('pChore').addEventListener('click', () => choreSheet(null));
    });
  }

  /* ---------- תמונות וחלופה ---------- */
  async function showImg(fileId) {
    if (!fileId) return;
    let src = imgCache.get(fileId);
    if (!src) {
      toast('טוען תמונה...');
      try {
        const out = await api('image', { fileId: fileId });
        if (!out.ok || !/^data:image\//.test(out.dataUrl)) throw new Error('img');
        src = out.dataUrl;
        imgCache.set(fileId, src);
      } catch (e) { toast('לא הצלחתי לטעון את התמונה'); return; }
    }
    $('imgBig').src = src;
    $('imgBox').classList.remove('hidden');
  }
  $('imgBox').addEventListener('click', () => $('imgBox').classList.add('hidden'));

  function resizeImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, 800 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * s);
        c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image')); };
      img.src = url;
    });
  }

  $('photoInput').addEventListener('change', async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    const it = sheetItem;
    closeSheet();
    if (!file || !it) return;
    toast('מעלה תמונה...');
    busy++;
    try {
      const dataUrl = await resizeImage(file);
      const out = await api('upload', { itemId: it.id, dataUrl: dataUrl });
      if (!out.ok) throw new Error(out.error);
      imgCache.set(out.img, dataUrl);
      toast('התמונה נשמרה');
    } catch (e) {
      toast('לא הצלחתי להעלות את התמונה');
    } finally {
      busy--;
      if (busy === 0) load().catch(() => {});
    }
  });

  async function askAlt(it) {
    const box = $('altBox');
    if (!box) return;
    box.classList.remove('hidden');
    box.textContent = 'מחפש חלופה ל' + it.name + '...';
    try {
      const out = await api('alternative', { itemId: it.id });
      if (!$('altBox')) return;
      if (!out.ok) {
        box.textContent = out.error === 'no_gemini' ? 'הצעות לחלופה עובדות רק כשמוגדר מפתח Gemini בבוט.' : 'לא מצאתי חלופה כרגע.';
        return;
      }
      box.innerHTML = '<div>במקום ' + esc(it.name) + ':</div><b>' + esc(out.suggestion) + '</b>' + (out.reason ? '<div class="mut">' + esc(out.reason) + '</div>' : '') +
        '<div class="two"><button type="button" class="go" id="altUse">להחליף</button><button type="button" class="ghost" id="altAsk">לשאול בטלגרם</button></div>';
      $('altUse').addEventListener('click', () => {
        closeSheet();
        act('replace', { itemId: it.id, name: out.suggestion }, () => { it.name = out.suggestion; }, 'הוחלף ל' + out.suggestion).catch(() => {});
      });
      $('altAsk').addEventListener('click', () => {
        const text = 'אין ' + it.name + ' במדף. לקחת במקום ' + out.suggestion + '?';
        if (navigator.share) { navigator.share({ text: text }).catch(() => {}); return; }
        window.open('https://t.me/share/url?url=' + encodeURIComponent(text), '_blank', 'noopener');
      });
    } catch (e) {
      if ($('altBox')) box.textContent = 'אין חיבור כרגע.';
    }
  }

  /* ---------- פעולות ---------- */
  function doneChore(id) {
    const c = chores().find((x) => x.id === id);
    if (!c || String(id).startsWith('tmp')) return;
    const before = Object.assign({}, c);
    if (c.repeat) {
      const step = { daily: 1, weekly: 7, monthly: 30, yearly: 365 }[c.repeat] || Number((/^every:(\d+)$/.exec(c.repeat) || [])[1]) || 7;
      let n = c.due || today();
      do { n = addDays(n, step); } while (n <= today());
      act('choreDone', { id: id }, () => { c.due = n; }, 'בוצע. הפעם הבאה: ' + pretty(n), () => {
        act('choreEdit', { id: id, due: before.due }, () => Object.assign(c, before), 'בוטל').catch(() => {});
      }).catch(() => {});
    } else {
      act('choreDone', { id: id }, () => { D.chores = D.chores.filter((x) => x.id !== id); }, 'בוצע: ' + c.text, () => {
        act('choreEdit', { id: id, reopen: true }, () => D.chores.push(before), 'בוטל').catch(() => {});
      }).catch(() => {});
    }
  }

  function addFromReg(r) {
    if (inList(r.name)) { toast(r.name + ' כבר ברשימה'); return; }
    act('add', { listId: D.listId, name: r.name, qty: '1', brand: r.brand, store: r.store, category: r.cat },
      () => D.items.push({ id: 'tmp' + Date.now(), name: r.name, qty: '1', brand: r.brand, store: r.store, cat: r.cat, bought: false, img: '', deal: '' }),
      'נוסף לרשימה: ' + r.name, () => undoAdd(r.name)).catch(() => {});
  }

  async function undoAdd(name) {
    try { if (busy || loading) await new Promise((res) => setTimeout(res, 1500)); await load(); } catch (e) { /* ממשיכים */ }
    const it = openItems().filter((i) => i.name.trim() === name.trim() && !String(i.id).startsWith('tmp')).pop();
    if (!it) { toast('לא מצאתי את המוצר ברשימה'); return; }
    act('remove', { itemId: it.id }, () => { D.items = D.items.filter((x) => x.id !== it.id); }, 'הוסר: ' + name).catch(() => {});
  }

  $('scr').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !D) return;
    const d = b.dataset;
    if (d.t) { setTab(d.t); return; }
    if (d.go) { const t = $(d.go); if (t) t.scrollIntoView({ behavior: 'smooth' }); return; }
    if (d.done) { b.classList.add('on'); setTimeout(() => doneChore(d.done), 220); return; }
    if (d.ce) { const c = chores().find((x) => x.id === d.ce); if (c && !String(c.id).startsWith('tmp')) choreSheet(c); return; }
    if (d.buy) {
      const it = items().find((i) => i.id === d.buy);
      if (!it || String(it.id).startsWith('tmp')) return;
      const to = !it.bought;
      act('toggle', { itemId: it.id, bought: to }, () => { it.bought = to; }).catch(() => {});
      return;
    }
    if (d.ie) { const it = items().find((i) => i.id === d.ie); if (it && !String(it.id).startsWith('tmp')) itemSheet(it); return; }
    if (d.sv) { shopView = d.sv; draw(); return; }
    if (d.sf !== undefined) { storeF = d.sf; draw(); return; }
    if (d.cf !== undefined) { choreF = d.cf; draw(); return; }
    if (d.r) {
      const r = regs().find((x) => x.id === d.r);
      if (!r) return;
      if (regEdit) { if (!String(r.id).startsWith('tmp')) regSheet(r); return; }
      addFromReg(r);
      return;
    }
    if (b.id === 'regEdit') { regEdit = !regEdit; draw(); return; }
    if (b.id === 'regNew') { regSheet(null); return; }
    if (b.id === 'cartT') { cartOpen = !cartOpen; draw(); return; }
    if (b.id === 'clear') {
      if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'בטוח? ללחוץ שוב'; return; }
      cartOpen = false;
      act('clear', { listId: D.listId }, () => { D.items = D.items.filter((i) => !i.bought); }, 'העגלה נוקתה').catch(() => {});
    }
  });

  $('scr').addEventListener('change', (e) => {
    if (e.target.id !== 'listSel') return;
    listId = e.target.value;
    store('set', LIST_KEY, listId);
    setSync('wait');
    load().catch(() => setSync('off'));
  });

  $('scr').addEventListener('submit', (e) => {
    if (e.target.id !== 'quick') return;
    e.preventDefault();
    const name = $('qName').value.trim();
    if (!name) return;
    const r = regs().find((x) => x.name.trim() === name);
    act('add', { listId: D.listId, name: name, qty: '1', brand: r ? r.brand : '', store: r ? r.store : (storeF || ''), category: r ? r.cat : '' },
      () => D.items.push({ id: 'tmp' + Date.now(), name: name, qty: '1', brand: r ? r.brand : '', store: r ? r.store : (storeF || 'סופר'), cat: r ? r.cat : 'אחר', bought: false, img: '', deal: '' }),
      'נוסף: ' + name).catch(() => {});
    const q = $('qName');
    if (q) { q.value = ''; q.focus(); }
  });

  $('nav').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setTab(b.dataset.t); });
  $('fab').addEventListener('click', () => {
    if (!D) return;
    if (tab === 'shop') { if (isAdmin() && shopView === 'regs') regSheet(null); else itemSheet(null); return; }
    if (tab === 'chores') { choreSheet(null); return; }
    pickSheet();
  });

  /* ---------- פתיחה ---------- */
  function start() {
    token = readToken();
    if (!token) { showLogin(); return; }
    if (!API || /PASTE_YOUR/.test(API)) { showLogin('חסרה כתובת השרת בקובץ config.js'); return; }
    $('login').classList.add('hidden');
    $('app').classList.remove('hidden');
    const cached = readCache();
    if (cached) { D = cached; draw(); }
    setSync('wait');
    load()
      .catch((e) => {
        if (e.message === 'auth') return;
        setSync('off');
        if (!D) $('scr').innerHTML = '<div class="empty">אין חיבור כרגע. מנסה שוב...</div>';
      })
      .finally(() => schedulePoll());
  }

  start();
})();
