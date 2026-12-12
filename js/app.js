/* 善意榜 — 介面層 */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const state = {
  tab: 'rank',
  entries: [],
  loading: false,
  err: '',
  adminPass: '',
  adminRows: null,
  photo: '',      // 投稿相片 data URL
  editPhoto: undefined,  // 管理員編輯中的相片：undefined=不變、null=移除、字串=新圖
  flagPhoto: '',         // 下架申請的自拍照 data URL
  draft: { name: '', class_label: '', story: '', consent: false },
  flagId: '',
  voted: votedSet(),
  taps: 0,
  spotlightDone: false,
};

/* ---------------- 小工具 ---------------- */
let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

function openSheet(html) {
  const s = $('#sheet');
  s.innerHTML = '<div class="panel" role="dialog" aria-modal="true" tabindex="-1">' + html + '</div>';
  s.hidden = false;
  document.body.style.overflow = 'hidden';
  const panel = s.querySelector('.panel');
  if (panel) setTimeout(() => panel.focus({ preventScroll: true }), 30);
}

/* 點擊深色背景關閉 */
document.addEventListener('click', (ev) => {
  const sh = $('#sheet');
  if (sh && !sh.hidden && ev.target === sh) closeSheet();
});
function closeSheet() {
  const s = $('#sheet');
  s.hidden = true; s.innerHTML = '';
  document.body.style.overflow = '';
}

async function compressImage(file, max = 640, quality = 0.72) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i); i.onerror = () => rej(new Error('圖片讀取失敗'));
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round((img.width || max) * scale));
    const h = Math.max(1, Math.round((img.height || max) * scale));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    let out = c.toDataURL('image/jpeg', quality);
    let q = quality;
    while (out.length > 240000 && q > 0.35) { q -= 0.12; out = c.toDataURL('image/jpeg', q); }
    return out;
  } finally { URL.revokeObjectURL(url); }
}

const avatarFor = (e) => e.photo || avatarDataURL(e.name || '?');

/* ---------------- 免責聲明 ---------------- */
const NOTICE_VERSION = 'v1';
const NOTICE_BODY = `
<p>本頁面由學生自發設立，並非任何學校、機構或官方單位的正式頁面，亦不代表其立場。</p>
<ol>
  <li><strong>內容由使用者自行發布。</strong>榜單上的提名、文字及相片，全部由使用者自行上載。網站管理員及網站創建者不參與製作、不事先審查，亦不對內容的真實性、準確性、完整性或合法性作出任何保證。</li>
  <li><strong>責任由發布者承擔。</strong>因發布內容而引起的一切法律責任、糾紛或損害，一概由發布者自負，與網站管理員及網站創建者無關。</li>
  <li><strong>發布者保證：</strong>內容真實且未經篡改；已取得當事人同意公開其姓名及相片；內容不含誹謗、侮辱、歧視、色情、恐嚇、侵犯私隱、欺詐或其他違法成分。</li>
  <li><strong>管理員的權利。</strong>管理員有權在不作事先通知的情況下，修改、隱藏或刪除任何內容，並可拒絕或限制任何人士使用本頁面。</li>
  <li><strong>權利受損的處理。</strong>任何人士如認為內容侵犯其權利，可透過頁面上的「要求移除」功能提出，管理員會盡快處理。</li>
  <li><strong>不提供保證。</strong>本頁面按「現狀」提供，不保證服務不中斷、資料不遺失或完全無誤。</li>
</ol>
<p>如不同意上述任何一項，請立即離開本網站並停止使用一切功能。<strong>繼續使用即表示你已完整閱讀、理解並同意以上全部條款。</strong></p>`;

function showNotice(force) {
  if (!force && LS.get('kb.notice', '') === NOTICE_VERSION) return;
  document.body.style.overflow = 'hidden';
  const g = document.createElement('div');
  g.className = 'gate';
  g.id = 'gate';
  g.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-labelledby="nt-title">
      <h2 id="nt-title">免責聲明</h2>
      <div class="body">${NOTICE_BODY}</div>
      <div class="foot"><button class="btn block" id="nt-ok" disabled>請先閱讀（3 秒）</button></div>
    </div>`;
  document.body.appendChild(g);
  let left = 3;
  const btn = g.querySelector('#nt-ok');
  const timer = setInterval(() => {
    left -= 1;
    if (left > 0) { btn.textContent = `請先閱讀（${left} 秒）`; return; }
    clearInterval(timer);
    btn.disabled = false;
    btn.textContent = '我已閱讀並同意';
    btn.onclick = () => {
      LS.set('kb.notice', NOTICE_VERSION);
      g.remove();
      document.body.style.overflow = '';
      setTimeout(() => { if (state.tab === 'rank') maybeSpotlight(); }, 120);
    };
  }, 1000);
}

/* ---------------- 資料 ---------------- */
async function loadBoard() {
  state.loading = true; state.err = '';
  render();
  try {
    state.entries = await DB.board();
  } catch (e) {
    state.err = e.message || '載入失敗';
  } finally {
    state.loading = false;
    render();
  }
}

function go(tab) {
  if (state.tab === tab && $('#view').innerHTML) return;
  state.tab = tab;
  render();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}

/* ---------------- 畫面 ---------------- */
function viewRank() {
  if (state.loading && !state.entries.length) {
    return '<div class="empty"><div class="big">…</div>正在載入榜單</div>';
  }
  if (state.err) {
    return `<div class="stack"><div class="notice err">${esc(state.err)}</div>
      <button class="btn ghost block" data-act="reload">重新載入</button></div>`;
  }
  const rows = state.entries;
  if (!rows.length) {
    return `<div class="empty"><div class="big">🌱</div>榜單仍是空白<br><span class="tiny">成為第一個提名善良的人</span>
      <div style="margin-top:16px"><button class="btn" data-go="submit">立即投稿</button></div></div>`;
  }
  const total = rows.reduce((a, r) => a + (r.votes || 0), 0);
  const pinnedRows = rows.filter(r => r.pinned);
  const rest = rows.filter(r => !r.pinned);
  const ordered = [...pinnedRows, ...rest];
  const cards = ordered.map((r, i) => {
    const pos = rows.indexOf(r);                       // 真實票數排名（0 基）
    const g = pos === 0 ? 'g1' : pos === 1 ? 'g2' : pos === 2 ? 'g3' : '';
    const voted = state.voted.has(r.id);
    const feat = !!r.featured;
    return `<article class="card entry ${feat ? 'featured' : ''} ${pos < 3 ? 'is-top' : ''}" data-id="${esc(r.id)}"${r.popup ? ' data-popup="1"' : ''}${r.splash ? ' data-splash="1"' : ''}>
      <div class="rank ${g} ${r.pinned ? 'top' : ''}">${r.pinned ? 'TOP' : feat ? '★' : pos + 1}</div>
      <img class="avatar" src="${esc(avatarFor(r))}" alt="${esc(r.name)}" loading="lazy">
      <div class="body">
        <div class="who">${feat ? '<svg class="crown" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5l4.2 4L12 4.5l4.8 7L21 7.5l-1.9 10.8H4.9L3 7.5z"/></svg>' : ''}<span class="nm">${esc(r.name)}</span>${r.class_label ? `<span class="cls">${esc(r.class_label)}</span>` : ''}
          <button class="kebab" data-act="menu" aria-label="更多">⋯</button></div>
        <div class="story" data-story>${esc(r.story)}</div>
      </div>
      <div class="votebox">
        <button class="vbtn" data-act="vote" ${voted ? 'disabled' : ''} aria-label="投票給 ${esc(r.name)}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.7-9.3-9A5.2 5.2 0 0 1 12 6.6 5.2 5.2 0 0 1 21.3 12c-1.8 4.3-9.3 9-9.3 9z"/></svg>
          <span class="n" data-votes>${r.votes || 0}</span>
        </button>
        <span class="vlabel">${voted ? '已投票' : '投票'}</span>
      </div>
    </article>`;
  }).join('');

  return `<div class="stack">
    ${DB.mode === 'local' ? `<div class="notice warn">示範模式：資料只存在這部裝置，其他人看不到。接上雲端後即為公開榜單。</div>` : ''}
    <div class="sechead"><h2>本期榜單</h2><span class="tiny muted">${rows.length} 位 · 共 ${total} 票</span></div>
    <div class="list" id="list">${cards}</div>
    <p class="tiny muted" style="text-align:center;margin:14px 0 0">只記善事，不作比較以外的人身評論。</p>
  </div>`;
}

function viewSubmit() {
  return `<div class="stack">
    <div class="card pad">
      <h3 style="margin:0 0 2px;font-size:16px">提名一位善良的人</h3>
      <p class="tiny muted" style="margin:0 0 14px">寫下一件真實發生過的善事，比任何形容詞都有力。</p>

      <label class="field"><span>姓名或稱呼 <em style="color:#D92D20;font-style:normal">*</em></span>
        <input class="input" id="f-name" maxlength="40" placeholder="例：陳老師、阿萍、廁所所長" autocomplete="off" value="${esc(state.draft.name)}">
      </label>

      <label class="field"><span>班別或身份 <span class="hint">（可留空）</span></span>
        <input class="input" id="f-class" maxlength="20" placeholder="例：5B、農場主" autocomplete="off" value="${esc(state.draft.class_label)}">
      </label>

      <label class="field"><span>他做過的好事 <em style="color:#D92D20;font-style:normal">*</em></span>
        <textarea class="input" id="f-story" maxlength="600" placeholder="例：我數學一直跟不上，他每個小息都留下來陪我重做題目，從來沒有不耐煩。">${esc(state.draft.story)}</textarea>
        <div class="counter"><span id="c-story">${(state.draft.story || '').length}</span>/600</div>
      </label>

      <div class="field">
        <span style="display:block;font-size:12.5px;font-weight:700;color:#344054;margin-bottom:5px">相片 <span class="hint" style="font-weight:400;color:var(--muted)">（可留空）</span></span>
        <div class="photopick">
          <div class="prev" id="prev">${state.photo ? `<img src="${state.photo}" alt="預覽">` : '未選擇'}</div>
          <div style="flex:1">
            <button class="btn ghost" data-act="pick">選擇相片</button>
            <button class="btn ghost" data-act="clearpic" style="margin-left:6px">清除</button>
            <p class="tiny muted" style="margin:6px 0 0">會自動壓縮。只上載你已獲對方同意的相片。</p>
          </div>
          <input type="file" id="f-photo" accept="image/*" class="hidden">
        </div>
      </div>

      <label class="check" style="margin:4px 0 14px">
        <input type="checkbox" id="f-consent"${state.draft.consent ? ' checked' : ''}>
        <span>我確認內容真實，並已獲得當事人同意公開其姓名及相片；日後對方要求下架，我會配合。</span>
      </label>

      <button class="btn block" id="f-submit" data-act="submit">送出提名</button>
    </div>
    <div class="notice ok">提名會即時公開。任何人（包括當事人）都可以在卡片選單要求移除。</div>
  </div>`;
}

function viewMe() {
  const votedCount = state.voted.size;
  return `<div class="stack">
    <div class="card pad">
      <div class="between"><div><div style="font-weight:700">我的裝置</div>
        <div class="tiny muted">只用於防止重複投票，不含任何個人資料</div></div>
        <span class="tiny muted" style="font-family:ui-monospace,monospace">${esc(deviceId())}</span></div>
      <div style="height:1px;background:var(--line);margin:12px 0"></div>
      <div class="between"><span class="tiny">已投票</span><strong>${votedCount} 次</strong></div>
    </div>

    <div class="card pad">
      <div style="font-weight:700;margin-bottom:6px">想自己的資料下架？</div>
      <p class="tiny muted" style="margin:0 0 10px">如榜上有你的姓名或相片而你不同意，請在該卡片按「⋯」→「要求移除」，管理員會盡快處理。亦可直接請老師或同學代為通知。</p>
      <div class="tiny muted">本榜只記錄善事，不接受貶損、嘲笑或人身攻擊的內容。</div>
    </div>

    <div class="card pad">
      <div class="between">
        <div><div style="font-weight:700">免責聲明</div>
          <div class="tiny muted">內容由發布者自負，與管理員及創建者無關</div></div>
        <button class="btn ghost" data-act="notice">查看</button>
      </div>
    </div>

    <div class="card pad">
      <div class="between"><span class="tiny muted">資料來源</span><strong class="tiny">${DB.mode === 'local' ? '本機示範資料' : '雲端共用榜單'}</strong></div>
      <div class="between" style="margin-top:6px"><span class="tiny muted">版本</span>
        <span class="tiny" id="ver">1.0.0</span></div>
    </div>
  </div>`;
}

function render() {
  const view = $('#view');
  const html = state.tab === 'rank' ? viewRank() : state.tab === 'submit' ? viewSubmit() : viewMe();
  view.innerHTML = html;
  document.body.dataset.tab = state.tab;
  $$('.tabbar button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.go === state.tab)));
  bind();
  if (state.tab === 'rank') requestAnimationFrame(() => maybeSpotlight());
}

/* ---------------- 出場動畫（彈出 → 旋轉 → 重擊落位） ---------------- */
const SPINS = [
  { name: 'z2',    three: false, from: 'rotate(0deg)',              mid: 'rotate(360deg)',             to: 'rotate(720deg)',              dur: 1180 },
  { name: 'flipY', three: true,  from: 'rotateY(0deg)',             mid: 'rotateY(360deg)',            to: 'rotateY(720deg)',             dur: 1260 },
  { name: 'flipX', three: true,  from: 'rotateX(0deg)',             mid: 'rotateX(360deg)',            to: 'rotateX(720deg)',             dur: 1260 },
  { name: 'diagA', three: true,  from: 'rotate3d(1,1,0,0deg)',      mid: 'rotate3d(1,1,0,270deg)',     to: 'rotate3d(1,1,0,540deg)',      dur: 1320 },
  { name: 'diagB', three: true,  from: 'rotate3d(-1,1,0,0deg)',     mid: 'rotate3d(-1,1,0,360deg)',    to: 'rotate3d(-1,1,0,720deg)',     dur: 1360 },
  { name: 'mix',   three: true,  from: 'rotateY(0deg) rotateZ(0deg)', mid: 'rotateY(180deg) rotateZ(180deg)', to: 'rotateY(360deg) rotateZ(360deg)', dur: 1300 },
];

function pickSpin() {
  const last = LS.get('kb.lastspin', '');
  const pool = SPINS.filter(x => x.name !== last);
  const pick = pool[Math.floor(Math.random() * pool.length)] || SPINS[0];
  LS.set('kb.lastspin', pick.name);
  return pick;
}

let spotRunning = false;

function maybeSpotlight() {
  if (state.spotlightDone || spotRunning) return;
  if (document.getElementById('gate')) return;          // 免責聲明未關，稍後再播
  const splashCard = document.querySelector('.entry[data-splash="1"]');
  const popupCard = document.querySelector('.entry[data-popup="1"]');
  const card = splashCard || popupCard;
  if (!card) return;
  state.spotlightDone = true;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (splashCard) runSplash(splashCard); else runSpotlight(popupCard);
}

function runSpotlight(card) {
  spotRunning = true;
  const r = card.getBoundingClientRect();
  const clone = card.cloneNode(true);
  clone.classList.add('spot-clone');
  clone.removeAttribute('data-popup');
  Object.assign(clone.style, {
    position: 'fixed', left: r.left + 'px', top: r.top + 'px',
    width: r.width + 'px', height: r.height + 'px', margin: '0',
    zIndex: '95', pointerEvents: 'none', transformOrigin: '50% 50%',
  });
  document.body.appendChild(clone);
  card.style.visibility = 'hidden';
  document.body.style.overflow = 'hidden';
  window.scrollTo({ top: window.scrollY });   // 鎖定滾動，避免回位位置偏移

  const dx = window.innerWidth / 2 - (r.left + r.width / 2);
  const dy = window.innerHeight * 0.42 - (r.top + r.height / 2);
  const at = `translate3d(${dx}px,${dy}px,0)`;

  const done = () => {
    clone.remove();
    card.style.visibility = '';
    if (!document.getElementById('gate')) document.body.style.overflow = '';
    landingFx(card);
    spotRunning = false;
  };

  const spin = pickSpin();
  clone.dataset.spin = spin.name;
  const P = spin.three ? 'perspective(1100px) ' : '';
  const T = (x, y, sc, rot) => `translate3d(${x}px,${y}px,0) scale(${sc}) ${P}${rot}`;

  const fly = clone.animate([
    { transform: T(0, 0, 1, spin.from), boxShadow: '0 2px 8px rgba(16,24,40,.10)' },
    { transform: T(dx, dy, 1.10, spin.from), boxShadow: '0 28px 60px rgba(16,24,40,.28)' },
  ], { duration: 640, easing: 'cubic-bezier(.2,.9,.25,1)', fill: 'forwards' }).finished;

  fly
    .then(() => clone.animate([
      { transform: T(dx, dy, 1.10, spin.from) },
      { transform: T(dx, dy, 1.14, spin.mid) },
      { transform: T(dx, dy, 1.10, spin.to) },
    ], { duration: spin.dur, easing: 'cubic-bezier(.42,.06,.24,1)', fill: 'forwards' }).finished)
    .then(() => clone.animate([
      { transform: T(dx, dy, 1.10, spin.to) },
      { transform: T(0, 0, 1, spin.to) },
    ], { duration: 720, easing: 'cubic-bezier(.3,.85,.3,1)', fill: 'forwards' }).finished)
    .then(done)
    .catch(done);
}

/* ---------------- 展開全文：可隨版面重算、可鍵盤操作 ---------------- */
function syncMoreLinks() {
  $$('.entry .more').forEach(b => b.remove());
  $$('.entry').forEach(card => {
    const st = card.querySelector('[data-story]');
    if (!st || st.classList.contains('open')) return;
    if (st.scrollHeight - st.clientHeight <= 3) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'more';
    b.dataset.act = 'expand';
    b.textContent = '展開全文';
    b.setAttribute('aria-expanded', 'false');
    st.after(b);
  });
}

let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(syncMoreLinks, 180);
});
window.addEventListener('orientationchange', () => setTimeout(syncMoreLinks, 260));

/* 鍵盤：Enter / Space 觸發任何 data-act 元素 */
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    const sh = $('#sheet');
    if (sh && !sh.hidden) { closeSheet(); ev.preventDefault(); }
    return;
  }
  if (ev.key !== 'Enter' && ev.key !== ' ') return;
  const t = ev.target.closest('[data-act]');
  if (!t || t.tagName === 'BUTTON' || t.tagName === 'A' || t.tagName === 'INPUT') return;
  ev.preventDefault();
  t.click();
});

/* ---------------- 事件 ---------------- */
function bind() {
  $$('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));

  syncMoreLinks();

  if (state.tab === 'submit') {
    const story = $('#f-story'), c = $('#c-story');
    const nameEl = $('#f-name'), clsEl = $('#f-class'), consEl = $('#f-consent');
    if (nameEl) nameEl.oninput = () => { state.draft.name = nameEl.value; };
    if (clsEl) clsEl.oninput = () => { state.draft.class_label = clsEl.value; };
    if (consEl) consEl.onchange = () => { state.draft.consent = consEl.checked; };
    if (story) {
      story.oninput = () => {
        c.textContent = story.value.length;
        state.draft.story = story.value;
      };
      if (story.value) c.textContent = story.value.length;
    }
    const f = $('#f-photo');
    if (f) f.onchange = async () => {
      const file = f.files && f.files[0];
      if (!file) return;
      if (!/^image\//.test(file.type)) { toast('請選擇圖片檔'); return; }
      if (file.size > 12 * 1024 * 1024) { toast('圖片過大（上限 12MB）'); return; }
      const prev = $('#prev'); prev.textContent = '處理中…';
      try {
        state.photo = await compressImage(file);
        prev.innerHTML = `<img src="${state.photo}" alt="預覽">`;
      } catch (e) { prev.textContent = '失敗'; toast('圖片處理失敗，請換一張'); }
    };
  }

  // 另一個管理入口：連點版本號 5 次
  const ver = $('#ver');
  if (ver) {
    let t = 0;
    ver.onclick = () => {
      if (++t >= 5) { t = 0; openAdmin(); }
      setTimeout(() => { t = 0; }, 2000);
    };
  }
}

document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('[data-act]');
  if (!t) return;
  const act = t.dataset.act;

  if (act === 'reload') { loadBoard(); return; }

  if (act === 'expand') {
    const card = t.closest('.entry');
    const s = $('[data-story]', card);
    if (s) s.classList.add('open');
    if (t.dataset) t.setAttribute('aria-expanded', 'true');
    t.remove();
    return;
  }

  if (act === 'vote') {
    const card = t.closest('.entry');
    const id = card.dataset.id;
    if (state.voted.has(id)) return;
    t.disabled = true;
    try {
      const n = await DB.vote(id);
      state.voted.add(id);
      $('[data-votes]', t).textContent = n;
      const lbl = card.querySelector('.vlabel');
      if (lbl) lbl.textContent = '已投票';
      toast('已投一票，謝謝你讓善事被看見');
    } catch (e) {
      const msg = (e.message || '').includes('already') || (e.message || '').includes('重複') ? '你已經投過這一票' : (e.message || '投票失敗');
      toast(msg);
      if (msg.includes('已經')) { state.voted.add(id); render(); }
      else t.disabled = false;
    }
    return;
  }

  if (act === 'pick') { $('#f-photo').click(); return; }
  if (act === 'clearpic') { state.photo = ''; $('#prev').textContent = '未選擇'; $('#f-photo').value = ''; return; }

  if (act === 'submit') {
    const name = $('#f-name').value.trim();
    const cls = $('#f-class').value.trim();
    const story = $('#f-story').value.trim();
    const consent = $('#f-consent').checked;
    if (name.length < 1) { toast('請填寫姓名或稱呼'); $('#f-name').focus(); return; }
    if (story.length < 8) { toast('請多寫一點：具體發生過甚麼事'); $('#f-story').focus(); return; }
    if (!consent) { toast('請先確認已獲得當事人同意'); return; }
    t.disabled = true; t.textContent = '送出中…';
    try {
      await DB.submit({ name, class_label: cls, story, photo: state.photo, device: deviceId() });
      state.photo = '';
      state.draft = { name: '', class_label: '', story: '', consent: false };
      openSheet(`<h3>已送出，謝謝你</h3>
        <p class="sheet-sub">這份善意已經在榜上。若當事人日後不同意，可隨時要求移除。</p>
        <button class="btn block" data-act="close-sheet">看看榜單</button>
        <button class="btn ghost block" style="margin-top:8px" data-act="again">再提名一位</button>`);
      await loadBoard();
    } catch (e) {
      toast(e.message || '送出失敗，請再試');
      t.disabled = false; t.textContent = '送出提名';
    }
    return;
  }

  if (act === 'close-sheet') { closeSheet(); go('rank'); return; }
  if (act === 'again') { closeSheet(); go('submit'); return; }
  if (act === 'sheet-close') { closeSheet(); return; }

  if (act === 'menu') {
    const card = t.closest('.entry');
    state.flagId = card.dataset.id;
    openSheet(`<h3>${esc(card.querySelector('.who').textContent.replace('⋯', '').trim())}</h3>
      <p class="sheet-sub">如果這是你的資料而你不希望公開，或內容有不實之處，請告知。</p>
      <button class="btn ghost block" data-act="flag">要求移除這則提名</button>
      <button class="btn ghost block" data-act="sheet-close" style="margin-top:8px">取消</button>`);
    return;
  }

  if (act === 'flag') {
    state.flagPhoto = '';
    openSheet(`<div class="stack">
      <h3>要求移除</h3>
      <p class="sheet-sub">為核對你是否當事人，必須提供一張自拍照。沒有自拍照的申請不會受理。</p>
      <textarea class="input" id="flag-note" maxlength="200" placeholder="例：我是當事人，不希望相片公開"></textarea>
      <div class="photopick" style="margin-top:10px">
        <div class="prev" id="flag-prev">未選擇</div>
        <div style="flex:1">
          <button class="btn ghost" data-act="flag-pick">拍攝或選擇自拍照</button>
          <input type="file" id="flag-photo" accept="image/*" capture="user" class="hidden">
          <p class="tiny muted" style="margin:6px 0 0">相片會自動壓縮。</p>
        </div>
      </div>
      <div class="notice ok">自拍照只用作核對身份，<strong>不會公開、不會用於其他用途</strong>，核對完成後由管理員刪除。</div>
      <div class="row" style="margin-top:4px">
        <button class="btn" data-act="flag-send">送出申請</button>
        <button class="btn ghost" data-act="sheet-close">取消</button>
      </div></div>`);
    const fp = $('#flag-photo');
    if (fp) fp.onchange = async () => {
      const file = fp.files && fp.files[0];
      if (!file) return;
      if (!/^image\//.test(file.type)) { toast('請選擇圖片檔'); return; }
      const prev = $('#flag-prev');
      prev.textContent = '處理中…';
      try {
        state.flagPhoto = await compressImage(file, 560, 0.7);
        prev.innerHTML = `<img src="${state.flagPhoto}" alt="自拍照">`;
      } catch { prev.textContent = '失敗'; toast('圖片處理失敗，請重試'); }
    };
    return;
  }

  if (act === 'flag-pick') { $('#flag-photo').click(); return; }

  if (act === 'flag-send') {
    const note = ($('#flag-note').value || '').trim() || '要求移除';
    if (!state.flagPhoto) { toast('請先提供自拍照'); return; }
    try {
      await DB.requestRemoval(state.flagId, note, state.flagPhoto);
      toast('已送出申請，管理員會盡快處理');
      closeSheet();
    } catch (e) { toast(e.message || '送出失敗'); }
    return;
  }

  if (act === 'admin-photo') {
    const id = t.dataset.id;
    try {
      const row = await DB.adminRemovalPhoto(id, state.adminPass);
      if (!row || !row.photo) { toast('這則沒有自拍照'); return; }
      openSheet(`<h3>下架申請的自拍照</h3>
        <p class="sheet-sub">只用作核對身份，核對後請立即刪除。</p>
        <img src="${esc(row.photo)}" alt="自拍照" style="width:100%;max-height:52vh;object-fit:contain;border-radius:12px;border:1px solid var(--line);background:#F9FAFB">
        ${row.note ? `<p class="tiny muted" style="margin:10px 0 0">申請說明：${esc(row.note)}</p>` : ''}
        <p class="tiny muted" style="margin:6px 0 0">送出時間：${esc((row.created_at || '').slice(0, 16).replace('T', ' '))}</p>
        <div class="row" style="margin-top:12px">
          <button class="btn danger" data-act="admin-purge-photo" data-id="${esc(id)}">已核對，刪除自拍</button>
          <button class="btn ghost" data-act="admin-back">返回</button>
        </div>`);
    } catch (e) { toast(e.message || '讀取失敗'); }
    return;
  }

  if (act === 'admin-reject') {
    if (!confirm('駁回這則下架申請？自拍照會一併刪除，之後不再顯示「要求移除」。')) return;
    const id = t.dataset.id;
    try {
      try { await DB.adminPurgeRemoval(id, state.adminPass); } catch {}
      await DB.adminOp('clearflag', id, null, state.adminPass);
      toast('已駁回，要求移除標記已清除');
      await openAdmin();
      await loadBoard();
    } catch (e) { toast(e.message || '操作失敗'); }
    return;
  }

  if (act === 'admin-purge-photo') {
    try {
      await DB.adminPurgeRemoval(t.dataset.id, state.adminPass);
      toast('自拍照已刪除');
      await openAdmin();
    } catch (e) { toast(e.message || '刪除失敗'); }
    return;
  }

  /* ---- 管理 ---- */
  if (act === 'admin-login') {
    const pass = $('#admin-pass').value;
    if (!pass) { toast('請輸入管理密碼'); return; }
    try {
      const ok = await DB.adminAuth(pass);
      if (!ok) { toast('密碼不正確'); return; }
      state.adminPass = pass;
      await openAdmin();
    } catch (e) { toast(e.message || '驗證失敗'); }
    return;
  }

  if (act === 'notice') { showNotice(true); return; }

  if (act === 'admin-edit') { openEdit(t.dataset.id); return; }
  if (act === 'admin-back') { closeSheet(); openAdmin(); return; }
  if (act === 'e-pick') { $('#e-file').click(); return; }
  if (act === 'e-clear') {
    state.editPhoto = null;
    $('#e-prev').textContent = '無相片';
    return;
  }
  if (act === 'admin-save') {
    const name = $('#e-name').value.trim();
    const cls = $('#e-class').value.trim();
    const story = $('#e-story').value.trim();
    if (!name) { toast('名稱不可留空'); $('#e-name').focus(); return; }
    if (story.length < 4) { toast('內容太短'); $('#e-story').focus(); return; }
    t.disabled = true; t.textContent = '儲存中…';
    try {
      await DB.adminUpdate(t.dataset.id, { name, class_label: cls, story, photo: state.editPhoto }, state.adminPass);
      toast('已儲存，所有訪客即時看到');
      await openAdmin();
      await loadBoard();
    } catch (e) {
      toast(e.message || '儲存失敗');
      t.disabled = false; t.textContent = '儲存';
    }
    return;
  }

  if (act === 'admin-out') { state.adminPass = ''; closeSheet(); toast('已登出管理'); return; }

  if (act === 'admin-op') {
    const { op, id } = t.dataset;
    try {
      if (op === 'votes') {
        const cur = $('.entry-votes', t.closest('.arow'));
        const v = prompt('輸入新的票數：', cur ? cur.dataset.v : '0');
        if (v === null) return;
        await DB.adminOp('votes', id, v, state.adminPass);
        toast('票數已更新');
      } else if (op === 'delete') {
        if (!confirm('確定刪除這則提名？')) return;
        await DB.adminOp('delete', id, null, state.adminPass);
        toast('已刪除');
      } else {
        await DB.adminOp(op, id, null, state.adminPass);
        toast(op === 'hide' ? '已隱藏' : '已公開');
      }
      await openAdmin(); await loadBoard();
    } catch (e) { toast(e.message || '操作失敗'); }
    return;
  }

  if (act === 'admin-export') {
    try {
      const rows = await DB.exportAll(state.adminPass);
      const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'kindness-board-' + new Date().toISOString().slice(0, 10) + '.json';
      a.click(); URL.revokeObjectURL(a.href);
    } catch (e) { toast(e.message || '匯出失敗'); }
    return;
  }

  if (act === 'share') {
    const url = location.href.split('#')[0];
    try {
      if (navigator.share) await navigator.share({ title: '善意榜', url });
      else { await navigator.clipboard.writeText(url); toast('連結已複製'); }
    } catch {}
    return;
  }
});

async function openAdmin() {
  if (!state.adminPass) {
    openSheet(`<h3>管理員登入</h3>
      <p class="sheet-sub">只有管理員可以隱藏、刪除或修改票數。</p>
      <input class="input" id="admin-pass" type="password" placeholder="管理密碼" autocomplete="current-password">
      <button class="btn block" data-act="admin-login" style="margin-top:10px">登入</button>
      <button class="btn ghost block" data-act="sheet-close" style="margin-top:8px">取消</button>`);
    setTimeout(() => { const p = $('#admin-pass'); if (p) p.focus(); }, 60);
    return;
  }
  let rows;
  try { rows = await DB.adminList(state.adminPass); }
  catch (e) { toast(e.message || '讀取失敗'); return; }

  rows.sort((a, b) => (b.flag_note ? 1 : 0) - (a.flag_note ? 1 : 0) || b.votes - a.votes);
  state.adminRows = rows;
  const flags = rows.filter(r => r.flag_note).length;
  const list = rows.map(r => `<div class="arow">
      ${r.photo ? `<img src="${esc(r.photo)}" alt="">` : `<div class="ph" style="background:${r.status === 'hidden' ? '#98A2B3' : '#0E9F6E'}">${esc((r.name || '?').charAt(0))}</div>`}
      <div class="a-main">
        <div class="a-name">${esc(r.name)}${r.class_label ? ` <span class="tiny muted">${esc(r.class_label)}</span>` : ''}</div>
        <div class="a-meta entry-votes" data-v="${r.votes}">${r.votes} 票${r.status === 'hidden' ? ' · 已隱藏' : ''}${r.flag_note ? ' · <span style="color:#B54708">要求移除：' + esc(r.flag_note) + '</span>' : ''}</div>
        <div class="a-actions">
          <button class="mini" data-act="admin-edit" data-id="${esc(r.id)}">編輯</button>
          <button class="mini ${r.featured ? 'on' : ''}" data-act="admin-op" data-op="${r.featured ? 'unfeature' : 'feature'}" data-id="${esc(r.id)}">${r.featured ? '取消主角' : '主角'}</button>
          <button class="mini ${r.pinned ? 'on' : ''}" data-act="admin-op" data-op="${r.pinned ? 'unpin' : 'pin'}" data-id="${esc(r.id)}">${r.pinned ? '取消置頂' : '置頂'}</button>
          <button class="mini ${r.popup ? 'on' : ''}" data-act="admin-op" data-op="${r.popup ? 'unpopup' : 'popup'}" data-id="${esc(r.id)}">${r.popup ? '取消彈出' : '彈出'}</button>
          <button class="mini ${r.splash ? 'on' : ''}" data-act="admin-op" data-op="${r.splash ? 'unsplash' : 'splash'}" data-id="${esc(r.id)}">${r.splash ? '取消全屏' : '全屏立體'}</button>
          ${r.flag_note ? `${r.has_selfie ? `<button class="mini" data-act="admin-photo" data-id="${esc(r.id)}">自拍照</button>` : ''}
            <button class="mini" data-act="admin-reject" data-id="${esc(r.id)}">駁回</button>` : ''}
          <button class="mini ${r.status === 'hidden' ? '' : 'on'}" data-act="admin-op" data-op="${r.status === 'hidden' ? 'show' : 'hide'}" data-id="${esc(r.id)}">${r.status === 'hidden' ? '公開' : '隱藏'}</button>
          <button class="mini" data-act="admin-op" data-op="votes" data-id="${esc(r.id)}">票數</button>
          <button class="mini del" data-act="admin-op" data-op="delete" data-id="${esc(r.id)}">刪除</button>
        </div>
      </div>
    </div>`).join('');

  openSheet(`<div class="between" style="margin-bottom:8px">
      <h3 style="margin:0">管理台</h3>
      <button class="mini" data-act="admin-out">登出</button>
    </div>
    <p class="sheet-sub">共 ${rows.length} 則· ${flags ? `<span style="color:#B54708;font-weight:700">${flags} 個移除申請</span>` : '沒有移除申請'}</p>
    <div style="max-height:52vh;overflow:auto">${list || '<p class="tiny muted">沒有資料</p>'}</div>
    <div class="row" style="margin-top:12px">
      <button class="btn ghost" data-act="admin-export">匯出 JSON</button>
      <button class="btn ghost" data-act="sheet-close">關閉</button>
    </div>`);
}

function openEdit(id) {
  const r = (state.adminRows || []).find(x => x.id === id);
  if (!r) { toast('找不到資料'); return; }
  state.editPhoto = undefined;
  const cur = r.photo || '';
  openSheet(`<h3>修改內容</h3>
    <p class="sheet-sub">修改後即時對所有訪客生效。</p>
    <label class="field"><span>姓名或稱呼</span>
      <input class="input" id="e-name" maxlength="40" value="${esc(r.name)}"></label>
    <label class="field"><span>班別或身份</span>
      <input class="input" id="e-class" maxlength="20" value="${esc(r.class_label || '')}"></label>
    <label class="field"><span>內容</span>
      <textarea class="input" id="e-story" maxlength="600">${esc(r.story)}</textarea></label>
    <div class="field">
      <span style="display:block;font-size:12.5px;font-weight:700;color:#344054;margin-bottom:5px">相片</span>
      <div class="photopick">
        <div class="prev" id="e-prev">${cur ? `<img src="${esc(cur)}" alt="">` : '無相片'}</div>
        <div style="flex:1">
          <button class="btn ghost" data-act="e-pick">更換相片</button>
          <button class="btn ghost" data-act="e-clear" style="margin-left:6px">移除</button>
        </div>
      </div>
      <input type="file" id="e-file" accept="image/*" class="hidden">
    </div>
    <div class="row" style="margin-top:14px">
      <button class="btn" data-act="admin-save" data-id="${esc(r.id)}">儲存</button>
      <button class="btn ghost" data-act="admin-back">返回</button>
    </div>`);

  const f = $('#e-file');
  if (f) f.onchange = async () => {
    const file = f.files && f.files[0];
    if (!file) return;
    if (!/^image\//.test(file.type)) { toast('請選擇圖片檔'); return; }
    const prev = $('#e-prev');
    prev.textContent = '處理中…';
    try {
      state.editPhoto = await compressImage(file);
      prev.innerHTML = `<img src="${state.editPhoto}" alt="">`;
    } catch { prev.textContent = '失敗'; toast('圖片處理失敗，請換一張'); }
  };
}

/* 卡片選單：記住要移除的 id */
document.addEventListener('click', (ev) => {
  const c = ev.target.closest('.entry');
  if (c && c.dataset.id) state.flagId = c.dataset.id;
}, true);

/* ---------------- 數據逐項打入 ---------------- */
function staggerCard(card) {
  const parts = [
    card.querySelector('.avatar'),
    card.querySelector('.who'),
    card.querySelector('.story'),
    card.querySelector('.votebox'),
  ].filter(Boolean);

  parts.forEach((el, i) => {
    el.animate([
      { opacity: 0, transform: 'translateY(10px) scale(.94)' },
      { opacity: 1, transform: 'translateY(0) scale(1)' },
    ], { duration: 360, delay: 95 * i, easing: 'cubic-bezier(.2,.86,.3,1)', fill: 'backwards' });
  });
}

/* ---------------- 落位衝擊（共用） ---------------- */
function landingFx(card) {
  card.animate([
    { transform: 'scale(1)', offset: 0 },
    { transform: 'scale(1.09)', offset: 0.16 },
    { transform: 'scale(0.992)', offset: 0.58 },
    { transform: 'scale(1)', offset: 1 },
  ], { duration: 560, easing: 'cubic-bezier(.22,.9,.24,1)' });

  const lr = card.getBoundingClientRect();
  const ring = document.createElement('div');
  ring.className = 'land-ripple';
  Object.assign(ring.style, {
    position: 'fixed', left: (lr.left - 8) + 'px', top: (lr.top - 8) + 'px',
    width: (lr.width + 16) + 'px', height: (lr.height + 16) + 'px', pointerEvents: 'none',
  });
  document.body.appendChild(ring);
  ring.animate([{ transform: 'scale(.97)', opacity: .7 }, { transform: 'scale(1.2)', opacity: 0 }],
    { duration: 560, easing: 'cubic-bezier(.2,.7,.3,1)' }).finished.then(() => ring.remove());

  const list = [...document.querySelectorAll('#list .entry')];
  const idx = list.indexOf(card);
  list.forEach((c, i) => {
    if (c === card) return;
    const d = Math.abs(i - idx);
    const amp = d === 1 ? 14 : d === 2 ? 10 : d === 3 ? 6.5 : 3.5;
    const delay = Math.min(d * 55, 330);
    c.animate([
      { transform: 'translateY(0)', offset: 0 },
      { transform: 'translateY(' + amp + 'px)', offset: 0.28 },
      { transform: 'translateY(' + (-amp * 0.28) + 'px)', offset: 0.64 },
      { transform: 'translateY(0)', offset: 1 },
    ], { duration: 460 + d * 35, delay, easing: 'cubic-bezier(.25,.85,.3,1)' });
  });
}

/* ---------------- 全屏立體開場（可兩卡合併） ---------------- */
function countUp(el, from, to, dur) {
  if (!el) return;
  const t0 = performance.now();
  const tick = (t) => {
    const k = Math.min(1, (t - t0) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = Math.round(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function runSplash(card) {
  spotRunning = true;
  const r = card.getBoundingClientRect();
  const VW = window.innerWidth, VH = window.innerHeight;
  const ent = (state.entries || []).find(x => x.id === card.dataset.id) || {};
  const merge = ent.merge_name ? ent : null;

  const clone = card.cloneNode(true);
  clone.classList.add('splash-card');
  clone.removeAttribute('data-splash');
  clone.removeAttribute('data-popup');

  const veil = document.createElement('div');
  veil.className = 'splash-veil';
  document.body.append(veil, clone);
  card.style.visibility = 'hidden';
  document.body.style.overflow = 'hidden';

  // 合併的第二張卡（內容用被合併那位）
  let ghost = null;
  if (merge) {
    ghost = card.cloneNode(true);
    ghost.classList.add('splash-card', 'splash-ghost');
    ghost.style.visibility = '';           // 克隆時母卡已隱藏，這裡要還原
    ghost.removeAttribute('data-splash');
    ghost.removeAttribute('data-popup');
    ghost.querySelectorAll('.crown').forEach(n => n.remove());
    const who = ghost.querySelector('.who');
    if (who) who.textContent = merge.merge_name;
    const st = ghost.querySelector('.story');
    if (st) st.textContent = merge.merge_story || '';
    const av = ghost.querySelector('.avatar');
    if (av) av.src = merge.merge_photo || avatarDataURL(merge.merge_name);
    const vn = ghost.querySelector('.vbtn .n');
    if (vn) vn.textContent = merge.merge_votes || 0;
    document.body.appendChild(ghost);
  }

  // 全屏卡：把 huzz huzz huzz 用金框圍住
  const storyEl = clone.querySelector('.story');
  if (storyEl) {
    const raw = storyEl.textContent || '';
    if (/huzz/i.test(raw)) {
      storyEl.innerHTML = esc(raw).replace(/huzz(?:\s+huzz)*/gi,
        m => '<span class="gold-phrase">' + m + '</span>');
    }
  }

  // 主卡票數：先顯示合併前的數，合併時數上去
  const voteEl = clone.querySelector('.vbtn .n');
  const votesTo = ent.votes || 0;
  const votesFrom = merge ? Math.max(0, votesTo - (merge.merge_votes || 0)) : votesTo;
  if (merge && voteEl) voteEl.textContent = votesFrom;

  const s0 = 0.5;
  const tx = (r.left + r.width / 2) - VW / 2;
  const ty = (r.top + r.height / 2) - VH / 2;
  const at = (x, y, sc, rx, ry) =>
    'translate3d(' + x + 'px,' + y + 'px,0) scale(' + sc + ') perspective(1500px) ' +
    'rotateX(' + rx + 'deg) rotateY(' + ry + 'deg)';

  veil.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out', fill: 'forwards' });

  const finish = () => {
    clone.querySelectorAll('.avatar,.who,.story,.votebox,.rank').forEach(el =>
      el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 190, easing: 'ease-out', fill: 'forwards' }));

    veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 620, easing: 'ease-in', fill: 'forwards' })
      .finished.then(() => veil.remove());

    return clone.animate([
      { left: '0px', top: '0px', width: VW + 'px', height: VH + 'px', borderRadius: '0px' },
      { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', borderRadius: '14px' },
    ], { duration: 560, easing: 'cubic-bezier(.45,.05,.25,1)', fill: 'forwards' }).finished.then(() => {
      clone.remove();
      card.style.visibility = '';
      if (!document.getElementById('gate')) document.body.style.overflow = '';
      staggerCard(card);
      landingFx(card);
      spotRunning = false;
    });
  };

  const holdAndReturn = () => {
    clone.animate([
      { transform: at(0, 0, 1, 0, 0), offset: 0 },
      { transform: at(0, 0, 1.012, -5, 7), offset: 0.5 },
      { transform: at(0, 0, 1, 0, 0), offset: 1 },
    ], { duration: 1500, easing: 'cubic-bezier(.4,.1,.3,1)', fill: 'forwards' }).finished
      .then(() => new Promise(res => setTimeout(res, 320)))
      .then(finish)
      .catch(finish);
  };

  if (!ghost) {
    clone.animate([
      { transform: at(tx, ty, s0, 24, -30), opacity: 0.75, offset: 0 },
      { transform: at(tx * 0.5, ty * 0.5, 0.72, 14, -18), opacity: 1, offset: 0.5 },
      { transform: at(0, 0, 1, 0, 0), opacity: 1, offset: 1 },
    ], { duration: 840, easing: 'cubic-bezier(.2,.9,.2,1)', fill: 'forwards' }).finished
      .then(holdAndReturn)
      .catch(finish);
    return;
  }

  // 雙卡：一左一右彈出 → 合併 → 放大成全屏
  const LX = -VW * 0.235, RX = VW * 0.235;

  clone.animate([
    { transform: at(tx, ty, s0, 22, -26), opacity: 0.8, offset: 0 },
    { transform: at(LX, VH * 0.07, 0.48, 12, -20), opacity: 1, offset: 1 },
  ], { duration: 700, easing: 'cubic-bezier(.2,.9,.25,1)', fill: 'forwards' });

  ghost.animate([
    { transform: at(VW * 0.85, VH * 0.55, 0.46, 10, 26), opacity: 0, offset: 0 },
    { transform: at(RX, VH * 0.07, 0.48, 12, 20), opacity: 1, offset: 0.9 },
    { transform: at(RX, VH * 0.07, 0.48, 12, 20), opacity: 1, offset: 1 },
  ], { duration: 700, easing: 'cubic-bezier(.2,.9,.25,1)', fill: 'forwards' }).finished
    .then(() => {
      ghost.animate([
        { transform: at(RX, VH * 0.07, 0.48, 12, 20), opacity: 1 },
        { transform: at(LX * 0.45, VH * 0.03, 0.5, 8, -10), opacity: 0.6, offset: 0.65 },
        { transform: at(LX, VH * 0.07, 0.46, 5, -6), opacity: 0 },
      ], { duration: 420, easing: 'cubic-bezier(.4,.1,.3,1)', fill: 'forwards' }).finished
        .then(() => ghost.remove());

      clone.animate([
        { transform: at(LX, VH * 0.07, 0.48, 12, -20) },
        { transform: at(0, 0, 0.66, 6, -8), offset: 0.32 },
        { transform: at(0, 0, 1, 0, 0), offset: 1 },
      ], { duration: 780, easing: 'cubic-bezier(.3,.86,.3,1)', fill: 'forwards' }).finished
        .then(holdAndReturn);

      countUp(voteEl, votesFrom, votesTo, 760);
    })
    .catch(finish);
}

/* ---------------- 隱藏的管理入口 ---------------- */
$('#logo').addEventListener('click', () => {
  state.taps = (state.taps || 0) + 1;
  if (state.taps >= 7) { state.taps = 0; openAdmin(); }
  setTimeout(() => { state.taps = 0; }, 2500);
});

/* ---------------- 啟動 ---------------- */
(async function boot() {
  showNotice(false);
  if (DB.mode === 'supabase') await loadBoard();
  else { state.entries = await DB.board(); render(); }

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    try { await navigator.serviceWorker.register('sw.js'); } catch {}
  }
  if (location.hash === '#admin') openAdmin();
})();
