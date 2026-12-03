const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ART = { coin: 'art/coin.png', vbucks: 'art/vbucks.png' };

const FALLBACK =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#2c2c2c"/><circle cx="40" cy="30" r="14" fill="#6e6e6e"/><path d="M12 80c0-16 13-26 28-26s28 10 28 26z" fill="#6e6e6e"/></svg>'
  );

const DEFAULTS = {
  delays: { search: 900, open: 450, process: 2600, success: 400, jitter: 250 },
  products: [
    { lines: ['PIRATE SHOP +', '{VB} V-BUCKS'], vb: 4500, price: '$36.99', theme: 'purple', art: 'vb+coin' },
    { lines: ['PIRATE SHOP'], vb: 0, price: '$15.00', theme: 'gold', art: 'coin' },
    { lines: ['{VB} V-BUCKS +', 'PIRATE SHOP'], vb: 12500, price: '$89.99', theme: 'orange', art: 'vb+coin' }
  ],
  pfps: [
    'pfps/pfp-1.png', 'pfps/pfp-2.png', 'pfps/pfp-3.png', 'pfps/pfp-4.png',
    'pfps/pfp-5.png', 'pfps/pfp-6.png', 'pfps/pfp-7.png'
  ],
  noAvatarChance: 0.07,
  randLevel: true, minLvl: 12, maxLvl: 340,
  balance: '$64.99 available', myName: 'Gift Giver'
};

const KEY = 'pirateShop.cfg.v1';
const cfg = load();
let recipient = null;
let busy = false;

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw) return structuredClone(DEFAULTS);
    const c = Object.assign(structuredClone(DEFAULTS), raw);
    if (!Array.isArray(c.products) || c.products.length !== 3) c.products = structuredClone(DEFAULTS.products);
    if (!Array.isArray(c.pfps)) c.pfps = [...DEFAULTS.pfps];
    c.delays = Object.assign({}, DEFAULTS.delays, raw.delays);
    return c;
  } catch { return structuredClone(DEFAULTS); }
}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch {} };
const escapeAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const escapeHTML = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rnd = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const fmt = (n) => Number(n).toLocaleString('en-US');
const wait = (base) => sleep(Math.max(0, base + rnd(0, cfg.delays.jitter)));

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._t);
  t._t = setTimeout(() => t.classList.remove('show'), 1700);
}

/* ---------- glow follows cursor ---------- */
(() => {
  const glow = $('#glow');
  let x = innerWidth / 2, y = innerHeight / 2, tx = x, ty = y;
  addEventListener('pointermove', (e) => {
    tx = e.clientX; ty = e.clientY;
    document.body.classList.add('moved');
    document.documentElement.style.setProperty('--mx', (e.clientX / innerWidth - 0.5) * 2);
    document.documentElement.style.setProperty('--my', (e.clientY / innerHeight - 0.5) * 2);
  });
  (function loop() {
    x += (tx - x) * 0.1; y += (ty - y) * 0.1;
    glow.style.transform = `translate3d(${x}px,${y}px,0)`;
    requestAnimationFrame(loop);
  })();
})();

/* ---------- art ---------- */
function artHTML(kind) {
  const coin = `<img class="a-coin" src="${ART.coin}" alt="">`;
  const bills = `<img class="a-vb" src="${ART.vbucks}" alt="">`;
  if (kind === 'coin') return coin;
  if (kind === 'vb') return bills;
  return `${bills}<span class="plus">+</span>${coin}`;
}

/* ---------- avatars with rare blanks ---------- */
const isBlank = (src) => /(pfp-6|pfp-7|no-?avatar|default)/i.test(src);
const pick1 = (a) => a[Math.floor(Math.random() * a.length)];

function pickAvatar() {
  const blanks = cfg.pfps.filter(isBlank);
  const normal = cfg.pfps.filter((a) => !isBlank(a));
  if (!blanks.length) return { src: normal.length ? pick1(normal) : FALLBACK, blank: false };
  if (!normal.length) return { src: pick1(blanks), blank: true };
  if (Math.random() < (cfg.noAvatarChance ?? 0.07)) return { src: pick1(blanks), blank: true };
  return { src: pick1(normal), blank: false };
}

/* ---------- cards ---------- */
function renderCards() {
  $('#cards').innerHTML = cfg.products
    .map((p, i) => {
      const lines = p.lines.map((l) => l.replace('{VB}', fmt(p.vb || 0))).join('<br>');
      return `<div class="card ${p.theme}" data-id="${i}" style="--d:${0.2 + i * 0.08}s">
        <div class="lines">${lines}</div>
        <div class="art">${artHTML(p.art)}</div>
        <div class="price">${p.price}</div>
      </div>`;
    })
    .join('');
  $('#cards').querySelectorAll('.card').forEach((c) => {
    c.onclick = () => {
      if (!recipient) {
        const bar = $('#searchbar');
        bar.classList.remove('shake');
        void bar.offsetWidth;
        bar.classList.add('shake');
        $('#q').focus();
        return;
      }
      startCheckout(+c.dataset.id);
    };
  });
}

/* ---------- search ---------- */
$('#searchBtn').onclick = doSearch;
$('#q').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });

let typing;
$('#q').addEventListener('input', () => {
  recipient = null;
  clearTimeout(typing);
  typing = setTimeout(renderSuggest, 260);
});

function renderSuggest() {
  const name = $('#q').value.trim();
  const box = $('#suggest');
  if (!name || !cfg.pfps.length) { box.classList.remove('show'); box.innerHTML = ''; return; }

  const pfp = cfg.pfps.filter((p) => !isBlank(p));
  const src = pfp.length ? pick1(pfp) : FALLBACK;
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const lvl = cfg.randLevel ? rnd(cfg.minLvl, cfg.maxLvl) : 30;
  const joined = `${months[rnd(0, 11)]} ${rnd(1, 28)}, ${rnd(2019, 2024)}`;

  box.innerHTML = `<div class="srow">
      <img alt="" src="${src}">
      <div><div class="nm"></div><div class="meta">Level ${lvl} &middot; Joined ${joined}</div></div>
      <div class="sel">Selected</div>
    </div>`;
  const img = box.querySelector('img');
  img.onerror = () => { img.onerror = null; img.src = FALLBACK; };
  box.querySelector('.nm').textContent = name;
  box.classList.add('show');

  box.querySelector('.srow').onclick = () => {
    recipient = { name, pfp: src };
    box.querySelector('.srow').classList.add('picked');
    toast('Selected: ' + name);
  };
}

async function doSearch() {
  if (busy) return;
  const name = $('#q').value.trim();
  if (!name) {
    const bar = $('#searchbar');
    bar.classList.remove('shake');
    void bar.offsetWidth;
    bar.classList.add('shake');
    $('#q').focus();
    return;
  }
  busy = true;
  const s = $('#searching');
  s.hidden = false;
  $('#suggest').classList.remove('show');
  await wait(cfg.delays.search);
  s.hidden = true;
  busy = false;
  renderSuggest();
}

/* ---------- checkout ---------- */
function startCheckout(i) {
  const p = cfg.products[i];
  if (!p) return;
  const lines = p.lines.map((l) => l.replace('{VB}', fmt(p.vb || 0))).join(' ');
  $('#chkTitle').textContent = lines;
  $('#chkThumb').innerHTML = artHTML(p.art);
  $('#chkSub').textContent = p.price;
  $('#chkTot').textContent = p.price;
  $('#roItem').textContent = lines;
  $('#roTotal').textContent = p.price;
  $('#roUser').textContent = recipient.name;
  $('#balTxt').textContent = cfg.balance;
  const gp = $('#giftPfp');
  gp.src = recipient.pfp;
  gp.onerror = () => { gp.onerror = null; gp.src = FALLBACK; };
  setTimeout(() => $('#ovCheckout').classList.add('show'), Math.max(0, cfg.delays.open + rnd(0, cfg.delays.jitter)));
}

$('#chkX').onclick = () => $('#ovCheckout').classList.remove('show');
$('#ovCheckout').onclick = (e) => { if (e.target.id === 'ovCheckout') $('#ovCheckout').classList.remove('show'); };

document.querySelectorAll('.pm').forEach((pm) => {
  pm.onclick = () => {
    document.querySelectorAll('.pm').forEach((o) => o.classList.remove('on'));
    pm.classList.add('on');
  };
});

$('#giftBtn').onclick = async () => {
  if (busy) return;
  busy = true;
  $('#ovCheckout').classList.remove('show');
  $('#ovProc').classList.add('show');
  $('#roId').textContent = '#' + String(rnd(10000000, 99999999));
  $('#roDate').textContent = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  await wait(cfg.delays.process);
  $('#ovProc').classList.remove('show');
  await wait(cfg.delays.success);
  $('#ovDone').classList.add('show');
  busy = false;
};

$('#doneBtn').onclick = () => {
  $('#ovDone').classList.remove('show');
  recipient = null;
  $('#q').value = '';
  $('#suggest').classList.remove('show');
  $('#suggest').innerHTML = '';
};

/* ---------- mod menu ---------- */
const mod = $('#mod');
document.addEventListener('keydown', (e) => {
  if (e.code === 'ShiftRight' && !e.repeat) {
    e.preventDefault();
    mod.classList.toggle('show');
    if (mod.classList.contains('show')) buildMod();
  }
  if (e.key === 'Escape') {
    mod.classList.remove('show');
    ['ovCheckout', 'ovProc', 'ovDone'].forEach((id) => $('#' + id).classList.remove('show'));
  }
});

function renderDelays() {
  document.querySelectorAll('[data-delay]').forEach((r) => {
    r.value = cfg.delays[r.dataset.delay];
    r.parentElement.querySelector('.v').textContent = cfg.delays[r.dataset.delay] + 'ms';
  });
}
document.querySelectorAll('[data-delay]').forEach((r) => {
  r.oninput = () => {
    cfg.delays[r.dataset.delay] = +r.value;
    r.parentElement.querySelector('.v').textContent = r.value + 'ms';
    save();
  };
});

function renderPfpList() {
  const w = $('#pfpList');
  w.innerHTML = '';
  if (!cfg.pfps.length) {
    w.innerHTML = '<div class="hint">No pfps — results use the placeholder.</div>';
    return;
  }
  cfg.pfps.forEach((src, i) => {
    const d = document.createElement('div');
    d.className = 'p';
    d.innerHTML = `<img alt="" src="${src}"><button title="Remove"></button>`;
    d.querySelector('img').onerror = function () { this.onerror = null; this.src = FALLBACK; };
    d.querySelector('button').onclick = () => {
      cfg.pfps.splice(i, 1);
      save(); renderPfpList();
    };
    w.appendChild(d);
  });
}

function renderProdEditor() {
  const w = $('#prodEditor');
  w.innerHTML = cfg.products
    .map((p, i) => `<div class="pcard">
        <div class="phead">Product ${i + 1}</div>
        <input class="inp" data-i="${i}" data-f="l0" value="${escapeAttr(p.lines[0] || '')}" placeholder="Line 1">
        <input class="inp" data-i="${i}" data-f="l1" value="${escapeAttr(p.lines[1] || '')}" placeholder="Line 2 (blank = none)">
        <input class="inp" data-i="${i}" data-f="vb" type="number" value="${p.vb || 0}" placeholder="V-Bucks">
        <input class="inp" data-i="${i}" data-f="price" value="${escapeAttr(p.price)}" placeholder="$0.00">
      </div>`)
    .join('');
  w.querySelectorAll('input').forEach((inp) => {
    inp.oninput = () => {
      const p = cfg.products[+inp.dataset.i];
      const f = inp.dataset.f;
      if (f === 'l0') p.lines[0] = inp.value || 'PIRATE SHOP';
      if (f === 'l1') p.lines = inp.value ? [p.lines[0] || 'PIRATE SHOP', inp.value] : [p.lines[0] || 'PIRATE SHOP'];
      if (f === 'vb') p.vb = +inp.value || 0;
      if (f === 'price') p.price = inp.value;
      save(); renderCards();
    };
  });
}

function renderBlankSlider() {
  const grp = $('#pfpList').parentElement;
  let w = $('#blankWrap');
  if (!w) { w = document.createElement('div'); w.id = 'blankWrap'; grp.appendChild(w); }
  const pct = Math.round((cfg.noAvatarChance ?? 0.07) * 100);
  w.innerHTML = `<label style="display:block;font-size:10.5px;letter-spacing:.11em;text-transform:uppercase;color:#7f8a99;margin:12px 0 8px">No-avatar chance</label>
    <div class="row"><input type="range" id="blankRange" min="0" max="50" step="1" value="${pct}"><span class="v">${pct}%</span></div>`;
  const r = $('#blankRange');
  r.oninput = () => {
    cfg.noAvatarChance = +r.value / 100;
    r.parentElement.querySelector('.v').textContent = r.value + '%';
    save();
  };
}

function renderMisc() {
  $('#randLevel').checked = cfg.randLevel;
  $('#minLvl').value = cfg.minLvl;
  $('#maxLvl').value = cfg.maxLvl;
  $('#balance').value = cfg.balance;
  $('#myName').value = cfg.myName;
  $('#acctName').textContent = cfg.myName;
}

function buildMod() {
  renderDelays();
  renderProdEditor();
  renderPfpList();
  renderBlankSlider();
  renderMisc();
}

$('#addFiles').onclick = () => $('#filePick').click();
$('#filePick').onchange = (e) => {
  const files = [...e.target.files];
  files.forEach((f) => {
    const fr = new FileReader();
    fr.onload = () => { cfg.pfps.push(fr.result); save(); renderPfpList(); };
    fr.readAsDataURL(f);
  });
  e.target.value = '';
  toast(files.length + ' added');
};

$('#resetPfps').onclick = () => {
  cfg.pfps = [...DEFAULTS.pfps];
  save(); renderPfpList();
  toast('Pfps reset');
};

$('#randLevel').onchange = (e) => { cfg.randLevel = e.target.checked; save(); };
$('#minLvl').oninput = (e) => { cfg.minLvl = +e.target.value || 1; save(); };
$('#maxLvl').oninput = (e) => { cfg.maxLvl = +e.target.value || 2; save(); };
$('#balance').oninput = (e) => { cfg.balance = e.target.value; save(); };
$('#myName').oninput = (e) => { cfg.myName = e.target.value; $('#acctName').textContent = e.target.value; save(); };

$('#jumpDone').onclick = () => {
  if (!recipient) { toast('Select a player first'); return; }
  $('#ovDone').classList.add('show');
};

$('#resetAll').onclick = () => {
  localStorage.removeItem(KEY);
  location.reload();
};

$('#back').onclick = () => toast('Nothing behind this tab');
document.querySelectorAll('.tab').forEach((t) => {
  t.onclick = () => {
    document.querySelectorAll('.tab').forEach((o) => o.classList.remove('on'));
    t.classList.add('on');
  };
});

/* ---------- boot ---------- */
renderCards();
$('#acctName').textContent = cfg.myName;