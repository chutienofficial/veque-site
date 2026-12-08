'use strict';
/* VỀ QUÊ — lớp tài khoản.
   Hai chế độ cùng một giao diện:
   - local: tài khoản lưu trên trình duyệt này (mật khẩu băm PBKDF2, không gửi đi đâu).
   - supabase: khi config.js có supabaseUrl + supabaseAnonKey (Supabase Auth, hồ sơ nằm trong user_metadata).
   Phiên đăng nhập luôn được giữ trong localStorage để app.js biết save key ngay khi tải trang. */
(function () {
  const CFG = window.VEQUE_CONFIG || {};
  const ACC = 'veque.accounts', SES = 'veque.session';
  const mode = CFG.supabaseUrl && CFG.supabaseAnonKey ? 'supabase' : 'local';
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const enc = new TextEncoder();
  const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  const rid = () => hex(crypto.getRandomValues(new Uint8Array(8)));
  const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

  async function hash(pass, salt) {
    const key = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 150000 }, key, 256));
  }
  const defaultProfile = (nick, gender) => ({ app: 'veque', nick: nick || 'Nông dân mới', fullName: '', gender: gender === 'f' ? 'f' : 'm', hometown: '', region: '', bio: '', createdAt: Date.now() });

  function check(email, pass) {
    if (!emailOk(email)) throw new Error('Email chưa đúng định dạng.');
    if (!pass || pass.length < 6) throw new Error('Mật khẩu cần ít nhất 6 ký tự.');
  }

  // ---------- local ----------
  const local = {
    async register(email, pass, nick, gender) {
      email = email.trim().toLowerCase(); check(email, pass);
      const db = read(ACC, { users: {} });
      if (db.users[email]) throw new Error('Email này đã có tài khoản trên trình duyệt này. Hãy đăng nhập.');
      const salt = rid(), id = 'u' + rid();
      db.users[email] = { id, email, salt, hash: await hash(pass, salt), profile: defaultProfile(nick, gender) };
      write(ACC, db);
      return start({ id, email, profile: db.users[email].profile });
    },
    async login(email, pass) {
      email = email.trim().toLowerCase();
      const u = read(ACC, { users: {} }).users[email];
      if (!u || (await hash(pass, u.salt)) !== u.hash) throw new Error('Email hoặc mật khẩu chưa đúng.');
      return start({ id: u.id, email, profile: u.profile });
    },
    async saveProfile(p) {
      const s = session(); if (!s) throw new Error('Bạn chưa đăng nhập.');
      const db = read(ACC, { users: {} }), u = db.users[s.email]; if (!u) throw new Error('Không tìm thấy tài khoản.');
      u.profile = { ...u.profile, ...p }; write(ACC, db);
      return start({ ...s, profile: u.profile });
    },
    async remove() {
      const s = session(); if (!s) return;
      const db = read(ACC, { users: {} }); delete db.users[s.email]; write(ACC, db);
      localStorage.removeItem(saveKey(s)); logout();
    }
  };

  // ---------- supabase (REST, không cần thư viện) ----------
  const sb = (path, opt = {}) => fetch(CFG.supabaseUrl.replace(/\/$/, '') + '/auth/v1' + path, {
    ...opt, headers: { apikey: CFG.supabaseAnonKey, 'Content-Type': 'application/json', ...(opt.headers || {}) }
  }).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(viErr(j.msg || j.error_description || j.message || 'Lỗi máy chủ (' + r.status + ')')); return j; });
  const viErr = m => /already registered/i.test(m) ? 'Email này đã có tài khoản. Hãy đăng nhập.'
    : /invalid login/i.test(m) ? 'Email hoặc mật khẩu chưa đúng.'
    : /not confirmed/i.test(m) ? 'Hãy mở email và bấm link xác nhận trước khi đăng nhập.' : m;
  const fromSb = (j) => { const u = j.user || j; return { id: u.id, email: u.email, profile: { ...defaultProfile(), ...(u.user_metadata || {}) }, token: j.access_token, refresh: j.refresh_token, exp: j.expires_at }; };
  const remote = {
    async register(email, pass, nick, gender) {
      email = email.trim().toLowerCase(); check(email, pass);
      const j = await sb('/signup?redirect_to=' + encodeURIComponent(location.origin + '/#/dang-nhap'), { method: 'POST', body: JSON.stringify({ email, password: pass, data: { ...defaultProfile(nick, gender), app: 'veque' } }) });
      if (!j.access_token) return { pendingConfirm: true };
      return start(fromSb(j));
    },
    async login(email, pass) {
      const j = await sb('/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email: email.trim().toLowerCase(), password: pass }) });
      return start(fromSb(j));
    },
    async fresh() {
      const s = session(); if (!s) return null;
      if (s.exp && s.exp * 1000 - Date.now() > 60000) return s;
      const j = await sb('/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: s.refresh }) });
      return start(fromSb(j));
    },
    async saveProfile(p) {
      const s = await remote.fresh(); if (!s) throw new Error('Bạn chưa đăng nhập.');
      const u = await sb('/user', { method: 'PUT', headers: { Authorization: 'Bearer ' + s.token }, body: JSON.stringify({ data: { ...s.profile, ...p } }) });
      return start({ ...s, profile: { ...defaultProfile(), ...(u.user_metadata || {}) } });
    },
    async remove() { throw new Error('Xóa tài khoản trực tuyến cần liên hệ quản trị.'); }
  };

  function session() { return read(SES, null); }
  function start(s) { write(SES, s); return s; }
  function logout() {
    const s = session();
    if (mode === 'supabase' && s?.token) sb('/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + s.token } }).catch(() => { });
    localStorage.removeItem(SES);
  }
  const GUEST_KEY = 'veque.web.v01';
  function saveKey(s = session()) { return s ? GUEST_KEY + '::' + s.id : GUEST_KEY; }
  // Mang tiến trình chơi thử (khách) vào tài khoản nếu tài khoản chưa có save
  function adoptGuestSave(s = session()) {
    const g = localStorage.getItem(GUEST_KEY), k = saveKey(s);
    if (s && g && !localStorage.getItem(k)) { localStorage.setItem(k, g); return true; }
    return false;
  }

  const api = mode === 'supabase' ? remote : local;
  window.VQAuth = {
    mode, session, logout, saveKey, adoptGuestSave, GUEST_KEY,
    register: api.register, login: api.login, saveProfile: api.saveProfile, remove: api.remove
  };
  window.VQ_SAVE_KEY = saveKey();
})();
