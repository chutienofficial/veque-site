'use strict';
/* VỀ QUÊ — trang chào (có chuyển động), đăng ký / đăng nhập, hồ sơ nhân vật.
   Định tuyến bằng hash: #/ chào · #/dang-ky · #/dang-nhap · #/ho-so · #/choi (vào game). */
(function () {
  const A = window.VQAuth, E = window.VeQue;
  const $ = s => document.querySelector(s);
  const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => Math.round(n).toLocaleString('vi-VN') + ' đ';
  const face = g => `assets/ui/face-${g === 'f' ? 'f' : 'm'}.webp`;
  const body = g => `assets/ui/avatar-${g === 'f' ? 'f' : 'm'}.webp`;

  // ---------- Khung: cảnh nền chuyển động dùng chung ----------
  const shell = document.createElement('div');
  shell.id = 'shell';
  const rand = (a, b) => a + Math.random() * (b - a);
  const stalks = Array.from({ length: 64 }, (_, i) => `<i style="left:${(i / 64 * 100 + rand(-0.6, 0.6)).toFixed(2)}%;height:${rand(38, 78).toFixed(0)}px;animation-delay:${rand(-4, 0).toFixed(2)}s;--h:${rand(0, 1) > 0.5 ? 1 : 0}"></i>`).join('');
  const petals = Array.from({ length: 18 }, () => `<b style="left:${rand(0, 100).toFixed(1)}%;animation-duration:${rand(9, 16).toFixed(1)}s;animation-delay:${rand(-16, 0).toFixed(1)}s;--dx:${rand(-120, 120).toFixed(0)}px"></b>`).join('');
  const flies = Array.from({ length: 14 }, () => `<em style="left:${rand(5, 95).toFixed(1)}%;bottom:${rand(6, 30).toFixed(1)}%;animation-delay:${rand(-6, 0).toFixed(1)}s;animation-duration:${rand(4, 8).toFixed(1)}s"></em>`).join('');
  const bird = '<svg viewBox="0 0 40 16"><path d="M0 8 Q10 0 20 8 Q30 0 40 8" fill="none" stroke="#2e3b33" stroke-width="2.4" stroke-linecap="round"/></svg>';
  shell.innerHTML = `<div class="scene" aria-hidden="true">
    <div class="sky"></div><div class="sun"></div>
    <div class="cloud c1"></div><div class="cloud c2"></div><div class="cloud c3"></div>
    <div class="birds"><span>${bird}</span><span>${bird}</span><span>${bird}</span></div>
    <svg class="hill h3" viewBox="0 0 1440 320" preserveAspectRatio="none"><path d="M0 220 C180 120 320 160 480 130 C660 95 760 170 940 120 C1110 75 1260 150 1440 110 L1440 320 L0 320Z"/></svg>
    <svg class="hill h2" viewBox="0 0 1440 320" preserveAspectRatio="none"><path d="M0 240 C200 170 380 230 560 190 C760 145 900 225 1100 185 C1260 155 1360 200 1440 180 L1440 320 L0 320Z"/></svg>
    <div class="house"><div class="roof"></div><div class="wall"><span></span><span></span><span></span></div><div class="smoke"><i></i><i></i><i></i></div></div>
    <svg class="hill h1" viewBox="0 0 1440 320" preserveAspectRatio="none"><path d="M0 260 C240 225 480 270 720 245 C960 220 1200 265 1440 240 L1440 320 L0 320Z"/></svg>
    <div class="walkers"><img class="walker wm" src="${body('m')}" alt=""><img class="walker wf" src="${body('f')}" alt=""></div>
    <div class="field">${stalks}</div>
    <div class="flies">${flies}</div><div class="petals">${petals}</div>
  </div><div class="shell-view" id="shellView"></div>`;
  document.body.prepend(shell);

  // Nút tài khoản trên thanh đầu trang của game
  const head = document.querySelector('header');
  const chip = document.createElement('a'); chip.className = 'acct'; chip.id = 'acctChip';
  head.insertBefore(chip, head.querySelector('#settingsBtn'));
  function drawChip() {
    const s = A.session();
    chip.href = s ? '#/ho-so' : '#/dang-nhap';
    chip.innerHTML = s ? `<img src="${face(s.profile.gender)}" alt=""><span>${esc(s.profile.nick)}</span>` : '<span>👤 Đăng nhập</span>';
  }

  // ---------- Đọc save để hiện thành tích trên hồ sơ ----------
  function saveSummary() {
    try {
      const st = JSON.parse(localStorage.getItem(A.saveKey()) || 'null'); if (!st) return null;
      const lv = E.levelInfo(st.farm?.xp || 0);
      return { cash: st.cash, phase: st.phase, region: st.profile?.region, level: lv.level, xp: lv.xp, days: Math.floor((st.gameMs || 0) / E.DAY) + 1, area: st.profile?.area };
    } catch (e) { return null; }
  }

  // ---------- Các màn ----------
  const view = () => $('#shellView');
  function setTitle(t) { document.title = t + ' – Về Quê'; }
  function welcome() {
    const s = A.session(), sum = s && saveSummary();
    setTitle('Chào mừng');
    view().innerHTML = `<section class="hello">
      <div class="logo">🌾</div>
      <h1 class="title">${'Bỏ phố về quê'.split('').map((c, i) => `<span style="animation-delay:${0.25 + i * 0.06}s">${c === ' ' ? '&nbsp;' : esc(c)}</span>`).join('')}</h1>
      <p class="tagline">Tích góp từng đồng, mua mảnh đất, dựng ngôi nhà và nông trại của riêng bạn.</p>
      ${s ? `<div class="me"><img src="${face(s.profile.gender)}" alt=""><div><b>Chào ${esc(s.profile.nick)}!</b><small>${sum ? (sum.phase === 'farm' ? `Nông trại tại ${esc(sum.region)} · Cấp ${sum.level} · Ngày ${sum.days}` : `Đang tích lũy vốn · ${money(sum.cash)}`) : 'Hành trình đang chờ bạn bắt đầu'}</small></div></div>
        <div class="cta"><a class="btn gold" href="#/choi">${sum ? 'Tiếp tục chơi' : 'Bắt đầu hành trình'} →</a><a class="btn light" href="#/ho-so">Hồ sơ nhân vật</a><a class="btn light" href="3d/">Xem nông trại 3D</a></div>
        <button type="button" class="linkish" id="logoutBtn">Đăng xuất</button>`
      : `<div class="cta"><a class="btn gold" href="#/dang-ky">Tạo tài khoản</a><a class="btn light" href="#/dang-nhap">Đăng nhập</a></div>
        <div class="cta small"><a class="linkish" href="#/choi">Chơi thử không cần tài khoản</a><a class="linkish" href="3d/">Xem nông trại 3D</a></div>`}
    </section>`;
    $('#logoutBtn')?.addEventListener('click', () => { A.logout(); location.hash = '#/'; location.reload(); });
  }

  function authView(kind) {
    const reg = kind === 'reg';
    setTitle(reg ? 'Đăng ký' : 'Đăng nhập');
    const hasGuest = !!localStorage.getItem(A.GUEST_KEY);
    view().innerHTML = `<section class="card auth">
      <a class="back" href="#/">← Trang chào</a>
      <div class="tabs" role="tablist"><a role="tab" href="#/dang-ky" aria-selected="${reg}">Đăng ký</a><a role="tab" href="#/dang-nhap" aria-selected="${!reg}">Đăng nhập</a></div>
      <form id="authForm" novalidate>
        ${reg ? `<label>Chọn nhân vật</label><div class="pick">
          <label class="opt"><input type="radio" name="gender" value="m" checked><img src="${body('m')}" alt=""><span>Nông dân nam</span></label>
          <label class="opt"><input type="radio" name="gender" value="f"><img src="${body('f')}" alt=""><span>Nông dân nữ</span></label></div>
          <label for="aNick">Tên nhân vật</label><input id="aNick" name="nick" maxlength="40" required placeholder="Ví dụ: Tiến Nông Dân">` : ''}
        <label for="aEmail">Email</label><input id="aEmail" name="email" type="email" autocomplete="email" required placeholder="ban@email.com">
        <label for="aPass">Mật khẩu</label><input id="aPass" name="pass" type="password" minlength="6" autocomplete="${reg ? 'new-password' : 'current-password'}" required placeholder="Ít nhất 6 ký tự">
        ${reg ? `<label for="aPass2">Nhập lại mật khẩu</label><input id="aPass2" name="pass2" type="password" autocomplete="new-password" required>` : ''}
        ${hasGuest ? `<label class="check"><input type="checkbox" name="adopt" checked> Mang tiến trình chơi thử vào tài khoản này</label>` : ''}
        <p class="err" id="authErr" role="alert"></p>
        <button class="wide" id="authBtn">${reg ? 'Tạo tài khoản' : 'Đăng nhập'}</button>
        <p class="muted">${A.mode === 'local' ? 'Tài khoản đang lưu trên trình duyệt này (bản thử). Mật khẩu được mã hóa và không gửi đi đâu.' : 'Tài khoản được lưu an toàn trên máy chủ, đăng nhập được trên mọi thiết bị.'}</p>
      </form></section>`;
    const f = $('#authForm');
    f.onsubmit = async ev => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(f)), err = $('#authErr'), btn = $('#authBtn');
      err.textContent = '';
      if (reg && !String(d.nick || '').trim()) { err.textContent = 'Hãy đặt tên cho nhân vật.'; return; }
      if (reg && d.pass !== d.pass2) { err.textContent = 'Hai mật khẩu chưa khớp.'; return; }
      btn.disabled = true; btn.textContent = 'Đang xử lý…';
      try {
        const s = reg ? await A.register(d.email, d.pass, d.nick.trim(), d.gender) : await A.login(d.email, d.pass);
        if (s.pendingConfirm) { err.className = 'ok'; err.textContent = 'Đã gửi email xác nhận. Mở email, bấm link rồi quay lại đăng nhập.'; btn.disabled = false; btn.textContent = 'Đăng nhập'; return; }
        if (d.adopt) A.adoptGuestSave(s);
        location.hash = reg ? '#/ho-so' : '#/'; location.reload();
      } catch (e) { err.textContent = e.message; btn.disabled = false; btn.textContent = reg ? 'Tạo tài khoản' : 'Đăng nhập'; }
    };
    (reg ? $('#aNick') : $('#aEmail')).focus();
  }

  function profileView() {
    const s = A.session(); if (!s) { location.hash = '#/dang-nhap'; return; }
    const p = s.profile, sum = saveSummary();
    setTitle('Hồ sơ nhân vật');
    const regions = Object.keys(E.regions).map(r => `<option ${r === p.region ? 'selected' : ''}>${esc(r)}</option>`).join('');
    const since = new Date(p.createdAt || Date.now()).toLocaleDateString('vi-VN');
    view().innerHTML = `<section class="card profile">
      <a class="back" href="#/">← Trang chào</a>
      <div class="pro-grid">
        <div class="pro-left">
          <div class="portrait"><img id="proImg" src="${body(p.gender)}" alt="Nhân vật ${esc(p.nick)}"></div>
          <h2 id="proNick">${esc(p.nick)}</h2>
          <p class="muted">${esc(s.email)} · tham gia ${since}</p>
          <div class="badges">${sum ? `
            <div><small>Giai đoạn</small><b>${sum.phase === 'farm' ? 'Làm nông' : 'Tích lũy vốn'}</b></div>
            <div><small>Tiền</small><b>${money(sum.cash)}</b></div>
            <div><small>Cấp</small><b>${sum.level}</b></div>
            <div><small>${sum.phase === 'farm' ? 'Ngày ở quê' : 'Nơi muốn về'}</small><b>${sum.phase === 'farm' ? sum.days : esc(sum.region || '—')}</b></div>`
            : '<p class="muted">Chưa có tiến trình. Bấm “Vào game” để bắt đầu.</p>'}</div>
        </div>
        <form id="proForm" class="pro-right">
          <h2>Hồ sơ nhân vật</h2>
          <div class="pick small">
            <label class="opt"><input type="radio" name="gender" value="m" ${p.gender !== 'f' ? 'checked' : ''}><img src="${face('m')}" alt=""><span>Nam</span></label>
            <label class="opt"><input type="radio" name="gender" value="f" ${p.gender === 'f' ? 'checked' : ''}><img src="${face('f')}" alt=""><span>Nữ</span></label></div>
          <div class="pair"><div><label for="pNick">Tên nhân vật</label><input id="pNick" name="nick" maxlength="40" required value="${esc(p.nick)}"></div>
          <div><label for="pName">Họ tên (có thể dùng tên giả)</label><input id="pName" name="fullName" maxlength="80" value="${esc(p.fullName)}"></div></div>
          <div class="pair"><div><label for="pHome">Quê quán</label><input id="pHome" name="hometown" maxlength="100" value="${esc(p.hometown)}" placeholder="Tỉnh / thành phố"></div>
          <div><label for="pRegion">Nơi muốn về quê</label><select id="pRegion" name="region"><option value="">Chưa chọn</option>${regions}</select></div></div>
          <label for="pBio">Giới thiệu bản thân</label><textarea id="pBio" name="bio" maxlength="300" rows="3" placeholder="Ước mơ về quê của bạn…">${esc(p.bio)}</textarea>
          <p class="err" id="proErr" role="alert"></p>
          <div class="actions"><button id="proSave">Lưu hồ sơ</button><a class="btn gold" href="#/choi">Vào game →</a></div>
          <hr class="sep"><div class="actions"><button type="button" class="secondary" id="proLogout">Đăng xuất</button>${A.mode === 'local' ? '<button type="button" class="danger-btn" id="proDelete">Xóa tài khoản</button>' : ''}</div>
        </form>
      </div></section>`;
    const f = $('#proForm');
    f.querySelectorAll('input[name=gender]').forEach(r => r.onchange = () => { $('#proImg').src = body(r.value); });
    $('#pNick').oninput = e => { $('#proNick').textContent = e.target.value || '…'; };
    f.onsubmit = async ev => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(f)), err = $('#proErr');
      if (!d.nick.trim()) { err.className = 'err'; err.textContent = 'Tên nhân vật không được để trống.'; return; }
      try { await A.saveProfile({ ...d, nick: d.nick.trim() }); err.className = 'ok'; err.textContent = 'Đã lưu hồ sơ.'; drawChip(); }
      catch (e) { err.className = 'err'; err.textContent = e.message; }
    };
    $('#proLogout').onclick = () => { A.logout(); location.hash = '#/'; location.reload(); };
    $('#proDelete')?.addEventListener('click', async () => {
      if (!confirm('Xóa tài khoản và toàn bộ tiến trình của tài khoản này trên trình duyệt? Không thể hoàn tác.')) return;
      await A.remove(); location.hash = '#/'; location.reload();
    });
  }

  // ---------- Định tuyến ----------
  function route() {
    const h = location.hash.replace(/^#\/?/, '');
    const game = h === 'choi';
    document.body.classList.toggle('shell-on', !game);
    drawChip();
    if (game) {
      if (!/[?&]classic=1/.test(location.search) && saveSummary()?.phase === 'farm') { location.href = 'proto/3d.html?play=1'; return; }
      document.title = 'Về Quê – Nông trại bình yên'; return;
    }
    if (h === 'dang-ky') authView('reg');
    else if (h === 'dang-nhap') authView('login');
    else if (h === 'ho-so') profileView();
    else welcome();
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);
  route();
  // Logo trên thanh đầu trang đưa về trang chào
  head.querySelector('.brand')?.setAttribute('href', '#/');
  window.VQShell = { profile: () => A.session()?.profile || null };
})();
