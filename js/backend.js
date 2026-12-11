/* 善意榜 — 資料層
 * 兩種模式：
 *   supabase —— 全體共用同一份資料（需要 CONFIG.url / CONFIG.anon）
 *   local    —— 只存在本機瀏覽器，用作示範與離線試用
 * 兩者提供完全相同的介面，介面層不必理會模式。
 */
const CONFIG = {
  url: 'https://gctfofsribrjewqcgqij.supabase.co',   // Supabase 專案網址
  anon: 'sb_publishable_-6VUs0NuJLRHpMkIBdIkHQ_knm8h43r',  // publishable key（可公開）
  table: 'entries',
  adminHint: '管理入口：連續點按左上方標誌 7 次',
};

const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

const uid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'x' + Math.random().toString(36).slice(2) + Date.now().toString(36));

function deviceId() {
  let d = LS.get('kb.device', '');
  if (!d) { d = uid().slice(0, 12); LS.set('kb.device', d); }
  return d;
}

function votedSet() { return new Set(LS.get('kb.voted', [])); }
function markVoted(id) { const s = votedSet(); s.add(id); LS.set('kb.voted', [...s]); }

/* ---------------- 示範資料（僅 local 模式） ---------------- */
const SEED = [
  { name: '陳老師', class_label: '4B 班主任', story: '每次小息都留在課室，逐個問我們有沒有不明白的地方；我數學由 30 分升到 62 分，是他一題一題陪我做的。', votes: 38, tint: '#0E9F6E' },
  { name: '阿晴', class_label: '4B', story: '我跌倒擦傷膝蓋那次，她二話不說背我去醫療室，之後還幫我抄回整堂筆記。', votes: 31, tint: '#7C3AED' },
  { name: '家俊', class_label: '5A', story: '圖書館閉館前總見他一個人把書車推回原位，不是他的值日也照做。', votes: 24, tint: '#0EA5E9' },
  { name: 'Miss Wong', class_label: 'English', story: '放學後義務留下來陪我們練 oral，還自己印了幾十頁練習。', votes: 19, tint: '#E11D48' },
  { name: '小雨', class_label: '3C', story: '新同學第一日返學無人可以同桌，是她主動搬過去坐。', votes: 12, tint: '#D97706' },
];

function seedLocal() {
  const now = Date.now();
  return SEED.map((s, i) => ({
    id: 'seed' + i, created_at: new Date(now - i * 86400000).toISOString(),
    name: s.name, class_label: s.class_label, story: s.story,
    photo: avatarDataURL(s.name, s.tint), votes: s.votes,
    status: 'live', flag_note: null, demo: true,
  }));
}

function avatarDataURL(name, tint = '#0E9F6E') {
  const ch = (name || '?').trim().charAt(0) || '?';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${tint}" stop-opacity="0.95"/>
      <stop offset="1" stop-color="${tint}" stop-opacity="0.62"/>
    </linearGradient></defs>
    <rect width="160" height="160" rx="34" fill="url(#g)"/>
    <text x="80" y="104" font-size="72" font-family="Microsoft JhengHei,PingFang TC,sans-serif"
      font-weight="700" fill="#fff" text-anchor="middle">${ch.replace(/[<&]/g, '')}</text>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

/* ---------------- local 實作 ---------------- */
const LocalDB = {
  mode: 'local',
  all() {
    let rows = LS.get('kb.entries', null);
    if (!rows) { rows = seedLocal(); LS.set('kb.entries', rows); }
    return rows;
  },
  save(rows) { LS.set('kb.entries', rows); },

  async board() {
    return this.all()
      .filter(r => r.status === 'live')
      .sort((a, b) => b.votes - a.votes || +new Date(a.created_at) - +new Date(b.created_at));
  },
  async submit(e) {
    const rows = this.all();
    const since = Date.now() - 3600e3;
    const recent = rows.filter(r => r.device === e.device && +new Date(r.created_at) > since).length;
    if (recent >= 5) throw new Error('投稿太頻繁，請一小时後再試。');
    const row = {
      id: uid(), created_at: new Date().toISOString(),
      name: e.name.slice(0, 40), class_label: (e.class_label || '').slice(0, 20),
      story: e.story.slice(0, 600), photo: e.photo || null, votes: 0,
      status: 'live', flag_note: null, device: e.device,
    };
    rows.unshift(row); this.save(rows);
    return row;
  },
  async vote(id) {
    const rows = this.all();
    const row = rows.find(r => r.id === id);
    if (!row) throw new Error('找不到這則提名。');
    if (votedSet().has(id)) throw new Error('你已經投過這一票。');
    row.votes = (row.votes || 0) + 1;
    this.save(rows); markVoted(id);
    return row.votes;
  },
  async flag(id, note) {
    const rows = this.all();
    const row = rows.find(r => r.id === id);
    if (row) { row.flag_note = (note || '要求移除').slice(0, 200); this.save(rows); }
  },
  async requestRemoval(id, note, photo) {
    if (!photo) throw new Error('請提供自拍照');
    const rows = this.all();
    const row = rows.find(r => r.id === id);
    if (!row) throw new Error('找不到這則提名。');
    row.flag_note = (note || '要求移除').slice(0, 200);
    row.flag_photo = photo;
    this.save(rows);
  },
  async adminRemovalPhoto(id) {
    const row = this.all().find(r => r.id === id);
    return row && row.flag_photo ? { photo: row.flag_photo, note: row.flag_note } : null;
  },
  async adminPurgeRemoval(id) {
    const rows = this.all();
    const row = rows.find(r => r.id === id);
    if (row) { row.flag_photo = null; this.save(rows); }
    return true;
  },
  async adminAuth(pass) { return pass === (LS.get('kb.pass', '') || 'kindness2026'); },
  async adminList() {
    return this.all().filter(r => r.status !== 'deleted')
      .map(r => ({ ...r, has_selfie: !!r.flag_photo }));
  },
  async adminUpdate(id, f) {
    const rows = this.all();
    const row = rows.find(r => r.id === id);
    if (!row) throw new Error('找不到資料。');
    if (f.name != null) row.name = String(f.name).slice(0, 40);
    if (f.class_label != null) row.class_label = String(f.class_label).slice(0, 20);
    if (f.story != null) row.story = String(f.story).slice(0, 600);
    if (f.photo !== undefined) row.photo = f.photo || null;
    this.save(rows);
    return true;
  },
  async adminOp(op, id, value) {
    const rows = this.all();
    const row = rows.find(r => r.id === id);
    if (!row) throw new Error('找不到資料。');
    if (op === 'hide') row.status = 'hidden';
    if (op === 'show') row.status = 'live';
    if (op === 'delete') row.status = 'deleted';
    if (op === 'votes') row.votes = Math.max(0, parseInt(value, 10) || 0);
    if (op === 'clearflag') row.flag_note = null;
    if (op === 'feature') row.featured = true;
    if (op === 'unfeature') row.featured = false;
    if (op === 'pin') row.pinned = true;
    if (op === 'unpin') row.pinned = false;
    if (op === 'popup') row.popup = true;
    if (op === 'unpopup') row.popup = false;
    if (op === 'splash') row.splash = true;
    if (op === 'unsplash') row.splash = false;
    this.save(rows);
    return true;
  },
  async exportAll() { return this.all(); },
  async resetDemo() { LS.del('kb.entries'); LS.del('kb.voted'); return true; },
};

/* ---------------- supabase 實作 ---------------- */
const SupaDB = {
  mode: 'supabase',
  get base() { return CONFIG.url.replace(/\/$/, '') + '/rest/v1'; },
  headers() {
    const h = {
      'apikey': CONFIG.anon,
      'Content-Type': 'application/json',
    };
    // 舊式 anon / service key 是 JWT，需要同時放進 Authorization；
    // 新式 sb_publishable_ key 只放 apikey 便可。
    if (!/^sb_/.test(CONFIG.anon)) h['Authorization'] = 'Bearer ' + CONFIG.anon;
    return h;
  },
  async rpc(fn, args) {
    const r = await fetch(this.base + '/rpc/' + fn, {
      method: 'POST', headers: this.headers(), body: JSON.stringify(args || {}),
    });
    const text = await r.text();
    let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!r.ok) {
      const msg = (data && (data.message || data.hint || data.error)) || ('連線失敗 (' + r.status + ')');
      throw new Error(String(msg).replace(/^ERROR:\s*/i, ''));
    }
    return data;
  },
  async board() {
    const rows = await this.rpc('board_list', {});
    return (rows || []).sort((a, b) => b.votes - a.votes || +new Date(a.created_at) - +new Date(b.created_at));
  },
  async submit(e) {
    const row = await this.rpc('submit_entry', {
      p_name: e.name.slice(0, 40), p_class: (e.class_label || '').slice(0, 20),
      p_story: e.story.slice(0, 600), p_photo: e.photo || null, p_device: e.device,
    });
    return Array.isArray(row) ? row[0] : row;
  },
  async vote(id) {
    const n = await this.rpc('cast_vote', { p_entry: id, p_device: deviceId() });
    markVoted(id);
    return typeof n === 'number' ? n : (n && n[0] && n[0].votes) || 0;
  },
  async flag(id, note) {
    await this.rpc('flag_entry', { p_entry: id, p_note: (note || '要求移除').slice(0, 200) });
  },
  async requestRemoval(id, note, photo) {
    if (!photo) throw new Error('請提供自拍照');
    await this.rpc('request_removal', {
      p_entry: id, p_note: (note || '要求移除').slice(0, 200), p_photo: photo,
    });
  },
  async adminRemovalPhoto(id, pass) {
    const rows = await this.rpc('admin_removal_photo', { p_pass: pass, p_entry: id });
    const r = Array.isArray(rows) ? rows[0] : rows;
    return r || null;
  },
  async adminPurgeRemoval(id, pass) {
    await this.rpc('admin_purge_removal', { p_pass: pass, p_entry: id });
    return true;
  },
  async adminAuth(pass) { return await this.rpc('admin_auth', { p_pass: pass }) === true; },
  async adminList(pass) { return (await this.rpc('admin_list', { p_pass: pass })) || []; },
  async adminUpdate(id, f, pass) {
    await this.rpc('admin_update', {
      p_pass: pass, p_id: id,
      p_name: f.name == null ? null : String(f.name).slice(0, 40),
      p_class: f.class_label == null ? null : String(f.class_label).slice(0, 20),
      p_story: f.story == null ? null : String(f.story).slice(0, 600),
      p_photo: f.photo === undefined ? null : f.photo,
      p_clear_photo: f.photo === null,
    });
    return true;
  },
  async adminOp(op, id, value, pass) {
    await this.rpc('admin_op', { p_pass: pass, p_op: op, p_id: id, p_value: value == null ? null : String(value) });
    return true;
  },
  async exportAll(pass) { return (await this.rpc('admin_list', { p_pass: pass })) || []; },
  async resetDemo() { throw new Error('線上模式不支援重設示範資料。'); },
};

const FORCE_LOCAL = typeof location !== 'undefined' && /[?&]local=1/.test(location.search);
const DB = (!FORCE_LOCAL && CONFIG.url && CONFIG.anon) ? SupaDB : LocalDB;
