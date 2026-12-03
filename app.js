const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const fmt = (n) => Number(n).toLocaleString('en-US');
const pick1 = (a) => a[Math.floor(Math.random() * a.length)];

const ART = { coin: 'art/coin.png', vb: 'art/vbucks.png' };

const FALLBACK =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#2c2c2c"/><circle cx="40" cy="30" r="14" fill="#6e6e6e"/><path d="M12 80c0-16 13-26 28-26s28 10 28 26z" fill="#6e6e6e"/></svg>'
  );

const DECLINE_REASONS = [
  'This player is already at their daily gift limit.',
  'The player has too many gifts pending.',
  'This player is in a match and missed the request.',
  "The player's inventory is full.",
  'The gift request timed out before it was accepted.',
  'This player has gifting turned off for their account.'
];

const DEFAULTS = {
  delays: { search: 900, open: 420, process: 2600, success: 420, jitter: 240 },
  declineChance: 0.2,
  forceDecline: false,
  noAvatarChance: 0.07,
  products: [
    { lines: ['PIRATE SHOP +', '{VB} V-BUCKS'], vb: 4500, price: '$36.99', theme: 'purple', art: 'vb+coin' },
    { lines: ['PIRATE SHOP'], vb: 0, price: '$15.00', theme: 'gold', art: 'coin' },
    { lines: ['{VB} V-BUCKS +', 'PIRATE SHOP'], vb: 12500, price: '$89.99', theme: 'orange', art: 'vb+coin' }
  ],
  pfps: [
    'pfps/pfp-1.png', 'pfps/pfp-2.png', 'pfps/pfp-3.png', 'pfps/pfp-4.png',
    'pfps/pfp-5.png', 'pfps/pfp-6.png', 'pfps/pfp-7.png'
  ],
  randLevel: true, minLvl: 12, maxLvl: 340,
  balance: '$64.99 available', myName: 'Gift Giver'
};

const KEY = 'pirateShop.cfg.v2';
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
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._t);
  t._t = setTimeout(() => t.classList.remove('show'), 1800);
}

const fixImg = (img) => { img.onerror = () => { img.onerror = null; img.src = FALLBACK; }; };

/* ---------- cursor glow ---------- */
(() => {
  const glow = $('#glow');
  let x = innerWidth / 2, y = innerHeight / 2, tx = x, ty = y;
  addEventListener('pointermove', (e) => { tx = e.clientX; ty = e.clientY; });
  (function loop() {
    x += (tx - x) * 0.11;
    y += (ty - y) * 0.11;
    glow.style.transform = `translate3d(${x}px,${y}px,0)`;
    requestAnimationFrame(loop);
  })();
})();

/* ---------- avatars ---------- */
const isBlank = (src) => /(pfp-6|pfp-7|no-?avatar|default)/i.test(src);

function pickAvatar() {
  const blanks = cfg.pfps.filter(isBlank);
  const normal = cfg.pfps.filter((a) => !isBlank(a));
  if (!blanks.length) return { src: normal.length ? pick1(normal) : FALLBACK, blank: false };
  if (!normal.length) return { src: pick1(blanks), blank: true };
  if (Math.random() < (cfg.noAvatarChance ?? 0.07)) return { src: pick1(blanks), blank: true };
  return { src: pick1(normal), blank: false };
}

/* ---------- art ---------- */
function artHTML(kind) {
  const bout = `<img class="a-coin" src="${ART.coin}" alt="">`;
  if (kind === 'coin') return bout;
  if (kind === 'vb') return `<img class="a-vb" src="${ART.vb}" alt="">`;
  return `<img class="a-vb" src="${ART.vb}" alt=""><span class="plus">+</span>${bout}`;
}

function plainTitle(p) {
  return p.lines.map((l) => l.replace('{VB}', fmt(p.vb || 0))).join(' ');
}

/* ---------- cards ---------- */
function renderCards() {
  $('#cards').innerHTML = cfg.products
    .map((p, i) => `<div class="card ${p.theme}" data-i="${i}" style="--d:${0.15 + i * 0.07}s">
        <div class="lines">${p.lines.map((l) => esc(l).replace('{VB}', fmt(p.vb || 0))).join('<br>')}</div>
        <div class="art">${artHTML(p.art)}</div>
        <div class="price">${esc(p.price)}</div>
      </div>`)
    .join('');

  $('#cards').querySelectorAll('.card').forEach((c) => {
    c.onclick = () => {
      if (!recipient) {
        $('#searchbar').classList.remove('shake');
        void $('#searchbar').offsetWidth;
        $('#searchbar').classList.add('shake');
        $('#q').focus();
        return;
      }
      startCheckout(+c.dataset.i);
    };
  });
}

/* ---------- search ---------- */
$('#q').addEventListener('input', () => {
  recipient = null;
  $('#gifting').hidden = true;
  $('#cards').classList.add('locked');
  $('#results').innerHTML = '';
});

$('#searchBtn').onclick = doSearch;
$('#q').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });

$('#clearGift').onclick = () => {
  recipient = null;
  $('#gifting').hidden = true;
  $('#cards').classList.add('locked');
  $('#results').querySelectorAll('.res').forEach((r) => { r.classList.remove('picked'); r.classList.remove('dim'); });
  $('#q').focus();
};

function skeletons(n) {
  const box = $('#searching');
  box.innerHTML = Array.from({ length: n }, () => '<div class="skel"></div>').join('');
  box.hidden = false;
}

async function doSearch() {
  if (busy) return;
  const name = $('#q').value.trim();
  if (!name) {
    $('#searchbar').classList.remove('shake');
    void $('#searchbar').offsetWidth;
    $('#searchbar').classList.add('shake');
    $('#q').focus();
    return;
  }

  busy = true;
  recipient = null;
  $('#gifting').hidden = true;
  $('#cards').classList.add('locked');
  $('#results').innerHTML = '';
  skeletons(3);

  const picked = pickAvatar();
  await sleep(Math.max(0, cfg.delays.search + rnd(0, cfg.delays.jitter)));
  if (picked.blank) await sleep(280 + Math.random() * 620);

  $('#searching').hidden = true;
  $('#searching').innerHTML = '';
  busy = false;
  renderResults(name);
}

function renderResults(name) {
  const suffixes = ['', '_' + pick1(['yt', 'ttv', 'gg', 'x']), String(rnd(10, 99))];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const box = $('#results');
  box.innerHTML = '';

  suffixes.forEach((suf, i) => {
    const av = pickAvatar();
    const row = document.createElement('div');
    row.className = 'res';
    row.style.animationDelay = i * 70 + 'ms';
    row.innerHTML = `<img alt="">
      <div><div class="nm"></div><div class="meta">Level ${cfg.randLevel ? rnd(cfg.minLvl, cfg.maxLvl) : 30} &middot; Joined ${months[rnd(0, 11)]} ${rnd(1, 28)}, ${rnd(2018, 2024)}</div></div>
      <div class="sel">Selected</div>`;
    const img = row.querySelector('img');
    img.src = av.src;
    fixImg(img);
    row.querySelector('.nm').textContent = name + suf;
    row.dataset.src = av.src;
    row.onclick = () => {
      box.querySelectorAll('.res').forEach((r) => { r.classList.remove('picked'); r.classList.add('dim'); });
      row.classList.remove('dim');
      row.classList.add('picked');
      const shown = row.querySelector('.nm').textContent;
      recipient = { name: shown, pfp: av.src };
      const gp = $('#giftPfpSmall');
      gp.src = av.src;
      fixImg(gp);
      $('#giftName').textContent = shown;
      $('#gifting').hidden = false;
      $('#cards').classList.remove('locked');
      toast('Selected ' + shown);
    };
    box.appendChild(row);
  });
}

/* ---------- checkout ---------- */
function startCheckout(i) {
  const p = cfg.products[i];
  if (!p || !recipient) return;
  const title = plainTitle(p);
  $('#chkTitle').textContent = title;
  $('#chkThumb').innerHTML = artHTML(p.art);
  $('#chkSub').textContent = p.price;
  $('#chkTot').textContent = p.price;
  $('#roItem').textContent = title;
  $('#roTotal').textContent = p.price;
  $('#roUser').textContent = 'Gift sent to ' + recipient.name;
  $('#balTxt').textContent = cfg.balance;
  const gp = $('#giftPfp');
  gp.src = recipient.pfp;
  fixImg(gp);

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

const STEPS = ['Contacting the store', 'Checking player eligibility', 'Authorising payment', 'Reserving item', 'Delivering gift'];

$('#giftBtn').onclick = async () => {
  if (busy) return;
  busy = true;
  $('#ovCheckout').classList.remove('show');

  const declined = cfg.forceDecline || Math.random() < (cfg.declineChance ?? 0);
  if (cfg.forceDecline) { cfg.forceDecline = false; $('#forceDecline').checked = false; save(); }

  if (declined) {
    await sleep(Math.max(0, cfg.delays.open + rnd(0, cfg.delays.jitter)));
    $('#declUser').textContent = recipient ? recipient.name : 'The player';
    $('#declReason').textContent = pick1(DECLINE_REASONS);
    $('#ovDecline').classList.add('show');
    busy = false;
    return;
  }

  const proc = Math.max(600, cfg.delays.process + rnd(0, cfg.delays.jitter));
  $('#roId').textContent = '#' + rnd(10000000, 99999999);
  $('#roDate').textContent = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  $('#procStep').textContent = STEPS[0];
  $('#progBar').style.width = '0%';
  $('#ovProc').classList.add('show');
  void $('#progBar').offsetWidth;
  $('#progBar').style.width = '100%';
  $('#progBar').style.transition = `width ${proc}ms linear`;

  let si = 1;
  const stepMs = Math.max(240, proc / STEPS.length);
  const timer = setInterval(() => {
    if (si < STEPS.length) $('#procStep').textContent = STEPS[si++];
  }, stepMs);

  await sleep(proc);
  clearInterval(timer);
  $('#ovProc').classList.remove('show');
  await sleep(cfg.delays.success);
  $('#ovDone').classList.add('show');
  busy = false;
};

$('#doneBtn').onclick = () => {
  $('#ovDone').classList.remove('show');
  recipient = null;
  $('#q').value = '';
  $('#gifting').hidden = true;
  $('#results').innerHTML = '';
  $('#cards').classList.add('locked');
};

$('#declClose').onclick = () => $('#ovDecline').classList.remove('show');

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
    ['ovCheckout', 'ovProc', 'ovDone', 'ovDecline'].forEach((id) => $('#' + id).classList.remove('show'));
  }
});

$('#modClose').onclick = () => mod.classList.remove('show');

document.querySelectorAll('[data-delay]').forEach((r) => {
  r.oninput = () => {
    cfg.delays[r.dataset.delay] = +r.value;
    r.parentElement.querySelector('.v').textContent = r.value + 'ms';
    save();
  };
});

function renderDelays() {
  document.querySelectorAll('[data-delay]').forEach((r) => {
    r.value = cfg.delays[r.dataset.delay];
    r.parentElement.querySelector('.v').textContent = cfg.delays[r.dataset.delay] + 'ms';
  });
}

$('#blankRange').oninput = (e) => {
  cfg.noAvatarChance = +e.target.value / 100;
  $('#blankV').textContent = e.target.value + '%';
  save();
};

$('#declRange').oninput = (e) => {
  cfg.declineChance = +e.target.value / 100;
  $('#declV').textContent = e.target.value + '%';
  save();
};

$('#forceDecline').onchange = (e) => { cfg.forceDecline = e.target.checked; save(); };

function renderChances() {
  const b = Math.round((cfg.noAvatarChance ?? 0.07) * 100);
  const d = Math.round((cfg.declineChance ?? 0.2) * 100);
  $('#blankRange').value = b;
  $('#blankV').textContent = b + '%';
  $('#declRange').value = d;
  $('#declV').textContent = d + '%';
  $('#forceDecline').checked = !!cfg.forceDecline;
}

function renderProdEditor() {
  const w = $('#prodEditor');
  w.innerHTML = cfg.products
    .map((p, i) => `<div class="pcard">
        <div class="phead">Product ${i + 1}</div>
        <input class="p-in" data-i="${i}" data-f="l0" value="${esc(p.lines[0] || '')}" placeholder="Line 1">
        <input class="p-in" data-i="${i}" data-f="l1" value="${esc(p.lines[1] || '')}" placeholder="Line 2 (blank = none)">
        <input class="p-in" data-i="${i}" data-f="vb" type="number" value="${p.vb || 0}" placeholder="V-Bucks">
        <input class="p-in" data-i="${i}" data-f="price" value="${esc(p.price)}" placeholder="$0.00">
        <select class="p-in" data-i="${i}" data-f="theme">
          ${['purple', 'gold', 'orange'].map((t) => `<option value="${t}" ${p.theme === t ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
        <select class="p-in" data-i="${i}" data-f="art">
          <option value="vb+coin" ${p.art === 'vb+coin' ? 'selected' : ''}>V-Bucks + coin</option>
          <option value="coin" ${p.art === 'coin' ? 'selected' : ''}>Coin only</option>
          <option value="vb" ${p.art === 'vb' ? 'selected' : ''}>V-Bucks only</option>
        </select>
      </div>`)
    .join('');

  w.querySelectorAll('.p-in').forEach((inp) => {
    inp.oninput = () => {
      const p = cfg.products[+inp.dataset.i];
      const f = inp.dataset.f;
      if (f === 'l0') p.lines[0] = inp.value || 'PIRATE SHOP';
      if (f === 'l1') p.lines = inp.value ? [p.lines[0] || 'PIRATE SHOP', inp.value] : [p.lines[0] || 'PIRATE SHOP'];
      if (f === 'vb') p.vb = +inp.value || 0;
      if (f === 'price') p.price = inp.value;
      if (f === 'theme') p.theme = inp.value;
      if (f === 'art') p.art = inp.value;
      save();
      renderCards();
    };
  });
}

function renderPfpList() {
  const w = $('#pfpList');
  w.innerHTML = '';
  if (!cfg.pfps.length) {
    w.innerHTML = '<div class="hint">None left — results use the placeholder.</div>';
    return;
  }
  cfg.pfps.forEach((src, i) => {
    const d = document.createElement('div');
    d.className = 'p';
    d.innerHTML = '<img alt=""><button title="Remove"></button>';
    const img = d.querySelector('img');
    img.src = src;
    fixImg(img);
    d.querySelector('button').onclick = () => {
      cfg.pfps.splice(i, 1);
      save();
      renderPfpList();
    };
    w.appendChild(d);
  });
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
  renderChances();
  renderProdEditor();
  renderPfpList();
  renderMisc();
}

$('#addFiles').onclick = () => $('#filePick').click();
$('#filePick').onchange = (e) => {
  const files = [...e.target.files];
  files.forEach((f) => {
    const fr = new FileReader();
    fr.onload = () => {
      cfg.pfps.push(fr.result);
      save();
      renderPfpList();
    };
    fr.readAsDataURL(f);
  });
  e.target.value = '';
  if (files.length) toast(files.length + ' added');
};

$('#resetPfps').onclick = () => {
  cfg.pfps = [...DEFAULTS.pfps];
  save();
  renderPfpList();
  toast('Pfps reset');
};

$('#randLevel').onchange = (e) => { cfg.randLevel = e.target.checked; save(); };
$('#minLvl').oninput = (e) => { cfg.minLvl = +e.target.value || 1; save(); };
$('#maxLvl').oninput = (e) => { cfg.maxLvl = +e.target.value || 2; save(); };
$('#balance').oninput = (e) => { cfg.balance = e.target.value; save(); };
$('#myName').oninput = (e) => { cfg.myName = e.target.value; $('#acctName').textContent = e.target.value || 'Gift Giver'; save(); };

$('#jumpDone').onclick = () => {
  if (!recipient) { toast('Search and select a player first'); return; }
  $('#roItem').textContent = cfg.products[0] ? plainTitle(cfg.products[0]) : 'Pirate Shop';
  $('#roTotal').textContent = cfg.products[0] ? cfg.products[0].price : '$15.00';
  $('#roUser').textContent = 'Gift sent to ' + recipient.name;
  $('#roId').textContent = '#' + rnd(10000000, 99999999);
  $('#roDate').textContent = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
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
renderMisc();
document.querySelectorAll('[data-delay]').forEach((r) => {
  r.value = cfg.delays[r.dataset.delay];
  r.parentElement.querySelector('.v').textContent = cfg.delays[r.dataset.delay] + 'ms';
});
