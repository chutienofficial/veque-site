/* VỀ QUÊ — engine v0.2 (UMD: chạy trong trình duyệt và Node).
 * Logic thuần, không đụng DOM. Mọi số tiền là số nguyên VNĐ ảo; giá là giả lập.
 * Thay đổi so với 0.1 được ghi trong docs/GDD.md mục 11 "Nhật ký thay đổi so với 0.1". */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VeQue = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const DAY = 86400000, HOUR = 3600000, VERSION = 2;

  // ---------- Dữ liệu (giả lập, chưa kiểm chứng thị trường) ----------
  const regions = {
    'Phú Thọ': { landmark: 'Đền Hùng', price: 3000000, specialty: 'Chè, bưởi, gà đồi', icon: '⛩️', crop: 'tea' },
    'Ninh Bình': { landmark: 'Chùa Bái Đính', price: 3200000, specialty: 'Lúa, dê, du lịch', icon: '🏯', crop: 'rice' },
    'Hà Nội': { landmark: 'Núi Ba Vì', price: 4500000, specialty: 'Rau, gà đồi', icon: '⛰️', crop: 'sweetpotato' },
    'Sơn La': { landmark: 'Đồi chè Mộc Châu', price: 1800000, specialty: 'Chè, bò sữa', icon: '🍃', crop: 'hmongmustard' },
    'Lâm Đồng': { landmark: 'Nông trại Đà Lạt', price: 3500000, specialty: 'Rau, hoa', icon: '🌼', crop: 'strawberry' },
    'Đồng Tháp': { landmark: 'Đồng sen', price: 2000000, specialty: 'Sen, lúa, cá', icon: '🪷', crop: 'lotus' }
  };
  const jobs = {
    office: { name: 'Nhân viên văn phòng', gross: 12000000, cost: 500000, living: 6000000 },
    worker: { name: 'Công nhân', gross: 10000000, cost: 500000, living: 5000000 },
    driver: { name: 'Lái xe dịch vụ', gross: 26000000, cost: 10400000, living: 6000000 },
    shipper: { name: 'Giao hàng', gross: 14000000, cost: 3000000, living: 5000000 },
    teacher: { name: 'Giáo viên', gross: 14000000, cost: 1000000, living: 6000000 },
    developer: { name: 'Lập trình viên', gross: 25000000, cost: 1000000, living: 7000000 },
    business: { name: 'Kinh doanh tự do', gross: 35000000, cost: 17000000, living: 7000000 },
    none: { name: 'Chưa có việc làm', gross: 0, cost: 0, living: 5000000 }
  };
  // hours = giờ game (thời gian nén gameplay). level = cấp mở khóa. region = chỉ trồng được ở vùng đó.
  const crops = {
    mustard: { name: 'Rau cải', icon: '🥬', seed: 5000, sell: 18000, hours: 72, xp: 10, level: 1 },
    carrot: { name: 'Cà rốt', icon: '🥕', seed: 6000, sell: 24000, hours: 120, xp: 15, level: 1 },
    tomato: { name: 'Cà chua', icon: '🍅', seed: 8000, sell: 35000, hours: 168, xp: 20, level: 1 },
    // Đặc sản vùng: lời/giờ ≈ 208 đ, nhỉnh hơn rau thường để tạo bản sắc nhưng không lấn át.
    tea: { name: 'Chè búp', icon: '🍵', seed: 10000, sell: 45000, hours: 168, xp: 25, level: 2, region: 'Phú Thọ' },
    rice: { name: 'Lúa nếp', icon: '🌾', seed: 6000, sell: 36000, hours: 144, xp: 25, level: 2, region: 'Ninh Bình' },
    sweetpotato: { name: 'Khoai lang', icon: '🍠', seed: 5000, sell: 30000, hours: 120, xp: 25, level: 2, region: 'Hà Nội' },
    hmongmustard: { name: 'Cải mèo', icon: '🥬', seed: 4000, sell: 19000, hours: 72, xp: 25, level: 2, region: 'Sơn La' },
    strawberry: { name: 'Dâu tây', icon: '🍓', seed: 12000, sell: 62000, hours: 240, xp: 25, level: 2, region: 'Lâm Đồng' },
    lotus: { name: 'Sen', icon: '🪷', seed: 8000, sell: 58000, hours: 240, xp: 25, level: 2, region: 'Đồng Tháp' }
  };
  const EGG_PRICE = 4000;
  // 0.1: 10 phần = 50.000 đ → mỗi quả trứng lỗ 1.000 đ. 0.2: 20.000 đ (2.000 đ/phần) để chăn nuôi có lãi nhỏ.
  const FEED_PACK = { qty: 10, cost: 20000 };
  const fixed = { house: 200000000, coop: 50000000, utilities: 15000000, fence: 10000000, tools: 5000000, seeds: 2000000, chickens: 3000000, feed: 5000000, transaction: 10000000, reserve: 30000000 };
  const sum = Object.values(fixed).reduce((a, b) => a + b, 0);
  const LEVELS = [0, 100, 300, 600, 1000, 1500, 2200, 3000]; // XP cần cho cấp 1..8
  const PLOT_CAP = [6, 9, 12, 12, 15, 15, 18, 18]; // số ô tối đa theo cấp
  const PLOT_COST = 200000, HEN_COST = 150000, HEN_CAP = [2, 2, 6, 6, 10, 10, 12, 12];

  // Sự kiện đời sống ở Chương 1 (chỉ bật khi profile.dynamic). Mỗi lựa chọn: cash, perk tùy chọn.
  const events = {
    overtime: { title: 'Sếp đề nghị tăng ca cuối tuần', text: 'Có thêm thu nhập nhưng mất mấy ngày nghỉ.', choices: [{ label: 'Nhận tăng ca', cash: 2000000 }, { label: 'Từ chối, nghỉ ngơi', cash: 0 }] },
    phone: { title: 'Điện thoại bị hỏng', text: 'Không có điện thoại thì khó làm việc.', choices: [{ label: 'Mua máy mới', cash: -3000000 }, { label: 'Sửa lại máy cũ', cash: -800000 }] },
    wedding: { title: 'Đám cưới bạn thân', text: 'Bạn thời đại học mời cưới ở quê.', choices: [{ label: 'Về dự, mừng 1 triệu', cash: -1500000 }, { label: 'Gửi mừng 500 nghìn', cash: -500000 }] },
    course: { title: 'Khóa học nông nghiệp cuối tuần', text: 'Học kỹ thuật trồng rau và nuôi gà. Kinh nghiệm sẽ theo bạn về quê.', choices: [{ label: 'Đăng ký học (+150 XP nông trại)', cash: -2000000, perk: { farmXp: 150 } }, { label: 'Để sau', cash: 0 }] },
    visit: { title: 'Về thăm bố mẹ', text: 'Tiện thể đi xem đất, quen người môi giới uy tín trong làng.', choices: [{ label: 'Về thăm (giảm 5 triệu phí giao dịch)', cash: -1000000, perk: { discount: 5000000 } }, { label: 'Gọi video hỏi thăm', cash: 0 }] },
    bonus: { title: 'Thưởng hoàn thành dự án', text: 'Công sức mấy tháng qua được ghi nhận.', choices: [{ label: 'Nhận thưởng', cash: 3000000 }] },
    sick: { title: 'Ốm vặt', text: 'Thời tiết thay đổi, bạn bị cảm.', choices: [{ label: 'Đi khám', cash: -800000 }, { label: 'Tự mua thuốc', cash: -300000 }] },
    sellold: { title: 'Dọn phòng trọ', text: 'Nhiều đồ cũ không dùng tới.', choices: [{ label: 'Bán đồ cũ', cash: 1200000 }, { label: 'Tặng người cần', cash: 0 }] }
  };
  const eventKeys = Object.keys(events);

  // ---------- Tiện ích ----------
  function hash(...parts) { // FNV-1a 32 bit, ổn định giữa trình duyệt và Node
    let h = 2166136261;
    for (const ch of parts.join('|')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  const rand01 = (...parts) => hash(...parts) / 4294967296;
  function entry(s, label, amount) { s.ledger.unshift({ label, amount, at: s.gameMs }); s.ledger = s.ledger.slice(0, 100); }
  const dayOf = s => Math.floor(s.gameMs / DAY);
  function levelOf(xp) { let l = 1; while (l < LEVELS.length && xp >= LEVELS[l]) l++; return l; }
  function levelInfo(xp) { const level = levelOf(xp); return { level, xp, from: LEVELS[level - 1], next: LEVELS[level] ?? null }; }

  // ---------- Chương 1: hồ sơ, dự toán, tích lũy ----------
  function plan(p, perks = {}) {
    const price = regions[p.region].price, area = Number(p.area), land = price * area;
    const discount = Math.min(perks.discount || 0, fixed.transaction);
    const total = land + sum - discount, short = Math.max(0, total - p.capital), j = jobs[p.job];
    const saving = j.gross - j.cost - j.living;
    return { price, land, discount, total, short, saving, months: short === 0 ? 0 : saving > 0 ? short / saving : null, maxArea: Math.max(0, Math.floor((p.capital - (sum - discount)) / price)), valid: area >= 100 };
  }
  function create(p, now = Date.now()) {
    return { version: VERSION, profile: { ...p }, cash: p.capital, phase: 'city', gameMs: 0, lastReal: now, speed: p.speed || 24, job: p.job, workRemainder: 0, workDays: 0, ledger: [], farm: null, seed: hash(p.nick, p.region, now), event: null, lastEvent: null, perks: {} };
  }
  function migrate(s) { // nâng save cũ lên schema hiện tại; trả null nếu không hợp lệ
    if (!s || typeof s !== 'object' || !s.profile) return null;
    if (s.version === 1) {
      s.version = 2; s.seed = hash(s.profile.nick, s.profile.region, s.lastReal); s.event = null; s.lastEvent = null; s.perks = {};
      s.profile.dynamic = false; // người chơi cũ giữ trải nghiệm 0.1 (giá cố định, không sự kiện)
    }
    if (s.version !== VERSION || !regions[s.profile.region] || !jobs[s.job]) return null;
    return s;
  }
  // Làm việc tối đa `days` ngày. Dừng sớm nếu có sự kiện cần chọn hoặc (opts.until) khi đủ vốn.
  function work(s, days, opts = {}) {
    if (s.phase !== 'city' || s.event || !Number.isFinite(days) || days <= 0) return 0;
    const j = jobs[s.job]; let done = 0, total = 0;
    for (let i = 0; i < days; i++) {
      const day = s.workDays % 30;
      const earned = day < 26 ? j.gross / 26 : 0, cost = day < 26 ? j.cost / 26 : 0;
      const net = earned - cost - j.living / 30 + s.workRemainder;
      const integer = Math.trunc(net);
      s.workRemainder = net - integer; s.cash += integer; s.workDays++; s.gameMs += DAY; done++; total += integer;
      if (s.workDays % 30 === 0) rollEvent(s);
      if (s.event) break;
      if (opts.until && s.cash >= plan({ ...s.profile, capital: s.cash, job: s.job }, s.perks).total) break;
    }
    if (done) entry(s, done === 1 ? 'Ngày ' + s.workDays + ' – thu nhập sau chi phí' : 'Làm việc ' + done + ' ngày (đến ngày ' + s.workDays + ')', total);
    return done;
  }
  function rollEvent(s) {
    if (!s.profile.dynamic) return;
    const month = s.workDays / 30;
    if (rand01(s.seed, 'ev?', month) >= 0.6) return; // khoảng 60% số tháng có sự kiện
    const pool = eventKeys.filter(k => k !== s.lastEvent);
    s.event = pool[hash(s.seed, 'ev', month) % pool.length];
  }
  function choose(s, idx) {
    const ev = events[s.event], c = ev?.choices[idx];
    if (!c) return false;
    if (c.cash) { s.cash += c.cash; entry(s, ev.title + ': ' + c.label, c.cash); }
    if (c.perk?.discount) s.perks.discount = Math.min(fixed.transaction, (s.perks.discount || 0) + c.perk.discount);
    if (c.perk?.farmXp) s.perks.farmXp = (s.perks.farmXp || 0) + c.perk.farmXp;
    s.lastEvent = s.event; s.event = null; return true;
  }
  function sync(s, now = Date.now()) {
    const elapsed = Math.max(0, now - s.lastReal);
    if (s.phase === 'farm') s.gameMs += Math.min(elapsed, 7 * DAY) * s.speed;
    s.lastReal = now; return s;
  }
  function buy(s) {
    if (s.phase !== 'city' || s.event) return false;
    const p = plan({ ...s.profile, capital: s.cash, job: s.job }, s.perks);
    if (!p.valid || s.cash < p.total) return false;
    const spend = p.total - fixed.reserve;
    s.cash -= spend; entry(s, 'Mua đất, xây nhà và đầu tư ban đầu', -spend);
    s.phase = 'farm';
    s.farm = { plots: Array.from({ length: 6 }, () => null), inventory: { mustard: 0, tomato: 0, carrot: 0, egg: 0 }, seeds: { mustard: 100, tomato: 100, carrot: 100 }, feed: 100, chickens: 2, eggReady: null, xp: s.perks?.farmXp || 0 };
    return true;
  }

  // ---------- Chương 2: nông trại ----------
  function canGrow(s, c) { const k = Object.hasOwn(crops, c) && crops[c]; return !!k && (!k.region || k.region === s.profile.region) && levelOf(s.farm.xp) >= k.level; }
  function plant(s, i, c) {
    const f = s.farm;
    if (!f || !Number.isInteger(i) || i < 0 || i >= f.plots.length || f.plots[i] || !canGrow(s, c) || !(f.seeds[c] > 0)) return false;
    f.seeds[c]--; f.plots[i] = { crop: c, ready: null }; return true;
  }
  function water(s, i) { const p = s.farm?.plots[i]; if (!p || p.ready !== null) return false; p.ready = s.gameMs + crops[p.crop].hours * HOUR; return true; }
  function harvest(s, i) {
    const f = s.farm, p = f?.plots[i];
    if (!p || p.ready === null || s.gameMs < p.ready) return false;
    f.inventory[p.crop] = (f.inventory[p.crop] || 0) + 1; f.plots[i] = null; f.xp += crops[p.crop].xp ?? 10; return true;
  }
  function feed(s) { const f = s.farm; if (!f || f.feed < f.chickens || f.eggReady !== null) return false; f.feed -= f.chickens; f.eggReady = s.gameMs + 24 * HOUR; return true; }
  function eggs(s) { const f = s.farm; if (!f || f.eggReady === null || s.gameMs < f.eggReady) return false; f.inventory.egg += f.chickens; f.eggReady = null; f.xp += 5; return true; }
  // Giá chợ: cố định khi tắt "đời sống động"; khi bật dao động 85–115% theo ngày game (tất định theo seed).
  function priceOf(s, k) {
    const base = k === 'egg' ? EGG_PRICE : (Object.hasOwn(crops, k) ? crops[k].sell : 0);
    if (!base) return 0;
    if (!s.profile.dynamic) return base;
    return Math.round(base * (0.85 + 0.3 * rand01(s.seed, 'mk', dayOf(s), k)) / 500) * 500;
  }
  function sell(s, k) {
    const f = s.farm;
    if (!f || !Object.hasOwn(f.inventory, k) || !f.inventory[k]) return false;
    const n = f.inventory[k], amount = n * priceOf(s, k);
    f.inventory[k] = 0; s.cash += amount; entry(s, 'Bán ' + n + ' ' + (k === 'egg' ? 'trứng' : crops[k].name), amount); return true;
  }
  function restock(s, k) {
    const f = s.farm; if (!f) return false;
    const isFeed = k === 'feed';
    if (!isFeed && !canGrow(s, k)) return false;
    const cost = isFeed ? FEED_PACK.cost : crops[k].seed * 10;
    if (s.cash < cost) return false;
    s.cash -= cost;
    if (isFeed) f.feed += FEED_PACK.qty; else f.seeds[k] = (f.seeds[k] || 0) + 10;
    entry(s, isFeed ? 'Mua 10 phần cám' : 'Mua 10 hạt ' + crops[k].name, -cost); return true;
  }
  function expand(s) {
    const f = s.farm; if (!f) return false;
    if (f.plots.length >= PLOT_CAP[levelOf(f.xp) - 1] || s.cash < PLOT_COST) return false;
    s.cash -= PLOT_COST; f.plots.push(null); entry(s, 'Khai hoang thêm 1 ô đất', -PLOT_COST); return true;
  }
  function buyHen(s) {
    const f = s.farm; if (!f) return false;
    if (f.chickens >= HEN_CAP[levelOf(f.xp) - 1] || s.cash < HEN_COST || f.eggReady !== null) return false;
    s.cash -= HEN_COST; f.chickens++; entry(s, 'Mua thêm 1 gà mái', -HEN_COST); return true;
  }

  return { DAY, HOUR, VERSION, regions, jobs, crops, fixed, events, LEVELS, PLOT_CAP, PLOT_COST, HEN_CAP, HEN_COST, FEED_PACK, EGG_PRICE,
    plan, create, migrate, work, choose, sync, buy, canGrow, plant, water, harvest, feed, eggs, priceOf, sell, restock, expand, buyHen, levelOf, levelInfo, hash };
});
