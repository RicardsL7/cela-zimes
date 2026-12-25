// Ceļa Zīmes — demo brauciens (vizuālā pārveide, 1. posms, 24.12.2026). TIKAI preview (window.CZ_PREVIEW) vai izstrādātāja
// režīmā (CZ_DEV): lai izskatu un kustību var pārbaudīt uz dīvāna, nebraucot.
// Maršruts Rīgā (OSRM, tas pats serveris kā navigācijā): Imanta (Akāciju iela) → Doma laukums → Pļavnieki (Krustpils iela) —
// krustojumi, divi pagriezieni tuvu, U-pagriezieni, nobrauktuves, iekļaušanās, aplis, joslu dati. ~17 km.
// Kā palaist: preview adrese + ?demo=1 vai poga „▶ Demo” kreisajā malā. Beigt — kā parasti („Beigt”).
// Ātrums: pilsētā 50 km/h, krastmalā / tiltos 70, pirms manevra palēnina līdz ~20 (aplī 25), paātrinājums ±2 m/s².
// GPS punkts reizi sekundē (kā īstam telefonam), ar ±3 m troksni; īstais GPS demo laikā netiek ņemts vērā (testa režīms).
// 25.12.2026: demo laikā kreisajā malā — „Kartītes A/B/C” (manevra kartītes sistēmas varianti īpašnieka izvēlei, nav-cues.json
// „cards”) un „Sastrēgums” (ātrums ~6 km/h — laiks līdz manevram pēc īstā ātruma).
// Tīrā funkcija demoSpeedTarget — tests/run.js.
const DEMO_POINTS = [[24.0080, 56.9520], [24.1052, 56.9496], [24.1985, 56.9170]];
const DEMO_DEST = { name: 'Krustpils iela (demo)', sub: 'Demo brauciens — Rīga', lat: 56.916885, lng: 24.198202 };

// Mērķa ātrums (m/s) pēc attāluma līdz nākamajam manevram un ielas
function demoSpeedTarget(toNext, kind, stepName) {
  const cruise = /krastmala|tilts|Krasta/i.test(stepName || '') ? 70 / 3.6 : 50 / 3.6;
  if (kind == null || kind === 'straight' || kind === 'depart') return cruise;
  const slow = kind === 'roundabout' ? 25 / 3.6 : kind === 'uturn' ? 15 / 3.6 : 20 / 3.6;
  if (toNext <= 25) return slow;
  if (toNext >= 160) return cruise;
  return slow + (cruise - slow) * (toNext - 25) / 135;
}

const czDemo = { timer: null, on: false, prevTest: false, jam: false };
function demoAllowed() { return (typeof czIsPreview === 'function' && czIsPreview()) || (typeof CZ_DEV !== 'undefined' && CZ_DEV); }
async function demoStart() {
  if (!demoAllowed() || typeof startNav !== 'function' || !map) return;
  demoStop();
  if (typeof czToast === 'function') czToast('Demo brauciens: meklē maršrutu…');
  let route;
  try {
    const data = await osrmFetch(DEMO_POINTS.map(([lng, lat]) => ({ lng, lat })));
    route = parseOsrmRoute(data.routes[0]);
  } catch (e) { if (typeof czToast === 'function') czToast('Demo maršrutu neizdevās ielādēt — pārbaudi internetu.', true); return; }
  if (state.nav.active && typeof endNav === 'function') endNav();
  czDemo.prevTest = !!state.testMode;
  state.testMode = true;                                   // īstais GPS netiek ņemts vērā (pēc demo — kā bija)
  const s0 = route.coords[0];
  state.me = { lat: s0[1], lng: s0[0], speedKmh: 0, accuracy: 8 };
  state.nav.dest = DEMO_DEST; state.nav.routes = [route]; state.nav.route = route;
  drawRoute(route); signs.setRoute(route); prepareRoute(route);
  startNav();
  stopSimulation();                                        // noklusējuma 50 km/h simulācijas vietā — sava, ar palēnināšanu
  czDemo.on = true;
  demoPanel(true);
  let along = 0, v = 0, t = performance.now();
  const total = route.cum[route.cum.length - 1];
  const tick = () => {
    if (!state.nav.active || state.nav.route !== route || !state.testMode) return demoStop();   // „Beigt”, cits maršruts vai testa režīms izslēgts
    const now = performance.now(), dt = Math.min(2, (now - t) / 1000); t = now;
    const n = typeof navNextSignificant === 'function' ? navNextSignificant(route, along) : null;
    const cur = route.steps.filter(st => route.cum[st._start] <= along + 1).pop();
    let target = demoSpeedTarget(n ? n.toNext : 1e9, n ? navManeuverKind(n.step) : null, cur && cur.name);
    if (czDemo.jam) target = Math.min(target, (4 + Math.random() * 4) / 3.6);   // sastrēgums: 4…8 km/h
    v += Math.max(-2 * dt, Math.min(2 * dt, target - v));
    along = Math.min(total, along + v * dt);
    const p = routePointAt(route, along), jitter = () => (Math.random() - 0.5) * 6 / 111320;
    onFix(p.lat + jitter(), p.lng + jitter() * 1.8, v * 3.6, p.bearing, 1000, 6 + Math.random() * 4, Date.now());
    if (along >= total) v = 0;   // galā stāv; testa režīms paliek, līdz navigācija beigusies (citādi īstais GPS pārrēķinātu ceļu uz demo mērķi)
  };
  tick();
  czDemo.timer = setInterval(tick, 1000);
}
function demoStop() {
  clearInterval(czDemo.timer); czDemo.timer = null;
  if (czDemo.on && typeof state !== 'undefined') state.testMode = czDemo.prevTest;   // īstais GPS atkal strādā
  czDemo.on = false; czDemo.jam = false;
  demoPanel(false);
}
// Demo panelis (tikai preview): kartīšu sistēma A → B → C, sastrēgums ieslēgts / izslēgts
function demoPanel(on) {
  if (typeof document === 'undefined') return;
  let p = document.getElementById('demoPanel');
  if (!on) { if (p) p.hidden = true; return; }
  const T = x => (typeof czT === 'function' ? czT(x) : x);
  if (!p) {
    p = document.createElement('div'); p.id = 'demoPanel'; p.className = 'demo-panel';
    p.innerHTML = '<button type="button" class="demo-sys"><span>Kartītes</span> <b></b></button><button type="button" class="demo-jam"><span>Sastrēgums</span> <b></b></button>';
    document.body.appendChild(p);
    p.querySelector('.demo-sys').addEventListener('click', () => {
      const cards = navCues().cards, keys = Object.keys(cards.variants), cur = navCardSys(cards), next = keys[(keys.indexOf(cur) + 1) % keys.length];
      try { localStorage.setItem('cz.cardSys', next); } catch { /* privātais režīms */ }
      demoPanel(true);
      if (typeof czToast === 'function') czToast(T('Kartīšu sistēma') + ' ' + next + ': ' + (cards.variants[next].name || ''));
    });
    p.querySelector('.demo-jam').addEventListener('click', () => {
      czDemo.jam = !czDemo.jam; demoPanel(true);
      if (typeof czToast === 'function') czToast(T(czDemo.jam ? 'Sastrēgums ieslēgts' : 'Sastrēgums izslēgts'));
    });
  }
  p.hidden = false;
  const cards = typeof navCues === 'function' ? navCues().cards : null;
  p.querySelector('.demo-sys b').textContent = cards ? navCardSys(cards) : 'A';
  p.querySelector('.demo-jam b').textContent = czDemo.jam ? '✓' : '—';
  p.querySelector('.demo-jam').classList.toggle('on', czDemo.jam);
}
function demoInit() {
  if (!demoAllowed()) return;
  const b = document.createElement('button');
  b.type = 'button'; b.id = 'demoBtn'; b.className = 'demo-btn'; b.textContent = '▶ Demo';
  b.setAttribute('aria-label', 'Demo brauciens pa Rīgu');
  b.addEventListener('click', demoStart);
  document.body.appendChild(b);
  if (/[?&]demo=1(&|$)/.test(location.search)) {
    const wait = () => (map && map.getSource && map.getSource('route') && map.isStyleLoaded()) ? setTimeout(demoStart, 800) : setTimeout(wait, 300);
    wait();
  }
}
if (typeof window !== 'undefined') window.addEventListener('load', () => setTimeout(() => { try { demoInit(); } catch (e) { console.warn('demo', e); } }, 1200));
if (typeof module !== 'undefined') module.exports = { demoSpeedTarget, DEMO_POINTS };
