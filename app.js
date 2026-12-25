/* אתר הבית, גרסה 3: מסך "היום", קניות עם קבועים, רשימות (משימות הבית ופתקים),
   יומן (יום, שבוע, חודש) עם סימון בוצע, הגדרות התראות בבוט ותנועה חדשה.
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
  const VERSION = '03.04.00'; // גדל בכל עדכון של האתר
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
    swap: '<path d="M7 7h11l-3-3M17 17H6l3 3"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    note: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h5"/>',
    wallet: '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18M16 15h2"/>',
    arrow: '<path d="M9 6l6 6-6 6"/>',
    arrowb: '<path d="M15 6l-6 6 6 6"/>'
  };
  const ic = (k) => '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + P[k] + '</svg>';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const CE = { 'ירקות ופירות': '🥬', 'מוצרי חלב וביצים': '🥛', 'לחם ומאפים': '🍞', 'בשר עוף ודגים': '🍗', 'קפואים': '🧊', 'יבשים ושימורים': '🥫', 'תבלינים ורטבים': '🧂', 'חטיפים ומתוקים': '🍫', 'משקאות': '🥤', 'ניקיון ובית': '🧽', 'טואלטיקה ופארם': '🧴', 'חיות מחמד': '🐾', 'כלי בית וחד פעמי': '🍽️', 'כלי עבודה ותיקונים': '🔧', 'אלקטרוניקה וחשמל': '🔌', 'אחר': '📌' };
  const REPEATS = [['', 'פעם אחת'], ['daily', 'כל יום'], ['weekly', 'כל שבוע'], ['every:14', 'כל שבועיים'], ['monthly', 'כל חודש'], ['yearly', 'כל שנה']];
  const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  const DN = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];
  const MN = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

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
  if (tab === 'chores') tab = 'lists';
  let calView = 'week', calSel = '', calF = 'all', openList = null;
  let CAL = null, calLoading = false; // אירועי היומן בטווח שמוצג
  let shopView = 'list', storeF = '', regEdit = false, cartOpen = false, choreF = 'all';
  let busy = 0, pollTimer = null, failures = 0, loading = false, again = false;
  let sheetItem = null;
  const imgCache = new Map();

  /* ---------- תמונות מוצרים מויקטורי (products.js) ---------- */
  const PIMG = window.PRODUCT_IMAGES || { base: '', items: [] };
  const normName = (s) => String(s || '').toLowerCase().replace(/[׳״'"`’‘]/g, '').replace(/[^\u0590-\u05ffa-z0-9%]+/g, ' ').trim();
  const PIDX = (PIMG.items || []).map((p) => ({ u: PIMG.base + p.u, w: (p.w || []).map((x) => normName(x).split(' ').filter(Boolean)) }));
  const pimgCache = new Map();
  function pimg(name) {
    const key = String(name || '');
    if (pimgCache.has(key)) return pimgCache.get(key);
    const t = normName(key).split(' ').filter(Boolean);
    const eq = (a, b) => a === b || ((a[0] === 'ו' || a[0] === 'ה') && a.slice(1) === b);
    let best = '', score = 0;
    for (const p of PIDX) {
      for (const w of p.w) {
        if (!w.length || w.length <= score) continue;
        for (let i = 0; i + w.length <= t.length; i++) {
          if (w.every((x, j) => eq(t[i + j], x))) { best = p.u; score = w.length; break; }
        }
      }
    }
    pimgCache.set(key, best);
    return best;
  }
  const pimgTag = (name, cls) => { const u = pimg(name); return u ? '<img class="' + cls + '" src="' + esc(u) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : ''; };
  // תמונה שלא נטענה פשוט נעלמת, בלי אייקון שבור
  document.addEventListener('error', (e) => { const t = e.target; if (t && t.tagName === 'IMG' && /(^|\s)(pi|pr)(\s|$)/.test(t.className)) t.remove(); }, true);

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
        if (D.admin) loadPlus().catch(() => {});
      } else again = true;
      failures = 0;
      setSync(busy ? 'wait' : 'ok');
    } finally {
      loading = false;
      if (again && busy === 0) { again = false; load().catch(() => {}); }
    }
  }

  /** פתקים, הגדרות ומי יצר כל מטלה, ובמקביל היומן של הטווח שמוצג */
  async function loadPlus() {
    const [p, c] = await Promise.all([api('plus'), api('calRange', calRangeFor())]);
    if (busy) return;
    if (p && p.ok) { D.plus = p; saveCache(); }
    if (c && c.ok) CAL = c;
    draw();
  }

  function calRangeFor() {
    const sel = calSel || today();
    if (tab !== 'cal' || calView === 'day' || calView === 'week') { const st = addDays(sel, -dow(sel)); return { from: st < today() ? st : today(), to: addDays(st, 6) > today() ? addDays(st, 6) : today() }; }
    const [y, m] = sel.split('-').map(Number);
    const first = ds(new Date(y, m - 1, 1, 12));
    const st = addDays(first, -dow(first));
    return { from: st, to: addDays(st, 41) };
  }

  async function fetchCal() {
    if (!isAdmin() || calLoading) return;
    const r = calRangeFor();
    if (CAL && CAL.from <= r.from && CAL.to >= r.to) return;
    calLoading = true;
    try { const c = await api('calRange', r); if (c && c.ok) CAL = c; } catch (e) { toast('לא הצלחתי לטעון את היומן'); }
    calLoading = false;
    draw();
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
  const PL = () => (D && D.plus) || {};
  const someday = () => PL().someday || [];
  const notes = () => PL().notes || [];
  const calEvs = (k) => (CAL && CAL.from <= k && CAL.to >= k ? CAL.events.filter((e) => e.date === k && (calF === 'all' || e.cal === calF)) : null);
  const calCls = (e) => e.cal === 'shared' ? 'k-sh' : 'k-mi';
  function dayLabel(k) { return pretty(k); }

  /* ---------- מסכים ---------- */
  function drawNav() {
    $('app').classList.toggle('solo', !isAdmin());
    $('nav').classList.toggle('hidden', !isAdmin());
    if (!isAdmin()) return;
    const late = choresDue().length;
    const T = [['today', 'home', 'היום'], ['shop', 'cart', 'קניות'], ['lists', 'list', 'רשימות'], ['cal', 'cal', 'יומן']];
    $('nav').innerHTML = T.map(([k, i, n]) => '<button type="button" data-t="' + k + '" class="' + (tab === k ? 'on' : '') + '"' + (tab === k ? ' aria-current="page"' : '') + '>' + ic(i) + n + (k === 'lists' && late ? '<em>' + late + '</em>' : '') + '</button>').join('');
  }

  function choreRow(c) {
    const t = today();
    const late = c.due && c.due < t;
    const by = (PL().by || {})[c.id];
    const byP = by && by !== me() ? people().find((p) => p.phone === by) : null;
    const meta = [whoName(c.who), late ? 'באיחור, ' + pretty(c.due) : (c.due && c.due !== t ? pretty(c.due) : ''), c.time, c.repeat ? repName(c.repeat) : '', byP ? 'מ' + byP.name : ''].filter(Boolean).join(' · ');
    return '<div class="row' + (late ? ' late' : '') + '"><button type="button" class="chk sq" data-done="' + esc(c.id) + '" aria-label="סימון שבוצע: ' + esc(c.text) + '">' + ic('check') + '</button>' +
      '<button type="button" class="main" data-ce="' + esc(c.id) + '">' + esc(c.text) + '<small>' + esc(meta) + '</small></button></div>';
  }

  function sdRow(c) {
    const byP = c.by && c.by !== me() ? people().find((p) => p.phone === c.by) : null;
    const meta = [whoName(c.who), byP ? 'מ' + byP.name : ''].filter(Boolean).join(' · ');
    return '<div class="row"><button type="button" class="chk sq" data-sdd="' + esc(c.id) + '" aria-label="סימון שבוצע: ' + esc(c.text) + '">' + ic('check') + '</button>' +
      '<button type="button" class="main" data-sde="' + esc(c.id) + '">' + esc(c.text) + '<small>' + esc(meta) + '</small></button></div>';
  }

  function itemRow(i) {
    const sub = (i.brand ? esc(i.brand) : '') + (i.deal ? (i.brand ? ' · ' : '') + '<span class="deal">מבצע: ' + esc(i.deal) + '</span>' : '') + (i.img ? (i.brand || i.deal ? ' · ' : '') + '📷' : '');
    return '<div class="row' + (i.bought ? ' bought' : '') + '"><button type="button" class="chk' + (i.bought ? ' on' : '') + '" data-buy="' + esc(i.id) + '" aria-label="' + (i.bought ? 'החזרה לרשימה: ' : 'סימון שנקנה: ') + esc(i.name) + '">' + ic('check') + '</button>' + pimgTag(i.name, 'pi') +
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
    const evs = calEvsAll(t) || D.events || [];
    let s = '<h2>' + hi + (name ? ', ' + esc(name) : '') + '</h2><p class="hello">יום ' + DAYS[dow(t)] + ' ' + dd + '.' + mm + '</p>';
    s += '<div class="cnt"><button type="button" class="c-cal" data-go="todayCal"><b>' + evs.length + '</b><span>ביומן היום</span></button>' +
      '<button type="button" class="c-chore" data-ol="home"><b>' + td.length + '</b><span>מטלות להיום</span></button>' +
      '<button type="button" class="c-shop" data-t="shop"><b>' + op.length + '</b><span>חסר בבית</span></button></div>';
    s += '<h3 id="todayCal">ביומן היום</h3>';
    s += evs.length ? '<div class="list">' + evs.map(evRow).join('') + '</div>' : '<div class="empty">אין אירועים היום</div>';
    s += '<h3>מטלות להיום<button type="button" data-ol="home">לכל המטלות</button></h3>';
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
        return '<button type="button" data-r="' + esc(r.id) + '" class="' + (on && !regEdit ? 'in' : '') + '">' + (regEdit ? ic('pen') : on ? ic('check') : ic('plus')) + pimgTag(r.name, 'pr') + esc(r.name) + '</button>';
      }).join('') + '</div>';
    });
    s += '<h3></h3><div class="regs"><button type="button" class="new" id="regNew">' + ic('plus') + 'קבוע חדש</button></div>';
    return s;
  }

  function drawChores() {
    const pt = partner();
    let s0 = '<button type="button" class="back" data-back="1">' + ic('arrow') + 'לכל הרשימות</button><h2 class="mb12">משימות הבית</h2>';
    const F = [['all', 'הכל'], [me(), 'שלי']].concat(pt ? [[pt.phone, 'של ' + pt.name]] : []).concat([['both', 'משותף']]);
    let s = s0 + '<div class="chips">' + F.map(([k, n]) => '<button type="button" data-cf="' + esc(k) + '" class="' + (choreF === k ? 'on' : '') + '">' + esc(n) + '</button>').join('') + '</div>';
    const t = today(), week = addDays(t, 7), tom = addDays(t, 1);
    const list = chores().filter((c) => choreF === 'all' || c.who === choreF).sort((a, b) => ((a.due || '9') + (a.time || '99')) < ((b.due || '9') + (b.time || '99')) ? -1 : 1);
    const G = [['באיחור', (c) => c.due && c.due < t], ['היום', (c) => c.due === t], ['מחר', (c) => c.due === tom], ['השבוע', (c) => c.due > tom && c.due <= week], ['בהמשך', (c) => !c.due || c.due > week]];
    if (!list.length && !someday().length) s += '<div class="empty">אין מטלות פתוחות</div>';
    G.forEach(([n, f]) => { const g = list.filter(f); if (g.length) s += '<div class="cat">' + n + '</div><div class="list">' + g.map(choreRow).join('') + '</div>'; });
    const sd = someday().filter((c) => choreF === 'all' || c.who === choreF);
    if (sd.length) s += '<div class="cat">מתישהו, בלי תאריך (' + sd.length + ')</div><div class="list">' + sd.map(sdRow).join('') + '</div>';
    const done = (PL().done || []).filter((c) => !c.open && (choreF === 'all' || c.who === choreF));
    if (done.length) s += '<div class="cat">בוצעו השבוע (' + done.length + ')</div><div class="list">' + done.slice(-15).reverse().map((c) => '<div class="row bought"><span class="chk sq on">' + ic('check') + '</span><span class="main">' + esc(c.text) + '<small>' + esc(whoName(c.who) + ' · ' + pretty(c.at)) + '</small></span></div>').join('') + '</div>';
    s += '<p class="note">הבוט ממשיך להזכיר מטלות בטלגרם כמו קודם. מה שברשימת מתישהו לא מזכיר עד שנותנים לו תאריך.</p>';
    return s;
  }

  /* ---------- רשימות ---------- */
  function drawLists() {
    if (openList === 'home') return drawChores();
    if (openList && openList.indexOf('n:') === 0) return drawNote();
    const open = chores(), late = choresDue().filter((c) => c.due < today()).length;
    const done = (PL().done || []).filter((c) => !c.open).length;
    const pct = open.length + done ? Math.round(done * 100 / (open.length + done)) : 0;
    let s = '<div class="list"><button type="button" class="lc c-chore" data-ol="home"><span class="ico">' + ic('chore') + '</span><span class="tx"><b>משימות הבית</b><small>' + (late ? '<em>' + late + ' באיחור</em> · ' : '') + open.length + ' פתוחות · ' + (someday().length ? someday().length + ' מתישהו · ' : '') + done + ' בוצעו השבוע</small><span class="prog"><i data-w="' + pct + '"></i></span></span></button>';
    notes().forEach((n) => {
      const first = String(n.body || '').split('\n').filter(Boolean)[0] || 'ריק';
      s += '<button type="button" class="lc c-shop" data-ol="n:' + esc(n.id) + '"><span class="ico">' + ic('note') + '</span><span class="tx"><b>' + esc(n.title) + '</b><small>' + esc(first) + '</small></span>' + (n.shared ? '' : '<span class="tagp">רק אני</span>') + '</button>';
    });
    s += '</div><button type="button" class="ghost mt12" id="noteNew">' + ic('plus') + 'פתק חדש</button>';
    s += '<p class="note">המשימות האישיות נשארות ב Todoist. בבוט: "פתק לסופ״ש: לבדוק סרט" מוסיף שורה לפתק.</p>';
    return s;
  }

  function drawNote() {
    const id = openList.slice(2);
    const n = notes().find((x) => x.id === id) || (id.indexOf('tmp') === 0 ? { id: id, title: 'פתק חדש', body: '', shared: true } : null);
    if (!n) { openList = null; return drawLists(); }
    return '<button type="button" class="back" data-back="1">' + ic('arrow') + 'לכל הרשימות</button>' +
      '<input class="ttl" id="nt" maxlength="60" value="' + esc(n.title) + '" aria-label="שם הפתק">' +
      '<textarea id="nb" aria-label="תוכן הפתק" maxlength="20000">' + esc(n.body) + '</textarea>' +
      '<div class="st"><span class="tx">פתק משותף<small>' + (n.shared ? 'שניכם רואים ועורכים' : 'רק אתה רואה אותו') + '</small></span><button type="button" class="tog" role="switch" aria-checked="' + !!n.shared + '" id="nsh" aria-label="פתק משותף"></button></div>' +
      '<div class="two"><button type="button" class="go" id="nsave">שמירה</button><button type="button" class="del" id="delB">מחיקה</button></div>';
  }

  /* ---------- יומן ---------- */
  function calEvsAll(k) { return CAL && CAL.from <= k && CAL.to >= k ? CAL.events.filter((e) => e.date === k) : null; }

  function evRow(e) {
    const sub = (e.allDay ? 'כל היום' : (e.end ? 'עד ' + e.end : '')) + ' · ' + (e.cal === 'shared' ? 'יומן משותף' : 'היומן שלי');
    return '<div class="row ev ' + calCls(e) + (e.allDay ? ' allday' : '') + '">' +
      '<time>' + esc(e.allDay ? 'כל היום' : e.start) + '</time><span class="dot" data-c="' + esc(e.color || '') + '"></span>' +
      '<div class="main">' + esc(e.title) + '<small>' + esc(sub) + '</small></div></div>';
  }

  function weekStrip(sel) {
    const st = addDays(sel, -dow(sel));
    let s = '<div class="wk">';
    for (let i = 0; i < 7; i++) {
      const k = addDays(st, i), evs = calEvs(k) || [];
      s += '<button type="button" data-sel="' + k + '" class="' + (k === today() ? 'tod ' : '') + (k === sel ? 'sel' : '') + '" aria-label="' + esc(pretty(k)) + '">' + DN[i] + '<b>' + Number(k.slice(8)) + '</b><span class="dots">' + evs.slice(0, 3).map((e) => '<i class="' + calCls(e) + '"></i>').join('') + '</span></button>';
    }
    return s + '</div>';
  }

  function drawCal() {
    const sel = calSel || today();
    const r = calRangeFor();
    const ready = CAL && CAL.from <= r.from && CAL.to >= r.to;
    if (!ready) fetchCal();
    let s = '<div class="seg s3">' + [['day', 'יום'], ['week', 'שבוע'], ['month', 'חודש']].map(([k, n]) => '<button type="button" data-cv="' + k + '" class="' + (calView === k ? 'on' : '') + '">' + n + '</button>').join('') + '</div>';
    const [y, m] = sel.split('-').map(Number);
    const st = addDays(sel, -dow(sel)), en = addDays(st, 6);
    const title = calView === 'month' ? MN[m - 1] + ' ' + y : calView === 'day' ? pretty(sel) : Number(st.slice(8)) + '.' + Number(st.slice(5, 7)) + ' עד ' + Number(en.slice(8)) + '.' + Number(en.slice(5, 7));
    s += '<div class="calhead"><button type="button" data-cm="-1" aria-label="הקודם">' + ic('arrow') + '</button><b>' + esc(title) + '</b><button type="button" data-cm="1" aria-label="הבא">' + ic('arrowb') + '</button></div>';
    s += '<div class="chips">' + [['all', 'הכל'], ['shared', 'משותף'], ['mine', 'שלי']].map(([k, n]) => '<button type="button" data-kf="' + k + '" class="' + (calF === k ? 'on' : '') + '">' + n + '</button>').join('') + (sel !== today() ? '<button type="button" data-sel="' + today() + '">חזרה להיום</button>' : '') + '</div>';
    if (!ready) return s + '<div class="empty">טוען את היומן...</div>';
    if (calView === 'month') {
      const first = ds(new Date(y, m - 1, 1, 12));
      const ms = addDays(first, -dow(first));
      s += '<div class="mon">' + DN.map((n) => '<span class="h">' + n + '</span>').join('');
      for (let i = 0; i < 42; i++) {
        const k = addDays(ms, i);
        if (i >= 35 && Number(k.slice(5, 7)) !== m) break;
        const evs = calEvs(k) || [];
        s += '<button type="button" data-md="' + k + '" class="' + (Number(k.slice(5, 7)) !== m ? 'out ' : '') + (k === today() ? 'tod' : '') + '" aria-label="' + esc(pretty(k)) + '">' + Number(k.slice(8)) + '<span class="dots">' + evs.slice(0, 4).map((e) => '<i class="' + calCls(e) + '"></i>').join('') + '</span></button>';
      }
      return s + '</div><p class="note">לוחצים על יום כדי לראות אותו</p>';
    }
    s += weekStrip(sel);
    if (calView === 'day') {
      const evs = calEvs(sel) || [];
      return s + '<div class="dayh' + (sel === today() ? ' tod' : '') + '">' + esc(pretty(sel)) + '</div>' + (evs.length ? '<div class="list">' + evs.map(evRow).join('') + '</div>' : '<div class="empty">אין אירועים ביום הזה</div>');
    }
    let any = false;
    for (let i = 0; i < 7; i++) {
      const k = addDays(st, i), evs = calEvs(k) || [];
      if (!evs.length) continue;
      any = true;
      s += '<div class="dayh' + (k === today() ? ' tod' : '') + '">' + esc(pretty(k)) + '</div><div class="list">' + evs.map(evRow).join('') + '</div>';
    }
    return s + (any ? '' : '<div class="empty mt12">אין אירועים בשבוע הזה</div>') + '<p class="note">שינוי שעה, שם או מחיקה של אירוע עושים בבוט, כמו קודם.</p>';
  }

  function draw() {
    if (!D) return;
    if (!isAdmin()) tab = 'shop';
    drawNav();
    if (tab === 'lists' && openList && openList.indexOf('n:') === 0 && document.activeElement && /^(nt|nb)$/.test(document.activeElement.id)) return; // לא מוחקים טקסט באמצע כתיבה
    $('scr').innerHTML = (tab === 'today' ? drawToday() : tab === 'shop' ? drawShop() : tab === 'cal' ? drawCal() : drawLists()) + '<p class="ver">גרסה ' + VERSION + '</p>';
    $('title').textContent = tab === 'today' ? 'הבית שלנו' : tab === 'shop' ? (isAdmin() ? 'קניות' : (D.listName || 'קניות')) : tab === 'cal' ? 'יומן' : 'רשימות';
    $('gear').classList.toggle('hidden', !isAdmin());
    $('scr').querySelectorAll('[data-w]').forEach((el) => { el.style.width = Math.max(0, Math.min(100, Number(el.dataset.w) || 0)) + '%'; });
    if (sheetItem && $('sheet').classList.contains('open') && !items().some((i) => i.id === sheetItem.id)) closeSheet();
  }

  function setTab(t) {
    tab = t;
    openList = null;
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

  function choreSheet(c, isSd) {
    const isNew = !c;
    const v0 = c ? Object.assign({ due: today(), time: '', repeat: '' }, c) : { text: '', who: me() || 'both', due: today(), time: '', repeat: '' };
    const reps = REPEATS.some((r) => r[0] === v0.repeat) ? REPEATS : REPEATS.concat([[v0.repeat, repName(v0.repeat)]]);
    openSheet('<h2>' + (isNew ? 'מטלה חדשה' : 'עריכת מטלה') + '</h2><form class="f" id="cf" autocomplete="off">' +
      '<label>מה צריך לעשות<input id="cText" maxlength="80" value="' + esc(v0.text) + '" placeholder="למשל לתלות כביסה"></label>' +
      '<label>על מי' + segBtns('cWho', peopleOpts(), v0.who || 'both') + '</label>' +
      '<label>מתי' + segBtns('cWhen', [['date', 'בתאריך'], ['sd', 'מתישהו, בלי תאריך']], isSd ? 'sd' : 'date') + '</label>' +
      '<div id="cDated"' + (isSd ? ' class="hidden"' : '') + '><div class="two"><label>תאריך<input id="cDue" type="date" value="' + esc(v0.due) + '"></label><label>שעה (לא חובה)<input id="cTime" type="time" value="' + esc(v0.time) + '"></label></div>' +
      '<label>חוזרת<select id="cRep">' + opt(reps, v0.repeat || '') + '</select></label></div>' +
      '<p class="note' + (isSd ? '' : ' hidden') + '" id="cSdNote">בלי תאריך ובלי תזכורות. נשאר ברשימת מתישהו עד שמסמנים או נותנים תאריך.</p>' +
      '<button class="go" type="submit">' + (isNew ? 'הוספה' : 'שמירה') + '</button>' +
      (isNew ? '' : '<button class="del" id="delB" type="button">מחיקת המטלה</button>') + '</form>', () => {
      bindSeg('cWho');
      bindSeg('cWhen');
      $('cWhen').addEventListener('click', () => { const sd = segVal('cWhen') === 'sd'; $('cDated').classList.toggle('hidden', sd); $('cSdNote').classList.toggle('hidden', !sd); });
      $('cf').addEventListener('submit', (e) => {
        e.preventDefault();
        const text = $('cText').value.trim();
        if (!text) { $('cText').focus(); return; }
        const v = { text: text, who: segVal('cWho') || 'both', due: $('cDue').value || today(), time: $('cTime').value, repeat: $('cRep').value };
        const toSd = segVal('cWhen') === 'sd';
        closeSheet();
        if (sdSave(c, isSd, toSd, v)) return;
        if (isNew) {
          act('choreAdd', v, () => D.chores.push(Object.assign({ id: 'tmp' + Date.now() }, v)), 'המטלה נוספה').catch(() => {});
        } else {
          act('choreEdit', Object.assign({ id: c.id }, v), () => Object.assign(c, v), 'נשמר').catch(() => {});
        }
      });
      bindDel(() => {
        closeSheet();
        const copy = Object.assign({}, c);
        if (isSd) {
          act('sdDelete', { id: c.id }, () => { D.plus.someday = someday().filter((x) => x.id !== c.id); }, 'נמחק מרשימת מתישהו', () => {
            act('sdRestore', { id: c.id }, () => D.plus.someday.push(copy), 'חזר לרשימה').catch(() => {});
          }).catch(() => {});
          return;
        }
        act('choreDelete', { id: c.id }, () => { D.chores = D.chores.filter((x) => x.id !== c.id); }, 'המטלה נמחקה', () => {
          act('choreAdd', { text: copy.text, who: copy.who, due: copy.due, time: copy.time, repeat: copy.repeat }, () => D.chores.push(copy), 'המטלה חזרה').catch(() => {});
        }).catch(() => {});
      });
    });
  }

  /** שמירה שקשורה לרשימת מתישהו. מחזיר true אם טופל */
  function sdSave(c, isSd, toSd, v) {
    D.plus = D.plus || {};
    if (!c && toSd) {
      act('sdAdd', { text: v.text, who: v.who }, () => { D.plus.someday = someday().concat([{ id: 'tmp' + Date.now(), text: v.text, who: v.who, by: me() }]); }, 'נוסף לרשימת מתישהו').catch(() => {});
      return true;
    }
    if (c && isSd && toSd) {
      act('sdEdit', { id: c.id, text: v.text, who: v.who }, () => Object.assign(c, { text: v.text, who: v.who }), 'נשמר').catch(() => {});
      return true;
    }
    if (c && isSd && !toSd) {
      act('sdSchedule', Object.assign({ id: c.id }, v), () => { D.plus.someday = someday().filter((x) => x.id !== c.id); D.chores.push(Object.assign({ id: c.id }, v)); }, 'קיבל תאריך ועבר למטלות').catch(() => {});
      return true;
    }
    if (c && !isSd && toSd) {
      act('sdPark', { id: c.id }, () => { D.chores = D.chores.filter((x) => x.id !== c.id); D.plus.someday = someday().concat([{ id: c.id, text: c.text, who: c.who, by: '' }]); }, 'עבר לרשימת מתישהו')
        .then(() => (v.text !== c.text || v.who !== c.who) ? api('sdEdit', { id: c.id, text: v.text, who: v.who }) : null).catch(() => {});
      return true;
    }
    return false;
  }

  function doneSd(id) {
    const c = someday().find((x) => x.id === id);
    if (!c || String(id).startsWith('tmp')) return;
    const copy = Object.assign({}, c);
    act('sdDone', { id: id }, () => { D.plus.someday = someday().filter((x) => x.id !== id); }, 'בוצע: ' + c.text, () => {
      act('sdReopen', { id: id }, () => D.plus.someday.push(copy), 'בוטל').catch(() => {});
    }).catch(() => {});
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
    openSheet('<h2>מה להוסיף?</h2><div class="pick"><button type="button" id="pItem" class="c-shop"><span class="av">' + ic('cart') + '</span>מוצר לקניות</button><button type="button" id="pChore" class="c-chore"><span class="av">' + ic('chore') + '</span>מטלה</button>' +
      '<button type="button" id="pEv" class="c-cal"><span class="av">' + ic('cal') + '</span>אירוע</button><button type="button" id="pNote" class="c-shop"><span class="av">' + ic('note') + '</span>פתק</button>' +
      '<button type="button" id="pTx" class="c-tx"><span class="av">' + ic('wallet') + '</span>הוצאה או הכנסה</button></div>', () => {
      $('pItem').addEventListener('click', () => itemSheet(null));
      $('pChore').addEventListener('click', () => choreSheet(null));
      $('pEv').addEventListener('click', () => eventSheet());
      $('pNote').addEventListener('click', () => { closeSheet(); newNote(); });
      $('pTx').addEventListener('click', () => txSheet());
    });
  }

  /* ---------- אירוע, פתק, תנועה והגדרות ---------- */
  function eventSheet() {
    const d0 = calSel && calSel >= today() ? calSel : today();
    openSheet('<h2>אירוע חדש</h2><form class="f" id="ef" autocomplete="off"><label>שם האירוע<input id="eT" maxlength="120"></label>' +
      '<div class="two"><label>תאריך<input type="date" id="eD" value="' + d0 + '"></label><label>שעה<input type="time" id="eS" value="18:00"></label></div>' +
      '<label class="chk2"><input type="checkbox" id="eA"><span>כל היום</span></label>' +
      '<label>לאיזה יומן' + segBtns('eC', [['shared', 'משותף'], ['mine', 'שלי']], 'shared') + '</label>' +
      '<button class="go" type="submit">הוספה ליומן</button></form>', () => {
      bindSeg('eC');
      $('ef').addEventListener('submit', (e) => {
        e.preventDefault();
        const title = $('eT').value.trim();
        if (!title) { $('eT').focus(); return; }
        const all = $('eA').checked, st = $('eS').value;
        const v = { title: title, date: $('eD').value || today(), start: all ? '' : st, end: '', cal: segVal('eC') === 'mine' ? 'mine' : 'shared' };
        if (!all && st) { const [h, mi] = st.split(':').map(Number); v.end = pad(Math.min(23, h + 1)) + ':' + pad(mi); }
        closeSheet();
        act('eventAdd', v, null, 'האירוע נוסף ליומן').then(() => { CAL = null; fetchCal(); }).catch(() => {});
      });
    });
  }

  function newNote() {
    tab = 'lists';
    store('set', TAB_KEY, tab);
    openList = 'n:tmp' + Date.now();
    draw();
    const t = $('nt');
    if (t) { t.focus(); t.select(); }
  }

  function saveNote() {
    const id = openList.slice(2);
    const title = $('nt').value.trim() || 'פתק';
    const body = $('nb').value;
    const shared = $('nsh').getAttribute('aria-checked') === 'true';
    const isNew = id.indexOf('tmp') === 0;
    openList = null;
    act('noteSave', { id: isNew ? '' : id, title: title, body: body, shared: shared }, () => {
      D.plus = D.plus || {};
      D.plus.notes = (D.plus.notes || []).filter((n) => n.id !== id);
      D.plus.notes.unshift({ id: id, title: title, body: body, shared: shared, mine: true });
    }, 'הפתק נשמר').catch(() => {});
  }

  function txSheet() {
    const P2 = PL();
    const cats = P2.cats || {}, pays = P2.pays || [];
    if (!pays.length) { toast('עוד טוען, כדאי לנסות שוב בעוד רגע'); return; }
    const cday = (P2.settings || {}).chargeDay || 2;
    let type = 'הוצאה', main = '', sub = '', mo = 0;
    openSheet('<h2>תנועה חדשה</h2><form class="f" id="xf" autocomplete="off">' +
      segBtns('xT', [['הכנסה', 'הכנסה'], ['הוצאה', 'הוצאה'], ['קבועה', 'הוראת קבע']], 'הוצאה') +
      '<div class="amt"><span>₪</span><input id="xA" inputmode="decimal" placeholder="0" aria-label="סכום"></div>' +
      '<label>תיאור<input id="xN" maxlength="60" placeholder="למשל ויקטורי"></label>' +
      '<label>קטגוריה<div id="xM"></div><div id="xS"></div></label>' +
      '<label>של מי' + segBtns('xW', [['tomer', 'תומר'], ['sofi', 'סופי'], ['both', 'משותף']], 'both') + '</label>' +
      '<div class="two"><label>אמצעי תשלום<select id="xP">' + opt(pays, pays[0]) + '</select></label><label>תאריך<input type="date" id="xD" value="' + today() + '"></label></div>' +
      '<label class="chk2" id="xCW"><input type="checkbox" id="xC" checked><span>יורד באשראי<small>מה ' + cday + ' בחודש והלאה נרשם בחודש הבא</small></span></label>' +
      '<label>חודש בדוח<div class="mrow"><button type="button" id="xMn" aria-label="חודש קודם">' + ic('arrow') + '</button><b id="xMo"></b><button type="button" id="xMp" aria-label="חודש הבא">' + ic('arrowb') + '</button></div></label>' +
      '<button class="go" type="submit">שמירה</button></form>', () => {
      const tKey = () => (type === 'הכנסה' ? 'הכנסה' : 'הוצאה');
      const drawCats = () => {
        const C = cats[tKey()] || {};
        $('xM').innerHTML = '<div class="opts">' + Object.keys(C).map((m) => '<button type="button" data-m="' + esc(m) + '" class="' + (m === main ? 'on' : '') + '">' + esc(m) + '</button>').join('') + '</div>';
        $('xS').innerHTML = main && C[main] ? '<div class="opts mt8">' + C[main].map((x) => '<button type="button" data-s="' + esc(x) + '" class="sm' + (x === sub ? ' on' : '') + '">' + esc(x) + '</button>').join('') + '</div>' : '';
      };
      const calc = () => {
        const credit = /^אשראי/.test($('xP').value) && type !== 'הכנסה';
        $('xCW').classList.toggle('hidden', !credit);
        const d = $('xD').value || today();
        const [yy, mm, dd] = d.split('-').map(Number);
        const shift = credit && $('xC').checked && dd >= cday ? 1 : 0;
        const md = new Date(yy, mm - 1 + shift + mo, 1, 12);
        $('xMo').textContent = MN[md.getMonth()] + ' ' + md.getFullYear();
        return md.getFullYear() + '-' + pad(md.getMonth() + 1);
      };
      drawCats(); calc();
      $('xT').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; $('xT').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); type = b.dataset.v; main = ''; sub = ''; drawCats(); calc(); });
      bindSeg('xW');
      $('xM').addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (!b) return; main = b.dataset.m; sub = (cats[tKey()][main] || [])[0] || ''; drawCats(); });
      $('xS').addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (!b) return; sub = b.dataset.s; drawCats(); });
      ['xP', 'xD', 'xC'].forEach((id) => $(id).addEventListener('change', () => { mo = 0; calc(); }));
      $('xMn').addEventListener('click', () => { mo--; calc(); });
      $('xMp').addEventListener('click', () => { mo++; calc(); });
      $('xf').addEventListener('submit', (e) => {
        e.preventDefault();
        const a = Number(String($('xA').value).replace(/[^\d.]/g, ''));
        if (!(a > 0)) { $('xA').focus(); toast('חסר סכום'); return; }
        if (!main || !sub) { toast('בוחרים קטגוריה'); return; }
        const month = calc();
        const v = { type: type === 'הכנסה' ? 'הכנסה' : 'הוצאה', kind: type === 'קבועה' ? 'קבועה' : 'משתנה', amount: a, main: main, sub: sub, pay: $('xP').value, date: $('xD').value || today(), month: month, note: $('xN').value.trim(), who: segVal('xW') || 'both' };
        closeSheet();
        act('txAdd', v, null, 'נרשם ₪' + a + ' ב' + sub + ', לדוח של ' + $('xMo').textContent).then((out) => { if (out && out.alerts && out.alerts.length) toast(out.alerts.join(' ')); }).catch(() => {});
      });
    });
  }

  function settingsSheet() {
    const s = Object.assign({}, PL().settings || {});
    if (!PL().settings) { toast('עוד טוען, כדאי לנסות שוב בעוד רגע'); return; }
    const tg = (k) => '<button type="button" class="tog" role="switch" aria-checked="' + !!s[k] + '" data-tg="' + k + '" aria-label="הפעלה"></button>';
    const times = (from, to) => { const a = []; for (let h = from; h <= to; h++) for (const m of ['00', '30']) a.push(pad(h) + ':' + m); return a; };
    const sel = (k, arr) => '<select data-sv="' + k + '">' + opt(arr, String(s[k])) + '</select>';
    const item = (k, ttl, sub, extra) => '<div class="st"><span class="tx">' + ttl + '<small>' + sub + '</small>' + (extra || '') + '</span>' + tg(k) + '</div>';
    openSheet('<h2>הגדרות</h2>' +
      '<div class="setg"><b>התראות בבוט בטלגרם</b>' +
      item('soon', 'אירוע מתקרב', 'לפני כל אירוע ביומן', '<br>' + sel('soonMin', [['5', '5 דקות לפני'], ['10', '10 דקות לפני'], ['15', 'רבע שעה לפני'], ['30', 'חצי שעה לפני'], ['60', 'שעה לפני']])) +
      item('eod', 'סיכום סוף יום', 'מה נשאר פתוח היום, עם סימון בלחיצה', '<br>' + sel('eodAt', times(19, 23))) +
      item('morn', 'משימות להיום', 'כל בוקר: יומן, משימות וקניות', '<br>' + sel('mornAt', times(6, 10))) + '</div>' +
      '<div class="setg"><b>הוצאות</b><div class="st"><span class="tx">יום החיוב באשראי<small>לאיזה חודש נכנסת הוצאה שיורדת באשראי</small><br>' + sel('chargeDay', Array.from({ length: 28 }, (_, i) => [String(i + 1), (i + 1) + ' בחודש'])) + '</span></div></div>' +
      '<div class="setg"><b>תאריכים</b><div class="st"><span class="tx">אזור זמן</span><span class="fixed">ישראל</span></div><div class="st"><span class="tx">השבוע מתחיל ב</span><span class="fixed">יום ראשון</span></div></div>' +
      '<p class="note">כל אחד מכם מגדיר את ההתראות שלו באתר שלו</p>', () => {
      const save = () => act('settingsSet', { settings: s }, () => { D.plus.settings = Object.assign({}, s); }, 'נשמר').catch(() => {});
      $('pan').querySelectorAll('[data-tg]').forEach((b) => b.addEventListener('click', () => { s[b.dataset.tg] = !s[b.dataset.tg]; b.setAttribute('aria-checked', String(!!s[b.dataset.tg])); save(); }));
      $('pan').querySelectorAll('[data-sv]').forEach((x) => x.addEventListener('change', () => { const v = x.value; s[x.dataset.sv] = /^\d+$/.test(v) ? Number(v) : v; save(); }));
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
    if (d.ol) { tab = 'lists'; store('set', TAB_KEY, tab); openList = d.ol; draw(); window.scrollTo(0, 0); return; }
    if (d.back) { openList = null; draw(); return; }
    if (d.cv) { calView = d.cv; draw(); return; }
    if (d.kf) { calF = d.kf; draw(); return; }
    if (d.sel) { calSel = d.sel; if (calView === 'month') calView = 'day'; draw(); return; }
    if (d.md) { calSel = d.md; calView = 'day'; draw(); return; }
    if (d.cm) {
      const n = Number(d.cm), sel = calSel || today();
      if (calView === 'month') { const [y, m] = sel.split('-').map(Number); calSel = ds(new Date(y, m - 1 + n, 1, 12)); }
      else calSel = addDays(sel, calView === 'week' ? 7 * n : n);
      draw(); return;
    }
    if (b.id === 'noteNew') { newNote(); return; }
    if (b.id === 'nsh') { b.setAttribute('aria-checked', String(b.getAttribute('aria-checked') !== 'true')); return; }
    if (b.id === 'nsave') { saveNote(); return; }
    if (b.id === 'delB' && openList && openList.indexOf('n:') === 0) {
      if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'בטוח? ללחוץ שוב'; return; }
      const id = openList.slice(2);
      openList = null;
      if (id.indexOf('tmp') === 0) { draw(); return; }
      act('noteDelete', { id: id }, () => { D.plus.notes = (D.plus.notes || []).filter((n) => n.id !== id); }, 'הפתק נמחק').catch(() => {});
      return;
    }
    if (d.go) { const t = $(d.go); if (t) t.scrollIntoView({ behavior: 'smooth' }); return; }
    if (d.done) { b.classList.add('on'); setTimeout(() => doneChore(d.done), 220); return; }
    if (d.ce) { const c = chores().find((x) => x.id === d.ce); if (c && !String(c.id).startsWith('tmp')) choreSheet(c); return; }
    if (d.sdd) { b.classList.add('on'); setTimeout(() => doneSd(d.sdd), 220); return; }
    if (d.sde) { const c = someday().find((x) => x.id === d.sde); if (c && !String(c.id).startsWith('tmp')) choreSheet(c, true); return; }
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
    if (tab === 'lists' && openList === 'home') { choreSheet(null); return; }
    if (tab === 'cal') { eventSheet(); return; }
    pickSheet();
  });
  $('gear').addEventListener('click', () => { if (D && isAdmin()) settingsSheet(); });

  /* ---------- עדכון אוטומטי (גם כשהאתר פתוח כאפליקציה במסך הבית) ----------
     בכל פתיחה, בחזרה לאפליקציה וכל 10 דקות בודקים ב index.html שבשרת איזו גרסה של app.js עלתה.
     אם יש חדשה, טוענים מחדש עם כתובת חדשה, כך ששום עותק ישן לא נשאר. אין כאן שמירה במכשיר של קבצי האתר. */
  const UPD_KEY = 'home_upd_v1';
  const BUILD = (() => {
    const s = document.querySelector('script[src*="app.js"]');
    const m = s && /[?&]v=([\w.-]+)/.exec(s.getAttribute('src') || '');
    return m ? m[1] : '';
  })();
  let lastCheck = 0;
  async function checkUpdate() {
    const now = Date.now();
    if (!BUILD || document.hidden || now - lastCheck < 60000) return;
    lastCheck = now;
    let latest = '';
    try {
      const res = await fetch('./index.html?nc=' + now, { cache: 'no-store' });
      if (!res.ok) return;
      const m = /app\.js\?v=([\w.-]+)/.exec(await res.text());
      latest = m ? m[1] : '';
    } catch (e) { return; }
    if (!latest || latest === BUILD) return;
    let tried = {};
    try { tried = JSON.parse(store('get', UPD_KEY) || '{}') || {}; } catch (e) { /* פגום */ }
    if (tried.v === latest && now - (tried.at || 0) < 10 * 60000) return; // כבר ניסינו לאחרונה, בלי לולאה
    if (busy > 0 || $('sheet').classList.contains('open')) { lastCheck = 0; return; } // לא באמצע שינוי
    store('set', UPD_KEY, JSON.stringify({ v: latest, at: now }));
    location.replace(location.pathname + '?v=' + encodeURIComponent(latest) + location.hash);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) { lastCheck = 0; checkUpdate(); } });
  setInterval(checkUpdate, 10 * 60000);

  function updatedNote() {
    try {
      const t = JSON.parse(store('get', UPD_KEY) || '{}') || {};
      if (t.v && t.v === BUILD && !t.shown) {
        t.shown = 1;
        store('set', UPD_KEY, JSON.stringify(t));
        setTimeout(() => toast('האתר עודכן לגרסה ' + VERSION), 600);
      }
    } catch (e) { /* פגום */ }
  }

  /* ---------- פתיחה ---------- */
  function start() {
    token = readToken();
    if (!token) { showLogin(); return; }
    // הקישור האישי נשאר בכתובת, כדי שהוספה למסך הבית תשמור אותו (באייפון לאפליקציה יש זיכרון נפרד מספארי)
    if (!/(?:^#|&)t=/.test(location.hash)) {
      try { history.replaceState(null, '', location.pathname + location.search + '#t=' + token); } catch (e) { /* לא נתמך */ }
    }
    updatedNote();
    if (!API || /PASTE_YOUR/.test(API)) { showLogin('חסרה כתובת השרת בקובץ config.js'); return; }
    $('login').classList.add('hidden');
    $('app').classList.remove('hidden');
    const cached = readCache();
    if (cached) { D = cached; draw(); }
    // טאב היומן נטען כשעוברים אליו
    document.addEventListener('visibilitychange', () => { if (!document.hidden && tab === 'cal') { CAL = null; fetchCal(); } });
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
  setTimeout(checkUpdate, 3000);
})();
