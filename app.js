'use strict';
/* VỀ QUÊ — giao diện 0.2. Render DOM thuần, lưu localStorage (giữ key 0.1 để không mất save, migrate schema trong engine). */
const E = VeQue, app = document.querySelector('#app'), KEY = window.VQ_SAVE_KEY || 'veque.web.v01';
let state = null, selected = 'mustard';

// ---------- Tiện ích hiển thị ----------
const money = n => Math.round(n).toLocaleString('vi-VN') + ' đ';
const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const line = (a, b) => `<div class="line"><span>${a}</span><b>${b}</b></div>`;
const opts = (obj, fn) => Object.entries(obj).map(([k, v]) => `<option value="${esc(k)}">${esc(fn(k, v))}</option>`).join('');
function duration(ms) {
  if (ms <= 0) return 'Sẵn sàng';
  const d = Math.floor(ms / E.DAY), h = Math.floor(ms % E.DAY / E.HOUR), m = Math.ceil(ms % E.HOUR / 60000);
  return (d ? d + ' ngày ' : '') + (d || h ? h + ' giờ ' : '') + (d ? '' : m + ' phút ') + 'game';
}
function realDuration(gameMs) { // đổi thời gian game còn lại sang thời gian thực theo tốc độ
  const ms = gameMs / state.speed; if (ms <= 0) return '';
  const h = Math.floor(ms / 3600000), m = Math.ceil(ms % 3600000 / 60000);
  return '≈ ' + (h ? h + ' giờ ' : '') + m + ' phút thực';
}
function clock() {
  const d = Math.floor(state.gameMs / E.DAY), t = state.gameMs % E.DAY;
  const hh = String(Math.floor(t / E.HOUR)).padStart(2, '0'), mm = String(Math.floor(t % E.HOUR / 60000)).padStart(2, '0');
  const month = Math.floor(d / 30) + 1, dom = d % 30 + 1;
  return state.phase === 'farm' ? `Ngày ${d + 1} · ${hh}:${mm}` : `Tháng ${month} · ngày ${dom}`;
}
const speedLabel = s => s >= 1 ? 'x' + Math.round(s) : '1/7 (tỷ lệ gốc)';

// ---------- Thông báo (aria-live) ----------
const toasts = document.createElement('div');
toasts.className = 'toasts'; toasts.setAttribute('role', 'status'); toasts.setAttribute('aria-live', 'polite');
document.body.appendChild(toasts);
function toast(msg, kind = 'good') {
  const el = document.createElement('div'); el.className = 'toast ' + kind; el.textContent = msg;
  toasts.appendChild(el); while (toasts.children.length > 3) toasts.firstChild.remove(); setTimeout(() => el.remove(), 3500);
}
function act(ok, good, bad) { if (ok) { if (good) toast(good); } else if (bad) toast(bad, 'warn'); return ok; }

// ---------- Lưu / tải ----------
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.warn(e); } }
function load() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { return null; }
  if (!raw) return null;
  try {
    const migrated = E.migrate(JSON.parse(raw));
    if (migrated) return migrated;
  } catch (e) { }
  const backupKey = KEY + '.broken-' + Date.now();
  try { localStorage.setItem(backupKey, raw); } catch (e) { }
  toast('Save cũ bị hỏng hoặc không tương thích. Đã sao lưu bản gốc vào ' + backupKey + '.', 'warn');
  return null;
}

// Giữ focus khi vẽ lại để người dùng bàn phím/trình đọc màn hình không bị mất vị trí.
function focusKey() {
  const a = document.activeElement; if (!a || a === document.body) return null;
  if (a.id) return '#' + a.id;
  for (const k of Object.keys(a.dataset)) return `[data-${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${a.dataset[k]}"]`;
  return null;
}
function render() {
  if (!state) { setup(); syncSettingsUI(); return; }
  const key = focusKey(), wasHome = state.homeMode;
  E.sync(state); homeModeToast(wasHome); save();
  state.phase === 'city' ? city() : farm();
  syncSettingsUI();
  if (key) document.querySelector(key)?.focus();
}

// ---------- Màn 1: hồ sơ ----------
function setup() {
  app.innerHTML = `<section class="hero"><h1>Bỏ phố về quê.</h1><p>Một hành trình từ đồng vốn đầu tiên đến nông trại của riêng bạn. Hãy lựa chọn nơi bắt đầu cuộc sống mới.</p></section>
  <div class="layout"><section class="panel"><h2>01 · Hồ sơ nhân vật</h2><form id="profile">
  <div class="pair"><div><label for="name">Họ tên (có thể dùng tên giả)</label><input id="name" name="name" maxlength="80" placeholder="Nguyễn Văn A" autocomplete="off"></div>
  <div><label for="nick">Tên nhân vật</label><input id="nick" name="nick" required maxlength="40" placeholder="Nông dân mới"></div></div>
  <label for="home">Quê quán</label><input id="home" name="home" maxlength="100" placeholder="Tỉnh / thành phố">
  <label for="current">Nơi đang sinh sống</label><input id="current" name="current" maxlength="100" placeholder="Hà Nội">
  <label for="job">Nghề nghiệp hiện tại</label><select id="job" name="job">${opts(E.jobs, (k, v) => v.name)}</select>
  <label for="region">Nơi muốn về quê</label><select id="region" name="region">${opts(E.regions, k => k)}</select>
  <div class="pair"><div><label for="capital">Vốn hiện có (VNĐ ảo)</label><input id="capital" name="capital" type="number" min="0" max="1000000000000" step="1000" value="500000000" required></div>
  <div><label for="area">Diện tích đất (m²)</label><input id="area" name="area" type="number" min="100" max="10000" value="200" required></div></div>
  <label for="speed">Tốc độ thời gian nông trại</label><select id="speed" name="speed"><option value="24">x24 – 1 giờ thực = 1 ngày game</option><option value="168">x168 – 1 giờ thực = 1 tuần game</option><option value="7">x7 – 1 giờ thực = 7 giờ game</option><option value="0.142857142857">1/7 – tỷ lệ gốc (rất chậm)</option></select>
  <label class="check"><input type="checkbox" id="dynamic" name="dynamic" checked> Đời sống động: sự kiện hàng tháng và giá chợ thay đổi theo ngày</label>
  <button class="wide">Bắt đầu hành trình →</button>
  <p class="muted">Thông tin chỉ lưu trên trình duyệt này. Không cần khai tài sản thật.</p></form></section>
  <section class="panel" id="preview" aria-live="polite"></section></div>`;
  const form = document.querySelector('#profile');
  document.querySelector('#job').value = 'driver';
  // Điền sẵn từ hồ sơ tài khoản (nếu đã đăng nhập)
  const acc = window.VQShell?.profile();
  if (acc) {
    const setv = (id, v) => { if (v) document.querySelector(id).value = v; };
    setv('#nick', acc.nick); setv('#name', acc.fullName); setv('#home', acc.hometown);
    if (acc.region && E.regions[acc.region]) document.querySelector('#region').value = acc.region;
  }
  const read = () => { const p = Object.fromEntries(new FormData(form)); return { ...p, capital: Number(p.capital), area: Number(p.area), speed: Number(p.speed), dynamic: !!p.dynamic }; };
  function preview() {
    const p = read(), r = E.regions[p.region], q = E.plan(p), c = E.crops[r.crop];
    document.querySelector('#preview').innerHTML = `<span class="tag">${r.icon} ${esc(p.region)}</span><h2 style="margin-top:12px">${esc(r.landmark)}</h2>
    <p class="muted">${esc(r.specialty)} · Đặc sản trồng được: ${c.icon} ${esc(c.name)} (cấp 2) · Giá đất giả định ${money(q.price)}/m²</p>
    ${line('Mua đất', money(q.land))}${line('Nhà ở', money(E.fixed.house))}${line('Chuồng gà', money(E.fixed.coop))}${line('Đầu tư khác và dự phòng', money(q.total - q.land - E.fixed.house - E.fixed.coop))}
    <p class="muted">Tổng vốn cần</p><div class="metric">${money(q.total)}</div>
    ${line('Còn thiếu', money(q.short))}${line('Tích lũy/tháng', money(q.saving))}
    ${line('Thời gian tích lũy', q.months === null ? 'Không thể với nghề hiện tại' : q.months.toFixed(2) + ' tháng game (ước tính)')}
    ${line('Diện tích tối đa đủ vốn', q.maxArea + ' m²')}
    <div class="notice">Giá đất và thu nhập là dữ liệu giả lập, chưa xác minh thị trường. Diện tích tối thiểu 100 m² là quy tắc MVP, không phải quy định pháp lý. Ước tính chưa tính sự kiện đời sống.</div>`;
  }
  form.addEventListener('input', preview); form.addEventListener('change', preview);
  form.addEventListener('submit', ev => { ev.preventDefault(); if (!form.reportValidity()) return; state = E.create(read()); toast('Hành trình bắt đầu. Chúc ' + read().nick + ' sớm về quê!'); render(); });
  preview();
}

// ---------- Khung chung ----------
function topBar(title, sub) {
  return `<section class="hero"><span class="tag" style="align-self:flex-start">${state.phase === 'city' ? 'CHƯƠNG 1 · BỎ PHỐ' : 'CHƯƠNG 2 · VỀ QUÊ'}</span><h1>${title}</h1><p>${sub}</p>${state.phase === 'city' ? '' : '<a class="play3d" href="proto/3d.html?play=1" onclick="try{save()}catch(e){}">🎮 Vào nông trại 3D</a>'}</section>
  <div class="stats"><div class="stat"><small>Tiền mặt</small><b class="${state.cash < 0 ? 'danger' : ''}">${money(state.cash)}</b>${state.debt > 0 ? `<small class="danger">Nợ: ${money(state.debt)}</small>` : ''}</div>
  <div class="stat"><small>Thời gian game</small><b id="clock">${clock()}</b></div>
  <div class="stat"><small>Điểm đến</small><b>${esc(state.profile.region)}</b></div></div>`;
}
function ledger() {
  return `<details><summary>Sổ giao dịch (${state.ledger.length})</summary><div class="ledger">${state.ledger.map(x => line(esc(x.label), `<span class="${x.amount < 0 ? 'danger' : 'good'}">${x.amount > 0 ? '+' : ''}${money(x.amount)}</span>`)).join('') || '<p class="muted">Chưa có giao dịch.</p>'}</div></details>`;
}

// ---------- Màn 2: thành phố ----------
function city() {
  const p = E.plan({ ...state.profile, capital: state.cash, job: state.job }, state.perks), j = E.jobs[state.job], r = E.regions[state.profile.region];
  const debt = state.debt || 0, living = state.homeMode ? j.living * 0.5 : j.living, saving = j.gross - j.cost - living;
  const totalNeed = p.total + debt, short = Math.max(0, totalNeed - state.cash);
  const months = short === 0 ? 0 : saving > 0 ? short / saving : null;
  const pct = Math.max(0, Math.min(100, state.cash / totalNeed * 100)), ev = state.event && E.events[state.event];
  const perks = [state.perks.discount ? `Giảm ${money(state.perks.discount)} phí giao dịch` : '', state.perks.farmXp ? `+${state.perks.farmXp} XP nông trại` : ''].filter(Boolean);
  app.innerHTML = topBar('Giấc mơ về quê', `Chào ${esc(state.profile.nick)}! Hãy chuẩn bị tài chính để xây dựng nông trại tại ${esc(state.profile.region)}.`) +
  (ev ? `<section class="panel event" role="alertdialog" aria-labelledby="evTitle" aria-describedby="evText"><span class="tag">Sự kiện cuối tháng ${state.workDays / 30}</span>
    <h2 id="evTitle" style="margin-top:10px">${esc(ev.title)}</h2><p id="evText" class="muted">${esc(ev.text)}</p>
    <div class="actions">${ev.choices.map((c, i) => `<button data-choose="${i}" class="${i ? 'secondary' : ''}">${esc(c.label)}${c.cash ? ` (${c.cash > 0 ? '+' : ''}${money(c.cash)})` : ''}</button>`).join('')}</div></section>` : '') +
  `<div class="layout"><section class="panel"><h2>💼 Những ngày bôn ba</h2>
  <label for="jobChange">Công việc</label><select id="jobChange" ${ev ? 'disabled' : ''}>${opts(E.jobs, (k, v) => v.name)}</select>
  ${line('Thu nhập / tháng', money(j.gross))}${line('Chi phí nghề / tháng', money(j.cost))}${line('Sinh hoạt / tháng', state.homeMode ? `${money(living)} <small class="good">(50% · ở với bố mẹ)</small>` : money(living))}${line('Tích lũy / tháng', `<span class="${saving < 0 ? 'danger' : ''}">${money(saving)}</span>`)}
  <div class="actions"><button data-work="1" ${ev ? 'disabled' : ''}>Làm 1 ngày</button><button data-work="7" class="secondary" ${ev ? 'disabled' : ''}>Tua 1 tuần</button><button data-work="30" class="secondary" ${ev ? 'disabled' : ''}>Tua 1 tháng</button>
  <button id="workUntil" class="gold" ${ev || short === 0 || saving <= 0 ? 'disabled' : ''}>Làm đến khi đủ vốn</button></div>
  ${state.homeMode ? `<div class="notice danger">🏠 <b>Tạm về ở với bố mẹ</b>: Nợ người thân ${money(debt)} (vượt 50 triệu), sinh hoạt giảm 50% đến khi trả hết nợ. Mỗi ngày có thu nhập ròng dương tự trích 30% trả nợ.</div>`
    : debt > 0 ? `<div class="notice">🤝 Đang nợ người thân <b>${money(debt)}</b>. Mỗi ngày có thu nhập ròng dương sẽ tự trích 30% để trả nợ.</div>` : ''}
  <p class="muted">Mỗi tháng game có 30 ngày, 26 ngày làm việc. Các nút tua là thao tác chủ động; không tự kiếm tiền khi đóng trình duyệt. ${state.profile.dynamic ? '“Làm đến khi đủ vốn” sẽ dừng lại khi có sự kiện cần bạn quyết định.' : ''}</p>${ledger()}</section>
  <section class="panel"><span class="tag">${r.icon} ${esc(r.landmark)}</span><h2 style="margin-top:12px">Kế hoạch về quê</h2>
  <label for="areaChange">Diện tích mục tiêu (m²)</label><input id="areaChange" type="number" min="100" max="10000" value="${state.profile.area}">
  <button id="changeArea" class="secondary wide">Cập nhật diện tích</button>
  ${line('Mua đất', money(p.land))}${line('Đầu tư cố định + dự phòng', money(p.total - p.land))}${p.discount ? line('Trong đó giảm phí giao dịch', '−' + money(p.discount)) : ''}${debt > 0 ? line('Trả nợ người thân', money(debt)) : ''}${line('Tổng vốn cần', money(totalNeed))}${line('Còn thiếu', money(short))}
  <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct.toFixed(0)}" aria-label="Tiến độ tích lũy"><i style="width:${pct}%"></i></div><b>${pct.toFixed(1)}% mục tiêu</b>
  ${line('Thời gian lao động còn lại', months === null ? 'Không đủ thu nhập' : months.toFixed(2) + ' tháng game')}
  ${perks.length ? `<p class="muted">Hành trang: ${perks.map(esc).join(' · ')}</p>` : ''}
  <button id="buy" class="wide gold" ${short || !p.valid || ev ? 'disabled' : ''}>Mua đất · Về quê 🏡</button>
  <p class="muted">Quỹ dự phòng 30 triệu vẫn nằm trong tiền mặt sau giao dịch. Phiên bản này xây dựng tức thời.</p></section></div>` + cityScene();
  const jc = document.querySelector('#jobChange'); jc.value = state.job;
  jc.onchange = () => { state.job = jc.value; toast('Đã đổi nghề: ' + E.jobs[jc.value].name); render(); };
  document.querySelectorAll('[data-work]').forEach(b => b.onclick = () => { const wasHome = state.homeMode, c0 = state.cash; E.work(state, Number(b.dataset.work)); lastEarn = state.cash - c0; afterWork(wasHome); });
  document.querySelector('#workUntil').onclick = () => { const wasHome = state.homeMode, c0 = state.cash, d = E.work(state, 3650, { until: true }); lastEarn = state.cash - c0; toast('Đã làm việc ' + d + ' ngày.'); afterWork(wasHome); };
  document.querySelectorAll('[data-choose]').forEach(b => b.onclick = () => { const wasHome = state.homeMode; E.choose(state, Number(b.dataset.choose)); homeModeToast(wasHome); render(); document.querySelector('#workUntil')?.focus(); });
  document.querySelector('#changeArea').onclick = () => { const el = document.querySelector('#areaChange'); if (el.reportValidity() && Number.isInteger(Number(el.value))) { state.profile.area = Number(el.value); toast('Đã cập nhật diện tích ' + el.value + ' m²'); render(); } };
  document.querySelector('#buy').onclick = () => { if (confirm('Xác nhận mua đất, xây dựng và chuyển sang nông trại?')) { if (act(E.buy(state), 'Chào mừng về quê! Nông trại đã sẵn sàng.', 'Chưa đủ điều kiện mua.')) window.scrollTo(0, 0); render(); } };
}
// ---------- Chương 1 · Bỏ phố: cảnh thành phố động theo nghề ----------
let lastEarn = 0;
function cityScene() {
  const g = window.VQShell?.profile()?.gender === 'f' ? 'f' : 'm', face = `assets/ui/face-${g}.webp`, body = `assets/ui/avatar-${g}.webp`;
  const job = E.jobs[state.job] ? state.job : 'none', day = state.workDays || 0;
  const seed = n => { let x = Math.sin(n * 99.13) * 1e4; return x - Math.floor(x); };
  const towers = k => Array.from({ length: 22 }, (_, i) => `<i style="height:${(35 + seed(i + k) * 60).toFixed(0)}%;width:${(5 + seed(i * 3 + k) * 4).toFixed(1)}%"></i>`).join('');
  const props = {
    driver: `<div class="car"><div class="cab"><img src="${face}" alt=""></div><div class="carbody"></div><b class="wh w1"></b><b class="wh w2"></b><span class="lamp"></span></div>`,
    shipper: `<div class="bike"><div class="box">📦</div><img class="rider" src="${face}" alt=""><div class="frame"></div><b class="wh w1"></b><b class="wh w2"></b></div>`,
    office: `<div class="desk"><img class="sitter" src="${face}" alt=""><div class="pc"><span></span><span></span><span></span></div><div class="table"></div><div class="mug">☕</div></div>`,
    developer: `<div class="desk dev"><img class="sitter" src="${face}" alt=""><div class="pc"><span></span><span></span><span></span><span></span></div><div class="table"></div><div class="mug">☕</div></div>`,
    worker: `<div class="factory"><div class="belt"><i>📦</i><i>📦</i><i>📦</i></div><b class="gear g1">⚙️</b><b class="gear g2">⚙️</b><img class="stand" src="${body}" alt=""></div>`,
    teacher: `<div class="board"><p>Bài hôm nay: <span>Tiết kiệm từng đồng</span></p></div><img class="stand teach" src="${body}" alt="">`,
    business: `<div class="stall"><div class="awning"></div><div class="goods">🍊🥬🍅🧺</div><b class="coin c1">🪙</b><b class="coin c2">🪙</b></div><img class="stand sell" src="${body}" alt="">`,
    none: `<img class="stand seek" src="${body}" alt=""><div class="sign">Tìm việc</div>`
  };
  const moving = job === 'driver' || job === 'shipper' || job === 'none';
  const earn = lastEarn; lastEarn = 0;
  return `<section class="cityscene job-${job}${moving ? ' moving' : ''}" aria-label="Cảnh: ${esc(E.jobs[job].name)} ở thành phố">
    <div class="cs-sky"></div><div class="cs-moon"></div>
    <div class="cs-far"><div class="strip">${towers(1)}</div><div class="strip">${towers(1)}</div></div>
    <div class="cs-near"><div class="strip">${towers(7)}</div><div class="strip">${towers(7)}</div></div>
    <div class="cs-road"><div class="dash"></div></div>
    <div class="cs-prop">${props[job]}</div>
    ${earn ? `<div class="cs-earn ${earn < 0 ? 'neg' : ''}">${earn > 0 ? '+' : ''}${money(earn)}</div>` : ''}
    <div class="cs-cap"><b>Chương 1 · Bỏ phố</b><span>${esc(E.jobs[job].name)} · đã làm ${day} ngày ở thành phố</span></div>
  </section>`;
}
function homeModeToast(wasHome) {
  if (!wasHome && state.homeMode) toast('Tạm về ở với bố mẹ (nợ vượt 50 triệu, sinh hoạt giảm 50%).', 'warn');
  else if (wasHome && !state.homeMode) toast('Đã trả hết nợ! Kết thúc chế độ ở với bố mẹ.');
}
function afterWork(wasHome) {
  homeModeToast(wasHome);
  render();
  if (state.event) { toast('Có sự kiện mới cần bạn quyết định.', 'warn'); document.querySelector('[data-choose="0"]')?.focus(); }
}

// ---------- Màn 3: nông trại ----------
function farm() {
  // Nông trại hiển thị bằng cảnh 3D; bảng quản lý dạng chữ chỉ mở khi có ?classic=1
  if (location.hash.startsWith('#/choi') && !/[?&]classic=1/.test(location.search)) { save(); location.replace('proto/3d.html?play=1'); return; }
  const f = state.farm, r = E.regions[state.profile.region], lv = E.levelInfo(f.xp);
  const cap = E.PLOT_CAP[lv.level - 1], henCap = E.HEN_CAP[lv.level - 1];
  const growable = Object.entries(E.crops).filter(([k, c]) => !c.region || c.region === state.profile.region);
  if (!E.canGrow(state, selected)) selected = 'mustard';
  const lvPct = lv.next ? (f.xp - lv.from) / (lv.next - lv.from) * 100 : 100;
  const plot = (p, i) => {
    const c = p && E.crops[p.crop], ready = p && p.ready !== null && state.gameMs >= p.ready;
    const stage = !p ? '🟫' : ready ? c.icon : p.ready === null ? '🌰' : '🌱';
    const label = !p ? 'Ô đất ' + (i + 1) + ' trống' : c.name + (ready ? ' đã chín' : p.ready === null ? ' cần tưới' : ' đang lớn');
    const btn = !p ? `<button data-plant="${i}" aria-label="Gieo ${esc(E.crops[selected].name)} vào ô ${i + 1}">Gieo hạt</button>`
      : p.ready === null ? `<button data-water="${i}" aria-label="Tưới ô ${i + 1}">Tưới nước</button>`
      : ready ? `<button data-harvest="${i}" class="gold" aria-label="Thu hoạch ô ${i + 1}">Thu hoạch</button>`
      : `<small data-until="${p.ready}">${duration(p.ready - state.gameMs)}</small>`;
    return `<div class="plot ${ready ? 'ready' : ''}" role="group" aria-label="${esc(label)}"><span class="emoji" aria-hidden="true">${stage}</span><small>${p ? esc(c.name) : 'Ô đất ' + (i + 1)}</small>${btn}</div>`;
  };
  const inv = Object.entries(f.inventory).filter(([k, n]) => n > 0 || k === 'egg' || !E.crops[k]?.region);
  app.innerHTML = topBar('Nông trại của ' + esc(state.profile.nick), `Cuộc sống mới tại ${esc(state.profile.region)} · ${state.profile.area} m²`) +
  `<section class="panel level"><div><b>Cấp ${lv.level}</b> · ${f.xp} XP${lv.next ? ' / ' + lv.next : ' (tối đa)'}</div>
  <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${lvPct.toFixed(0)}" aria-label="Kinh nghiệm"><i style="width:${lvPct}%"></i></div>
  <small class="muted">${lv.level < 2 ? 'Cấp 2: mở đặc sản ' + E.crops[r.crop].icon + ' ' + esc(E.crops[r.crop].name) + ' và khai hoang tới 9 ô.' : lv.level < 3 ? 'Cấp 3: khai hoang tới 12 ô, nuôi tới 6 gà mái.' : 'Tiếp tục mở rộng nông trại.'}</small></section>
  <div class="layout"><section class="panel"><h2>🌱 Vườn của bạn</h2><div class="farm"><div class="farmtop"><span class="house" aria-hidden="true">🏡</span><div class="landmark"><span aria-hidden="true">${r.icon}</span>${esc(r.landmark)} · cảnh quan minh họa</div></div>
  <div class="plots">${f.plots.map(plot).join('')}</div></div>
  <label for="seed">Hạt giống đang chọn</label><select id="seed">${growable.map(([k, c]) => `<option value="${k}" ${E.canGrow(state, k) ? '' : 'disabled'}>${c.icon} ${esc(c.name)} · ${f.seeds[k] || 0} hạt · ${c.hours} giờ game${E.canGrow(state, k) ? '' : ' (mở ở cấp ' + c.level + ')'}</option>`).join('')}</select>
  <div class="actions"><button id="expand" class="secondary" ${f.plots.length >= cap || state.cash < E.PLOT_COST ? 'disabled' : ''}>Khai hoang ô mới (${money(E.PLOT_COST)}) · ${f.plots.length}/${cap}</button>
  <button id="skip" class="secondary">Thử nghiệm: tua 1 ngày game</button></div>
  <p class="muted">Tốc độ ${speedLabel(state.speed)}. Cây bắt đầu lớn sau lần tưới đầu tiên. Thời gian tiến triển khi rời game, tối đa 7 ngày thực mỗi lần mở lại.</p></section>
  <div><section class="panel"><h2>🐔 Chuồng gà</h2>${line('Gà mái', f.chickens + ' / ' + henCap + ' con')}${line('Thức ăn', f.feed + ' phần')}
  ${line('Trạng thái', f.eggReady === null ? 'Cần cho ăn' : `<span data-until="${f.eggReady}">${duration(f.eggReady - state.gameMs)}</span>`)}
  <div class="actions"><button id="feed" ${f.eggReady !== null || f.feed < f.chickens ? 'disabled' : ''}>Cho ăn</button><button id="eggs" class="gold" ${f.eggReady === null || f.eggReady > state.gameMs ? 'disabled' : ''}>Lấy trứng</button>
  <button data-stock="feed" class="secondary" ${state.cash < E.FEED_PACK.cost ? 'disabled' : ''}>Mua 10 phần (${money(E.FEED_PACK.cost)})</button>
  <button id="hen" class="secondary" ${f.chickens >= henCap || f.eggReady !== null || state.cash < E.HEN_COST ? 'disabled' : ''}>Mua gà mái (${money(E.HEN_COST)})</button></div></section>
  <section class="panel" style="margin-top:12px"><h2>🧺 Kho và chợ quê</h2>${state.profile.dynamic ? '<p class="muted">Giá chợ hôm nay (thay đổi mỗi ngày game):</p>' : ''}
  ${inv.map(([k, n]) => { const pr = E.priceOf(state, k), nm = k === 'egg' ? '🥚 Trứng' : E.crops[k].icon + ' ' + esc(E.crops[k].name); return `<div class="line"><span>${nm} · ${n} <small class="muted">(${money(pr)}/đv)</small></span><button data-sell="${k}" ${!n ? 'disabled' : ''}>Bán ${money(n * pr)}</button></div>`; }).join('')}
  <h3 style="margin-top:14px">Mua hạt giống</h3>${growable.filter(([k]) => E.canGrow(state, k)).map(([k, c]) => `<div class="line"><span>${c.icon} ${esc(c.name)} · 10 hạt</span><button data-stock="${k}" ${state.cash < c.seed * 10 ? 'disabled' : ''}>${money(c.seed * 10)}</button></div>`).join('')}
  ${ledger()}</section></div></div>`;
  const seed = document.querySelector('#seed'); seed.value = selected; seed.onchange = () => { selected = seed.value; render(); };
  const lvBefore = lv.level;
  const handlers = [
    ['plant', i => act(E.plant(state, Number(i), selected), null, 'Hết hạt ' + E.crops[selected].name + '. Hãy mua thêm ở chợ quê.')],
    ['water', i => act(E.water(state, Number(i)), 'Đã tưới. Cây bắt đầu lớn.')],
    ['harvest', i => act(E.harvest(state, Number(i)), 'Thu hoạch xong, đã cất vào kho.')],
    ['sell', k => act(E.sell(state, k), 'Đã bán ' + (k === 'egg' ? 'trứng' : E.crops[k].name) + '.')],
    ['stock', k => act(E.restock(state, k), 'Đã mua vật tư.', 'Không đủ tiền mua vật tư.')]
  ];
  for (const [attr, fn] of handlers) document.querySelectorAll(`[data-${attr}]`).forEach(b => b.onclick = () => { E.sync(state); fn(b.dataset[attr]); levelCheck(lvBefore); render(); });
  document.querySelector('#feed').onclick = () => { E.sync(state); act(E.feed(state), 'Gà đã ăn no. Trứng có sau 24 giờ game.'); render(); };
  document.querySelector('#eggs').onclick = () => { E.sync(state); act(E.eggs(state), 'Đã lấy ' + state.farm.chickens + ' quả trứng.'); levelCheck(lvBefore); render(); };
  document.querySelector('#expand').onclick = () => { act(E.expand(state), 'Đã khai hoang thêm một ô đất.'); render(); };
  document.querySelector('#hen').onclick = () => { act(E.buyHen(state), 'Chuồng có thêm một gà mái.'); render(); };
  document.querySelector('#skip').onclick = () => { state.gameMs += E.DAY; render(); };
}
function levelCheck(before) { const now = E.levelOf(state.farm.xp); if (now > before) toast('🎉 Lên cấp ' + now + '! Xem mở khóa mới ở thanh kinh nghiệm.'); }

// ---------- Đồng hồ sống: cập nhật mỗi giây, chỉ vẽ lại khi có mốc mới ----------
setInterval(() => {
  if (!state || state.phase !== 'farm' || document.hidden) return;
  E.sync(state);
  const c = document.querySelector('#clock'); if (c) c.textContent = clock();
  let crossed = false;
  document.querySelectorAll('[data-until]').forEach(el => { const left = Number(el.dataset.until) - state.gameMs; if (left <= 0) crossed = true; else { el.textContent = duration(left); el.title = realDuration(left); } });
  if (crossed) { toast('Có việc đã sẵn sàng trong nông trại.'); render(); }
}, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && state) render(); });

// ---------- Cài đặt & sao lưu save (DEV-01) ----------
const settingsBtn = document.querySelector('#settingsBtn');
const settingsDialog = document.querySelector('#settingsDialog');
const closeSettingsBtn = document.querySelector('#closeSettings');
const doneSettingsBtn = document.querySelector('#doneSettings');
const setSpeedEl = document.querySelector('#setSpeed');
const setDynamicEl = document.querySelector('#setDynamic');
const settingsNoStateNote = document.querySelector('#settingsNoStateNote');
const exportSaveBtn = document.querySelector('#exportSave');
const importBtn = document.querySelector('#importBtn');
const importFileEl = document.querySelector('#importFile');
const resetBtn = document.querySelector('#reset');

function matchSpeedOption(selectEl, speed) {
  const opt = [...selectEl.options].find(o => Math.abs(Number(o.value) - speed) < 1e-6);
  if (opt) selectEl.value = opt.value;
}
function syncSettingsUI() {
  const hasState = !!state;
  setSpeedEl.disabled = !hasState;
  setDynamicEl.disabled = !hasState;
  exportSaveBtn.disabled = !hasState;
  resetBtn.disabled = !hasState;
  settingsNoStateNote.hidden = hasState;
  if (hasState) {
    matchSpeedOption(setSpeedEl, state.speed);
    setDynamicEl.checked = !!state.profile.dynamic;
  }
}
function openSettings() {
  syncSettingsUI();
  if (typeof settingsDialog.showModal === 'function') {
    if (!settingsDialog.open) settingsDialog.showModal();
  } else {
    settingsDialog.setAttribute('open', '');
  }
  const firstFocus = state ? setSpeedEl : importBtn;
  firstFocus.focus();
}
function closeSettings() {
  if (typeof settingsDialog.close === 'function') {
    if (settingsDialog.open) settingsDialog.close();
  } else {
    settingsDialog.removeAttribute('open');
  }
  settingsBtn.focus();
}

settingsBtn.onclick = openSettings;
closeSettingsBtn.onclick = closeSettings;
doneSettingsBtn.onclick = closeSettings;
settingsDialog.addEventListener('cancel', ev => { ev.preventDefault(); closeSettings(); });
settingsDialog.addEventListener('click', ev => { if (ev.target === settingsDialog) closeSettings(); });
settingsDialog.addEventListener('keydown', ev => {
  if (ev.key === 'Escape') { ev.preventDefault(); closeSettings(); return; }
  if (ev.key !== 'Tab') return;
  const focusables = [...settingsDialog.querySelectorAll('button:not([disabled]), select:not([disabled]), input:not([disabled]):not([hidden])')].filter(el => el.getClientRects().length > 0);
  if (!focusables.length) return;
  const first = focusables[0], last = focusables[focusables.length - 1];
  if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
  else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
});

setSpeedEl.onchange = () => {
  if (!state) return;
  if (E.setSpeed(state, Number(setSpeedEl.value))) {
    save();
    toast('Đã đổi tốc độ: ' + speedLabel(state.speed));
    render();
  }
};
setDynamicEl.onchange = () => {
  if (!state) return;
  state.profile.dynamic = setDynamicEl.checked;
  save();
  toast(state.profile.dynamic ? 'Đã bật Đời sống động.' : 'Đã tắt Đời sống động.');
  render();
};
exportSaveBtn.onclick = () => {
  if (!state) { toast('Chưa có dữ liệu chơi để xuất.', 'warn'); return; }
  E.sync(state); save();
  const d = new Date();
  const dayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const filename = `veque-save-${dayStr}.json`;
  const blob = new Blob([JSON.stringify(state)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Đã xuất save: ' + filename);
};
importBtn.onclick = () => importFileEl.click();
importFileEl.onchange = async () => {
  const file = importFileEl.files?.[0];
  importFileEl.value = '';
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    toast('File save quá lớn hoặc không hợp lệ.', 'warn');
    return;
  }
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const migrated = E.migrate(parsed);
    if (!migrated) {
      toast('File save không hợp lệ. Tiến trình hiện tại được giữ nguyên.', 'warn');
      return;
    }
    state = migrated;
    E.sync(state);
    save();
    toast('Đã nhập save thành công.');
    closeSettings();
    render();
  } catch (e) {
    toast('Không đọc được file JSON. Tiến trình hiện tại được giữ nguyên.', 'warn');
  }
};
resetBtn.onclick = () => {
  if (!state) return;
  if (confirm('Xóa tiến trình trên thiết bị này và chơi lại?')) {
    state = null;
    try { localStorage.removeItem(KEY); } catch (e) { }
    closeSettings();
    toast('Đã xóa tiến trình. Bắt đầu hành trình mới.');
    render();
  }
};
window.addEventListener('beforeunload', () => { if (state) { E.sync(state); save(); } });
state = load(); if (state) E.sync(state);
render();
