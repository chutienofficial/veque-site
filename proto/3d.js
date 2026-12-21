import * as THREE from '../vendor/three-0.187.0.bundle.min.js';
import { OrbitControls, mergeGeometries, GLTFLoader } from '../vendor/three-0.187.0.bundle.min.js';

const E = window.VeQue;
// Chơi thật (?play=1): dùng save của tài khoản / khách ở game chính; không thì là bản thử riêng
const PLAY = /[?&]play=1/.test(location.search) && !!window.VQAuth;
const KEY = PLAY ? window.VQAuth.saveKey() : 'veque.proto.3d.v2';
const ME = PLAY ? (window.VQAuth.session()?.profile || null) : null;
const GRID = 12;
const HALF = GRID / 2;
const CROP_COLOR = {
  mustard: 0x6fbf4a,
  carrot: 0xf08a24,
  tomato: 0xe0443a,
  tea: 0x3f8f3a,
  rice: 0xe8c860,
  sweetpotato: 0xa0507a,
  hmongmustard: 0x5fae48,
  strawberry: 0xe2304a,
  lotus: 0xf2a0c0
};

const money = n => Math.round(n).toLocaleString('vi-VN') + ' đ';
const $ = s => document.querySelector(s);
const cellXZ = (gx, gy) => ({ x: gx + 0.5 - HALF, z: gy + 0.5 - HALF });
const plotCell = i => { const o = layout.plots[i]; return o ? { gx: o[0], gy: o[1] } : { gx: 3 + (i % 3), gy: 6 + Math.floor(i / 3) }; };

// ---------- State & Save ----------
function fresh() {
  const s = E.create({ nick: 'Bạn', region: 'Phú Thọ', job: 'driver', capital: 1000000000, area: 200, speed: 24, dynamic: false });
  E.buy(s);
  s.gameMs = 9 * E.HOUR; // bắt đầu lúc 09:00 sáng để thấy rõ cảnh ban ngày
  // Bản demo: 6 luống đã có rau ở các độ lớn khác nhau cho giống ảnh concept
  ['mustard', 'carrot', 'tomato', 'mustard', 'carrot', 'tomato'].forEach((c, i) => {
    if (E.plant(s, i, c) && i !== 4) { E.water(s, i); s.farm.plots[i].ready -= Math.round(E.crops[c].hours * E.HOUR * [1, 0.7, 0.5, 0.3, 0, 0.9][i]); }
  });
  return s;
}
let state = (() => {
  try {
    const loaded = E.migrate(JSON.parse(localStorage.getItem(KEY)));
    if (PLAY && !(loaded && loaded.phase === 'farm')) { location.replace('../#/choi'); throw new Error('chưa có nông trại'); }
    return loaded && loaded.phase === 'farm' ? loaded : fresh();
  } catch (e) {
    if (PLAY) throw e;
    return fresh();
  }
})();
E.sync(state);
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { } };
let selected = 'mustard';
// Quy hoạch (vị trí ô đất, cây, con vật do người chơi kéo thả) lưu riêng, không đụng save của engine
const LAYOUT_KEY = KEY + '.layout';
const layout = (() => { try { return JSON.parse(localStorage.getItem(LAYOUT_KEY)) || {}; } catch (e) { return {}; } })();
layout.plots = layout.plots || {}; layout.objs = layout.objs || {};
const saveLayout = () => { try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); } catch (e) { } };
const movables = []; // { id, obj, pick, kind: 'plot' | 'free', index, name }
function addMovable(id, obj, name) {
  const saved = layout.objs[id];
  if (saved) obj.position.set(saved[0], obj.position.y, saved[1]);
  movables.push({ id, obj, pick: obj, kind: 'free', name });
}

// ---------- Cài đặt chuyển động (DEV-3D-02) ----------
const MOTION_KEY = 'veque.proto.3d.motion';
const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let motionOn = (() => { try { const v = localStorage.getItem(MOTION_KEY); return v === null ? !prefersReduced : v === '1'; } catch (e) { return !prefersReduced; } })();
let lowMode = false; // tự bật khi fps < 30 trong 3 giây
const liveGameMs = () => state.gameMs + Math.max(0, Date.now() - state.lastReal) * state.speed;

// ---------- HUD & Tip ----------
let tipTimer;
function tip(msg) {
  const t = $('#tip');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

function hud() {
  const f = state.farm, d = Math.floor(state.gameMs / E.DAY), t = state.gameMs % E.DAY;
  $('#cash').textContent = money(state.cash);
  $('#clock').textContent = `Ngày ${d + 1} · ${String(Math.floor(t / E.HOUR)).padStart(2, '0')}:${String(Math.floor(t % E.HOUR / 60000)).padStart(2, '0')}`;
  $('#level').textContent = 'Cấp ' + E.levelOf(f.xp) + ' · ' + f.xp + ' XP';
  $('#feed').disabled = f.eggReady !== null || f.feed < f.chickens;
  $('#eggs').disabled = f.eggReady === null || state.gameMs < f.eggReady;
  const sel = $('#seed');
  sel.innerHTML = Object.entries(E.crops).filter(([k]) => E.canGrow(state, k)).map(([k, c]) => `<option value="${k}">${c.icon} ${c.name} · ${f.seeds[k] || 0} hạt</option>`).join('');
  if (!E.canGrow(state, selected)) selected = 'mustard';
  sel.value = selected;
  const c = E.crops[selected];
  $('#catIcon').src = CROP_ICON(selected);
  $('#catLabel').textContent = c.name + ' · ' + (f.seeds[selected] || 0) + ' hạt';
  if (!$('#catalog').hidden) renderCatalog();
}
let catKey = '';

// ---------- Danh mục cây trồng (ảnh chibi C7-01) ----------
const CROP_ICON = k => new URL('../assets/ui/crops/' + k + '.webp', import.meta.url).href;
function renderCatalog(force) {
  const f = state.farm, lv = E.levelOf(f.xp), region = state.profile.region;
  // chỉ vẽ lại khi có gì đổi (hud() chạy liên tục, vẽ lại mỗi lần sẽ làm nút bị thay giữa lúc bấm)
  const key = [selected, lv, region, JSON.stringify(f.seeds), Object.values(E.crops).map(c => state.cash >= c.seed * 10 ? 1 : 0).join(''), Object.keys(E.crops).map(k => E.priceOf(state, k)).join()].join('|');
  if (!force && key === catKey) return;
  catKey = key;
  $('#catCards').innerHTML = Object.entries(E.crops).map(([k, c]) => {
    const ok = E.canGrow(state, k);
    const why = ok ? '' : c.region && c.region !== region ? 'Chỉ trồng ở ' + c.region : 'Mở ở cấp ' + c.level + ' (bạn cấp ' + lv + ')';
    const days = c.hours / 24, price = E.priceOf ? E.priceOf(state, k) : c.sell;
    return `<div class="card${k === selected ? ' sel' : ''}${ok ? '' : ' lock'}">
      <img class="pic" src="${CROP_ICON(k)}" alt="">
      <h3>${c.name}</h3>
      <span class="tag${c.region ? ' sp' : ''}">${c.region ? 'Đặc sản ' + c.region : 'Trồng mọi vùng'}</span>
      <dl><dt>Thời gian lớn</dt><dd>${Number.isInteger(days) ? days : days.toFixed(1)} ngày game</dd>
      <dt>Giá hạt</dt><dd>${money(c.seed)}</dd><dt>Giá bán</dt><dd>${money(price)}</dd>
      <dt>Lãi mỗi ô</dt><dd>${money(price - c.seed)}</dd><dt>Kinh nghiệm</dt><dd>+${c.xp} XP</dd>
      <dt>Hạt đang có</dt><dd>${f.seeds[k] || 0}</dd></dl>
      ${why ? `<div class="why">🔒 ${why}</div>` : ''}
      <div class="acts"><button data-pick="${k}"${ok ? '' : ' disabled'}>${k === selected ? '✓ Đang chọn' : 'Chọn gieo'}</button>
      <button class="buy" data-buy="${k}"${ok && state.cash >= c.seed * 10 ? '' : ' disabled'}>Mua 10 hạt<br><small>${money(c.seed * 10)}</small></button></div>
    </div>`;
  }).join('');
}
function openCatalog() { renderCatalog(true); $('#catalog').hidden = false; $('#catClose').focus(); }
function closeCatalog() { $('#catalog').hidden = true; $('#catBtn').focus(); }
$('#catBtn').onclick = openCatalog;
$('#catClose').onclick = closeCatalog;
$('#catalog').addEventListener('click', e => {
  if (e.target.id === 'catalog') return closeCatalog();
  const pick = e.target.closest('[data-pick]'), buy = e.target.closest('[data-buy]');
  if (pick) { selected = pick.dataset.pick; hud(); tip('Đã chọn ' + E.crops[selected].name + ': chạm ô đất trống để gieo'); closeCatalog(); }
  if (buy) { const k = buy.dataset.buy; E.sync(state); if (E.restock(state, k)) { save(); tip('Đã mua 10 hạt ' + E.crops[k].name); } else tip('Không đủ tiền hoặc chưa mở khoá'); hud(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#catalog').hidden) closeCatalog(); });

// ---------- Three.js Scene & Renderer ----------
const container = $('#game');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa8d8f0);
scene.fog = new THREE.Fog(0xa8d8f0, 34, 80);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 120);
camera.position.set(7.8, 5.6, 14.2); // thấp hơn chút để thấy tranh phông chân trời

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minPolarAngle = THREE.MathUtils.degToRad(25);
controls.maxPolarAngle = THREE.MathUtils.degToRad(80);
controls.minDistance = 7;
controls.maxDistance = 40;
controls.target.set(-0.6, 1.0, 0.2);
controls.update();

// ---------- Lights (Ngày/Đêm theo gameMs % DAY) ----------
const hemiLight = new THREE.HemisphereLight(0xdff2ff, 0x6c8c50, 0.85);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff5de, 1.35);
sunLight.position.set(12, 18, 8);
sunLight.castShadow = true;
const shadowSize = window.innerWidth < 600 ? 1024 : 2048;
sunLight.shadow.mapSize.set(shadowSize, shadowSize);
sunLight.shadow.camera.near = 2;
sunLight.shadow.camera.far = 52;
sunLight.shadow.camera.left = -12;
sunLight.shadow.camera.right = 12;
sunLight.shadow.camera.top = 12;
sunLight.shadow.camera.bottom = -12;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

const windowGlowLight = new THREE.PointLight(0xffcb66, 0, 8, 1.6);
windowGlowLight.position.set(-2, 1.2, -2.4);
scene.add(windowGlowLight);

// ---------- Material & Batching Helpers ----------
const mat = (color, opts = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...opts });
const mats = {
  grass1: mat(0x8cc152),
  grass2: mat(0x84ba4b),
  outerGround: mat(0x7db347),
  dirtPath: mat(0xd99a5e),
  pondWall: mat(0x6f7f67),
  wallCream: mat(0xf2cf7e),
  roofRed: mat(0xc4573b),
  woodDark: mat(0x7d4a26),
  woodLight: mat(0xb88b58),
  thatch: mat(0xe8b44c),
  hay: mat(0xe5ad50),
  trunk: mat(0x7a5236),
  foliage1: mat(0x4a893c),
  foliage2: mat(0x65a84b),
  bamboo: mat(0x7ba748),
  teaHill1: mat(0x6fae45),
  teaHill2: mat(0x7dbb4f),
  teaRow: mat(0x3f8a34),
  stone: mat(0x9da39a),
  templeRed: mat(0xa84330),
  gold: mat(0xe5ad50),
  lilyPad: mat(0x4a954e),
  lotusPink: mat(0xf2a0c0),
  brick1: mat(0xd27a5c),
  brick2: mat(0xc56d50),
  brickBase: mat(0xa9553d),
  bambooFence: mat(0xd9b257),
  clay: mat(0x8a4f2e),
  rock: mat(0x9aa0a0),
  flowerY: mat(0xf5c518),
  flowerW: mat(0xfbfbf2),
  potTerra: mat(0xb86a3e),
  mountain: mat(0x8fb7a6),
  mountain2: mat(0xa5c7b8),
  fruit: mat(0xc9d64a),
  lanternM: new THREE.MeshBasicMaterial({ color: 0xffb13b }),
  windowLit: new THREE.MeshStandardMaterial({ color: 0x3b5f52, emissive: 0xffc857, emissiveIntensity: 0, roughness: 0.4, flatShading: true })
};

const swayers = [];
const fallbackMountains = [], farHills = new THREE.Group();
scene.add(farHills);
const codeTrees = [], codeBamboo = []; // cây dựng bằng code, ẩn đi khi model chibi nạp xong
// Nhà dựng bằng code nằm trong nhóm riêng; khi model GLB (Tripo) tải xong thì ẩn nhóm này
const houseGroup = new THREE.Group(), coopGroup = new THREE.Group(), hayGroup = new THREE.Group(), pomeloGroup = new THREE.Group();
scene.add(houseGroup, coopGroup, hayGroup, pomeloGroup);
const world = {};
const buckets = new Map();
const dummyObj = new THREE.Object3D();
function addStatic(material, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (g.attributes.uv) g.deleteAttribute('uv');
  dummyObj.position.set(x, y, z);
  dummyObj.rotation.set(rx, ry, rz);
  dummyObj.scale.set(sx, sy, sz);
  dummyObj.updateMatrix();
  g.applyMatrix4(dummyObj.matrix);
  if (!buckets.has(material)) buckets.set(material, []);
  buckets.get(material).push(g);
}
function flushStatic(cast = true, receive = true, parent = scene) {
  for (const [material, list] of buckets.entries()) {
    const merged = mergeGeometries(list, false);
    list.forEach(g => g.dispose());
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    parent.add(mesh);
  }
  buckets.clear();
}

// ---------- Build Static World ----------
function buildWorld() {
  // Nền mở rộng xung quanh
  const outerGeo = new THREE.CircleGeometry(36.5, 64);
  outerGeo.rotateX(-Math.PI / 2);
  addStatic(mats.outerGround, outerGeo, 0, -0.06, 0);

  // Lưới 12x12 ô mặt đất: cỏ, lối đất cam, sân gạch trước nhà
  const tileGeo = new THREE.BoxGeometry(1, 0.1, 1);
  for (let gx = 0; gx < GRID; gx++) {
    for (let gy = 0; gy < GRID; gy++) {
      const inPond = gx >= 8 && gx <= 10 && gy >= 1 && gy <= 2;
      if (inPond) { addStatic(mats.pondWall, tileGeo, gx + 0.5 - HALF, -0.14, gy + 0.5 - HALF); continue; }
      const isYard = gx >= 1 && gx <= 6 && gy >= 3 && gy <= 4;
      const isPath = (gy === 5 && gx < 8) || (gx === 6 && gy > 5) || (gx === 7 && gy >= 2 && gy <= 5) || (gx >= 2 && gx <= 5 && gy === 10);
      if (isYard) {
        // gạch lát 4 viên mỗi ô
        for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++)
          addStatic((a + b + gx + gy) % 2 ? mats.brick1 : mats.brick2, new THREE.BoxGeometry(0.47, 0.1, 0.47), gx - HALF + 0.25 + a * 0.5, -0.03, gy - HALF + 0.25 + b * 0.5);
        continue;
      }
      const m = isPath ? mats.dirtPath : ((gx + gy) % 2 ? mats.grass1 : mats.grass2);
      addStatic(m, tileGeo, gx + 0.5 - HALF, -0.05, gy + 0.5 - HALF);
    }
  }
  // Đá tảng quanh ao sen
  const rockGeo = new THREE.DodecahedronGeometry(0.28, 0);
  for (let k = 0; k < 14; k++) {
    const a = k / 14 * Math.PI * 2;
    addStatic(mats.rock, rockGeo, 3.5 + Math.cos(a) * 1.72, 0.08, -4 + Math.sin(a) * 1.18, k, k * 0.7, 0, 1 + (k % 3) * 0.15, 0.8, 1);
  }
  // Lá sen và hoa sen trên ao
  const padGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.03, 8);
  const lotusGeo = new THREE.ConeGeometry(0.12, 0.2, 6);
  [[2.7, -4.4], [3.8, -3.5], [4.4, -4.3], [3.2, -3.6], [2.6, -3.7], [4.1, -4.6]].forEach(([x, z], idx) => {
    addStatic(mats.lilyPad, padGeo, x, 0.01, z, 0, idx * 0.9, 0);
    if (idx % 2 === 0) addStatic(mats.lotusPink, lotusGeo, x + 0.04, 0.13, z);
  });

  // Hình lăng trụ mái dốc hai chiều (đỉnh mái hướng +Y, chiều dài dọc trục X)
  function makeGableGeo(w, d, h) {
    const hw = w / 2, hd = d / 2;
    const pos = new Float32Array([
      -hw, 0, hd,  hw, 0, hd,  hw, h, 0,   -hw, 0, hd,  hw, h, 0,  -hw, h, 0,
      hw, 0, -hd, -hw, 0, -hd, -hw, h, 0,   hw, 0, -hd, -hw, h, 0,   hw, h, 0,
      hw, 0, hd,   hw, 0, -hd,  hw, h, 0,   -hw, 0, -hd, -hw, 0, hd, -hw, h, 0
    ]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }
  world.makeGableGeo = makeGableGeo;

  flushStatic(true, true);
  // Nhà ngói 3 gian (theo model Tripo): nền gạch, hiên cột gỗ, vách gỗ 3 gian, tường hồi bít đốc vàng kem nhô trên mái
  const HX = -2, HZ = -3.6, BASE = 0.35, EAVE = 1.85, RIDGE_H = 1.1, RD = 3.4;
  addStatic(mats.brickBase, new THREE.BoxGeometry(4.4, BASE, 3.3), HX, BASE / 2, HZ + 0.05);
  for (let k = 0; k < 2; k++) addStatic(k ? mats.brick2 : mats.brick1, new THREE.BoxGeometry(4.42, 0.05, 0.02), HX, 0.1 + k * 0.13, HZ + 1.71);
  // Thân nhà phía sau + vách gỗ mặt tiền lùi vào trong hiên
  addStatic(mats.wallCream, new THREE.BoxGeometry(3.8, EAVE - BASE, 1.75), HX, (EAVE + BASE) / 2, HZ - 0.55);
  addStatic(mats.woodDark, new THREE.BoxGeometry(3.7, EAVE - BASE - 0.05, 0.06), HX, (EAVE + BASE) / 2, HZ + 0.33);
  const slat = new THREE.BoxGeometry(0.05, EAVE - BASE - 0.1, 0.05);
  for (let k = 0; k <= 12; k++) addStatic(mats.woodLight, slat, HX - 1.8 + k * 0.3, (EAVE + BASE) / 2, HZ + 0.37);
  [[-1.15, 0.7], [0, 0.85], [1.15, 0.7]].forEach(([dx, w]) => { // khung cửa 3 gian
    addStatic(mats.woodLight, new THREE.BoxGeometry(w + 0.12, 0.08, 0.08), HX + dx, BASE + 1.2, HZ + 0.39);
    addStatic(mats.woodLight, new THREE.BoxGeometry(w + 0.12, 0.06, 0.08), HX + dx, BASE + 0.35, HZ + 0.39);
  });
  addStatic(mats.woodDark, new THREE.BoxGeometry(0.78, 1.1, 0.04), HX, BASE + 0.55, HZ + 0.41);
  // Mái ngói đỏ phủ cả hiên, có lớp ngói nổi và bờ nóc
  addStatic(mats.roofRed, makeGableGeo(3.85, RD, RIDGE_H), HX, EAVE, HZ);
  const slope = Math.atan2(RIDGE_H, RD / 2), rakeLen = Math.hypot(RIDGE_H, RD / 2);
  for (let r = 0; r < 6; r++) {
    const t = (r + 0.5) / 6;
    [1, -1].forEach(sg => addStatic(mats.brickBase, new THREE.BoxGeometry(3.85, 0.05, 0.07), HX, EAVE + RIDGE_H * (1 - t) + 0.03, HZ + sg * RD / 2 * t));
  }
  addStatic(mats.wallCream, new THREE.BoxGeometry(3.9, 0.14, 0.18), HX, EAVE + RIDGE_H + 0.05, HZ);
  [-1, 1].forEach(sg => addStatic(mats.wallCream, new THREE.BoxGeometry(0.12, 0.22, 0.16), HX + sg * 1.9, EAVE + RIDGE_H + 0.18, HZ, 0, 0, -sg * 0.5));
  // Tường hồi hai đầu: tường đặc + đầu hồi tam giác nhô cao, viền trắng chạy theo mái, trụ vuông phía trước
  [-1, 1].forEach(sg => {
    const gx = HX + sg * 2.0;
    addStatic(mats.wallCream, new THREE.BoxGeometry(0.22, EAVE - BASE, RD), gx, (EAVE + BASE) / 2, HZ);
    addStatic(mats.wallCream, makeGableGeo(0.24, RD + 0.1, RIDGE_H + 0.15), gx, EAVE, HZ);
    [1, -1].forEach(f => addStatic(mats.flowerW, new THREE.BoxGeometry(0.3, 0.07, rakeLen + 0.1), gx, EAVE + (RIDGE_H + 0.15) / 2 + 0.03, HZ + f * RD / 4, f * slope));
    addStatic(mats.wallCream, new THREE.BoxGeometry(0.3, 2.0, 0.3), gx, BASE + 1.0, HZ + RD / 2 + 0.05);
    addStatic(mats.flowerW, new THREE.BoxGeometry(0.38, 0.08, 0.38), gx, BASE + 2.04, HZ + RD / 2 + 0.05);
    addStatic(mats.wallCream, new THREE.BoxGeometry(0.16, 0.3, 0.16), gx, BASE + 2.23, HZ + RD / 2 + 0.05);
    addStatic(mats.wallCream, new THREE.BoxGeometry(0.2, 0.35, 0.2), gx, EAVE + RIDGE_H + 0.32, HZ);
  });
  // Hàng cột gỗ hiên + xà ngang
  const pillarGeo = new THREE.CylinderGeometry(0.08, 0.09, EAVE - BASE, 6);
  [-1.3, -0.45, 0.45, 1.3].forEach(dx => addStatic(mats.woodDark, pillarGeo, HX + dx, (EAVE + BASE) / 2, HZ + 1.45));
  addStatic(mats.woodDark, new THREE.BoxGeometry(3.8, 0.12, 0.12), HX, EAVE - 0.08, HZ + 1.45);
  // Bậc thềm gạch giữa nhà, bệ gạch đặt chậu hoa hai bên
  [0, 1, 2].forEach(k => addStatic(k % 2 ? mats.brick2 : mats.brick1, new THREE.BoxGeometry(1.3, BASE - k * 0.11, 0.26), HX, (BASE - k * 0.11) / 2, HZ + 1.78 + k * 0.26));
  const pot = new THREE.CylinderGeometry(0.17, 0.12, 0.25, 8), bloom = new THREE.DodecahedronGeometry(0.22, 0);
  [-1.2, 1.2].forEach(dx => {
    addStatic(mats.brick1, new THREE.BoxGeometry(0.55, 0.35, 0.45), HX + dx, BASE + 0.17, HZ + 1.45 + 0.05 - 0.05);
    addStatic(mats.potTerra, pot, HX + dx, BASE + 0.47, HZ + 1.45);
    addStatic(mats.flowerY, bloom, HX + dx, BASE + 0.7, HZ + 1.45);
  });
  addStatic(mats.potTerra, pot, 0.1, 0.13, -1.6); addStatic(mats.flowerY, bloom, 0.1, 0.36, -1.6);
  // Chum vại đất nung bên trái hiên
  const jar = new THREE.SphereGeometry(0.32, 8, 6);
  [[-4.6, -1.9], [-4.15, -1.65]].forEach(([x, z], k) => { addStatic(mats.clay, jar, x, 0.32, z, 0, 0, 0, 1, 1.15 - k * 0.15, 1); addStatic(mats.clay, new THREE.CylinderGeometry(0.16, 0.2, 0.1, 8), x, 0.7 - k * 0.05, z); });
  world.lanterns = [[HX - 0.88, 1.55, HZ + 1.45], [HX + 0.88, 1.55, HZ + 1.45]];
  flushStatic(true, true, houseGroup);

  // Cây bưởi lớn cạnh nhà
  flushStatic(true, true);
  {
    const bx = -5.3, bz = -0.6;
    addStatic(mats.trunk, new THREE.CylinderGeometry(0.16, 0.26, 2.0, 7), bx, 1.0, bz, 0, 0, 0.08);
    [[0, 2.3, 0, 1.0], [0.6, 2.0, 0.3, 0.75], [-0.5, 2.1, -0.2, 0.8], [0.1, 2.8, 0.2, 0.7]].forEach(([x, y, z, sc], k) => addStatic(k % 2 ? mats.foliage2 : mats.foliage1, new THREE.DodecahedronGeometry(0.85, 0), bx + x, y, bz + z, k, k, 0, sc, sc * 0.85, sc));
    [[0.5, 1.75, 0.6], [-0.4, 1.8, 0.55], [0.2, 1.6, 0.8], [-0.7, 2.0, 0.2]].forEach(([x, y, z]) => addStatic(mats.fruit, new THREE.IcosahedronGeometry(0.15, 0), bx + x, y, bz + z));
  }
  flushStatic(true, true, pomeloGroup);

  // Hàng rào tre quanh nông trại (bỏ trống lối vào phía trước)
  const post = new THREE.CylinderGeometry(0.06, 0.06, 0.6, 6), rail = new THREE.CylinderGeometry(0.03, 0.03, 1, 5);
  const fenceLine = (x1, z1, x2, z2) => {
    const len = Math.hypot(x2 - x1, z2 - z1), n = Math.round(len / 0.8);
    for (let k = 0; k <= n; k++) addStatic(mats.bambooFence, post, x1 + (x2 - x1) * k / n, 0.3, z1 + (z2 - z1) * k / n);
    [0.22, 0.45].forEach(y => addStatic(mats.bambooFence, rail, (x1 + x2) / 2, y, (z1 + z2) / 2, 0, Math.atan2(-(z2 - z1), x2 - x1), Math.PI / 2, 1, len, 1));
  };
  fenceLine(-6, 6, -1.2, 6); fenceLine(1.6, 6, 6, 6); fenceLine(-6, -1.2, -6, 6); fenceLine(6, -2.4, 6, 6);
  // rào chuồng gà
  fenceLine(1.9, 2.0, 1.9, 3.0); fenceLine(1.9, 3.0, 4.1, 3.0); fenceLine(4.1, 2.0, 4.1, 3.0);

  // Bụi hoa trắng, vàng quanh ao và rào
  [[1.6, -2.7, 'W'], [5.4, -2.6, 'Y'], [-5.4, 2.2, 'W'], [-4.8, 5.4, 'Y'], [5.4, 5.2, 'W'], [-1.6, 5.4, 'W']].forEach(([x, z, c]) => {
    addStatic(mats.foliage2, new THREE.DodecahedronGeometry(0.32, 0), x, 0.2, z);
    for (let k = 0; k < 4; k++) addStatic(c === 'W' ? mats.flowerW : mats.flowerY, new THREE.OctahedronGeometry(0.07, 0), x + Math.cos(k * 1.6) * 0.22, 0.42, z + Math.sin(k * 1.6) * 0.22);
  });

  // Chuồng gà mái rơm có hiên
  flushStatic(true, true);
  addStatic(mats.woodLight, new THREE.BoxGeometry(1.7, 0.95, 1.5), 3, 0.48, 1);
  addStatic(mats.woodDark, new THREE.BoxGeometry(0.48, 0.55, 0.08), 3, 0.28, 1.76);
  [2.25, 3.75].forEach(x => addStatic(mats.woodDark, new THREE.BoxGeometry(0.08, 1.0, 0.08), x, 0.5, 1.95));
  addStatic(mats.thatch, makeGableGeo(2.2, 2.3, 0.8), 3, 0.95, 1.15);

  flushStatic(true, true, coopGroup);
  // Đống rơm
  addStatic(mats.hay, new THREE.CylinderGeometry(0.55, 0.72, 0.75, 8), 1.8, 0.38, 4.3);
  addStatic(mats.hay, new THREE.ConeGeometry(0.56, 0.55, 8), 1.8, 1.02, 4.3);
  flushStatic(true, true, hayGroup);

  // Cây xanh và bụi tre: nhóm riêng để đung đưa theo gió
  const trunkGeo = new THREE.CylinderGeometry(0.11, 0.16, 1.0, 6);
  const crownGeo1 = new THREE.DodecahedronGeometry(0.62, 0);
  const crownGeo2 = new THREE.DodecahedronGeometry(0.45, 0);
  const swayMesh = (parent, geo, m, x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) => {
    const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.scale.set(sx, sy, sz);
    o.castShadow = true; o.receiveShadow = true; parent.add(o); return o;
  };
  [[0, 2, 1.1], [0, 8, 1.0], [11, 10, 1.15], [11, 4, 0.95]].forEach(([gx, gy, sc], i) => {
    const p = cellXZ(gx, gy), g = new THREE.Group();
    g.position.set(p.x, 0, p.z); scene.add(g); codeTrees.push({ g, x: p.x, z: p.z, sc, gx, gy });
    swayMesh(g, trunkGeo, mats.trunk, 0, 0.5 * sc, 0, 0, sc, sc, sc);
    swayMesh(g, crownGeo1, mats.foliage1, 0, 1.35 * sc, 0, gx, sc, sc, sc);
    swayMesh(g, crownGeo2, mats.foliage2, -0.2 * sc, 1.65 * sc, 0.15 * sc, gy, sc, sc, sc);
    swayers.push({ g, amp: 0.035, speed: 1.1, phase: i * 1.7 });
  });
  const stalkGeo = new THREE.CylinderGeometry(0.05, 0.06, 1.9, 5);
  const bLeafGeo = new THREE.ConeGeometry(0.32, 0.45, 5);
  [[1, 6], [1, 9], [11, 7]].forEach(([gx, gy], j) => {
    const p = cellXZ(gx, gy); codeBamboo.push({ x: p.x, z: p.z, gs: [] });
    for (let k = 0; k < 5; k++) {
      const ox = (k - 2) * 0.14, oz = (k % 2 ? 0.12 : -0.12);
      const hScale = 0.85 + (k % 3) * 0.18;
      const g = new THREE.Group(); g.position.set(p.x + ox, 0, p.z + oz); scene.add(g); codeBamboo[codeBamboo.length - 1].gs.push(g);
      swayMesh(g, stalkGeo, mats.bamboo, 0, 0.95 * hScale, 0, 0, 1, hScale, 1, (k % 2 ? 0.05 : -0.05), (k - 2) * 0.04);
      swayMesh(g, bLeafGeo, mats.foliage2, 0, 1.9 * hScale, 0, k);
      swayers.push({ g, amp: 0.07, speed: 1.6 + k * 0.13, phase: j * 2 + k * 0.6 });
    }
  });

  // Núi xa xanh lam
  flushStatic(true, true);
  // (núi xa dựng bằng code chỉ dùng khi không nạp được tranh phông chibi)
  [[-24, -30, 9, 7], [-8, -34, 12, 9], [10, -32, 10, 8], [26, -28, 8, 6]].forEach(([x, z, r, h], k) => { const mt = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), k % 2 ? mats.mountain : mats.mountain2); mt.position.set(x, h / 2 - 0.5, z); mt.rotation.y = k; scene.add(mt); fallbackMountains.push(mt); });
  // Đồi chè trung du có hàng chè chạy theo đường đồng mức
  const hillGeo = new THREE.SphereGeometry(5.5, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.5);
  [
    [-16, -15, 1.25, 0.72, 1.0, mats.teaHill1],
    [13, -16, 1.25, 0.7, 1.0, mats.teaHill2],
    [-18, -3, 1.0, 0.55, 1.1, mats.teaHill2],
    [18, -5, 1.0, 0.5, 1.1, mats.teaHill1],
    [-4.5, -14.5, 1.4, 0.62, 1.05, mats.teaHill1]
  ].forEach(([hx, hz, sx, sy, sz, m], i) => {
    addStatic(m, hillGeo, hx, -0.1, hz, 0, i * 0.4, 0, sx, sy, sz);
    for (let r = 1; r <= 5; r++) { // vòng chè ở các độ cao
      const t = r / 6, ringR = 5.5 * Math.cos(Math.asin(t)) + 0.05;
      addStatic(mats.teaRow, new THREE.TorusGeometry(ringR, 0.09, 3, 22), hx, -0.1 + 5.5 * t * sy, hz, Math.PI / 2, 0, 0, sx, sz, 1);
    }
  });

  // Đền Hùng (cổng tam quan cách điệu) đặt vững trên đỉnh đồi (-4.5, -14.5), hướng chéo về sân
  const tx = -4.5, tz = -14.2, ty = 3.2;
  const plinth = new THREE.BoxGeometry(4.8, 0.8, 2.4);
  const step = new THREE.BoxGeometry(2.4, 0.45, 1.1);
  addStatic(mats.stone, plinth, tx, ty - 0.38, tz, 0, 0.25, 0);
  addStatic(mats.stone, step, tx + 0.35, ty - 0.58, tz + 1.4, 0, 0.25, 0);
  const tPillar = new THREE.CylinderGeometry(0.14, 0.16, 2.1, 6);
  [-1.6, -0.7, 0.7, 1.6].forEach(px => {
    const rx = Math.cos(-0.25) * px, rz = Math.sin(-0.25) * px;
    addStatic(mats.templeRed, tPillar, tx + rx, ty + 1.05, tz + rz);
  });
  const roofLower = makeGableGeo(4.4, 1.35, 0.55);
  const roofUpper = makeGableGeo(2.6, 1.15, 0.65);
  addStatic(mats.roofRed, roofLower, tx, ty + 1.95, tz, 0, 0.25, 0);
  addStatic(mats.roofRed, roofUpper, tx, ty + 2.42, tz, 0, 0.25, 0);
  const plaque = new THREE.BoxGeometry(0.95, 0.38, 0.18);
  addStatic(mats.gold, plaque, tx, ty + 1.7, tz, 0, 0.25, 0);

  flushStatic(true, true, farHills); // đồi chè + Đền Hùng dựng bằng code: ẩn khi có tranh phông chibi

  // Đèn lồng hiên nhà
  world.lanterns.forEach(([x, y, z]) => { const l = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), mats.lanternM); l.position.set(x, y, z); l.scale.y = 1.25; houseGroup.add(l); });
  // Cửa sổ phát sáng ban đêm (mesh riêng để điều chỉnh emissive)
  const winGeo = new THREE.BoxGeometry(0.6, 0.5, 0.04);
  const winL = new THREE.Mesh(winGeo, mats.windowLit);
  winL.position.set(-3.15, 1.15, -3.2);
  const winR = new THREE.Mesh(winGeo, mats.windowLit);
  winR.position.set(-0.85, 1.15, -3.2);
  houseGroup.add(winL, winR);

  // Mặt nước ao sen gợn nhẹ
  const waterGeo = new THREE.PlaneGeometry(2.96, 1.96, 8, 6);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshLambertMaterial({ color: 0x5ca9c4, transparent: true, opacity: 0.88, flatShading: true });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(3.5, -0.02, -4);
  waterMesh.receiveShadow = true;
  scene.add(waterMesh);
  return { waterMesh, waterBaseY: waterGeo.attributes.position.array.slice() };
}

const pondRef = buildWorld();

// ---------- Model AI (Tripo GLB): nạp nếu có, lỗi thì giữ nhà dựng bằng code ----------
const ASSET_BASE = new URL('../assets/3d/models/', import.meta.url).href;
const useModels = !/[?&]models=0/.test(location.search);
// Nạp GLB, chuẩn hoá: tâm đáy ở gốc toạ độ, cạnh ngang lớn nhất = width
function loadModel(file, width, cb, byHeight = false) {
  if (!useModels) return;
  const loader = new GLTFLoader();
  const onFail = err => console.warn('Không nạp được model', file, err && err.message);
  const onGltf = gltf => {
    const inner = gltf.scene;
    const box = new THREE.Box3().setFromObject(inner), size = box.getSize(new THREE.Vector3());
    const k = width / (byHeight ? size.y : Math.max(size.x, size.z));
    inner.scale.setScalar(k);
    inner.position.set(-(box.min.x + size.x / 2) * k, -box.min.y * k, -(box.min.z + size.z / 2) * k);
    inner.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; if (o.material && 'metalness' in o.material) { o.material.metalness = 0; o.material.roughness = 0.9; } } });
    const m = new THREE.Group(); m.add(inner);
    cb(m, gltf);
  };
  // Bản chơi thử trên artifact không phục vụ .glb nên có thêm bản base64 (.glb.b64.txt) làm dự phòng
  loader.load(ASSET_BASE + file, onGltf, undefined, () => {
    fetch(ASSET_BASE + file + '.b64.txt').then(r => { if (!r.ok) throw new Error(r.status); return r.text(); })
      .then(t => { const bin = Uint8Array.from(atob(t.trim()), c => c.charCodeAt(0)); loader.parse(bin.buffer, ASSET_BASE, onGltf, onFail); })
      .catch(onFail);
  });
}
function placeModel(file, { width, x, z, y = 0, rotY = 0, hide, onLoad, id, name }) {
  loadModel(file, width, m => {
    m.position.set(x, y, z); m.rotation.y = rotY; scene.add(m);
    if (id) addMovable(id, m, name);
    if (hide) hide.visible = false;
    if (onLoad) onLoad(m);
  });
}
placeModel('house.glb', { width: 4.4, x: -2, z: -3.55, hide: houseGroup });
placeModel('coop.glb', { width: 2.1, x: 3, z: 1.05, hide: coopGroup });
placeModel('haystack.glb', { width: 1.5, x: 1.8, z: 4.3, hide: hayGroup, id: 'haystack', name: 'Đống rơm' });
placeModel('pomelo.glb', { width: 2.4, x: -5.3, z: -0.6, hide: pomeloGroup, id: 'pomelo', name: 'Cây bưởi' });
placeModel('well.glb', { width: 1.1, x: -5.0, z: -3.7, rotY: 0.6 });
placeModel('jars.glb', { width: 1.0, x: 0.75, z: -4.5, rotY: -0.4 });
placeModel('buffalo.glb', { width: 1.7, x: -3.6, z: 4.7, rotY: 0.9, id: 'buffalo', name: 'Con trâu' });
placeModel('dog.glb', { width: 0.6, x: 0.9, z: 1.9, rotY: 0.5, id: 'dog', name: 'Chú chó' });
// Vật nuôi chibi đợt 2 (ChatGPT C8-02 → Tripo): lợn ỉ, vịt bầu, mèo mướp, dê núi
placeModel('pig.glb', { width: 0.85, x: -2.4, z: 3.2, rotY: 0.6, id: 'pig', name: 'Lợn ỉ' });
placeModel('duck.glb', { width: 0.5, x: 2.45, z: -2.25, rotY: 0.5, id: 'duck0', name: 'Vịt bầu' });
placeModel('duck.glb', { width: 0.46, x: 5.2, z: -2.3, rotY: -0.5, id: 'duck1', name: 'Vịt bầu' });
placeModel('cat.glb', { width: 0.42, x: 0.55, z: -1.5, rotY: 0.2, id: 'cat', name: 'Mèo mướp' });
placeModel('goat.glb', { width: 0.8, x: -1.55, z: 4.05, rotY: 0.4, id: 'goat', name: 'Dê núi' });
[[2.5, 2.5, 0.3], [2.75, 2.65, 2.2], [3.5, 2.4, 4]].forEach(([x, z, r], i) => placeModel('chick.glb', { width: 0.22, x, z, rotY: r, id: 'chick' + i, name: 'Gà con' }));
// ---------- Cổng nông trại chibi có bảng tên (ở lối vào hàng rào phía trước) ----------
function farmName() {
  const n = ((ME && ME.nick) || (state.profile && state.profile.nick) || 'Bạn').trim();
  return n.toLowerCase() === 'bạn' ? 'Nông trại của bạn' : n + ' Farm';
}
const gate = (() => {
  const g = new THREE.Group(); g.position.set(0.2, 0, 6); g.scale.setScalar(0.85); scene.add(g);
  const wood = new THREE.MeshLambertMaterial({ color: 0xc98a4b }), woodDark = new THREE.MeshLambertMaterial({ color: 0x9a5f2e });
  const roof = new THREE.MeshLambertMaterial({ color: 0xe0623f }), leaf = new THREE.MeshLambertMaterial({ color: 0x6cc04a }), flower = new THREE.MeshLambertMaterial({ color: 0xffd34d });
  const add = (geo, m, x, y, z, sx = 1, sy = 1, sz = 1, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.z = rz; o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const post = new THREE.CapsuleGeometry(0.13, 2.1, 6, 12), ball = new THREE.SphereGeometry(1, 16, 12);
  [-1.4, 1.4].forEach(x => {
    add(post, wood, x, 1.17, 0);
    add(ball, woodDark, x, 2.42, 0, 0.18, 0.18, 0.18);           // núm đầu cột
    add(new THREE.CylinderGeometry(0.26, 0.3, 0.16, 16), woodDark, x, 0.08, 0); // chân cột
    add(ball, leaf, x + Math.sign(x) * 0.28, 0.2, 0.12, 0.26, 0.2, 0.24); // bụi hoa dưới chân
    [[0.18, 0.32, 0.25], [0.38, 0.26, 0.05], [0.25, 0.3, -0.12]].forEach(([dx, y, dz]) => add(ball, flower, x + Math.sign(x) * dx, y, dz, 0.05, 0.05, 0.05));
  });
  // Mái ngói nhỏ cong trên cùng
  const beam = add(new THREE.CapsuleGeometry(0.09, 2.9, 4, 10), woodDark, 0, 2.18, 0, 1, 1, 1, Math.PI / 2);
  add(new THREE.BoxGeometry(3.4, 0.08, 0.6), roof, 0, 2.62, 0);
  add(new THREE.CapsuleGeometry(0.05, 3.3, 4, 8), roof, 0, 2.68, 0.3, 1, 1, 1, Math.PI / 2);
  // Bảng tên: vẽ chữ lên canvas
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 300;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const board = add(new THREE.BoxGeometry(2.5, 0.72, 0.1), new THREE.MeshLambertMaterial({ color: 0xffffff, map: tex }), 0, 1.72, 0.06);
  board.material = [wood, wood, wood, wood, board.material, wood]; // chỉ mặt trước có chữ
  [-0.9, 0.9].forEach(x => add(new THREE.CylinderGeometry(0.015, 0.015, 0.36, 6), woodDark, x, 2.0, 0.06)); // dây treo
  function paint(text) {
    const c = cv.getContext('2d'), W = cv.width, H = cv.height, r = 60;
    c.fillStyle = '#c98a4b'; c.fillRect(0, 0, W, H); // góc ngoài cùng màu khung gỗ
    c.fillStyle = '#f6d9a2'; c.strokeStyle = '#8a5428'; c.lineWidth = 18;
    c.beginPath(); c.roundRect(12, 12, W - 24, H - 24, r); c.fill(); c.stroke();
    c.strokeStyle = '#e6bf7c'; c.lineWidth = 6; [90, 150, 210].forEach(y => { c.beginPath(); c.moveTo(40, y); c.lineTo(W - 40, y); c.stroke(); }); // vân gỗ
    let size = 128; c.font = `800 ${size}px system-ui, "Segoe UI", sans-serif`;
    while (c.measureText(text).width > W - 140 && size > 50) { size -= 6; c.font = `800 ${size}px system-ui, "Segoe UI", sans-serif`; }
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 14; c.strokeStyle = '#fff6df'; c.strokeText(text, W / 2, H / 2 + 6);
    c.fillStyle = '#6b3a17'; c.fillText(text, W / 2, H / 2 + 6);
    c.font = '64px system-ui'; c.fillText('🌾', 72, H / 2); c.fillText('🌾', W - 72, H / 2);
    tex.needsUpdate = true;
  }
  paint(farmName());
  return { g, paint };
})();
window.__vequeGate = gate;

// Cây chibi: một lần nạp, nhân bản cho từng chỗ; vẫn đung đưa theo gió
function plantClones(file, width, spots, sway, id, name) {
  loadModel(file, width, m => {
    spots.forEach((sp, i) => {
      const c = i ? m.clone(true) : m;
      const s = sp.sc || 1; c.scale.setScalar(s);
      c.rotation.y = sp.rotY || i * 1.3;
      const g = new THREE.Group(); g.position.set(sp.x, 0, sp.z); g.add(c); scene.add(g);
      addMovable(id + i, g, name);
      swayers.push({ g, amp: sway, speed: 1.2 + i * 0.1, phase: i * 1.9 });
      (sp.hide || []).forEach(h => { h.visible = false; const k = swayers.findIndex(w => w.g === h); if (k >= 0) swayers.splice(k, 1); });
    });
  });
}
plantClones('bamboo.glb', 1.5, codeBamboo.map(b => ({ x: b.x, z: b.z, hide: b.gs })), 0.03, 'bamboo', 'Khóm tre');
// Chuối thay cho 2 cây tán tròn ở mép vườn, 2 cây còn lại giữ nguyên
plantClones('banana.glb', 1.6, codeTrees.filter((t, i) => i % 2 === 1).map(t => ({ x: t.x, z: t.z, sc: t.sc, hide: [t.g] })), 0.02, 'banana', 'Cây chuối');
// Gà mái: giữ chuyển động cũ, thay thân hình khối bằng model
let henModel = null;
function dressHen(g) {
  if (!henModel || g.userData.dressed) return;
  g.children.forEach(c => { c.visible = false; });
  const m = henModel.clone(); m.rotation.y = HEN_ROT; g.add(m); g.userData.dressed = true;
}
loadModel('hen.glb', 0.5, m => { henModel = m; hens.forEach(h => dressHen(h.mesh)); });

// ---------- Gà mái low-poly đi lại quanh sân ----------
const HEN_ROT = 0; // chỉnh nếu model gà quay sai hướng
const henGroup = new THREE.Group();
scene.add(henGroup);
const henMatBody = mat(0xf6efe0);
const henMatWing = mat(0xe3d2b0);
const henMatComb = mat(0xd84638);
const henMatBeak = mat(0xf0a630);
const henEggMat = mat(0xfbf5e6);

const henBodyGeo = new THREE.BoxGeometry(0.3, 0.24, 0.4);
const henHeadGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
const henWingGeo = new THREE.BoxGeometry(0.34, 0.14, 0.24);
const henCombGeo = new THREE.BoxGeometry(0.06, 0.09, 0.12);
const henBeakGeo = new THREE.ConeGeometry(0.05, 0.1, 4);
henBeakGeo.rotateX(Math.PI / 2);
const eggGeo = new THREE.SphereGeometry(0.09, 6, 5);

const hens = [];
function syncHens() {
  const f = state.farm;
  const count = Math.min(f.chickens, 6);
  while (hens.length < count) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(henBodyGeo, henMatBody);
    body.position.y = 0.18; body.castShadow = true;
    const wing = new THREE.Mesh(henWingGeo, henMatWing);
    wing.position.set(0, 0.19, -0.02);
    const head = new THREE.Mesh(henHeadGeo, henMatBody);
    head.position.set(0, 0.33, 0.18); head.castShadow = true;
    const comb = new THREE.Mesh(henCombGeo, henMatComb);
    comb.position.set(0, 0.44, 0.18);
    const beak = new THREE.Mesh(henBeakGeo, henMatBeak);
    beak.position.set(0, 0.31, 0.3);
    g.add(body, wing, head, comb, beak);
    const x = 2.2 + Math.random() * 1.6, z = 2.15 + Math.random() * 0.7;
    g.position.set(x, 0, z);
    henGroup.add(g);
    dressHen(g);
    hens.push({ mesh: g, tx: x, tz: z, wait: Math.random() * 2, phase: Math.random() * 6, flap: 0 });
  }
  while (hens.length > count) {
    const h = hens.pop();
    henGroup.remove(h.mesh);
  }
}

// Trứng hiển thị trước chuồng khi gà đẻ xong
const eggGroup = new THREE.Group();
for (let i = 0; i < 4; i++) {
  const e = new THREE.Mesh(eggGeo, henEggMat);
  e.position.set(2.55 + (i % 2) * 0.25, 0.08, 1.95 + Math.floor(i / 2) * 0.22);
  e.scale.set(0.9, 1.2, 0.9);
  e.castShadow = true;
  eggGroup.add(e);
}
eggGroup.visible = false;
scene.add(eggGroup);

// ---------- Ô đất 3x4, cây trồng 4 trạng thái & Hitbox Raycaster ----------
// Luống đất chibi: khung gỗ bo góc + mặt đất tơi nhô lên thành 3 luống tròn
function roundedRect(w, d, r) {
  const sh = new THREE.Shape(), x = -w / 2, y = -d / 2;
  sh.moveTo(x + r, y); sh.lineTo(x + w - r, y); sh.quadraticCurveTo(x + w, y, x + w, y + r); sh.lineTo(x + w, y + d - r);
  sh.quadraticCurveTo(x + w, y + d, x + w - r, y + d); sh.lineTo(x + r, y + d); sh.quadraticCurveTo(x, y + d, x, y + d - r);
  sh.lineTo(x, y + r); sh.quadraticCurveTo(x, y, x + r, y); return sh;
}
function bedGeo(w, d, r, h) {
  const g = new THREE.ExtrudeGeometry(roundedRect(w, d, r), { depth: h, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 3, curveSegments: 6 });
  g.rotateX(-Math.PI / 2); return g;
}
const sharedPlotGeos = {
  rim: bedGeo(0.88, 0.88, 0.16, 0.1),
  soil: bedGeo(0.78, 0.78, 0.12, 0.12),
  grassBed: bedGeo(0.84, 0.84, 0.16, 0.05),
  furrow: new THREE.CapsuleGeometry(0.075, 0.56, 4, 10).rotateZ(Math.PI / 2),
  pond: new THREE.CylinderGeometry(0.34, 0.34, 0.02, 24),
  seed: new THREE.SphereGeometry(0.03, 8, 6),
  frame: new THREE.EdgesGeometry(new THREE.BoxGeometry(0.96, 0.12, 0.96)),
  hitbox: new THREE.BoxGeometry(0.95, 0.65, 0.95)
};
const plotMats = {
  rim: new THREE.MeshLambertMaterial({ color: 0xd8a45e }),
  dry: new THREE.MeshLambertMaterial({ color: 0x9a6238 }),
  wet: new THREE.MeshLambertMaterial({ color: 0x6b3f22 }),
  furrowDry: new THREE.MeshLambertMaterial({ color: 0xa8703f }),
  furrowWet: new THREE.MeshLambertMaterial({ color: 0x5e3720 }),
  grassBed: new THREE.MeshLambertMaterial({ color: 0x9ccc5a }),
  unplowed: mat(0x8bb65f),
  seed: mat(0x3a2617),
  leaf1: mat(0x6fbf4a),
  leaf2: mat(0x4b9438),
  goldLine: new THREE.LineBasicMaterial({ color: 0xf2cf73 }),
  hoverLine: new THREE.LineBasicMaterial({ color: 0xffffff })
};
const cropFruitMats = Object.fromEntries(Object.entries(CROP_COLOR).map(([k, col]) => [k, mat(col)]));

const plotGroups = [];
const plotHitboxes = [];
const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
const cropOffsets = [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]];

for (let i = 0; i < 12; i++) {
  const { gx, gy } = plotCell(i);
  const pos = cellXZ(gx, gy);
  const g = new THREE.Group();
  g.position.set(pos.x, 0, pos.z);
  scene.add(g);
  plotGroups.push(g);

  const hb = new THREE.Mesh(sharedPlotGeos.hitbox, hitboxMat);
  hb.position.set(pos.x, 0.32, pos.z);
  hb.userData = { kind: 'plot', index: i };
  scene.add(hb);
  plotHitboxes.push(hb);
}

codeTrees.forEach((t, i) => { if (i % 2 === 0) addMovable('tree' + i, t.g, 'Cây xanh'); });
for (let i = 0; i < 12; i++) movables.push({ id: 'plot' + i, obj: plotGroups[i], pick: plotHitboxes[i], kind: 'plot', index: i, name: 'Ô đất ' + (i + 1) });

const coopHitbox = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.8, 2.0), hitboxMat);
coopHitbox.position.set(3, 0.9, 1);
coopHitbox.userData = { kind: 'coop' };
scene.add(coopHitbox);

const hoverFrame = new THREE.LineSegments(sharedPlotGeos.frame, plotMats.hoverLine);
hoverFrame.visible = false;
scene.add(hoverFrame);

// ---------- Cây trồng kiểu chibi: khối tròn mềm, bóng mượt, 9 loại ----------
const smat = (color, opts = {}) => new THREE.MeshLambertMaterial({ color, ...opts }); // bóng mượt (không flat)
const sph = new THREE.SphereGeometry(1, 16, 12);
const plantGeos = {
  ball: sph,
  cone: new THREE.ConeGeometry(1, 1, 14),
  stem: new THREE.CylinderGeometry(1, 1, 1, 8),
  capsule: new THREE.CapsuleGeometry(1, 1, 6, 12),
  pad: new THREE.CylinderGeometry(1, 1, 1, 20)
};
const plantMats = {
  cabbage: smat(0x8fd45a), cabbageDark: smat(0x5fb041), hmong: smat(0x2f8a45), hmongVein: smat(0x8a4f9e),
  carrotTop: smat(0x6cc04a), orange: smat(0xff8a2a),
  leafDark: smat(0x3f9a45), tomato: smat(0xf2483c), stake: smat(0xd9b257), calyx: smat(0x3f8f3a),
  tea: smat(0x2f8a3e), teaTip: smat(0xb5e36a),
  riceBlade: smat(0x8ccf55), riceGold: smat(0xf4c94a),
  potatoLeaf: smat(0x58b04a), potato: smat(0xa0507a),
  strawLeaf: smat(0x4fae4a), straw: smat(0xff3d5a), strawSeed: smat(0xffe9a8),
  pad: smat(0x4fb35a), lotus: smat(0xffa3c6), lotusCore: smat(0xffd75e), water: smat(0x6cc3e0, { transparent: true, opacity: 0.85 })
};
// part(nhóm, hình, vật liệu, x,y,z, sx,sy,sz, rx,ry,rz)
function part(pl, geo, m, x, y, z, sx, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) {
  const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.set(rx, ry, rz);
  o.castShadow = true; o.receiveShadow = true; pl.add(o); return o;
}
// Hình dạng riêng từng loại cây (theo bộ biểu tượng chibi C7-01); ripe = đã chín (có quả/củ/hoa)
function buildPlant(pl, crop, ripe, k) {
  const G = plantGeos, M = plantMats;
  if (crop === 'mustard' || crop === 'hmongmustard') {
    const leaf = crop === 'mustard' ? M.cabbage : M.hmong, inner = crop === 'mustard' ? M.cabbageDark : M.hmongVein;
    for (let j = 0; j < 5; j++) { const a = j * 1.257 + k; part(pl, G.ball, leaf, Math.cos(a) * 0.06, 0.07, Math.sin(a) * 0.06, 0.05, 0.03, 0.1, 0.5, -a + Math.PI / 2, 0).rotation.order = 'YXZ'; }
    part(pl, G.ball, inner, 0, 0.09, 0, 0.055, 0.07, 0.055);
  } else if (crop === 'carrot') {
    for (let j = 0; j < 3; j++) part(pl, G.cone, M.carrotTop, Math.cos(j * 2.1) * 0.02, 0.13, Math.sin(j * 2.1) * 0.02, 0.035, 0.2, 0.035, Math.sin(j * 2.1) * 0.35, 0, -Math.cos(j * 2.1) * 0.35);
    if (ripe) part(pl, G.cone, M.orange, 0, 0.03, 0, 0.06, 0.14, 0.06, Math.PI, 0, 0);
  } else if (crop === 'tomato') {
    part(pl, G.stem, M.stake, 0.07, 0.2, 0, 0.012, 0.42, 0.012);
    part(pl, G.ball, M.leafDark, 0, 0.17, 0, 0.11, 0.15, 0.11);
    if (ripe) [[0.08, 0.14, 0.05], [-0.07, 0.22, 0.06], [0.02, 0.27, -0.08]].forEach(([x, y, z]) => { part(pl, G.ball, M.tomato, x, y, z, 0.05); part(pl, G.ball, M.calyx, x, y + 0.045, z, 0.025, 0.01, 0.025); });
  } else if (crop === 'tea') {
    part(pl, G.ball, M.tea, 0, 0.1, 0, 0.14, 0.1, 0.14);
    if (ripe) for (let j = 0; j < 4; j++) part(pl, G.ball, M.teaTip, Math.cos(j * 1.6 + k) * 0.08, 0.18, Math.sin(j * 1.6 + k) * 0.08, 0.03, 0.045, 0.03);
  } else if (crop === 'rice') {
    for (let j = 0; j < 5; j++) { const a = j * 1.26 + k; part(pl, G.cone, M.riceBlade, Math.cos(a) * 0.025, 0.14, Math.sin(a) * 0.025, 0.018, 0.28, 0.018, Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25); }
    if (ripe) for (let j = 0; j < 3; j++) { const a = j * 2.1 + k; part(pl, G.capsule, M.riceGold, Math.cos(a) * 0.07, 0.25, Math.sin(a) * 0.07, 0.022, 0.05, 0.022, Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9); }
  } else if (crop === 'sweetpotato') {
    for (let j = 0; j < 4; j++) { const a = j * 1.57 + k; part(pl, G.ball, M.potatoLeaf, Math.cos(a) * 0.07, 0.06, Math.sin(a) * 0.07, 0.07, 0.02, 0.06, 0, -a, 0); }
    if (ripe) part(pl, G.capsule, M.potato, 0.02, 0.04, 0.02, 0.04, 0.05, 0.04, 0, k, Math.PI / 2);
  } else if (crop === 'strawberry') {
    for (let j = 0; j < 3; j++) { const a = j * 2.1 + k; part(pl, G.ball, M.strawLeaf, Math.cos(a) * 0.05, 0.07, Math.sin(a) * 0.05, 0.06, 0.025, 0.06, 0.3, -a, 0); }
    if (ripe) [[0.07, 0.05], [-0.06, -0.04]].forEach(([x, z]) => { part(pl, G.cone, M.straw, x, 0.05, z, 0.04, 0.07, 0.04, Math.PI, 0, 0); part(pl, G.ball, M.calyx, x, 0.09, z, 0.03, 0.01, 0.03); });
  } else if (crop === 'lotus') {
    part(pl, G.pad, M.pad, 0.03, 0.02, 0.03, 0.09, 0.008, 0.09);
    part(pl, G.stem, M.pad, -0.02, 0.1, -0.02, 0.008, 0.18, 0.008);
    if (ripe) { for (let j = 0; j < 6; j++) { const a = j * 1.05; part(pl, G.ball, M.lotus, -0.02 + Math.cos(a) * 0.035, 0.21, -0.02 + Math.sin(a) * 0.035, 0.025, 0.05, 0.02, Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5); } part(pl, G.ball, M.lotusCore, -0.02, 0.21, -0.02, 0.022, 0.015, 0.022); }
    else part(pl, G.ball, M.lotus, -0.02, 0.2, -0.02, 0.025, 0.04, 0.025);
  } else {
    part(pl, G.ball, M.leafDark, 0, 0.12, 0, 0.1);
  }
}

function addPart(parent, geo, material, x, y, z, shadow = true) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function redrawScene() {
  const f = state.farm;
  const cap = Math.min(E.PLOT_CAP[E.levelOf(f.xp) - 1], 12);

  for (let i = 0; i < 12; i++) {
    const g = plotGroups[i];
    g.clear();
    g.userData.grow = null;
    if (i > f.plots.length || (i === f.plots.length && i >= cap)) {
      g.visible = false;
      continue;
    }
    g.visible = true;
    if (i === f.plots.length) {
      addPart(g, sharedPlotGeos.grassBed, plotMats.grassBed, 0, 0.0, 0, false);
      const border = new THREE.LineSegments(sharedPlotGeos.frame, plotMats.goldLine);
      border.position.y = 0.05;
      g.add(border);
      continue;
    }
    const p = f.plots[i];
    const wet = p && p.ready !== null;
    addPart(g, sharedPlotGeos.rim, plotMats.rim, 0, 0.0, 0, false);
    addPart(g, sharedPlotGeos.soil, wet ? plotMats.wet : plotMats.dry, 0, 0.02, 0, false);
    if (p && p.crop === 'lotus') addPart(g, sharedPlotGeos.pond, plantMats.water, 0, 0.17, 0, false).scale.set(1, 1, 1.05);
    else [-0.24, 0, 0.24].forEach(fz => addPart(g, sharedPlotGeos.furrow, wet ? plotMats.furrowWet : plotMats.furrowDry, 0, 0.15, fz, false));
    if (!p) continue; // Trạng thái 1: trống

    if (p.ready === null) { // Trạng thái 2: đã gieo
      cropOffsets.forEach(([ox, oz]) => addPart(g, sharedPlotGeos.seed, plotMats.seed, ox, 0.22, oz, false));
      continue;
    }

    const ripe = state.gameMs >= p.ready;
    const fruitMat = cropFruitMats[p.crop] || plotMats.leaf1;
    const plants = [];
    for (let k = 0; k < 6; k++) {
      const ox = (k % 3 - 1) * 0.27, oz = (Math.floor(k / 3) - 0.5) * 0.36;
      const pl = new THREE.Group(); pl.position.set(ox, 0.19, oz); g.add(pl);
      buildPlant(pl, p.crop, ripe, k);
      plants.push(pl);
    }
    // Cây lớn liên tục theo % thời gian chín (cập nhật mỗi khung hình trong animate)
    g.userData.grow = { i, plants, ripe, total: E.crops[p.crop].hours * E.HOUR, ready: p.ready };
    if (ripe) addSparkle(g);
  }

  syncHens();
  eggGroup.visible = f.eggReady !== null && state.gameMs >= f.eggReady;
  rebuildPlotList();
  hud();
}

// ---------- Nhãn HTML trong #labels & Danh sách bàn phím #plotlist ----------
const labelsRoot = $('#labels');
const labelNodes = Array.from({ length: 12 }, () => {
  const el = document.createElement('div');
  el.className = 'lbl';
  el.hidden = true;
  labelsRoot.appendChild(el);
  return el;
});

const projVec = new THREE.Vector3();
function updateLabels() {
  const f = state.farm, w = window.innerWidth, h = window.innerHeight;
  const cap = Math.min(E.PLOT_CAP[E.levelOf(f.xp) - 1], 12);
  for (let i = 0; i < 12; i++) {
    const el = labelNodes[i];
    const p = i < f.plots.length ? f.plots[i] : null;
    const isExpand = i === f.plots.length && i < cap;
    let html = '';
    if (isExpand) {
      html = '<span style="background:#fffef9dd;color:#5a3e2b;padding:2px 6px;border-radius:6px;font-weight:700;border:1px solid #e5ad50">＋ Khai hoang</span>';
    } else if (p && p.ready !== null) {
      if (state.gameMs >= p.ready) {
        html = `<span class="ripe">${E.crops[p.crop].icon}</span>`;
      } else {
        const total = E.crops[p.crop].hours * E.HOUR;
        const pct = THREE.MathUtils.clamp((state.gameMs - (p.ready - total)) / total * 100, 0, 100);
        html = `<div class="pb"><i style="width:${pct.toFixed(1)}%"></i></div>`;
      }
    }
    if (!html) { el.hidden = true; continue; }
    const { gx, gy } = plotCell(i);
    const pos = cellXZ(gx, gy);
    projVec.set(pos.x, 0.72, pos.z).project(camera);
    if (projVec.z > 1) { el.hidden = true; continue; }
    el.hidden = false;
    el.style.left = ((projVec.x * 0.5 + 0.5) * w).toFixed(1) + 'px';
    el.style.top = ((-projVec.y * 0.5 + 0.5) * h).toFixed(1) + 'px';
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  }
}

function rebuildPlotList() {
  const nav = $('#plotlist');
  const activeKey = document.activeElement?.dataset?.k;
  const f = state.farm;
  const cap = Math.min(E.PLOT_CAP[E.levelOf(f.xp) - 1], 12);
  const btns = [];
  f.plots.forEach((p, i) => {
    const st = !p ? 'Trống — Gieo hạt' : p.ready === null ? E.crops[p.crop].name + ' — Tưới nước' : state.gameMs >= p.ready ? E.crops[p.crop].name + ' đã chín — Thu hoạch' : E.crops[p.crop].name + ' đang lớn';
    btns.push(`<button type="button" data-k="p${i}" data-plot="${i}">Ô đất ${i + 1}: ${st}</button>`);
  });
  if (f.plots.length < cap) {
    btns.push(`<button type="button" data-k="exp" data-plot="${f.plots.length}">Khai hoang ô đất ${f.plots.length + 1} (${money(E.PLOT_COST)})</button>`);
  }
  btns.push(`<button type="button" data-k="coop" data-coop="1">Chuồng gà: ${f.eggReady === null ? 'Cho gà ăn' : state.gameMs >= f.eggReady ? 'Lấy trứng' : 'Đang chờ đẻ'}</button>`);
  nav.innerHTML = btns.join('');
  nav.querySelectorAll('[data-plot]').forEach(b => { b.onclick = () => actPlot(Number(b.dataset.plot)); });
  nav.querySelector('[data-coop]').onclick = actCoop;
  if (activeKey) nav.querySelector(`[data-k="${activeKey}"]`)?.focus();
}

// ---------- Nông dân (DEV-3D-02) ----------
const farmer = (() => {
  const g = new THREE.Group();
  const skin = mat(0xe8b98a), shirt = mat(0x8a5a3a), pants = mat(0x3d3a33), hat = mat(0xe9d39a);
  const part = (geo, m, x, y, z, parent = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
  const body = new THREE.Group(); g.add(body);
  const legGeo = new THREE.BoxGeometry(0.11, 0.36, 0.12);
  const legL = new THREE.Group(); legL.position.set(-0.08, 0.38, 0); body.add(legL); part(legGeo, pants, 0, -0.18, 0, legL);
  const legR = new THREE.Group(); legR.position.set(0.08, 0.38, 0); body.add(legR); part(legGeo, pants, 0, -0.18, 0, legR);
  const torso = new THREE.Group(); torso.position.y = 0.38; body.add(torso);
  part(new THREE.BoxGeometry(0.32, 0.38, 0.2), shirt, 0, 0.19, 0, torso);
  part(new THREE.BoxGeometry(0.2, 0.2, 0.2), skin, 0, 0.5, 0, torso);
  const hatM = part(new THREE.ConeGeometry(0.3, 0.2, 10), hat, 0, 0.68, 0, torso);
  const armGeo = new THREE.BoxGeometry(0.09, 0.34, 0.1);
  const armL = new THREE.Group(); armL.position.set(-0.21, 0.36, 0); torso.add(armL); part(armGeo, shirt, 0, -0.16, 0, armL);
  const armR = new THREE.Group(); armR.position.set(0.21, 0.36, 0); torso.add(armR); part(armGeo, shirt, 0, -0.16, 0, armR);
  const can = new THREE.Group(); part(new THREE.CylinderGeometry(0.08, 0.09, 0.16, 7), mat(0x5c8fa8), 0, 0, 0, can);
  part(new THREE.CylinderGeometry(0.015, 0.02, 0.18, 4), mat(0x5c8fa8), 0, 0.02, 0.13, can).rotation.x = 1.1;
  can.position.set(0, -0.34, 0.06); can.visible = false; armR.add(can);
  g.position.set(0.5, 0, 0.5);
  scene.add(g);
  return { g, body, torso, legL, legR, armL, armR, can, hatM, route: [], job: null, pose: 0, poseT: 0, walkT: 0 };
})();

// Nông dân model Tripo (có xương + hoạt ảnh đi bộ); giữ nhân vật khối làm dự phòng
const mixers = [];
function rigFarmer(file, height, onReady) {
  loadModel(file, height, (m, gltf) => {
    const mixer = new THREE.AnimationMixer(m);
    const clip = gltf.animations.find(a => /walk/i.test(a.name)) || gltf.animations[0];
    const walk = clip ? mixer.clipAction(clip) : null;
    if (walk) { walk.play(); }
    mixers.push(mixer);
    m.traverse(o => { if (o.isMesh) o.frustumCulled = false; });
    onReady(m, mixer, walk);
  }, true);
}
const PLAYER_F = ME?.gender === 'f';
rigFarmer(PLAYER_F ? 'farmer-f-walk.glb' : 'farmer-m-walk.glb', PLAYER_F ? 1.05 : 1.12, (m, mixer, walk) => {
  farmer.body.visible = false;
  farmer.g.add(m);
  // Bình tưới chuyển sang tay phải của model
  farmer.armR.remove(farmer.can); farmer.g.add(farmer.can); farmer.can.position.set(-0.22, 0.42, 0.28);
  farmer.model = m; farmer.mixer = mixer; farmer.walk = walk;
});
// Bà nông dân: đi dạo quanh hiên nhà, giếng và cây bưởi
const wife = { route: [[-0.4, -1.8], [-4.7, -1.7], [-4.7, -2.9], [-4.7, -1.0], [-2.4, -1.2]], i: 0, wait: 0, g: null, walk: null };
rigFarmer(PLAYER_F ? 'farmer-m-walk.glb' : 'farmer-f-walk.glb', PLAYER_F ? 1.12 : 1.05, (m, mixer, walk) => {
  m.position.set(-0.4, 0, -1.8); scene.add(m); wife.g = m; wife.walk = walk;
});
function animateWife(dt) {
  const W = wife; if (!W.g) return;
  if (!motionOn) { if (W.walk) W.walk.paused = true; return; }
  if (W.wait > 0) { W.wait -= dt; if (W.walk) { W.walk.paused = true; } return; }
  const [tx, tz] = W.route[W.i];
  const dx = tx - W.g.position.x, dz = tz - W.g.position.z, d = Math.hypot(dx, dz), step = 0.55 * dt;
  if (W.walk) { W.walk.paused = false; W.walk.timeScale = 0.75; }
  if (d <= step) { W.i = (W.i + 1) % W.route.length; W.wait = 2 + Math.random() * 3; }
  else { W.g.position.x += dx / d * step; W.g.position.z += dz / d * step; W.g.rotation.y = Math.atan2(dx, dz); }
}

// Đường đi: lên lối đất hàng z = -0.5, đi ngang, rồi xuống đích (vòng qua chuồng gà)
function routeTo(tx, tz, detourX = tx) {
  const p = farmer.g.position, ROW = -0.5;
  return [[p.x, ROW], [detourX, ROW], [detourX, tz], [tx, tz]];
}
const PLOT_STAND = i => { const { gx, gy } = plotCell(i); const c = cellXZ(gx, gy); return [c.x + 0.62, c.z]; };

// Giao việc cho nông dân: đi tới nơi, làm động tác 0,6 giây, rồi mới gọi engine
function doJob(kind, target, fn) {
  if (farmer.job) { tip('Bác nông dân đang bận, chờ chút nhé'); return; }
  const [tx, tz, detour] = target;
  farmer.job = { kind, fn, look: target[3] };
  if (!motionOn) { farmer.g.position.set(tx, 0, tz); finishJob(); return; }
  farmer.route = routeTo(tx, tz, detour).filter((pt, k, arr) => k === arr.length - 1 || Math.hypot(pt[0] - farmer.g.position.x, pt[1] - farmer.g.position.z) > 0.05);
}
function finishJob() {
  const j = farmer.job; if (!j) return;
  farmer.job = null; farmer.pose = 0; farmer.can.visible = false;
  j.fn();
}

// ---------- Hạt hiệu ứng (một draw call) ----------
const FX_N = 220;
const fx = (() => {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(FX_N * 3).fill(-99), col = new Float32Array(FX_N * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.11, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }));
  pts.frustumCulled = false; scene.add(pts);
  const life = new Float32Array(FX_N), vel = new Float32Array(FX_N * 3), grav = new Float32Array(FX_N);
  let next = 0;
  const c = new THREE.Color();
  function emit(x, y, z, color, n, spread = 1, up = 1.6, g = 4.5, ttl = 0.9) {
    if (!motionOn) return;
    if (lowMode) n = Math.ceil(n / 2);
    c.set(color);
    for (let k = 0; k < n; k++) {
      const i = next; next = (next + 1) % FX_N;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      vel[i * 3] = (Math.random() - 0.5) * spread; vel[i * 3 + 1] = up * (0.5 + Math.random() * 0.7); vel[i * 3 + 2] = (Math.random() - 0.5) * spread;
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      life[i] = ttl * (0.7 + Math.random() * 0.6); grav[i] = g;
    }
  }
  function update(dt) {
    for (let i = 0; i < FX_N; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) { pos[i * 3 + 1] = -99; continue; }
      vel[i * 3 + 1] -= grav[i] * dt;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] = Math.max(0.03, pos[i * 3 + 1] + vel[i * 3 + 1] * dt); pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
    }
    geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true;
  }
  return { emit, update };
})();

// Chữ nổi (+35.000 đ, 🥬…) gắn theo vị trí 3D
const floaters = [];
function floatText(text, x, y, z, color = '#fff') {
  const el = document.createElement('div');
  el.className = 'lbl';
  el.style.cssText = `font-weight:800;font-size:16px;color:${color};text-shadow:0 2px 3px #000a;transition:none`;
  el.textContent = text;
  labelsRoot.appendChild(el);
  floaters.push({ el, v: new THREE.Vector3(x, y, z), t: 0, ttl: motionOn ? 1.4 : 1.0 });
}
function updateFloaters(dt) {
  const w = window.innerWidth, h = window.innerHeight;
  for (let k = floaters.length - 1; k >= 0; k--) {
    const f = floaters[k]; f.t += dt;
    if (f.t >= f.ttl) { f.el.remove(); floaters.splice(k, 1); continue; }
    projVec.copy(f.v).project(camera);
    const rise = motionOn ? f.t * 46 : 0;
    f.el.style.left = ((projVec.x * 0.5 + 0.5) * w).toFixed(1) + 'px';
    f.el.style.top = ((-projVec.y * 0.5 + 0.5) * h - rise).toFixed(1) + 'px';
    f.el.style.opacity = String(Math.min(1, (f.ttl - f.t) * 2.5));
  }
}

// Lấp lánh trên cây chín
const sparkleGeo = new THREE.OctahedronGeometry(0.035, 0);
const sparkleMat = new THREE.MeshBasicMaterial({ color: 0xfff3b0 });
function addSparkle(g) {
  const sp = new THREE.Mesh(sparkleGeo, sparkleMat);
  sp.position.set(0, 0.62, 0); sp.userData.sparkle = true; g.add(sp);
}

// ---------- Tương tác Raycaster & Hành động ----------
function actPlot(i) {
  E.sync(state);
  const f = state.farm;
  if (i < 0 || i > f.plots.length) return;
  const p = f.plots[i];
  const kind = i === f.plots.length ? 'expand' : !p ? 'sow' : p.ready === null ? 'water' : state.gameMs >= p.ready ? 'harvest' : 'look';
  if (kind === 'look') { tip(E.crops[p.crop].name + ': còn ' + Math.ceil((p.ready - state.gameMs) / E.HOUR) + ' giờ game'); return; }
  const [sx, sz] = PLOT_STAND(i);
  const { gx, gy } = plotCell(i), c = cellXZ(gx, gy);
  doJob(kind, [sx, sz, sx, [c.x, c.z]], () => doPlot(i));
}
function doPlot(i) {
  E.sync(state);
  const f = state.farm, { gx, gy } = plotCell(i), c = cellXZ(gx, gy);
  if (i === f.plots.length) {
    const ok = E.expand(state);
    tip(ok ? 'Đã khai hoang thêm một ô đất' : `Cần ${money(E.PLOT_COST)} và đủ cấp để khai hoang`);
    if (ok) { fx.emit(c.x, 0.15, c.z, 0x8a6a45, 26, 1.6, 1.8); floatText('-' + money(E.PLOT_COST), c.x, 0.8, c.z, '#ffd0c0'); }
  } else if (i >= 0 && i < f.plots.length) {
    const p = f.plots[i];
    if (!p) {
      const ok = E.plant(state, i, selected);
      tip(ok ? 'Đã gieo ' + E.crops[selected].name : 'Hết hạt ' + E.crops[selected].name);
      if (ok) fx.emit(c.x, 0.15, c.z, 0x5a3c22, 18, 0.9, 1.2);
    } else if (p.ready === null) {
      E.water(state, i); tip('Đã tưới, cây bắt đầu lớn 💧');
      fx.emit(c.x, 0.5, c.z, 0x7cc4ff, 34, 1.1, 0.6, 3.5, 0.8);
    } else if (state.gameMs >= p.ready) {
      E.harvest(state, i); tip('Thu hoạch ' + E.crops[p.crop].name + ' ' + E.crops[p.crop].icon);
      fx.emit(c.x, 0.3, c.z, CROP_COLOR[p.crop] || 0x6fbf4a, 22, 1.0, 2.0);
      floatText('+1 ' + E.crops[p.crop].icon, c.x, 0.7, c.z);
    }
  }
  save();
  redrawScene();
}

const COOP_STAND = [3.0, 3.45, 4.6, [3, 1]];
function actCoop() { doJob('feed', COOP_STAND, doCoop); }
function doCoop() {
  E.sync(state);
  const f = state.farm;
  if (E.eggs(state)) { tip('Đã lấy ' + f.chickens + ' quả trứng 🥚'); floatText('+' + f.chickens + ' 🥚', 3, 1.2, 2); }
  else if (E.feed(state)) { tip('Gà đã ăn, trứng có sau 24 giờ game'); henFeedFx(); }
  else tip('Gà đang no, chờ đẻ trứng');
  save();
  redrawScene();
}
function henFeedFx() {
  fx.emit(3, 0.5, 2.7, 0xe5ad50, 30, 2.2, 1.0, 4, 0.9);
  hens.forEach(h => { h.flap = 1.3; h.tx = 2.6 + Math.random() * 0.8; h.tz = 2.6 + Math.random() * 0.3; h.wait = 0; });
}

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const pickTargets = [...plotHitboxes, coopHitbox];
let pointerDown = null;

function raycastAt(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(pickTargets, false);
  for (const h of hits) {
    const d = h.object.userData;
    if (d.kind === 'coop') return d;
    const cap = Math.min(E.PLOT_CAP[E.levelOf(state.farm.xp) - 1], 12);
    if (d.kind === 'plot' && (d.index < state.farm.plots.length || (d.index === state.farm.plots.length && d.index < cap))) return d;
  }
  return null;
}

// ---------- Quy hoạch: nhấn giữ 0,45 giây lên ô đất, cây hoặc con vật rồi kéo tới chỗ mới ----------
const HOLD_MS = 450;
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const groundHit = new THREE.Vector3();
const BLOCKED = [[-4.4, 0.4, -5.4, -1.7], [1.9, 4.1, -0.1, 3.0], [2, 5, -5, -3]]; // nhà, chuồng gà, ao
const inBlocked = (x, z, r = 0) => BLOCKED.some(([x1, x2, z1, z2]) => x + r > x1 && x - r < x2 && z + r > z1 && z - r < z2);
const dragRing = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }));
dragRing.rotation.x = -Math.PI / 2; dragRing.visible = false; scene.add(dragRing);
let holdTimer = null, drag = null, activePointers = 0;

function pickMovable(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  const list = movables.filter(m => m.kind === 'free' && m.obj.visible);
  const hits = raycaster.intersectObjects(list.map(m => m.pick), true);
  for (const h of hits) {
    for (let o = h.object; o; o = o.parent) { const m = list.find(x => x.pick === o); if (m) return m; }
  }
  // Ô đất: lấy đúng ô nằm dưới con trỏ trên mặt đất (hộp va chạm cao dễ bắt nhầm ô phía trước)
  groundPlane.constant = -0.1;
  const g = raycaster.ray.intersectPlane(groundPlane, groundHit);
  groundPlane.constant = 0;
  if (!g) return null;
  const gx = Math.floor(g.x + HALF), gy = Math.floor(g.z + HALF);
  return movables.find(m => m.kind === 'plot' && plotGroups[m.index].visible && plotCell(m.index).gx === gx && plotCell(m.index).gy === gy) || null;
}
function groundAt(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  return raycaster.ray.intersectPlane(groundPlane, groundHit);
}
// Chỗ hợp lệ cho ô đất: trong hàng rào, không trùng ô khác, không đè nhà/chuồng/ao
function plotFree(i, gx, gy) {
  if (gx < 0 || gy < 0 || gx >= GRID || gy >= GRID) return false;
  const c = cellXZ(gx, gy);
  if (inBlocked(c.x, c.z, 0.4)) return false;
  for (let j = 0; j < 12; j++) { if (j === i || !plotGroups[j].visible) continue; const o = plotCell(j); if (o.gx === gx && o.gy === gy) return false; }
  return true;
}
function startDrag(m) {
  if (m.kind === 'plot' && farmer.job) { tip('Bác nông dân đang làm ở ô đất, chờ xong rồi dời nhé'); return; }
  const o = m.obj.position;
  drag = { m, ox: o.x, oz: o.z, oy: o.y, ok: true, gx: null, gy: null };
  if (m.kind === 'plot') { const c = plotCell(m.index); drag.gx = c.gx; drag.gy = c.gy; }
  controls.enabled = false;
  hoverFrame.visible = false;
  o.y = drag.oy + 0.25;
  dragRing.position.set(o.x, 0.08, o.z); dragRing.visible = true; dragRing.material.color.set(0xffffff);
  renderer.domElement.style.cursor = 'grabbing';
  if (navigator.vibrate) try { navigator.vibrate(25); } catch (e) { }
  tip('Đang dời ' + m.name.toLowerCase() + ': kéo tới chỗ mới rồi thả tay');
}
function moveDrag(clientX, clientY) {
  const g = groundAt(clientX, clientY);
  if (!g) return;
  const m = drag.m, o = m.obj.position;
  if (m.kind === 'plot') {
    const gx = Math.floor(g.x + HALF), gy = Math.floor(g.z + HALF);
    drag.ok = plotFree(m.index, gx, gy);
    const c = cellXZ(THREE.MathUtils.clamp(gx, 0, GRID - 1), THREE.MathUtils.clamp(gy, 0, GRID - 1));
    o.set(c.x, drag.oy + 0.25, c.z);
    plotHitboxes[m.index].position.set(c.x, 0.32, c.z);
    drag.gx = gx; drag.gy = gy;
  } else {
    const x = THREE.MathUtils.clamp(Math.round(g.x * 4) / 4, -5.6, 5.6), z = THREE.MathUtils.clamp(Math.round(g.z * 4) / 4, -5.6, 5.6);
    drag.ok = !inBlocked(x, z, 0.2);
    o.set(x, drag.oy + 0.25, z);
  }
  dragRing.position.set(o.x, 0.08, o.z);
  dragRing.material.color.set(drag.ok ? 0x9be27a : 0xff6b5b);
}
function endDrag() {
  const m = drag.m, o = m.obj.position;
  if (!drag.ok) {
    o.set(drag.ox, drag.oy, drag.oz);
    if (m.kind === 'plot') plotHitboxes[m.index].position.set(drag.ox, 0.32, drag.oz);
    tip('Chỗ đó không đặt được, đã trả về vị trí cũ');
  } else {
    o.y = drag.oy;
    if (m.kind === 'plot') layout.plots[m.index] = [drag.gx, drag.gy];
    else layout.objs[m.id] = [o.x, o.z];
    saveLayout();
    fx.emit(o.x, 0.15, o.z, 0x8a6a45, 14, 0.8, 1.2);
    tip('Đã dời ' + m.name.toLowerCase() + ' sang chỗ mới');
  }
  dragRing.visible = false;
  controls.enabled = true;
  renderer.domElement.style.cursor = 'grab';
  drag = null;
}
const cancelHold = () => { if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; } };

renderer.domElement.addEventListener('pointerdown', e => {
  activePointers++;
  cancelHold();
  if (activePointers > 1) { pointerDown = null; return; }
  pointerDown = { x: e.clientX, y: e.clientY, id: e.pointerId };
  const m = pickMovable(e.clientX, e.clientY);
  if (m) holdTimer = setTimeout(() => { holdTimer = null; if (pointerDown && pointerDown.id === e.pointerId) startDrag(m); }, HOLD_MS);
});
renderer.domElement.addEventListener('pointercancel', () => { activePointers = Math.max(0, activePointers - 1); cancelHold(); if (drag) { drag.ok = false; endDrag(); } pointerDown = null; });
renderer.domElement.addEventListener('contextmenu', e => { if (drag || holdTimer) e.preventDefault(); });
renderer.domElement.addEventListener('pointermove', e => {
  if (drag) { moveDrag(e.clientX, e.clientY); return; }
  if (holdTimer && pointerDown && Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y) > 6) cancelHold();
  if (e.pointerType !== 'mouse') return;
  const hit = raycastAt(e.clientX, e.clientY);
  if (hit && hit.kind === 'plot') {
    const { gx, gy } = plotCell(hit.index);
    const pos = cellXZ(gx, gy);
    hoverFrame.position.set(pos.x, 0.06, pos.z);
    hoverFrame.visible = true;
    renderer.domElement.style.cursor = 'pointer';
  } else {
    hoverFrame.visible = false;
    renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
  }
});
renderer.domElement.addEventListener('pointerup', e => {
  activePointers = Math.max(0, activePointers - 1);
  cancelHold();
  if (drag) { endDrag(); pointerDown = null; return; }
  if (!pointerDown || pointerDown.id !== e.pointerId) return;
  const moved = Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y);
  pointerDown = null;
  if (moved > 6) return;
  const hit = raycastAt(e.clientX, e.clientY);
  if (!hit) return;
  if (hit.kind === 'coop') actCoop();
  else if (hit.kind === 'plot') actPlot(hit.index);
});

// ---------- Thanh điều khiển dưới ----------
$('#seed').onchange = e => { selected = e.target.value; };
$('#feed').onclick = () => doJob('feed', COOP_STAND, () => { E.sync(state); if (E.feed(state)) { tip('Gà đã ăn'); henFeedFx(); } else tip('Gà đang chờ đẻ hoặc thiếu cám'); save(); redrawScene(); });
$('#eggs').onclick = () => doJob('feed', COOP_STAND, () => { E.sync(state); const n = state.farm.chickens; if (E.eggs(state)) { tip('Đã lấy trứng'); floatText('+' + n + ' 🥚', 3, 1.2, 2); } save(); redrawScene(); });
$('#sell').onclick = () => {
  const before = state.cash;
  Object.keys(state.farm.inventory).forEach(k => E.sell(state, k));
  tip(state.cash > before ? 'Bán được ' + money(state.cash - before) : 'Kho đang trống');
  if (state.cash > before) {
    const fp = farmer.g.position;
    floatText('+' + money(state.cash - before), fp.x, 1.3, fp.z, '#ffe27a');
    fx.emit(fp.x, 1.0, fp.z, 0xf2c94c, 24, 1.2, 2.2);
  }
  save(); redrawScene();
};
$('#skip').onclick = () => { state.gameMs += 6 * E.HOUR; save(); redrawScene(); tip('Đã tua 6 giờ game'); };
$('#reset').onclick = () => { layout.plots = {}; layout.objs = {}; saveLayout(); farmer.job = null; farmer.route = []; state = fresh(); save(); location.reload(); };

// ---------- Cập nhật ngày đêm & hoạt ảnh ----------
const colDaySky = new THREE.Color(0xa8d8f0);
const colDawnSky = new THREE.Color(0xf0a672);
const colNightSky = new THREE.Color(0x16233f);
const colHemiDay = new THREE.Color(0xdff2ff);
const colHemiNight = new THREE.Color(0x3f5b8f);
const colSunDay = new THREE.Color(0xfff4d6);
const colSunDusk = new THREE.Color(0xff9b60);
const colMoon = new THREE.Color(0x88a8dc);
const skyTmp = new THREE.Color();

function updateDayNight() {
  const hour = (state.gameMs % E.DAY) / E.HOUR;
  const isNight = hour < 6 || hour >= 18;
  if (!isNight) {
    const t = (hour - 6) / 12; // 0 (6h) -> 0.5 (12h) -> 1 (18h)
    const ang = t * Math.PI;
    sunLight.position.set(Math.cos(ang) * 18, Math.max(2.6, Math.sin(ang) * 20), 7);
    const edge = Math.min(1, Math.sin(ang) * 2.2);
    skyTmp.copy(colDawnSky).lerp(colDaySky, edge);
    sunLight.color.copy(colSunDusk).lerp(colSunDay, edge);
    sunLight.intensity = 0.75 + 0.65 * edge;
    hemiLight.color.copy(colHemiDay);
    hemiLight.intensity = 0.58 + 0.32 * edge;
    mats.windowLit.emissiveIntensity = 0;
    windowGlowLight.intensity = 0;
  } else {
    const nt = hour >= 18 ? (hour - 18) / 12 : (hour + 6) / 12;
    const ang = nt * Math.PI;
    sunLight.position.set(-Math.cos(ang) * 14, Math.max(6, Math.sin(ang) * 16), -6);
    const duskBlend = hour >= 18 && hour < 19 ? 1 - (hour - 18) : hour >= 5 && hour < 6 ? hour - 5 : 0;
    skyTmp.copy(colNightSky).lerp(colDawnSky, duskBlend * 0.65);
    sunLight.color.copy(colMoon);
    sunLight.intensity = 0.34;
    hemiLight.color.copy(colHemiNight);
    hemiLight.intensity = 0.42;
    mats.windowLit.emissiveIntensity = 1.6;
    windowGlowLight.intensity = 1.4;
  }
  scene.background.copy(skyTmp);
  scene.fog.color.copy(skyTmp);
  // Tranh phông nhuộm theo giờ: trưa giữ nguyên màu, hoàng hôn ngả cam, đêm xanh thẫm
  if (backdrop) {
    if (!isNight) { const t = (hour - 6) / 12, edge = Math.min(1, Math.sin(t * Math.PI) * 2.2); backdrop.material.color.copy(colBackDusk).lerp(colBackDay, edge); }
    else { const dusk = hour >= 18 && hour < 19 ? 1 - (hour - 18) : hour >= 5 && hour < 6 ? hour - 5 : 0; backdrop.material.color.copy(colBackNight).lerp(colBackDusk, dusk * 0.6); }
  }
}
// ---------- Phông nền cảnh quan chibi (ảnh tĩnh do ChatGPT vẽ, cuộn quanh nông trại) ----------
const colBackDay = new THREE.Color(0xffffff), colBackDusk = new THREE.Color(0xffc29a), colBackNight = new THREE.Color(0x34456e);
let backdrop = null;
new THREE.TextureLoader().load(new URL('../assets/3d/backdrop/chibi-landscape.webp', import.meta.url).href, tex => {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.MirroredRepeatWrapping; tex.repeat.set(6, 1); // 6 lần quanh vòng, lật xen kẽ để mép nối liền
  tex.anisotropy = 4;
  const R = 36, H = (2 * Math.PI * R / 6) * tex.image.height / tex.image.width; // giữ đúng tỉ lệ tranh
  const geo = new THREE.CylinderGeometry(R, R, H, 96, 1, true);
  const m = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false });
  backdrop = new THREE.Mesh(geo, m);
  backdrop.position.y = H / 2 - 0.6; // mép cỏ dưới tranh nằm sát mặt đất
  backdrop.rotation.y = 0.6;
  backdrop.renderOrder = -1;
  scene.add(backdrop);
  fallbackMountains.forEach(mt => (mt.visible = false)); farHills.visible = false;
  clouds.forEach(c => scene.remove(c)); // tranh đã có mây chibi
  updateDayNight();
}, undefined, () => console.warn('Không nạp được tranh phông chibi, giữ núi dựng bằng code'));

function signature() {
  return state.farm.plots.map(p => p ? p.crop + (p.ready === null ? 'n' : state.gameMs >= p.ready ? 'r' : 'g' + Math.floor((state.gameMs - (p.ready - E.crops[p.crop].hours * E.HOUR)) / (E.crops[p.crop].hours * E.HOUR) * 3)) : '-').join()
    + '|' + state.farm.plots.length + '|' + (state.farm.eggReady !== null && state.gameMs >= state.farm.eggReady) + '|' + state.farm.chickens;
}

// ---------- Môi trường sống động: mây, khói bếp, đom đóm ----------
const clouds = [];
{
  const cm = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, transparent: true, opacity: 0.92 });
  const cg = new THREE.DodecahedronGeometry(1, 0);
  for (let k = 0; k < 5; k++) {
    const g = new THREE.Group();
    [[0, 0, 0, 1.2], [1.1, -0.2, 0.2, 0.9], [-1.0, -0.25, -0.1, 0.85]].forEach(([x, y, z, sc]) => { const o = new THREE.Mesh(cg, cm); o.position.set(x, y, z); o.scale.set(sc, sc * 0.6, sc); g.add(o); });
    g.position.set(-28 + k * 12, 9 + (k % 3), -8 - (k % 2) * 6);
    scene.add(g); clouds.push(g);
  }
}
const puffN = 24, puffPos = new Float32Array(puffN * 3).fill(-99), puffLife = new Float32Array(puffN);
const puffs = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(puffPos, 3)),
  new THREE.PointsMaterial({ color: 0xd9d9d4, size: 0.42, transparent: true, opacity: 0.45, depthWrite: false }));
puffs.frustumCulled = false; scene.add(puffs);
let puffNext = 0, puffAcc = 0;
const CHIMNEY = [-3.3, 2.95, -4.4];
{ const ch = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.8, 0.28), mats.stone); ch.position.set(CHIMNEY[0], CHIMNEY[1] - 0.4, CHIMNEY[2]); ch.castShadow = true; scene.add(ch); }
const ffN = 24, ffPos = new Float32Array(ffN * 3), ffSeed = Array.from({ length: ffN }, () => [(Math.random() - 0.5) * 11, 0.4 + Math.random() * 1.3, (Math.random() - 0.5) * 11, Math.random() * 6]);
const fireflies = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(ffPos, 3)),
  new THREE.PointsMaterial({ color: 0xfff27a, size: 0.09, transparent: true, opacity: 0.9, depthWrite: false }));
fireflies.frustumCulled = false; scene.add(fireflies);

// Nút bật/giảm chuyển động
const motionBtn = document.createElement('button');
motionBtn.className = 'secondary';
const paintMotionBtn = () => { motionBtn.textContent = motionOn ? '🌀 Chuyển động: Bật' : '🌀 Chuyển động: Giảm'; motionBtn.setAttribute('aria-pressed', String(motionOn)); };
paintMotionBtn();
motionBtn.onclick = () => { motionOn = !motionOn; try { localStorage.setItem(MOTION_KEY, motionOn ? '1' : '0'); } catch (e) { } paintMotionBtn(); tip(motionOn ? 'Đã bật chuyển động' : 'Đã giảm chuyển động'); };
$('#reset').before(motionBtn);

// Đo fps: dưới 30 fps liên tục 3 giây thì sang chế độ nhẹ (tắt bóng đổ, mây, khói, đom đóm, bớt hạt)
let fpsWin = 0, fpsFrames = 0, slowFor = 0;
function watchFps(dt) {
  fpsWin += dt; fpsFrames++;
  if (fpsWin < 1) return;
  const fps = fpsFrames / fpsWin; fpsWin = 0; fpsFrames = 0;
  window.__veque3d.fps = Math.round(fps);
  slowFor = fps < 30 ? slowFor + 1 : 0;
  if (!lowMode && slowFor >= 3) {
    lowMode = true; sunLight.castShadow = false;
    clouds.forEach(c => (c.visible = false)); puffs.visible = false;
    tip('Máy hơi chậm: đã chuyển sang chế độ nhẹ');
  }
}

let eggScale = 0;
function animateLife(now, dt) {
  const t = now / 1000, live = liveGameMs(), hour = (live % E.DAY) / E.HOUR;
  const night = hour < 6 || hour >= 18;
  // Cây lớn liên tục + đung đưa khi chín + lấp lánh
  for (const g of plotGroups) {
    const gr = g.userData.grow; if (!gr) continue;
    const prog = THREE.MathUtils.clamp((live - (gr.ready - gr.total)) / gr.total, 0, 1);
    const sc = (gr.ripe ? 1 : 0.22 + 0.7 * prog) * 1.4;
    gr.plants.forEach((pl, k) => {
      pl.scale.setScalar(sc);
      pl.rotation.z = motionOn ? Math.sin(t * (gr.ripe ? 2.2 : 1.3) + k + gr.i) * (gr.ripe ? 0.09 : 0.04) : 0;
    });
    g.children.forEach(ch => { if (ch.userData.sparkle) { ch.visible = motionOn ? Math.sin(t * 5 + gr.i * 1.3) > 0.3 : true; ch.rotation.y = t * 2; ch.position.y = 0.62 + Math.sin(t * 3 + gr.i) * 0.05; } });
  }
  // Gió
  if (motionOn) swayers.forEach(w => { w.g.rotation.z = Math.sin(t * w.speed + w.phase) * w.amp; w.g.rotation.x = Math.cos(t * w.speed * 0.7 + w.phase) * w.amp * 0.5; });
  // Mây trôi
  if (motionOn && !lowMode) clouds.forEach(c => { c.position.x += dt * 0.35; if (c.position.x > 32) c.position.x = -32; });
  // Khói bếp sáng (5–8h) và chiều (16–19h)
  const cooking = (hour >= 5 && hour < 8) || (hour >= 16 && hour < 19);
  if (motionOn && !lowMode && cooking) {
    puffAcc += dt;
    if (puffAcc > 0.35) { puffAcc = 0; const i = puffNext; puffNext = (puffNext + 1) % puffN; puffPos[i * 3] = CHIMNEY[0]; puffPos[i * 3 + 1] = CHIMNEY[1]; puffPos[i * 3 + 2] = CHIMNEY[2]; puffLife[i] = 4; }
  }
  for (let i = 0; i < puffN; i++) {
    if (puffLife[i] <= 0) continue;
    puffLife[i] -= dt;
    if (puffLife[i] <= 0) { puffPos[i * 3 + 1] = -99; continue; }
    puffPos[i * 3 + 1] += dt * 0.45; puffPos[i * 3] += dt * 0.18;
  }
  puffs.geometry.attributes.position.needsUpdate = true;
  // Đom đóm ban đêm
  fireflies.visible = night && motionOn && !lowMode;
  if (fireflies.visible) {
    ffSeed.forEach(([x, y, z, ph], i) => { ffPos[i * 3] = x + Math.sin(t * 0.6 + ph) * 0.8; ffPos[i * 3 + 1] = y + Math.sin(t * 1.7 + ph) * 0.25; ffPos[i * 3 + 2] = z + Math.cos(t * 0.5 + ph) * 0.8; });
    fireflies.geometry.attributes.position.needsUpdate = true;
    fireflies.material.opacity = 0.55 + 0.4 * Math.sin(t * 4);
  }
  // Trứng bật lên khi xuất hiện
  const target = eggGroup.visible ? 1 : 0;
  eggScale = motionOn ? eggScale + (target - eggScale) * Math.min(1, dt * 7) : target;
  const bounce = motionOn && target ? 1 + Math.sin(Math.min(1, eggScale) * Math.PI) * 0.25 : 1;
  eggGroup.scale.setScalar(Math.max(0.001, eggScale * bounce));
}

const camGoal = new THREE.Vector3();
function animateFarmer(now, dt) {
  const F = farmer, t = now / 1000;
  if (F.route.length) {
    const [tx, tz] = F.route[0];
    const dx = tx - F.g.position.x, dz = tz - F.g.position.z, d = Math.hypot(dx, dz);
    const step = 1.9 * dt;
    if (d <= step) { F.g.position.x = tx; F.g.position.z = tz; F.route.shift(); if (!F.route.length && F.job) { F.pose = 0.6; F.poseT = 0; if (F.job.look) F.g.rotation.y = Math.atan2(F.job.look[0] - tx, F.job.look[1] - tz); } }
    else { F.g.position.x += dx / d * step; F.g.position.z += dz / d * step; F.g.rotation.y = Math.atan2(dx, dz); }
    if (F.walk) { F.walk.paused = false; F.walk.timeScale = 1.25; }
    F.walkT += dt * 9;
    const sw = Math.sin(F.walkT);
    F.legL.rotation.x = sw * 0.6; F.legR.rotation.x = -sw * 0.6; F.armL.rotation.x = -sw * 0.5; F.armR.rotation.x = sw * 0.5;
    F.body.position.y = Math.abs(Math.cos(F.walkT)) * 0.05; F.torso.rotation.x = 0;
    // Camera đi theo mượt nếu nông dân ra gần mép màn hình
    projVec.copy(F.g.position).project(camera);
    if (Math.abs(projVec.x) > 0.7 || Math.abs(projVec.y) > 0.7) { camGoal.set(F.g.position.x, 0.3, F.g.position.z); controls.target.lerp(camGoal, Math.min(1, dt * 1.5)); }
  } else if (F.pose > 0) {
    F.poseT += dt; F.pose -= dt;
    const k = Math.sin(Math.min(1, F.poseT / 0.6) * Math.PI);
    if (F.model) { F.walk && (F.walk.paused = true); F.model.rotation.x = (F.job?.kind === 'water' ? 0.12 : 0.3) * k; F.model.position.y = 0; }
    F.legL.rotation.x = F.legR.rotation.x = 0; F.body.position.y = 0;
    const kind = F.job?.kind;
    if (kind === 'water') { F.can.visible = true; F.armR.rotation.x = -1.2; F.torso.rotation.x = 0.15 * k; F.armR.rotation.z = 0; if (Math.random() < 0.6) { const p = F.g.position, a = F.g.rotation.y; fx.emit(p.x + Math.sin(a) * 0.45, 0.45, p.z + Math.cos(a) * 0.45, 0x7cc4ff, 1, 0.3, 0.2, 3, 0.5); } }
    else if (kind === 'feed') { F.armR.rotation.x = -1.6 * k; F.armL.rotation.x = 0; F.torso.rotation.x = 0.1 * k; }
    else if (kind === 'expand') { F.armL.rotation.x = F.armR.rotation.x = -2.2 + 2.4 * k; F.torso.rotation.x = 0.35 * k; }
    else { F.torso.rotation.x = 0.55 * k; F.armL.rotation.x = F.armR.rotation.x = -0.9 * k; F.body.position.y = -0.08 * k; }
    if (F.pose <= 0) { if (F.model) F.model.rotation.x = 0; F.torso.rotation.x = 0; F.armL.rotation.x = F.armR.rotation.x = 0; F.body.position.y = 0; finishJob(); }
  } else {
    // Đứng thở nhẹ
    if (F.walk) F.walk.paused = true;
    F.legL.rotation.x = F.legR.rotation.x = 0; F.armL.rotation.x = F.armR.rotation.x = motionOn ? Math.sin(t * 1.6) * 0.05 : 0;
    F.body.position.y = 0; F.torso.rotation.x = 0;
  }
}

// ---------- Vòng lặp render & Pause khi tab ẩn ----------
let rafId = null, lastTime = performance.now(), syncAcc = 0, lastSig = signature();
redrawScene();
updateDayNight();

function animate(now) {
  if (document.hidden) { rafId = null; return; }
  rafId = requestAnimationFrame(animate);
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;

  // Đồng bộ engine mỗi ~1 giây
  syncAcc += dt;
  if (syncAcc >= 1) {
    syncAcc = 0;
    E.sync(state); save(); hud();
    const curSig = signature();
    if (curSig !== lastSig) { lastSig = curSig; redrawScene(); }
  }

  // Gợn sóng ao sen
  const wAttr = pondRef.waterMesh.geometry.attributes.position;
  const baseArr = pondRef.waterBaseY;
  const tSec = now * 0.002;
  for (let i = 0; i < wAttr.count; i++) {
    const bx = baseArr[i * 3], bz = baseArr[i * 3 + 2];
    wAttr.setY(i, Math.sin(bx * 2.4 + tSec) * 0.018 + Math.cos(bz * 2.8 + tSec * 1.2) * 0.014);
  }
  wAttr.needsUpdate = true;

  // Gà đi lại quanh sân
  for (const h of hens) {
    const parts = h.mesh.children; // body, wing, head, comb, beak
    if (h.flap > 0) { h.flap -= dt; parts[1].scale.x = 1 + Math.abs(Math.sin(now * 0.03)) * 0.6; parts[1].position.y = 0.21 + Math.abs(Math.sin(now * 0.03)) * 0.05; } else { parts[1].scale.x = 1; parts[1].position.y = 0.19; }
    if (h.wait > 0) {
      h.wait -= dt;
      const peck = motionOn ? Math.max(0, Math.sin(now * 0.011 + h.phase)) : 0;
      h.mesh.rotation.x = peck * 0.55; h.mesh.position.y = 0;
      continue;
    }
    h.mesh.rotation.x = 0;
    const dx = h.tx - h.mesh.position.x, dz = h.tz - h.mesh.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.08) {
      h.wait = 1.0 + Math.random() * 2.4;
      h.tx = 2.2 + Math.random() * 1.6;
      h.tz = 2.15 + Math.random() * 0.7;
    } else {
      const spd = 0.65 * dt;
      h.mesh.position.x += (dx / dist) * Math.min(spd, dist);
      h.mesh.position.z += (dz / dist) * Math.min(spd, dist);
      h.mesh.rotation.y = Math.atan2(dx, dz);
      h.mesh.position.y = Math.abs(Math.sin(now * 0.012 + h.phase)) * 0.04;
    }
  }

  // Giới hạn target OrbitControls trong nông trại
  controls.target.x = THREE.MathUtils.clamp(controls.target.x, -6, 6);
  controls.target.z = THREE.MathUtils.clamp(controls.target.z, -6, 6);
  controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0, 2);
  controls.update();

  animateFarmer(now, dt);
  animateWife(dt);
  for (const mx of mixers) mx.update(dt);
  animateLife(now, dt);
  fx.update(dt);
  updateFloaters(dt);
  watchFps(dt);

  updateDayNight();
  updateLabels();
  renderer.render(scene, camera);
}

function startLoop() {
  if (rafId === null && !document.hidden) {
    lastTime = performance.now();
    rafId = requestAnimationFrame(animate);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
  } else {
    E.sync(state); save(); redrawScene(); updateDayNight(); startLoop();
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
});

window.addEventListener('beforeunload', () => { E.sync(state); save(); });

// Phục vụ kiểm tra nhanh hiệu năng / trạng thái trong DevTools nếu cần
window.__veque3d = {
  get info() { return renderer.info.render; },
  fps: 0,
  get farmer() { return { x: farmer.g.position.x, z: farmer.g.position.z, busy: !!farmer.job }; },
  state: () => state,
  layout: () => layout,
  cam: (x, y, z, tx, ty, tz) => { camera.position.set(x, y, z); controls.target.set(tx, ty, tz); controls.update(); },
  objScreen: id => { const m = movables.find(x => x.id === id); if (!m) return null; const v = m.obj.position.clone().setY(0.3).project(camera); return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight }; },
  plotScreen: i => {
    const { gx, gy } = plotCell(i);
    const pos = cellXZ(gx, gy);
    const v = new THREE.Vector3(pos.x, 0.1, pos.z).project(camera);
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }
};

startLoop();
// Gợi ý một lần: cách dời chỗ quy hoạch
try { if (!localStorage.getItem('veque.3d.hint.move')) { setTimeout(() => tip('Mẹo: nhấn giữ ô đất, cây hoặc con vật rồi kéo để quy hoạch lại'), 2500); localStorage.setItem('veque.3d.hint.move', '1'); } } catch (e) { }
