/* האתר של הבית: קניות לכולם, ולתומר ולסופי גם מטלות, יומן וכסף. מתעדכן לבד כל כמה שניות. */
(function () {
  'use strict';

  const CFG = window.APP_CONFIG || {};
  const API = CFG.API_URL || '';
  const POLL_MS = Math.max(3, Number(CFG.POLL_SECONDS) || 4) * 1000;
  const TOKEN_KEY = 'shop_token_v1';
  const LIST_KEY = 'shop_list_v1';
  const TIP_KEY = 'shop_tip_v1';
  const TAB_KEY = 'home_tab_v1';
  const $ = (id) => document.getElementById(id);

  let token = null;
  let state = null;
  let listId = store('get', LIST_KEY) || '';
  let rev = null;
  let lastRendered = '';
  let busy = 0;
  let pollTimer = null;
  let failures = 0;
  let sheetItem = null;
  let altItem = null;
  let altSuggestion = '';
  let cartCollapsed = false;
  let storeFilter = '';
  const STORE_EMOJI = { 'סופר': '🛒', 'פארם': '💊', 'כלי בית': '🏠', 'אינטרנט': '🌐', 'אלקטרוניקה וחשמל': '🔌', 'אחר': '📦' };
  const CAT_EMOJI = {
    'ירקות ופירות': '🥬', 'מוצרי חלב וביצים': '🥛', 'לחם ומאפים': '🍞', 'בשר עוף ודגים': '🍗', 'קפואים': '🧊',
    'יבשים ושימורים': '🥫', 'תבלינים ורטבים': '🧂', 'חטיפים ומתוקים': '🍫', 'משקאות': '🥤', 'ניקיון ובית': '🧽',
    'טואלטיקה ופארם': '🧴', 'חיות מחמד': '🐾', 'כלי בית וחד פעמי': '🍽️', 'כלי עבודה ותיקונים': '🔧',
    'אלקטרוניקה וחשמל': '🔌', 'אחר': '📌'
  };
  const storeLabel = (s) => (STORE_EMOJI[s] || '🏪') + ' ' + s;
  const catLabel = (c) => (CAT_EMOJI[c] || '📌') + ' ' + c;
  let tab = store('get', TAB_KEY) || 'shop';
  let home = null;
  let homeRev = null;
  let homeMonth = '';
  let homeLoading = false;
  let lastHome = '';
  let copyIds = [];
  const imgCache = new Map();
  const imgQueue = [];
  let imgActive = 0;

  /* ---------- כלים ---------- */

  function store(op, key, val) {
    try {
      if (op === 'get') return localStorage.getItem(key);
      if (op === 'set') localStorage.setItem(key, val);
      if (op === 'del') localStorage.removeItem(key);
    } catch (e) { /* מצב פרטי בדפדפן */ }
    return null;
  }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  let toastTimer = null;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), 2800);
  }

  function readToken() {
    const m = /(?:^#|&)t=([A-Za-z0-9]{32,128})/.exec(location.hash);
    if (m) { store('set', TOKEN_KEY, m[1]); return m[1]; }
    return store('get', TOKEN_KEY);
  }

  async function api(action, data) {
    const body = JSON.stringify(Object.assign({ action: action, token: token }, data || {}));
    // בלי Content-Type מיוחד, כדי שהדפדפן לא יחסום את הבקשה ל Apps Script (CORS)
    const res = await fetch(API, { method: 'POST', body: body, redirect: 'follow', cache: 'no-store' });
    if (!res.ok) throw new Error('http ' + res.status);
    const out = await res.json();
    if (!out.ok && out.error === 'auth') { logout(true); throw new Error('auth'); }
    return out;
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
    clearTimeout(pollTimer);
    showLogin(expired ? 'הקישור לא בתוקף. שולחים לבוט "קישור" ומקבלים קישור עדכני.' : '');
  }

  $('loginBtn').addEventListener('click', () => {
    const v = $('loginInput').value.trim();
    const m = /t=([A-Za-z0-9]{32,128})/.exec(v) || /^([A-Za-z0-9]{32,128})$/.exec(v);
    if (!m) { toast('זה לא נראה כמו הקישור מהבוט'); return; }
    store('set', TOKEN_KEY, m[1]);
    location.hash = 't=' + m[1]; // נשאר בכתובת כדי שגם "הוסף למסך הבית" באייפון יכיר אותו
    start();
  });

  /* ---------- טעינה ועדכון חי ---------- */

  async function loadState() {
    const out = await api('state', { listId: listId });
    if (!out.ok) throw new Error(out.error || 'state');
    if (busy > 0) return; // יש פעולה שלנו באוויר, נטען שוב אחריה
    state = out;
    listId = out.listId;
    rev = out.rev;
    store('set', LIST_KEY, listId);
    render();
  }

  function refreshSoon() {
    loadState().catch(() => {});
  }

  function setLive(ok) {
    $('liveDot').classList.toggle('off', !ok);
    $('liveDot').title = ok ? 'מתעדכן בזמן אמת' : 'אין חיבור, מנסה שוב';
  }

  function schedulePoll() {
    clearTimeout(pollTimer);
    const wait = failures ? Math.min(POLL_MS * (failures + 1), 30000) : POLL_MS;
    pollTimer = setTimeout(poll, wait);
  }

  async function poll() {
    if (!token) return;
    if (document.hidden) return; // ממשיך כשחוזרים לאתר
    try {
      if (busy === 0) {
        const out = await api('rev', { listId: listId });
        if (!out.ok) { listId = ''; await loadState(); }
        else if (out.rev !== rev && busy === 0) await loadState();
        if (out.ok && out.homeRev && out.homeRev !== homeRev && tab !== 'shop' && busy === 0) await loadHome();
      }
      failures = 0;
      setLive(true);
    } catch (e) {
      if (!token) return;
      failures++;
      setLive(false);
    }
    schedulePoll();
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && token) { clearTimeout(pollTimer); poll(); if (tab === 'cal') loadHome().catch(() => {}); }
  });

  /* ---------- תצוגה ---------- */

  function render() {
    if (!state) return;
    renderHeader();
    const snapshot = JSON.stringify([state.listId, state.lists, state.items, state.frequent, cartCollapsed, storeFilter]);
    if (snapshot === lastRendered) return;
    lastRendered = snapshot;

    const sel = $('listSelect');
    sel.replaceChildren();
    state.lists.forEach((l) => {
      const o = el('option', '', l.name + (l.mine ? '' : ' 👥'));
      o.value = l.id;
      if (l.id === state.listId) o.selected = true;
      sel.appendChild(o);
    });

    const cat = $('addCat');
    if (!cat.options.length) {
      fillSelect(cat, [['', 'קטגוריה']].concat(state.categories.map((c) => [c, catLabel(c)])));
      fillSelect($('addStore'), [['', 'חנות']].concat((state.stores || []).map((c) => [c, storeLabel(c)])));
    }

    const open = state.items.filter((i) => !i.bought);
    const bought = state.items.filter((i) => i.bought);
    const total = state.items.length;

    $('progressBar').style.width = total ? Math.round((bought.length / total) * 100) + '%' : '0';
    $('progressText').textContent = total ? bought.length + ' מתוך ' + total + ' בעגלה' : '';

    // שבבים של חנויות: לראות רק מה שקונים בחנות מסוימת
    const stores = (state.stores || []).filter((st) => open.some((i) => i.store === st));
    if (storeFilter && stores.indexOf(storeFilter) < 0) storeFilter = '';
    const chips = $('storeChips');
    chips.replaceChildren();
    if (stores.length > 1) {
      [['', 'הכל (' + open.length + ')']].concat(stores.map((st) => [st, storeLabel(st) + ' (' + open.filter((i) => i.store === st).length + ')']))
        .forEach((c) => {
          const b = el('button', 'chip' + (storeFilter === c[0] ? ' on' : ''), c[1]);
          b.type = 'button';
          b.addEventListener('click', () => { storeFilter = c[0]; lastRendered = ''; render(); });
          chips.appendChild(b);
        });
    }
    $('freqBtn').classList.toggle('hidden', !(state.frequent && state.frequent.length));

    const list = $('list');
    list.replaceChildren();
    const groupStores = (state.stores || []).filter((st) => !storeFilter || st === storeFilter);
    const multi = stores.length > 1 && !storeFilter;
    groupStores.forEach((st) => {
      const inStore = open.filter((i) => i.store === st || (!i.store && st === 'סופר'));
      if (!inStore.length) return;
      if (multi) list.appendChild(el('div', 'store-title', storeLabel(st)));
      state.categories.forEach((c) => {
        const inCat = inStore.filter((i) => i.cat === c);
        if (!inCat.length) return;
        const sec = el('section', 'cat');
        sec.appendChild(el('div', 'cat-title', catLabel(c)));
        const box = el('div', 'items');
        inCat.forEach((i) => box.appendChild(itemEl(i)));
        sec.appendChild(box);
        list.appendChild(sec);
      });
    });

    $('cartSection').classList.toggle('hidden', bought.length === 0);
    $('cartSection').classList.toggle('collapsed', cartCollapsed);
    $('cartArrow').textContent = cartCollapsed ? '◂' : '▾';
    $('cartCount').textContent = String(bought.length);
    const cart = $('cartItems');
    cart.replaceChildren();
    bought.forEach((i) => cart.appendChild(itemEl(i)));

    $('empty').classList.toggle('hidden', total !== 0);
  }

  function itemEl(it) {
    const row = el('div', 'item' + (it.bought ? ' bought' : '') + (it.pending ? ' pending' : ''));
    const check = el('div', 'check', it.bought ? '✓' : '');
    const main = el('div', 'item-main');
    const name = el('div', 'item-name', it.name);
    if (it.qty) name.appendChild(el('span', 'qty', it.qty));
    main.appendChild(name);
    const sub = [];
    if (it.brand) sub.push(it.brand);
    if (it.price) sub.push('₪' + it.price + (it.deal ? ' · מבצע: ' + it.deal : ''));
    if (it.note) sub.push(it.note);
    if (sub.length) main.appendChild(el('div', 'item-sub', sub.join(' · ')));
    row.append(check, main);

    if (it.img) {
      const img = el('img', 'thumb');
      img.alt = '';
      loadImg(it.img, img);
      img.addEventListener('click', (ev) => { ev.stopPropagation(); openImg(it.img); });
      row.appendChild(img);
    }
    if (!it.pending) {
      const more = el('button', 'more', '⋯');
      more.type = 'button';
      more.setAttribute('aria-label', 'פעולות');
      more.addEventListener('click', (ev) => { ev.stopPropagation(); openSheet(it); });
      row.appendChild(more);
      row.addEventListener('click', () => toggle(it));
    }
    return row;
  }

  /* ---------- תמונות ---------- */

  function loadImg(fileId, imgEl) {
    if (imgCache.has(fileId)) { imgEl.src = imgCache.get(fileId); return; }
    let saved = null;
    try { saved = sessionStorage.getItem('img_' + fileId); } catch (e) { /* מצב פרטי */ }
    if (saved) { imgCache.set(fileId, saved); imgEl.src = saved; return; }
    imgQueue.push({ fileId: fileId, imgEl: imgEl });
    pumpImages();
  }

  function pumpImages() {
    while (imgActive < 2 && imgQueue.length) {
      const job = imgQueue.shift();
      if (imgCache.has(job.fileId)) { job.imgEl.src = imgCache.get(job.fileId); continue; }
      imgActive++;
      api('image', { fileId: job.fileId })
        .then((out) => {
          if (!out.ok || !/^data:image\//.test(out.dataUrl)) return;
          imgCache.set(job.fileId, out.dataUrl);
          try { sessionStorage.setItem('img_' + job.fileId, out.dataUrl); } catch (e) { /* מלא */ }
          job.imgEl.src = out.dataUrl;
        })
        .catch(() => {})
        .finally(() => { imgActive--; pumpImages(); });
    }
  }

  function openImg(fileId) {
    const src = imgCache.get(fileId);
    if (!src) return;
    $('imgBig').src = src;
    $('imgBox').classList.remove('hidden');
  }
  $('imgBox').addEventListener('click', () => $('imgBox').classList.add('hidden'));

  function resizeImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const max = 800;
        const s = Math.min(1, max / Math.max(img.width, img.height));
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

  /* ---------- פעולות ---------- */

  async function toggle(it) {
    const target = !it.bought;
    it.bought = target;
    lastRendered = '';
    render();
    busy++;
    try {
      const out = await api('toggle', { itemId: it.id, bought: target });
      if (!out.ok) throw new Error(out.error);
    } catch (e) {
      it.bought = !target;
      lastRendered = '';
      render();
      if (e.message !== 'auth') toast('לא הצלחתי לעדכן. כדאי לבדוק חיבור לאינטרנט.');
    } finally {
      busy--;
      if (busy === 0) refreshSoon();
    }
  }

  $('addForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const name = $('addName').value.trim();
    if (!name || !state) return;
    const qty = $('addQty').value.trim();
    const category = $('addCat').value;
    const brand = $('addBrand').value.trim();
    const storeName = $('addStore').value;
    state.items.push({ id: 'tmp' + Date.now(), name: name, qty: qty, brand: brand, note: '', cat: category || 'אחר', store: storeName || storeFilter || 'סופר', bought: false, pending: true });
    lastRendered = '';
    render();
    $('addName').value = '';
    $('addQty').value = '';
    $('addBrand').value = '';
    $('addName').focus();
    busy++;
    try {
      const out = await api('add', { listId: listId, name: name, qty: qty, category: category, brand: brand, store: storeName || storeFilter });
      if (!out.ok) throw new Error(out.error);
    } catch (e) {
      if (e.message !== 'auth') toast('לא הצלחתי להוסיף את ' + name);
    } finally {
      busy--;
      if (busy === 0) refreshSoon();
    }
  });

  $('listSelect').addEventListener('change', (ev) => {
    listId = ev.target.value;
    store('set', LIST_KEY, listId);
    rev = null;
    storeFilter = '';
    loadState().catch(() => toast('לא הצלחתי לטעון את הרשימה'));
  });

  $('cartToggle').addEventListener('click', () => { cartCollapsed = !cartCollapsed; lastRendered = ''; render(); });

  $('clearBtn').addEventListener('click', async () => {
    if (!state) return;
    if (!window.confirm('למחוק מהרשימה את כל מה שסומן כנקנה?')) return;
    state.items = state.items.filter((i) => !i.bought);
    lastRendered = '';
    render();
    busy++;
    try { await api('clear', { listId: listId }); }
    catch (e) { toast('לא הצלחתי לנקות'); }
    finally { busy--; if (busy === 0) refreshSoon(); }
  });

  /* ---------- תפריט לפריט ---------- */

  function openSheet(it) {
    sheetItem = it;
    $('sheetTitle').textContent = it.name;
    $('sheet').classList.remove('hidden');
  }
  function closeSheet() { $('sheet').classList.add('hidden'); }

  $('sheetClose').addEventListener('click', closeSheet);
  $('sheet').addEventListener('click', (ev) => { if (ev.target === $('sheet')) closeSheet(); });

  $('sheetDelete').addEventListener('click', async () => {
    const it = sheetItem;
    closeSheet();
    if (!it || !window.confirm('למחוק את "' + it.name + '" מהרשימה?')) return;
    state.items = state.items.filter((i) => i.id !== it.id);
    lastRendered = '';
    render();
    busy++;
    try { await api('remove', { itemId: it.id }); }
    catch (e) { toast('לא הצלחתי למחוק'); }
    finally { busy--; if (busy === 0) refreshSoon(); }
  });

  $('photoInput').addEventListener('change', async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    const it = sheetItem;
    closeSheet();
    if (!file || !it) return;
    toast('מעלה תמונה...');
    try {
      const dataUrl = await resizeImage(file);
      const out = await api('upload', { itemId: it.id, dataUrl: dataUrl });
      if (!out.ok) throw new Error(out.error);
      imgCache.set(out.img, dataUrl);
      toast('התמונה נשמרה 📷');
      refreshSoon();
    } catch (e) {
      toast('לא הצלחתי להעלות את התמונה');
    }
  });

  /* ---------- חסר במדף ---------- */

  $('sheetMissing').addEventListener('click', async () => {
    const it = sheetItem;
    closeSheet();
    if (!it) return;
    altItem = it;
    altSuggestion = '';
    $('altBody').textContent = 'מחפש חלופה ל' + it.name + '...';
    $('altReplace').classList.add('hidden');
    $('altAsk').classList.add('hidden');
    $('altBox').classList.remove('hidden');
    try {
      const out = await api('alternative', { itemId: it.id });
      if (!out.ok) {
        $('altBody').textContent = out.error === 'no_gemini'
          ? 'הצעות לחלופות עובדות רק כשמוגדר מפתח Gemini בבוט.'
          : 'לא הצלחתי למצוא חלופה כרגע. אפשר לנסות שוב.';
        return;
      }
      altSuggestion = out.suggestion;
      const body = $('altBody');
      body.replaceChildren();
      body.appendChild(el('div', '', 'במקום ' + it.name + ':'));
      body.appendChild(el('b', '', out.suggestion));
      if (out.reason) body.appendChild(el('div', 'muted', out.reason));
      $('altReplace').classList.remove('hidden');
      $('altAsk').classList.remove('hidden');
    } catch (e) {
      $('altBody').textContent = 'אין חיבור כרגע.';
    }
  });

  $('altClose').addEventListener('click', () => $('altBox').classList.add('hidden'));

  $('altReplace').addEventListener('click', async () => {
    const it = altItem;
    $('altBox').classList.add('hidden');
    if (!it || !altSuggestion) return;
    busy++;
    try {
      const out = await api('replace', { itemId: it.id, name: altSuggestion });
      if (!out.ok) throw new Error(out.error);
      toast('הוחלף ל' + altSuggestion);
    } catch (e) {
      toast('לא הצלחתי להחליף');
    } finally {
      busy--;
      if (busy === 0) refreshSoon();
    }
  });

  $('altAsk').addEventListener('click', () => {
    if (!altItem || !altSuggestion) return;
    const text = 'אין ' + altItem.name + ' במדף. לקחת במקום ' + altSuggestion + '?';
    if (navigator.share) { navigator.share({ text: text }).catch(() => {}); return; }
    window.open('https://t.me/share/url?url=' + encodeURIComponent(text), '_blank', 'noopener');
  });

  /* ---------- כותרת ולשוניות ---------- */

  function fillSelect(sel, pairs, value) {
    sel.replaceChildren();
    pairs.forEach((p) => { const o = el('option', '', p[1]); o.value = p[0]; sel.appendChild(o); });
    if (value !== undefined) sel.value = value;
  }

  function isAdmin() { return !!(state && state.user && state.user.admin); }

  function renderHeader() {
    const name = state.user && state.user.name ? state.user.name : '';
    const listName = state.listName || '';
    const shared = (state.lists || []).find((l) => l.id === state.listId);
    $('whoLine').textContent = (name ? 'מחובר בתור ' + name + ' · ' : '') + 'רשימה: ' + listName + (shared && !shared.mine ? ' (משותפת איתך)' : '') + (state.lists.length > 1 ? ' · אפשר להחליף למעלה' : '');
    $('tabs').classList.toggle('hidden', !isAdmin());
    if (!isAdmin() && tab !== 'shop') showTab('shop');
  }

  function showTab(t) {
    if (!isAdmin()) t = 'shop';
    tab = t;
    store('set', TAB_KEY, t);
    ['shop', 'chores', 'cal', 'money'].forEach((x) => $('tab-' + x).classList.toggle('hidden', x !== t));
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    $('listSelect').classList.toggle('hidden', t !== 'shop');
    $('tabTitle').classList.toggle('hidden', t === 'shop');
    $('tabTitle').textContent = { chores: '📋 מטלות הבית', cal: '📅 היומן', money: '💰 כסף ויעדים' }[t] || '';
    $('shopHead').classList.toggle('hidden', t !== 'shop');
    if (t !== 'shop') loadHome().catch(() => toast('לא הצלחתי לטעון. מנסה שוב...'));
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

  async function loadHome() {
    if (!isAdmin() || homeLoading) return;
    homeLoading = true;
    try {
      const out = await api('home', { month: homeMonth });
      if (!out.ok) throw new Error(out.error || 'home');
      if (busy > 0) return;
      home = out;
      homeRev = out.homeRev;
      homeMonth = out.month;
      renderHome();
    } finally { homeLoading = false; }
  }

  function homeAction(action, data, okMsg) {
    busy++;
    return api(action, data)
      .then((out) => {
        if (!out.ok) throw new Error(out.error || action);
        if (okMsg) toast(okMsg);
        return out;
      })
      .catch((e) => { if (e.message !== 'auth') toast(errText(e.message)); throw e; })
      .finally(() => { busy--; if (busy === 0) loadHome().catch(() => {}); });
  }

  function errText(code) {
    if (code === 'no_calendar') return 'אין גישה ליומן הזה. כדאי לבדוק במדריך את שלב היומנים.';
    if (code === 'bad_expense') return 'חסר סכום, סעיף או אמצעי תשלום';
    if (code === 'bad_event') return 'חסר שם או תאריך';
    if (code === 'not_owner') return 'את האירוע הזה יכול לשנות רק מי שיצר אותו';
    if (code === 'recurring') return 'אירוע חוזר משנים ביומן של Google';
    if (code === 'not_found') return 'לא מצאתי את האירוע. אולי הוא כבר נמחק';
    if (code === 'forbidden') return 'היומן זמין רק לתומר ולסופי';
    return 'לא הצלחתי לשמור. כדאי לבדוק חיבור לאינטרנט.';
  }

  function renderHome() {
    if (!home) return;
    const snap = JSON.stringify(home);
    if (snap === lastHome) return;
    lastHome = snap;
    renderChores();
    renderEvents();
    renderMoney();
  }

  const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  function shortDate(d) { const p = String(d || '').split('-'); return p.length === 3 ? Number(p[2]) + '.' + Number(p[1]) : ''; }
  function dayName(d) {
    if (!d) return '';
    if (d === home.today) return 'היום';
    const t = new Date(home.today + 'T12:00:00'); t.setDate(t.getDate() + 1);
    const x = new Date(d + 'T12:00:00');
    if (x.toDateString() === t.toDateString()) return 'מחר';
    return 'יום ' + DAYS[x.getDay()] + ' ' + shortDate(d);
  }
  function countText(n) { return n === 1 ? 'הוצאה אחת' : n + ' הוצאות'; }
  function money(n) { return '₪' + Number(n || 0).toLocaleString('he-IL', { maximumFractionDigits: 2 }); }

  /* ---------- מטלות ---------- */

  function renderChores() {
    const who = $('choreWho');
    const keep = who.value;
    fillSelect(who, [['both', '👫 שנינו']].concat(home.people.map((p) => [p.phone, (p.me ? '🙋 ' : '') + p.name])), keep || 'both');
    if (!$('choreDue').value) $('choreDue').value = home.today;

    const box = $('choreList');
    box.replaceChildren();
    if (!home.chores.length) { box.appendChild(el('p', 'empty small', 'אין מטלות פתוחות 🎉')); return; }
    const now = home.chores.filter((c) => !c.due || c.due <= home.today);
    const later = home.chores.filter((c) => c.due && c.due > home.today);
    [['להיום', now], ['בהמשך', later]].forEach((g) => {
      if (!g[1].length) return;
      const sec = el('section', 'cat');
      sec.appendChild(el('div', 'cat-title', g[0]));
      const items = el('div', 'items');
      g[1].forEach((c) => items.appendChild(choreEl(c)));
      sec.appendChild(items);
      box.appendChild(sec);
    });
  }

  function choreEl(c) {
    const row = el('div', 'item');
    const late = c.due && c.due < home.today;
    row.append(el('div', 'check', ''));
    const main = el('div', 'item-main');
    main.appendChild(el('div', 'item-name', c.text));
    const sub = [c.whoName, c.due ? (late ? '⚠️ ' : '') + dayName(c.due) : '', c.time, c.repeat ? '🔁 ' + c.repeat : ''].filter(Boolean);
    main.appendChild(el('div', 'item-sub' + (late ? ' late' : ''), sub.join(' · ')));
    row.appendChild(main);
    const del = el('button', 'more', '🗑️');
    del.type = 'button';
    del.setAttribute('aria-label', 'מחיקה');
    del.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!window.confirm('למחוק את המטלה "' + c.text + '"' + (c.repeat ? ' (גם את החזרות הבאות)' : '') + '?')) return;
      home.chores = home.chores.filter((x) => x.id !== c.id); lastHome = ''; renderHome();
      homeAction('choreDelete', { id: c.id }).catch(() => {});
    });
    row.appendChild(del);
    row.addEventListener('click', () => {
      row.classList.add('bought');
      homeAction('choreDone', { id: c.id }, c.repeat ? 'בוצע ✔️ הפעם הבאה ' + c.repeat : 'בוצע ✔️').catch(() => row.classList.remove('bought'));
    });
    return row;
  }

  $('choreForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const text = $('choreText').value.trim();
    if (!text) { $('choreText').focus(); return; }
    homeAction('choreAdd', { text: text, who: $('choreWho').value, due: $('choreDue').value, repeat: $('choreRepeat').value }, 'נוספה מטלה 📋')
      .then(() => { $('choreText').value = ''; $('choreRepeat').value = ''; $('choreDue').value = home.today; })
      .catch(() => {});
  });

  /* ---------- יומן ---------- */

  function renderEvents() {
    $('evCalRow').classList.toggle('hidden', !home.hasShared);
    if (!home.hasShared) document.querySelector('input[name="evCal"][value="mine"]').checked = true;
    if (!$('evDate').value) $('evDate').value = home.today;
    const box = $('eventList');
    box.replaceChildren();
    if (!home.events.length) { box.appendChild(el('p', 'empty small', 'אין אירועים בשבועיים הקרובים')); return; }
    let day = '';
    let items = null;
    home.events.forEach((e) => {
      if (e.date !== day) {
        day = e.date;
        const sec = el('section', 'cat');
        sec.appendChild(el('div', 'cat-title', dayName(day)));
        items = el('div', 'items');
        sec.appendChild(items);
        box.appendChild(sec);
      }
      const editable = !!(e.id && e.own && !e.rec);
      const row = el(editable ? 'button' : 'div', 'item' + (editable ? ' ev-edit' : ' static'));
      if (editable) { row.type = 'button'; row.addEventListener('click', () => openEvEdit(e)); }
      row.appendChild(el('div', 'time', e.start || 'כל היום'));
      const main = el('div', 'item-main');
      main.appendChild(el('div', 'item-name', e.title));
      const sub = [];
      if (e.end) sub.push(e.start + ' עד ' + e.end);
      if (e.id && !e.own) sub.push('🔒 הוזמנת, רק מי שיצר משנה');
      else if (e.rec) sub.push('🔁 אירוע חוזר, משנים ב Google');
      else if (e.guests) sub.push('👥 עם אורחים');
      if (sub.length) main.appendChild(el('div', 'item-sub', sub.join(' · ')));
      row.appendChild(main);
      row.appendChild(el('span', 'badge' + (e.cal === 'shared' ? ' shared' : ''), (editable ? '✏ ' : '') + (e.cal === 'shared' ? '👫 משותף' : '📅 שלי')));
      items.appendChild(row);
    });
  }

  /* עריכת אירוע: זמן, שם, צבע, מחיקה. באירוע עם אורחים שואלים לפני ששומרים */
  const EV_COLOR_KEYS = ['לימודים', 'ספורט', 'עבודה', 'מילואים', 'קהילת בונים', 'צילום', 'דייט פיננסי', 'חברתי', 'תכנון ורוטינות', 'בית ובריאות'];
  let evEditing = null;
  function openEvEdit(e) {
    evEditing = e;
    $('evEditTitle').textContent = '✏ ' + e.title;
    $('evEditName').value = e.title;
    $('evEditDate').value = e.date;
    $('evEditAllDay').checked = !!e.allDay;
    $('evEditStart').value = e.start || '';
    $('evEditEnd').value = e.end || '';
    $('evEditTimes').classList.toggle('hidden', !!e.allDay);
    const opts = [['', e.color ? 'בלי שינוי' : 'רגיל']].concat(EV_COLOR_KEYS.map((k) => [k, k]));
    fillSelect($('evEditColor'), opts, e.color || '');
    $('evEditGuests').textContent = e.guests ? '👥 יש באירוע ' + (e.guests === 1 ? 'אורח אחד' : e.guests + ' אורחים') + ', אז לפני שמירה אשאל שוב.' : '';
    $('evEditGuests').classList.toggle('hidden', !e.guests);
    $('evEditBox').classList.remove('hidden');
  }
  $('evEditAllDay').addEventListener('change', () => $('evEditTimes').classList.toggle('hidden', $('evEditAllDay').checked));
  $('evEditClose').addEventListener('click', () => $('evEditBox').classList.add('hidden'));
  $('evEditBox').addEventListener('click', (ev) => { if (ev.target === $('evEditBox')) $('evEditBox').classList.add('hidden'); });
  function evSend(action, data, okMsg) {
    return api(action, data).then((out) => {
      if (!out.ok && out.error === 'guests') {
        const n = out.guests || 1;
        if (!confirm('יש באירוע ' + (n === 1 ? 'אורח אחד' : n + ' אורחים') + ', והשינוי יופיע גם אצלם. להמשיך?')) return null;
        return evSend(action, Object.assign({}, data, { confirm: true }), okMsg);
      }
      if (!out.ok) throw new Error(out.error || action);
      toast(out.same ? 'לא היה מה לשנות' : okMsg);
      lastHome = '';
      return loadHome().catch(() => {});
    }).catch((e) => { if (e.message !== 'auth') toast(errText(e.message)); });
  }
  $('evEditForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const e = evEditing;
    if (!e) return;
    const allDay = $('evEditAllDay').checked;
    if (!allDay && !$('evEditStart').value) { toast('חסרה שעת התחלה'); return; }
    $('evEditBox').classList.add('hidden');
    evSend('eventEdit', { id: e.id, cid: e.cid, title: $('evEditName').value.trim(), date: $('evEditDate').value,
      allDay: allDay, start: allDay ? '' : $('evEditStart').value, end: allDay ? '' : $('evEditEnd').value, color: $('evEditColor').value }, 'האירוע עודכן ✏');
  });
  $('evEditDelete').addEventListener('click', () => {
    const e = evEditing;
    if (!e) return;
    if (!confirm('למחוק את "' + e.title + '"?' + (e.guests ? ' הוא יימחק גם אצל האורחים.' : ''))) return;
    $('evEditBox').classList.add('hidden');
    evSend('eventDelete', { id: e.id, cid: e.cid, confirm: true }, 'האירוע נמחק 🗑');
  });

  $('eventForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const title = $('evTitle').value.trim();
    if (!title || !$('evDate').value) { toast('חסר שם או תאריך'); return; }
    const cal = (document.querySelector('input[name="evCal"]:checked') || {}).value || 'mine';
    homeAction('eventAdd', { title: title, date: $('evDate').value, start: $('evStart').value, cal: cal }, cal === 'shared' ? 'נוסף ליומן המשותף 👫' : 'נוסף ליומן שלך 📅')
      .then(() => { $('evTitle').value = ''; $('evStart').value = ''; lastHome = ''; })
      .catch(() => {});
  });

  /* ---------- כסף ---------- */

  const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  function shiftMonth(m, d) {
    const p = m.split('-').map(Number);
    const x = new Date(p[0], p[1] - 1 + d, 1);
    return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0');
  }
  $('monthPrev').addEventListener('click', () => { homeMonth = shiftMonth(homeMonth, -1); loadHome().catch(() => {}); });
  $('monthNext').addEventListener('click', () => { homeMonth = shiftMonth(homeMonth, 1); loadHome().catch(() => {}); });

  function renderMoney() {
    const p = home.month.split('-').map(Number);
    $('monthLabel').textContent = MONTHS[p[1] - 1] + ' ' + p[0];
    $('monthNext').disabled = home.month >= home.today.slice(0, 7);

    const bl = $('budgetList');
    bl.replaceChildren();
    home.budgets.forEach((b) => {
      const pct = b.limit ? Math.round((b.spent / b.limit) * 100) : 0;
      const row = el('div', 'budget');
      const top = el('div', 'budget-top');
      top.append(el('span', '', b.label), el('span', 'muted', money(b.spent) + ' מתוך ' + money(b.limit)));
      const bar = el('div', 'progress');
      const fill = el('div', 'progress-bar' + (pct >= 100 ? ' over' : pct >= 80 ? ' warn' : ''));
      fill.style.width = Math.min(100, pct) + '%';
      bar.appendChild(fill);
      row.append(top, bar);
      bl.appendChild(row);
    });

    // יעדי חיסכון (למשל תאילנד). מעדכנים בהודעה לבוט: "שמנו 1000 בצד לתאילנד"
    (home.savings || []).forEach((g) => {
      const pct = g.target ? Math.min(100, Math.round((g.saved / g.target) * 100)) : 0;
      const row = el('div', 'budget');
      const top = el('div', 'budget-top');
      const icon = /תאילנד|טיול|חופש/.test(g.name) ? '✈️ ' : '🎯 ';
      top.append(el('span', '', icon + g.name), el('span', 'muted', 'נחסכו ' + money(g.saved) + (g.target ? ' מתוך ' + money(g.target) : '')));
      const bar = el('div', 'progress');
      const fill = el('div', 'progress-bar');
      fill.style.width = pct + '%';
      bar.appendChild(fill);
      row.append(top, bar);
      bl.appendChild(row);
    });

    // טופס הוספה
    const mains = Object.keys(home.cats);
    const mainSel = $('expMain');
    if (!mainSel.options.length) {
      fillSelect(mainSel, [['', 'סעיף ראשי']].concat(mains.map((m) => [m, m])), 'מזון');
      fillSubs();
      const last = store('get', 'home_pay_v1');
      fillSelect($('expPay'), [['', 'אמצעי תשלום']].concat(home.pays.map((x) => [x, x])), home.pays.indexOf(last) >= 0 ? last : '');
    }
    if (!$('expDate').value) $('expDate').value = home.today;

    // העברה לכלי
    const pending = home.expenses.filter((e) => !e.exported);
    const byPay = {};
    pending.forEach((e) => { (byPay[e.pay] = byPay[e.pay] || []).push(e); });
    const eb = $('exportBtns');
    eb.replaceChildren();
    const pays = Object.keys(byPay);
    if (!pays.length) eb.appendChild(el('p', 'muted small', home.expenses.length ? 'הכל כבר הועבר ✓' : 'אין הוצאות להעברה החודש'));
    pays.forEach((pay) => {
      const list = byPay[pay];
      const sum = list.reduce((s, e) => s + e.amount, 0);
      const b = el('button', 'btn wide export-btn', '📋 ' + pay + ' · ' + countText(list.length) + ' · ' + money(sum));
      b.type = 'button';
      b.addEventListener('click', () => copyForTool(pay, list));
      eb.appendChild(b);
    });

    // רשימת ההוצאות
    const xl = $('expList');
    xl.replaceChildren();
    if (!home.expenses.length) { xl.appendChild(el('p', 'empty small', 'עוד לא נרשמו הוצאות החודש')); return; }
    const items = el('div', 'items');
    home.expenses.forEach((e) => {
      const row = el('div', 'item static');
      row.appendChild(el('div', 'time', e.day + '.' + p[1]));
      const main = el('div', 'item-main');
      main.appendChild(el('div', 'item-name', (e.note || e.sub) + (e.receipt ? ' 🧾' : '')));
      main.appendChild(el('div', 'item-sub', [e.sub, e.pay, e.by, e.exported ? '✓ הועבר לכלי' : ''].filter(Boolean).join(' · ')));
      row.appendChild(main);
      row.appendChild(el('b', 'amount', money(e.amount)));
      const del = el('button', 'more', '🗑️');
      del.type = 'button';
      del.setAttribute('aria-label', 'מחיקה');
      del.addEventListener('click', () => {
        if (!window.confirm('למחוק את ההוצאה ' + money(e.amount) + ' ב' + (e.note || e.sub) + '?')) return;
        homeAction('expenseDelete', { id: e.id }, 'נמחק').catch(() => {});
      });
      row.appendChild(del);
      items.appendChild(row);
    });
    xl.appendChild(items);
  }

  function fillSubs() {
    const m = $('expMain').value;
    const subs = (home && home.cats[m]) || [];
    fillSelect($('expSub'), [['', 'סעיף']].concat(subs.map((x) => [x, x])), subs.length === 1 ? subs[0] : '');
  }
  $('expMain').addEventListener('change', fillSubs);

  $('expForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const amount = Number($('expAmount').value);
    const data = { amount: amount, note: $('expNote').value.trim(), main: $('expMain').value, sub: $('expSub').value, pay: $('expPay').value, date: $('expDate').value };
    if (!(amount > 0)) { toast('חסר סכום'); return; }
    if (!data.sub) { toast('חסר סעיף'); return; }
    if (!data.pay) { toast('חסר אמצעי תשלום'); return; }
    store('set', 'home_pay_v1', data.pay);
    homeAction('expenseAdd', data)
      .then((out) => {
        toast(out.alerts && out.alerts.length ? out.alerts[0] : 'נרשם 💸');
        $('expAmount').value = '';
        $('expNote').value = '';
      })
      .catch(() => {});
  });

  // פורמט שהכלי "הוצאות ודייט פיננסי" יודע לייבא: שורת כותרת ואז שורה לכל הוצאה, מופרד בטאבים
  function toolText(list) {
    const clean = (s) => String(s || '').replace(/[\t\r\n]+/g, ' ').trim();
    const rows = [['תאריך', 'שם בית העסק', 'סכום', 'ענף'].join('\t')];
    list.slice().sort((a, b) => a.day - b.day).forEach((e) => {
      const p = home.month.split('-');
      const date = String(e.day).padStart(2, '0') + '/' + p[1] + '/' + p[0];
      rows.push([date, clean(e.note || e.sub), String(e.amount), clean(e.sub)].join('\t'));
    });
    return rows.join('\n');
  }

  async function copyForTool(pay, list) {
    const text = toolText(list);
    copyIds = list.map((e) => e.id);
    $('copyText').value = text;
    let copied = false;
    try { await navigator.clipboard.writeText(text); copied = true; } catch (e) { /* נעתיק ידנית */ }
    if (!copied) {
      $('copyText').select();
      try { copied = document.execCommand('copy'); } catch (e) { copied = false; }
    }
    $('copyBody').textContent = (copied ? 'הועתקו ' : 'צריך להעתיק ידנית את הטקסט שלמטה: ') + countText(list.length) + ' של ' + pay + '.';
    $('copyBox').classList.remove('hidden');
  }
  $('copyClose').addEventListener('click', () => $('copyBox').classList.add('hidden'));
  $('copyDone').addEventListener('click', () => {
    $('copyBox').classList.add('hidden');
    homeAction('exportMark', { ids: copyIds }, 'סומן כהועבר ✓').catch(() => {});
  });

  /* ---------- קבועים ועריכת פריט ---------- */

  $('freqBtn').addEventListener('click', () => {
    const box = $('freqList');
    box.replaceChildren();
    (state.frequent || []).forEach((f) => {
      const b = el('button', 'freq-item', f.name + (f.brand ? ' · ' + f.brand : ''));
      b.type = 'button';
      b.addEventListener('click', async () => {
        b.disabled = true;
        b.classList.add('added');
        busy++;
        try {
          const out = await api('add', { listId: listId, name: f.name, brand: f.brand || '' });
          if (!out.ok) throw new Error(out.error);
        } catch (e) { b.disabled = false; b.classList.remove('added'); toast('לא הצלחתי להוסיף'); }
        finally { busy--; if (busy === 0) refreshSoon(); }
      });
      box.appendChild(b);
    });
    $('freqBox').classList.remove('hidden');
  });
  $('freqClose').addEventListener('click', () => $('freqBox').classList.add('hidden'));
  $('freqBox').addEventListener('click', (ev) => { if (ev.target === $('freqBox')) $('freqBox').classList.add('hidden'); });

  let editItem = null;
  $('sheetEdit').addEventListener('click', () => {
    editItem = sheetItem;
    closeSheet();
    if (!editItem) return;
    $('editTitle').textContent = editItem.name;
    fillSelect($('editStore'), (state.stores || []).map((x) => [x, storeLabel(x)]), editItem.store || 'סופר');
    $('editName').value = editItem.name || '';
    $('editBrand').value = editItem.brand || '';
    $('editQty').value = editItem.qty || '';
    $('editBox').classList.remove('hidden');
  });
  $('editClose').addEventListener('click', () => $('editBox').classList.add('hidden'));
  $('editForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    $('editBox').classList.add('hidden');
    const it = editItem;
    if (!it) return;
    const data = { itemId: it.id, store: $('editStore').value, brand: $('editBrand').value.trim(), qty: $('editQty').value.trim() };
    const newName = $('editName').value.replace(/\s+/g, ' ').trim();
    if (newName && newName !== it.name) data.name = newName;
    it.store = data.store; it.brand = data.brand; it.qty = data.qty;
    if (data.name) it.name = data.name;
    lastRendered = '';
    render();
    busy++;
    try { const out = await api('edit', data); if (!out.ok) throw new Error(out.error); }
    catch (e) { toast('לא הצלחתי לשמור'); }
    finally { busy--; if (busy === 0) refreshSoon(); }
  });

  /* ---------- התחלה ---------- */

  function showIphoneTip() {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = window.navigator.standalone === true || (!!window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    if (ios && !standalone && !store('get', TIP_KEY)) {
      store('set', TIP_KEY, '1');
      setTimeout(() => toast('טיפ: שתף ואז "הוסף למסך הבית", וזה ייפתח כמו אפליקציה'), 1500);
    }
  }

  function start() {
    if (!API || API.indexOf('PASTE_YOUR') >= 0) {
      showLogin('האתר עוד לא מחובר לבוט: צריך למלא את הכתובת בקובץ config.js');
      return;
    }
    token = readToken();
    if (!token) { showLogin(); return; }
    // משאירים את הטוקן בכתובת כדי ש"הוסף למסך הבית" באייפון ישמור אותו
    if (!/(?:^#|&)t=/.test(location.hash)) history.replaceState(null, '', '#t=' + token);
    $('login').classList.add('hidden');
    $('app').classList.remove('hidden');
    loadState()
      .then(() => { setLive(true); showTab(tab); })
      .catch((e) => { if (e.message !== 'auth') { setLive(false); toast('לא הצלחתי לטעון. מנסה שוב...'); } });
    schedulePoll();
    showIphoneTip();
  }

  start();
})();
