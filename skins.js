// Ceļa Zīmes — "Garāža" skins: the orange fox on wheels in different costumes.
// Pure functions (no DOM): foxSvg() draws the fox, skinMapSvg() adds the heading arrow below it
// for the map. The same code generates the static files skins/<id>.svg and skins/<id>-map.svg.

// Draws the fox (viewBox 0 0 256 256, content may reach y = -6 for tall hats).
// o.fur [top, bottom], o.line, o.belly, o.ear, o.hub, o.iris — colour overrides;
// o.back / o.body / o.face / o.acc — extra SVG drawn behind, on the body, as the face and on top.
function foxSvg(o = {}) {
 const id = 'f', fur=o.fur||['#ffa24a','#f06a1c'], line=o.line||'#b9480f', belly=o.belly||'#fff8ef', hub=o.hub||'#ff8a2a';
 return `<svg viewBox="0 0 256 256" width="256" height="256" xmlns="http://www.w3.org/2000/svg">
<defs><linearGradient id="${id}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${fur[0]}"/><stop offset="1" stop-color="${fur[1]}"/></linearGradient>
<radialGradient id="${id}e" cx=".45" cy=".4" r=".6"><stop offset="0" stop-color="${o.iris||'#6b3a1a'}"/><stop offset="1" stop-color="#1a1210"/></radialGradient></defs>
<ellipse cx="128" cy="238" rx="66" ry="7" fill="#000" opacity=".15"/>
${o.back||''}
<path d="M168 186 Q222 182 220 140 Q218 116 200 112 Q206 140 186 156 Q170 166 160 170Z" fill="url(#${id}f)" stroke="${line}" stroke-width="3.5" stroke-linejoin="round"/>
<path d="M200 112 Q218 116 220 140 Q212 128 198 126Z" fill="${belly}"/>
<ellipse cx="128" cy="186" rx="50" ry="32" fill="url(#${id}f)" stroke="${line}" stroke-width="3.5"/>
<ellipse cx="128" cy="192" rx="28" ry="20" fill="${belly}"/>
${o.body||''}
${[94,162].map(x=>`<circle cx="${x}" cy="216" r="19" fill="#1f242c"/><circle cx="${x}" cy="216" r="9" fill="${hub}"/><circle cx="${x}" cy="216" r="3.5" fill="#1f242c"/><path d="M${x-12} ${210} a14 14 0 0 1 10 -9" stroke="#fff" stroke-width="3" opacity=".25" fill="none" stroke-linecap="round"/>`).join('')}
<path d="M56 96 Q44 44 62 22 Q92 40 104 64Z" fill="url(#${id}f)" stroke="${line}" stroke-width="3.5" stroke-linejoin="round"/>
<path d="M200 96 Q212 44 194 22 Q164 40 152 64Z" fill="url(#${id}f)" stroke="${line}" stroke-width="3.5" stroke-linejoin="round"/>
<path d="M64 80 Q58 50 66 36 Q84 48 92 66Z" fill="${o.ear||'#3b2518'}"/><path d="M192 80 Q198 50 190 36 Q172 48 164 66Z" fill="${o.ear||'#3b2518'}"/>
<path d="M128 46 C70 46 46 80 48 116 C50 150 84 166 128 166 C172 166 206 150 208 116 C210 80 186 46 128 46Z" fill="url(#${id}f)" stroke="${line}" stroke-width="3.5"/>
<path d="M50 118 Q86 104 128 132 Q170 104 206 118 C202 150 170 166 128 166 C86 166 54 150 50 118Z" fill="${belly}"/>
<path d="M112 52 Q128 62 144 52 Q136 70 128 74 Q120 70 112 52Z" fill="${belly}" opacity=".9"/>
${o.face||`${[-1,1].map(s=>`<ellipse cx="${128+s*31}" cy="108" rx="15" ry="18" fill="url(#${id}e)"/><ellipse cx="${128+s*31+5}" cy="101" rx="5.5" ry="6.5" fill="#fff"/><circle cx="${128+s*31-5}" cy="115" r="2.6" fill="#fff" opacity=".8"/>`).join('')}
<path d="M${128-31-16} 86 Q${128-31} 80 ${128-31+13} 87 M${128+31-13} 87 Q${128+31} 80 ${128+31+16} 86" stroke="${line}" stroke-width="4" fill="none" stroke-linecap="round" opacity=".7"/>`}
<path d="M118 132 Q128 126 138 132 Q136 142 128 143 Q120 142 118 132Z" fill="#1d1513"/><ellipse cx="124" cy="132" rx="3.5" ry="2" fill="#fff" opacity=".6"/>
<path d="M128 143 L128 148 M114 147 Q121 156 128 148 Q135 156 142 147" stroke="#1d1513" stroke-width="3.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
<ellipse cx="80" cy="134" rx="11" ry="7" fill="#ff7c7c" opacity=".45"/><ellipse cx="176" cy="134" rx="11" ry="7" fill="#ff7c7c" opacity=".45"/>
${o.acc||''}</svg>`}

// Mythic glow behind the fox (same look as the other characters' mythic aura, tools/skins/chars.js).
function foxAura(c) {
  return `<defs><radialGradient id="fa" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${c}" stop-opacity=".75"/><stop offset=".6" stop-color="${c}" stop-opacity=".25"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient></defs><circle cx="128" cy="128" r="128" fill="url(#fa)"/>`;
}

// Costume art per skin id (ids match public.skins in supabase/coins-1.sql).
const SKIN_ART = {
pilot: {body:`<path d="M80 168 Q128 186 176 168 L178 182 Q128 204 78 182Z" fill="#fff"/><path d="M150 180 Q170 200 190 196 L186 210 Q164 210 146 186Z" fill="#fff" stroke="#dfe4ea" stroke-width="2"/>`,
 acc:`<path d="M52 92 C52 34 204 34 204 92 C190 70 66 70 52 92Z" fill="#7a4a24" stroke="#4e2e14" stroke-width="3"/>
 <rect x="62" y="70" width="132" height="10" rx="5" fill="#4e2e14"/><circle cx="98" cy="70" r="20" fill="#9fd6ff" stroke="#c9a227" stroke-width="6"/><circle cx="158" cy="70" r="20" fill="#9fd6ff" stroke="#c9a227" stroke-width="6"/>
 <path d="M88 62 l10 -6 M148 62 l10 -6" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`},
  viking: {body:`<path d="M80 172 Q128 152 176 172 L176 200 Q128 214 80 200Z" fill="#8a6d4a"/><path d="M80 186 L176 186" stroke="#5e4a30" stroke-width="4" stroke-dasharray="8 6"/>`,
 acc:`<path d="M60 82 Q50 52 26 40 Q34 70 58 96Z" fill="#f4ecd8" stroke="#b9ab88" stroke-width="3" stroke-linejoin="round"/><path d="M196 82 Q206 52 230 40 Q222 70 198 96Z" fill="#f4ecd8" stroke="#b9ab88" stroke-width="3" stroke-linejoin="round"/>
 <path d="M54 90 C54 34 202 34 202 90Z" fill="#9aa6b5" stroke="#5f6b7a" stroke-width="3"/><rect x="50" y="84" width="156" height="14" rx="7" fill="#c9a227"/><rect x="122" y="44" width="12" height="44" fill="#c9a227"/>
 <circle cx="72" cy="91" r="3" fill="#7a5c10"/><circle cx="100" cy="91" r="3" fill="#7a5c10"/><circle cx="156" cy="91" r="3" fill="#7a5c10"/><circle cx="184" cy="91" r="3" fill="#7a5c10"/>`},
  wizard: {back:`<path d="M66 150 Q48 200 74 228 L182 228 Q208 200 190 150Z" fill="#2b3a8c"/>`,
 acc:`<path d="M128 -6 Q150 30 196 90 L60 90 Q100 40 128 -6Z" fill="#2b3a8c" stroke="#1a2563" stroke-width="3" stroke-linejoin="round"/><path d="M40 92 Q128 70 216 92 Q128 104 40 92Z" fill="#1a2563"/>
 <path d="M118 40 l4 -9 l4 9 l9 4 l-9 4 l-4 9 l-4 -9 l-9 -4Z" fill="#ffd23f"/><circle cx="146" cy="66" r="4" fill="#ffd23f"/><circle cx="104" cy="70" r="3" fill="#fff"/><path d="M160 46 a8 8 0 1 0 6 11 a6 6 0 1 1 -6 -11Z" fill="#ffd23f"/>
 <path d="M206 140 L232 196" stroke="#7a4a24" stroke-width="6" stroke-linecap="round"/><circle cx="204" cy="136" r="9" fill="#9be7ff"/><circle cx="201" cy="133" r="3" fill="#fff"/>`},
  cowboy: {body:`<path d="M90 168 L128 196 L166 168 Q128 178 90 168Z" fill="#e5383b"/><circle cx="110" cy="176" r="2.5" fill="#fff"/><circle cx="128" cy="184" r="2.5" fill="#fff"/><circle cx="146" cy="176" r="2.5" fill="#fff"/>`,
 acc:`<path d="M30 76 Q40 92 128 92 Q216 92 226 76 Q216 64 196 72 Q128 82 60 72 Q40 64 30 76Z" fill="#a0652e" stroke="#6e4019" stroke-width="3"/>
 <path d="M72 76 Q72 22 100 24 Q114 36 128 30 Q142 36 156 24 Q184 22 184 76 Q128 86 72 76Z" fill="#b8763a" stroke="#6e4019" stroke-width="3"/><path d="M74 68 Q128 78 182 68" stroke="#3a2418" stroke-width="7" fill="none"/>`},
  chef: {body:`<path d="M78 172 Q128 160 178 172 L178 202 Q128 214 78 202Z" fill="#fff" stroke="#dfe4ea" stroke-width="2"/><path d="M116 168 L128 184 L140 168" fill="#e5383b"/><circle cx="128" cy="194" r="3" fill="#9aa6b5"/>`,
 acc:`<path d="M80 84 L80 54 Q60 50 62 32 Q66 12 90 18 Q98 0 128 2 Q158 0 166 18 Q190 12 194 32 Q196 50 176 54 L176 84Z" fill="#fff" stroke="#dfe4ea" stroke-width="3"/><rect x="78" y="70" width="100" height="16" rx="4" fill="#f4f6f9" stroke="#dfe4ea" stroke-width="2"/>
 <path d="M104 30 Q110 44 106 56 M152 30 Q146 44 150 56" stroke="#e6e9ee" stroke-width="3" fill="none"/>`},
  ninja: {body:`<path d="M80 172 Q128 152 176 172 L176 200 Q128 214 80 200Z" fill="#23262e"/><rect x="80" y="182" width="96" height="8" fill="#e5383b"/>`,
 acc:`<path d="M48 84 Q128 62 208 84 L208 98 Q128 76 48 98Z" fill="#e5383b"/><path d="M206 88 Q228 90 236 74 M206 94 Q230 102 240 92" stroke="#e5383b" stroke-width="8" fill="none" stroke-linecap="round"/>
 <path d="M52 124 Q90 112 128 128 Q166 112 204 124 C200 152 170 166 128 166 C86 166 56 152 52 124Z" fill="#23262e"/><path d="M84 140 Q128 128 172 140" stroke="#3a3f4a" stroke-width="3" fill="none"/>`},
  rally: {body:`<path d="M80 172 Q128 152 176 172 L176 200 Q128 214 80 200Z" fill="#1d4ed8"/><path d="M104 166 L118 210 M138 166 L152 210" stroke="#fff" stroke-width="6"/>`,
 acc:`<path d="M46 110 C40 30 216 30 210 110 L196 110 C190 80 66 80 60 110Z" fill="#fff" stroke="#c6ced8" stroke-width="3"/><path d="M70 60 Q128 30 186 60" stroke="#1d4ed8" stroke-width="10" fill="none" stroke-linecap="round"/><path d="M90 48 Q128 34 166 48" stroke="#e5383b" stroke-width="5" fill="none"/>
 <path d="M64 86 Q128 68 192 86 L188 100 Q128 84 68 100Z" fill="#1d2a3d" opacity=".85"/><path d="M78 88 l20 -4" stroke="#fff" stroke-width="3" opacity=".6" stroke-linecap="round"/>
 <rect x="22" y="40" width="34" height="26" rx="4" fill="#fff" stroke="#1d2a3d" stroke-width="2.5"/><path d="M25 43 h7 v7 h-7z M39 43 h7 v7 h-7z M32 50 h7 v7 h-7z M46 50 h7 v7 h-7z M25 57 h7 v7 h-7z M39 57 h7 v7 h-7z" fill="#1d2a3d"/>`},
  // Mythic (1000+): mirdzums ap tēlu kā citiem dzīvniekiem (tools/skins/chars.js aura) + īpašs efekts.
  kitsune: {fur:['#fffdf7','#ffe0b8'],line:'#c2541a',belly:'#ffffff',ear:'#e5383b',hub:'#ffd23f',iris:'#d62828',
 back:`${foxAura('#ffb347')}<defs><linearGradient id="ktl" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff8a2a"/><stop offset=".62" stop-color="#ffc06a"/><stop offset=".8" stop-color="#fffdf7"/></linearGradient></defs>
 ${[-72,-54,-36,-18,0,18,36,54,72].map(a=>`<path transform="translate(128 178) rotate(${a}) scale(${1-Math.abs(a)/72*.2})" d="M-14 0 Q-36 -62 -16 -122 Q0 -150 16 -122 Q36 -62 14 0Z" fill="url(#ktl)" stroke="#c2541a" stroke-width="3" stroke-linejoin="round"/>`).join('')}`,
 face:`${[-1,1].map(s=>`<path d="M${128+s*46} 110 Q${128+s*31} 94 ${128+s*16} 108 Q${128+s*31} 120 ${128+s*46} 110Z" fill="#1d1513"/><circle cx="${128+s*31}" cy="108" r="6" fill="#d62828"/><circle cx="${128+s*31+2}" cy="106" r="2" fill="#fff"/><path d="M${128+s*48} 98 Q${128+s*58} 104 ${128+s*56} 116" stroke="#e5383b" stroke-width="4" fill="none" stroke-linecap="round"/>`).join('')}`,
 acc:`<path d="M128 62 Q118 74 128 86 Q138 74 128 62Z" fill="#e5383b"/><circle cx="128" cy="76" r="3" fill="#ffd23f"/>
 ${[[34,70,1],[222,64,1.2],[30,168,.9],[226,176,1]].map(([x,y,k])=>`<g transform="translate(${x} ${y}) scale(${k})"><path d="M0 14 C-12 10 -12 -4 0 -18 C2 -8 12 -6 10 4 C8 12 4 14 0 14Z" fill="#5ec8ff" opacity=".85"/><path d="M0 10 C-5 8 -5 0 0 -8 C2 -2 6 0 4 5Z" fill="#e8f8ff"/></g>`).join('')}`},
  aurora: {fur:['#2b5f8f','#14213d'],line:'#7ef9c5',belly:'#d9fff1',ear:'#0b1530',hub:'#7ef9c5',iris:'#2ee6c5',
 back:`${foxAura('#4fe3b0')}<defs><linearGradient id="aur" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2ee6c5" stop-opacity="0"/><stop offset=".3" stop-color="#2ee6c5" stop-opacity=".85"/><stop offset=".65" stop-color="#9b7cff" stop-opacity=".85"/><stop offset="1" stop-color="#ff5fa2" stop-opacity="0"/></linearGradient></defs>
 <path d="M6 70 Q60 20 128 50 Q196 80 250 30 L250 62 Q196 112 128 82 Q60 52 6 102Z" fill="url(#aur)"/><path d="M10 130 Q64 92 128 116 Q192 140 246 104 L246 124 Q192 160 128 136 Q64 112 10 150Z" fill="url(#aur)" opacity=".7"/>`,
 acc:`<path d="M84 60 L96 30 L112 52 L128 20 L144 52 L160 30 L172 60Z" fill="#d9fff1" stroke="#7ef9c5" stroke-width="3" stroke-linejoin="round"/><circle cx="128" cy="40" r="5" fill="#9b7cff"/><circle cx="98" cy="46" r="3.5" fill="#2ee6c5"/><circle cx="158" cy="46" r="3.5" fill="#ff5fa2"/>
 ${[[36,40,8],[222,46,9],[32,190,6],[228,196,7],[210,150,5]].map(([x,y,r])=>`<path d="M${x} ${y-r} L${x+r*.3} ${y-r*.3} L${x+r} ${y} L${x+r*.3} ${y+r*.3} L${x} ${y+r} L${x-r*.3} ${y+r*.3} L${x-r} ${y} L${x-r*.3} ${y-r*.3}Z" fill="#fff"/>`).join('')}
 ${[[104,176],[150,196],[118,206],[140,180]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="2" fill="#fff" opacity=".9"/>`).join('')}`},
  // 2. Mythic kārta (2000 / 2500) — tās pašas tēmas kā citiem tēliem (tools/skins/sets.js X.stormCloud, X.oakWreath …)
  thunder: {fur:['#8b9bb4','#3f4b63'],line:'#1c2333',belly:'#dfe7f5',ear:'#1c2333',hub:'#ffe14d',iris:'#ffe14d',
 back:foxAura('#7fa7ff'),
 acc:`<path d="M74 34 Q70 10 96 12 Q104 -6 128 -2 Q152 -6 160 12 Q186 10 182 34 Q184 46 168 46 L88 46 Q72 46 74 34Z" fill="#59657d" stroke="#1c2333" stroke-width="3"/><path d="M92 22 Q100 14 112 18" stroke="#8b9bb4" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M120 44 L110 64 L124 62 L116 82" stroke="#ffe14d" stroke-width="5" fill="none" stroke-linejoin="round" stroke-linecap="round"/>` + [[30, 60, 1], [214, 130, .8], [222, 40, .9], [34, 160, .8]].map(([x, y, k]) => `<path transform="translate(${x} ${y}) scale(${k})" d="M6 -22 L-8 2 L2 2 L-6 24 L12 -4 L2 -4 L10 -22Z" fill="#ffe14d" stroke="#b08a00" stroke-width="2" stroke-linejoin="round"/>`).join('')},
  ligo: {fur:['#ffd98a','#e0a63a'],line:'#7a4a10',belly:'#fff6dc',ear:'#7a4a10',hub:'#ffd23f',iris:'#5a3a12',
 back:foxAura('#ffe066'),
 acc:`<path d="M54 86 Q128 56 202 86" stroke="#3f7a34" stroke-width="5" fill="none"/>` + [[58, 84, -50], [74, 74, -35], [92, 66, -22], [110, 62, -8], [146, 62, 8], [164, 66, 22], [182, 74, 35], [198, 84, 50]].map(([x, y, r], i) => `<path transform="translate(${x} ${y}) rotate(${r + (i % 2 ? 20 : -20)})" d="M0 0 C-4 -3 -10 -2 -8 -7 C-12 -9 -9 -14 -5 -13 C-6 -18 0 -20 0 -24 C0 -20 6 -18 5 -13 C9 -14 12 -9 8 -7 C10 -2 4 -3 0 0Z" fill="${i % 2 ? '#5aa84a' : '#3f8f3a'}" stroke="#24481e" stroke-width="1.6"/>`).join('') + [[100, 70], [156, 70]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="4.5" ry="6" fill="#c08a3a" stroke="#6e4019" stroke-width="1.5"/><path d="M${x - 5} ${y - 4} Q${x} ${y - 9} ${x + 5} ${y - 4}" fill="#6e4019"/>`).join('') + `<circle cx="128" cy="58" r="7" fill="#ffd23f" stroke="#b07800" stroke-width="2"/>` + `<g transform="translate(36 186)"><path d="M0 40 C2 20 -2 10 0 0" stroke="#3f8f3a" stroke-width="4" fill="none"/>${[-1, 1].map(s => [10, 20, 30].map(y => `<path d="M0 ${y} q${s * 14} -4 ${s * 18} -12" stroke="#3f8f3a" stroke-width="3" fill="none"/>`).join('')).join('')}<circle cx="0" cy="-4" r="16" fill="#ffe066" opacity=".35"/>${[0, 60, 120, 180, 240, 300].map(r => `<ellipse cx="0" cy="-12" rx="4" ry="8" fill="#ff5f5f" transform="translate(0 -4) rotate(${r})"/>`).join('')}<circle cx="0" cy="-4" r="4" fill="#ffe066"/></g>` + [[214, 40, 3], [226, 70, 2.5], [200, 20, 2], [40, 50, 2.5], [226, 150, 3]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffb300"/>`).join('')},
  rainbow: {fur:['#ff5fa2','#6c5ce7'],line:'#4b2fb0',belly:'#fff4fb',ear:'#3a1e8a',hub:'#2ee6c5',iris:'#7c3aed',acc:`<path d="M30 50 l5 -12 l5 12 l12 5 l-12 5 l-5 12 l-5 -12 l-12 -5Z" fill="#ffd23f"/><path d="M212 160 l4 -9 l4 9 l9 4 l-9 4 l-4 9 l-4 -9 l-9 -4Z" fill="#2ee6c5"/><circle cx="216" cy="40" r="5" fill="#ff5fa2"/>`}
};

// Shop image: the fox alone.
function skinShopSvg(id) {
  const art = SKIN_ART[id];
  return art ? foxSvg(art).replace('viewBox="0 0 256 256" width="256" height="256"', 'viewBox="0 -8 256 264" width="256" height="264"') : '';
}
// Map image (static file): the character upright with a small arrow below it pointing north.
// On the live map the arrow is a separate element rotated to the driving direction (see presence.js).
function skinMapFromShop(shop) {
  if (!shop) return '';
  const inner = shop.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  return `<svg viewBox="0 0 256 320" width="256" height="320" xmlns="http://www.w3.org/2000/svg">
<g transform="translate(0 8)">${inner}</g>${SKIN_ARROW_SVG.replace(/^<svg[^>]*>/, '<g transform="translate(98 260)">').replace(/<\/svg>$/, '</g>')}</svg>`;
}
function skinMapSvg(id) { return skinMapFromShop(skinShopSvg(id)); }
// Heading arrow (60 × 60), points up.
const SKIN_ARROW_SVG = '<svg viewBox="0 0 60 60" width="60" height="60" xmlns="http://www.w3.org/2000/svg">' +
  '<path d="M30 4 52 54 30 42 8 54Z" fill="#1e5bb8" stroke="#fff" stroke-width="5" stroke-linejoin="round"/></svg>';

const skinUrlCache = new Map();
// data: URL of a skin's image — used for <img> in the Garage and on the map. Foxes are drawn here;
// the other characters by skins-art.js (generated by tools/skins/build.js). Cached.
function skinDataUrl(id) {
  if (!skinUrlCache.has(id)) {
    const svg = skinShopSvg(id) || (typeof skinArtSvg === 'function' ? skinArtSvg(id) : '');
    if (!svg) return '';                                            // unknown (or art not loaded yet) — not cached
    skinUrlCache.set(id, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
  }
  return skinUrlCache.get(id);
}
function skinArrowUrl() { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(SKIN_ARROW_SVG); }

// Rarity tier by price (same rule as the generated column public.skins.rarity).
function skinRarity(price) { return price >= 1000 ? 'mythic' : price >= 600 ? 'epic' : price >= 400 ? 'rare' : 'common'; }
const SKIN_RARITY_LABEL = { common: 'Parasts', rare: 'Rets', epic: 'Episks', mythic: 'Mythic' };
// Characters (Garage filter). Ids match public.skins.animal (supabase/coins-3-skins.sql).
const SKIN_CHARS = { fox: 'Lapsa', bear: 'Lācis', cat: 'Kaķis', panda: 'Panda', penguin: 'Pingvīns', owl: 'Pūce', bunny: 'Zaķis', raccoon: 'Jenots' };

// Fallback catalogue (the server list wins when available).
// BEGIN SKINS CATALOG — generated by tools/skins/build.js, do not edit by hand
const SKINS_DEFAULT = [
  { id: 'chef', name: 'Pavārs', price: 200, character: 'fox' },
  { id: 'cowboy', name: 'Kovbojs', price: 300, character: 'fox' },
  { id: 'pilot', name: 'Pilots', price: 350, character: 'fox' },
  { id: 'viking', name: 'Vikings', price: 400, character: 'fox' },
  { id: 'ninja', name: 'Ninja', price: 450, character: 'fox' },
  { id: 'wizard', name: 'Burvis', price: 500, character: 'fox' },
  { id: 'rally', name: 'Rallijs', price: 600, character: 'fox' },
  { id: 'rainbow', name: 'Varavīksne', price: 800, character: 'fox' },
  { id: 'kitsune', name: 'Deviņastu lapsa', price: 1200, character: 'fox' },
  { id: 'aurora', name: 'Ziemeļblāzma', price: 1500, character: 'fox' },
  { id: 'thunder', name: 'Zibens lapsa', price: 2000, character: 'fox' },
  { id: 'ligo', name: 'Jāņu lapsa', price: 2500, character: 'fox' },
  { id: 'bear-zvejnieks', name: 'Zvejnieks', price: 200, character: 'bear' },
  { id: 'bear-mezsargs', name: 'Mežsargs', price: 250, character: 'bear' },
  { id: 'bear-miegainis', name: 'Miegainis', price: 300, character: 'bear' },
  { id: 'bear-ugunsdzesejs', name: 'Ugunsdzēsējs', price: 400, character: 'bear' },
  { id: 'bear-mezcirtejs', name: 'Mežcirtējs', price: 450, character: 'bear' },
  { id: 'bear-arsts', name: 'Ārsts', price: 500, character: 'bear' },
  { id: 'bear-karalis', name: 'Karalis', price: 650, character: 'bear' },
  { id: 'bear-bruninieks', name: 'Bruņinieks', price: 750, character: 'bear' },
  { id: 'bear-zelta-lacis', name: 'Zelta lācis', price: 1200, character: 'bear' },
  { id: 'bear-ledus-lacis', name: 'Ledus lācis', price: 1500, character: 'bear' },
  { id: 'bear-lavas-lacis', name: 'Lavas lācis', price: 2000, character: 'bear' },
  { id: 'bear-meza-gars', name: 'Meža gars', price: 2500, character: 'bear' },
  { id: 'cat-makslinieks', name: 'Mākslinieks', price: 200, character: 'cat' },
  { id: 'cat-rudens', name: 'Rudens', price: 250, character: 'cat' },
  { id: 'cat-pastnieks', name: 'Pastnieks', price: 300, character: 'cat' },
  { id: 'cat-detektivs', name: 'Detektīvs', price: 400, character: 'cat' },
  { id: 'cat-rokzvaigzne', name: 'Rokzvaigzne', price: 450, character: 'cat' },
  { id: 'cat-pirats', name: 'Pirāts', price: 500, character: 'cat' },
  { id: 'cat-faraons', name: 'Faraons', price: 650, character: 'cat' },
  { id: 'cat-supervaronis', name: 'Supervaronis', price: 750, character: 'cat' },
  { id: 'cat-enu-kakis', name: 'Ēnu kaķis', price: 1200, character: 'cat' },
  { id: 'cat-kosmiskais-kakis', name: 'Kosmiskais kaķis', price: 1500, character: 'cat' },
  { id: 'cat-neona-kakis', name: 'Neona kaķis', price: 2000, character: 'cat' },
  { id: 'cat-sakuras-kakis', name: 'Sakuras kaķis', price: 2500, character: 'cat' },
  { id: 'panda-sportists', name: 'Sportists', price: 200, character: 'panda' },
  { id: 'panda-tejas-meistars', name: 'Tējas meistars', price: 250, character: 'panda' },
  { id: 'panda-skolnieks', name: 'Skolnieks', price: 300, character: 'panda' },
  { id: 'panda-dj', name: 'DJ', price: 400, character: 'panda' },
  { id: 'panda-celtnieks', name: 'Celtnieks', price: 450, character: 'panda' },
  { id: 'panda-peldetajs', name: 'Peldētājs', price: 500, character: 'panda' },
  { id: 'panda-dziljuras-nirejs', name: 'Dziļjūras nirējs', price: 650, character: 'panda' },
  { id: 'panda-robots', name: 'Robots', price: 750, character: 'panda' },
  { id: 'panda-puka-panda', name: 'Pūķa panda', price: 1200, character: 'panda' },
  { id: 'panda-dieviska-panda', name: 'Dievišķā panda', price: 1500, character: 'panda' },
  { id: 'panda-zibens-panda', name: 'Zibens panda', price: 2000, character: 'panda' },
  { id: 'panda-kristala-panda', name: 'Kristāla panda', price: 2500, character: 'panda' },
  { id: 'penguin-jurnieks', name: 'Jūrnieks', price: 200, character: 'penguin' },
  { id: 'penguin-ziemas', name: 'Ziemas', price: 250, character: 'penguin' },
  { id: 'penguin-ballite', name: 'Ballīte', price: 300, character: 'penguin' },
  { id: 'penguin-kapteinis', name: 'Kapteinis', price: 400, character: 'penguin' },
  { id: 'penguin-hokejists', name: 'Hokejists', price: 450, character: 'penguin' },
  { id: 'penguin-dzentlmenis', name: 'Džentlmenis', price: 500, character: 'penguin' },
  { id: 'penguin-imperators', name: 'Imperators', price: 650, character: 'penguin' },
  { id: 'penguin-samurajs', name: 'Samurajs', price: 750, character: 'penguin' },
  { id: 'penguin-ledus-karalis', name: 'Ledus karalis', price: 1200, character: 'penguin' },
  { id: 'penguin-zvaigznu-pingvins', name: 'Zvaigžņu pingvīns', price: 1500, character: 'penguin' },
  { id: 'penguin-okeana-valdnieks', name: 'Okeāna valdnieks', price: 2000, character: 'penguin' },
  { id: 'penguin-konfeksu-pingvins', name: 'Konfekšu pingvīns', price: 2500, character: 'penguin' },
  { id: 'owl-absolvents', name: 'Absolvents', price: 200, character: 'owl' },
  { id: 'owl-nakts-gajejs', name: 'Nakts gājējs', price: 250, character: 'owl' },
  { id: 'owl-pasta-puce', name: 'Pasta pūce', price: 300, character: 'owl' },
  { id: 'owl-muzikis', name: 'Mūziķis', price: 400, character: 'owl' },
  { id: 'owl-gaisa-kapteinis', name: 'Gaisa kapteinis', price: 450, character: 'owl' },
  { id: 'owl-arste', name: 'Ārste', price: 500, character: 'owl' },
  { id: 'owl-laika-celotajs', name: 'Laika ceļotājs', price: 650, character: 'owl' },
  { id: 'owl-ziemassvetku-vecitis', name: 'Ziemassvētku vecītis', price: 750, character: 'owl' },
  { id: 'owl-fenikss', name: 'Fēnikss', price: 1200, character: 'owl' },
  { id: 'owl-enu-puce', name: 'Ēnu pūce', price: 1500, character: 'owl' },
  { id: 'owl-spoku-puce', name: 'Spoku pūce', price: 2000, character: 'owl' },
  { id: 'owl-janu-puce', name: 'Jāņu pūce', price: 2500, character: 'owl' },
  { id: 'bunny-darznieks', name: 'Dārznieks', price: 200, character: 'bunny' },
  { id: 'bunny-pavasaris', name: 'Pavasaris', price: 250, character: 'bunny' },
  { id: 'bunny-skrejejs', name: 'Skrējējs', price: 300, character: 'bunny' },
  { id: 'bunny-rokzvaigzne', name: 'Rokzvaigzne', price: 400, character: 'bunny' },
  { id: 'bunny-detektive', name: 'Detektīve', price: 450, character: 'bunny' },
  { id: 'bunny-ugunsdzeseja', name: 'Ugunsdzēsēja', price: 500, character: 'bunny' },
  { id: 'bunny-burvju-makslinieks', name: 'Burvju mākslinieks', price: 650, character: 'bunny' },
  { id: 'bunny-karaliene', name: 'Karaliene', price: 750, character: 'bunny' },
  { id: 'bunny-dieviskais-zakis', name: 'Dievišķais zaķis', price: 1200, character: 'bunny' },
  { id: 'bunny-zelta-zakis', name: 'Zelta zaķis', price: 1500, character: 'bunny' },
  { id: 'bunny-ziedu-zakis', name: 'Ziedu zaķis', price: 2000, character: 'bunny' },
  { id: 'bunny-dargakmens-zakis', name: 'Dārgakmens zaķis', price: 2500, character: 'bunny' },
  { id: 'raccoon-skeiteris', name: 'Skeiteris', price: 200, character: 'raccoon' },
  { id: 'raccoon-mehanikis', name: 'Mehāniķis', price: 250, character: 'raccoon' },
  { id: 'raccoon-picas-kurjers', name: 'Picas kurjers', price: 300, character: 'raccoon' },
  { id: 'raccoon-slepenais-agents', name: 'Slepenais aģents', price: 400, character: 'raccoon' },
  { id: 'raccoon-grafiti-makslinieks', name: 'Grafiti mākslinieks', price: 450, character: 'raccoon' },
  { id: 'raccoon-piratu-kapteinis', name: 'Pirātu kapteinis', price: 500, character: 'raccoon' },
  { id: 'raccoon-vampirs', name: 'Vampīrs', price: 650, character: 'raccoon' },
  { id: 'raccoon-banditu-boss', name: 'Bandītu boss', price: 750, character: 'raccoon' },
  { id: 'raccoon-puka-jenots', name: 'Pūķa jenots', price: 1200, character: 'raccoon' },
  { id: 'raccoon-kosmiskais-jenots', name: 'Kosmiskais jenots', price: 1500, character: 'raccoon' },
  { id: 'raccoon-neona-jenots', name: 'Neona jenots', price: 2000, character: 'raccoon' },
  { id: 'raccoon-vulkana-jenots', name: 'Vulkāna jenots', price: 2500, character: 'raccoon' },
].map(s => ({ ...s, rarity: skinRarity(s.price) }));
// END SKINS CATALOG
if (typeof module !== 'undefined') {
  module.exports = { foxSvg, SKIN_ART, skinShopSvg, skinMapSvg, skinMapFromShop, SKIN_CHARS, skinDataUrl, skinArrowUrl, skinRarity, SKIN_RARITY_LABEL, SKINS_DEFAULT, SKIN_ARROW_SVG };
}
