// McServer dashboard frontend. Plain JS, no build step.
const $ = s => document.querySelector(s);
// Skips identical writes so the 3s refresh doesn't restart animations or drop focus.
const setHTML = (sel, html) => { const el = $(sel); if (el._html !== html) el.innerHTML = el._html = html; };
// Pointer position for the card spotlight; CSS reads it with background-attachment: fixed.
addEventListener('pointermove', e => {
  document.body.style.setProperty('--mx', e.clientX + 'px');
  document.body.style.setProperty('--my', e.clientY + 'px');
}, { passive: true });
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STATUS = { stopped: 'Gestoppt', starting: 'Startet …', running: 'Läuft', stopping: 'Stoppt …', backup: 'Backup läuft …' };
const MODES = { survival: 'Überleben', creative: 'Kreativ', adventure: 'Abenteuer', spectator: 'Zuschauer' };

let data = { servers: [], playit: {} };
const routeId = () => location.hash.match(/^#\/(?:server|welt)\/(\w+)/)?.[1] ?? null;
let current = routeId(); // null = overview
let tab = localStorage.getItem('tab') || 'console';
let socket;

async function api(path, opts = {}) {
  const init = { method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'), headers: {} };
  if (opts.raw) { init.body = opts.raw; init.method = 'POST'; init.headers['content-type'] = 'application/octet-stream'; }
  else if (opts.body !== undefined) { init.body = JSON.stringify(opts.body); init.headers['content-type'] = 'application/json'; }
  const r = await fetch(path, init);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Fehler ${r.status}`);
  return j;
}

function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('error', isError);
  t.setAttribute('role', isError ? 'alert' : 'status');
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), isError ? 8000 : 3500);
}

/** Confirmation dialog with a specific action title. Resolves true only for the action button. */
function ask({ title, text, ok, danger = false }) {
  const d = $('#ask-dialog');
  $('#ask-title').textContent = title;
  $('#ask-text').textContent = text;
  $('#ask-ok').textContent = ok;
  $('#ask-ok').className = `btn ${danger ? 'destructive' : 'primary'}`;
  d.returnValue = '';
  d.showModal();
  (danger ? $('#ask-cancel') : $('#ask-ok')).focus(); // destructive actions never default
  return new Promise(res => d.addEventListener('close', () => res(d.returnValue === 'ok'), { once: true }));
}

/** Wraps a click handler: disables the button while running, shows errors as toast. */
async function act(btn, fn, done) {
  if (btn) btn.disabled = true;
  try { await fn(); if (done) toast(done); await refresh(); }
  catch (e) { toast(e.message, true); }
  finally { if (btn) btn.disabled = false; }
}

const server = () => data.servers.find(w => w.id === current);

// ---------- routing: #/ = overview, #/server/<id> = server detail ----------
window.addEventListener('hashchange', () => { current = routeId(); render(); renderTab(); scrollTo(0, 0); });

async function refresh() {
  try { data = await api('/api/status'); } catch { return; }
  if (current && !server()) { location.hash = '#/'; return; } // server deleted or bad link
  render();
}

function render() {
  renderSidebar();
  $('#overview').hidden = !!current;
  $('#detail').hidden = !current;
  document.title = server() ? `${server().name} · McServer` : 'McServer';
  if (current) renderHeader(); else renderOverview();
}

const tone = s => s === 'running' ? 'ok' : s === 'stopped' ? 'off' : 'busy';
const badge = w => `<span class="badge ${tone(w.status)}"><span class="dot" aria-hidden="true"></span>${STATUS[w.status]}</span>`;
const stat = (label, value, sub = '') => `<div class="stat"><span class="stat-label">${label}</span>
  <span class="stat-value">${value}</span>${sub ? `<span class="stat-sub">${sub}</span>` : ''}</div>`;
// Number Ticker (Magic UI): a number counts up or down to its new value when it changes.
const shown = {};
function tick(sel) {
  for (const s of $(sel).querySelectorAll('.stat')) {
    const v = s.querySelector('.stat-value'), key = sel + s.querySelector('.stat-label').textContent;
    const to = v.textContent.trim() === '' ? NaN : Number(v.textContent), from = shown[key] ?? 0;
    shown[key] = to;
    if (!Number.isFinite(to) || from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) continue;
    const t0 = performance.now();
    const step = now => {
      const p = Math.min(1, (now - t0) / 900);
      v.textContent = Math.round(from + (to - from) * (1 - (1 - p) ** 3));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

// Confetti (Magic UI), as little grass and dirt blocks: plays when a new server is created.
function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.body.appendChild(Object.assign(document.createElement('canvas'), { className: 'confetti', width: innerWidth, height: innerHeight }));
  const g = c.getContext('2d'), colors = ['#5aa94b', '#8a5a33', '#22c55e', '#fbbf24', '#94a3b8'];
  const ps = Array.from({ length: 140 }, () => ({
    x: innerWidth / 2, y: innerHeight * .55, vx: (Math.random() - .5) * 18, vy: -6 - Math.random() * 16,
    a: Math.random() * 6, s: 6 + Math.random() * 6, c: colors[Math.random() * colors.length | 0],
  }));
  const t0 = performance.now();
  const frame = now => {
    g.clearRect(0, 0, c.width, c.height);
    for (const p of ps) {
      p.vy += .45; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.a += .08;
      g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.fillStyle = p.c; g.fillRect(-p.s / 2, -p.s / 2, p.s, p.s); g.restore();
    }
    if (now - t0 < 2600) requestAnimationFrame(frame); else c.remove();
  };
  requestAnimationFrame(frame);
}
const versionText = w => w.modpack ? 'Modpack' : `Fabric ${h(w.version)}`;

function renderSidebar() {
  $('#eula-warning').hidden = data.eula !== false;
  if (current) $('#nav-overview').removeAttribute('aria-current'); else $('#nav-overview').setAttribute('aria-current', 'page');
  setHTML('#server-nav', data.servers.map(w => `<li><a class="nav-item" href="#/server/${w.id}" ${w.id === current ? 'aria-current="page"' : ''}>
      <span class="dot ${tone(w.status)}" aria-hidden="true"></span><span class="grow">${h(w.name)}</span>
      ${w.online ? `<span class="nav-count" aria-label="${w.online} Spieler online">${w.online}</span>` : ''}
      <span class="sr-only">${STATUS[w.status]}</span></a></li>`).join('')
    || '<li class="nav-empty">Noch keine</li>');
  const p = data.playit;
  setHTML('#playit', p.connected
    ? `<span class="badge ok"><span class="dot" aria-hidden="true"></span>Internet-Zugang aktiv</span><p>über playit.gg</p>`
    : p.claim?.status === 'waiting'
      ? `<span class="badge busy"><span class="dot" aria-hidden="true"></span>Warte auf Bestätigung</span>
         <p>Öffne <a href="${h(p.claim.url)}" target="_blank" rel="noopener">den Bestätigungslink</a>, melde dich an und bestätige.</p>`
      : `<span class="badge off"><span class="dot" aria-hidden="true"></span>Nur im LAN</span>
         ${p.claim?.error ? `<p class="error">${h(p.claim.error)}</p>` : ''}
         <button class="btn small" onclick="connectPlayit(this)">Für Freunde freigeben …</button>`);
}

async function connectPlayit(btn) {
  await act(btn, async () => {
    const c = await api('/api/playit/claim', { body: {} });
    window.open(c.url, '_blank', 'noopener');
  });
}

const lanAddr = w => `${data.hostIp || 'IP-deines-PCs'}:${w.port}`;

function powerButtons(w) {
  const busy = !['stopped', 'running', 'starting'].includes(w.status) ? 'disabled' : '';
  return w.status === 'stopped'
    ? `<button class="btn primary" onclick="act(this, () => api('/api/servers/${w.id}/start', {body:{}}), 'Server startet. Der erste Start dauert ein paar Minuten.')" ${busy}>Starten</button>`
    : `<button class="btn" onclick="act(this, () => api('/api/servers/${w.id}/restart', {body:{}}), 'Neustart läuft')" ${busy}>Neu starten</button>
       <button class="btn" onclick="act(this, () => api('/api/servers/${w.id}/stop', {body:{}}), 'Server wird gestoppt und gesichert')" ${busy}>Stoppen</button>`;
}

function renderOverview() {
  const ws = data.servers;
  const running = ws.filter(w => w.status === 'running').length;
  const players = ws.reduce((n, w) => n + (w.online ?? 0), 0);
  $('#ov-stats').hidden = !ws.length;
  setHTML('#ov-stats', stat('Server', ws.length)
    + stat('Laufen gerade', running)
    + stat('Spieler online', players)
    + stat('Internet-Zugang', data.playit.connected ? 'Aktiv' : 'Aus', data.playit.connected ? 'playit.gg' : 'nur LAN'));
  tick('#ov-stats');
  $('#empty').hidden = ws.length > 0;
  $('#server-grid').hidden = !ws.length;
  setHTML('#server-grid', ws.map(w => {
    const [label, addr] = w.address ? ['Internet', w.address] : ['LAN', lanAddr(w)];
    return `<li class="card${w.status === 'running' ? ' live' : ''}">
      <div class="card-top">${badge(w)}${w.online != null ? `<span class="card-players">${w.online} Spieler</span>` : ''}</div>
      <h3><a href="#/server/${w.id}">${h(w.name)}</a></h3>
      <p class="sub"><span>${versionText(w)}</span><span>${MODES[w.settings.mode] ?? h(w.settings.mode)}</span><span>${h(w.memory)} RAM</span></p>
      <div class="join-mini"><span class="label">${label}</span><span class="addr">${h(addr)}</span>
        <button class="btn small" data-v="${h(addr)}" onclick="copy(this.dataset.v)" aria-label="${label}-Adresse kopieren">Kopieren</button></div>
      ${w.error ? `<p class="error">${h(w.error)}</p>` : ''}
      <div class="card-actions">${powerButtons(w)}</div>
    </li>`;
  }).join(''));
}

function renderHeader() {
  const w = server();
  $('#w-name').textContent = w.name;
  setHTML('#w-meta', `${badge(w)}<span>${MODES[w.settings.mode] ?? h(w.settings.mode)}</span><span>Port ${w.port}</span>`);
  setHTML('#w-actions', powerButtons(w));
  setHTML('#w-stats', stat('Spieler online', w.online ?? '–', `von max. ${w.settings.maxPlayers}`)
    + stat('Arbeitsspeicher', h(w.memory))
    + stat('Version', versionText(w), `${w.mods.length} Mods`)
    + stat('Backups', w.backups, 'letzte 10 bleiben'));
  tick('#w-stats');
  const lan = lanAddr(w);
  const row = (label, value) => `<div class="join"><span class="label">${label}</span>
       <span class="addr">${h(value)}</span>
       <button class="btn small" data-v="${h(value)}" onclick="copy(this.dataset.v)">Kopieren</button></div>`;
  setHTML('#w-address', row('Im gleichen WLAN/LAN', lan) + (w.address
    ? row('Freunde von außerhalb (Internet)', w.address)
    : `<div class="join"><span class="label">Freunde von außerhalb (Internet)</span>
       <span>${data.playit.connected
         ? (w.tunnelId ? 'playit.gg vergibt gerade eine Adresse …' : `Noch kein Tunnel. <button class="btn small" onclick="act(this, () => api('/api/servers/${w.id}/tunnel', {body:{}}), 'Tunnel angelegt')">Tunnel anlegen</button>`)
         : `<button class="btn small" onclick="connectPlayit(this)">Für Freunde freigeben …</button>`}</span></div>`)
    + `<p class="hint">In Minecraft: Mehrspieler → Server hinzufügen → Adresse einfügen.</p>` + friendsPack(w));
  $('#w-error').hidden = !w.error;
  $('#w-error').textContent = w.error ? `Letzter Fehler: ${w.error}` : '';
}

function copy(text) { navigator.clipboard.writeText(text).then(() => toast('Kopiert')); }

function selectTab(name, focus = false) {
  tab = name;
  localStorage.setItem('tab', tab);
  renderTab();
  if (focus) document.querySelector(`#tabs [data-tab="${name}"]`).focus();
}
$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('[data-tab]');
  if (b) selectTab(b.dataset.tab);
});
// Arrow keys move between tabs, as in a native tab view.
$('#tabs').addEventListener('keydown', e => {
  const tabs = [...document.querySelectorAll('#tabs [data-tab]')];
  const i = tabs.findIndex(b => b.dataset.tab === tab);
  const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  selectTab(tabs[(next + tabs.length) % tabs.length].dataset.tab, true);
});

// ---------- tabs ----------
function renderTab() {
  document.querySelectorAll('#tabs [data-tab]').forEach(b => {
    const on = b.dataset.tab === tab;
    b.setAttribute('aria-selected', on);
    b.tabIndex = on ? 0 : -1;
    b.id = `tab-${b.dataset.tab}`;
    b.setAttribute('aria-controls', 'tab-body');
  });
  // Sliding pill behind the selected tab.
  const sel = $(`#tabs [data-tab="${tab}"]`);
  $('#tabs').style.setProperty('--tab-x', sel.offsetLeft + 'px');
  $('#tabs').style.setProperty('--tab-w', sel.offsetWidth + 'px');
  $('#tab-body').setAttribute('aria-labelledby', `tab-${tab}`);
  if (socket) { socket.closedByUs = true; socket.close(); socket = null; }
  const w = server();
  if (!w) return;
  ({ console: tabConsole, players: tabPlayers, mods: tabMods, backups: tabBackups, settings: tabSettings })[tab](w);
}

function tabConsole(w) {
  $('#tab-body').innerHTML = `
    <pre class="console" id="log" aria-label="Server-Log" tabindex="0"></pre>
    <form class="inline" id="cmd-form">
      <input id="cmd" placeholder="Befehl, z.B. time set day" autocomplete="off" aria-label="Befehl">
      <button class="btn primary">Senden</button>
    </form>
    <p class="hint">Mit oder ohne / eingeben, beides geht. Nur, wenn der Server läuft.</p>`;
  const log = $('#log');
  // Reconnects on its own: the stream ends when the server stops or restarts (new container).
  const connect = () => {
    const ws = socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/console/${w.id}`);
    let fresh = true;
    ws.onmessage = e => {
      if (fresh) { log.textContent = ''; fresh = false; } // server resends the last 300 lines
      const stick = log.scrollTop + log.clientHeight >= log.scrollHeight - 20;
      log.textContent += e.data.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '');
      if (log.textContent.length > 200_000) log.textContent = log.textContent.slice(-150_000);
      if (stick) log.scrollTop = log.scrollHeight;
    };
    ws.onclose = () => { if (socket === ws && !ws.closedByUs) setTimeout(() => socket === ws && connect(), 3000); };
  };
  connect();
  // Command history like a terminal: arrow up/down, kept across reloads.
  const history = JSON.parse(localStorage.getItem('cmdHistory') || '[]');
  let pos = history.length;
  $('#cmd').onkeydown = e => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    pos = Math.max(0, Math.min(history.length, pos + (e.key === 'ArrowUp' ? -1 : 1)));
    $('#cmd').value = history[pos] ?? '';
  };
  $('#cmd-form').onsubmit = async e => {
    e.preventDefault();
    const command = $('#cmd').value.trim();
    if (!command) return;
    if (history.at(-1) !== command) history.push(command);
    if (history.length > 50) history.shift();
    localStorage.setItem('cmdHistory', JSON.stringify(history));
    pos = history.length;
    $('#cmd').value = '';
    try {
      const { output } = await api(`/api/servers/${w.id}/command`, { body: { command } });
      log.textContent += `> ${command}\n${output ? output + '\n' : ''}`;
      log.scrollTop = log.scrollHeight;
    } catch (err) { toast(err.message); }
  };
}

async function tabPlayers(w) {
  const body = $('#tab-body');
  body.innerHTML = '<p class="hint">Lade …</p>';
  const p = await api(`/api/servers/${w.id}/players`).catch(e => ({ error: e.message }));
  if (current !== w.id || tab !== 'players') return;
  if (p.error) { body.innerHTML = `<p class="error">${h(p.error)}</p>`; return; }
  const running = w.status === 'running';
  const list = (names, remove) => names.length
    ? names.map(n => `<li><span class="grow">${h(n)}</span>${remove && running ? `<button class="btn small" onclick="player(this,'${remove}','${h(n)}')">Entfernen</button>` : ''}</li>`).join('')
    : '<li class="none">Niemand</li>';
  body.innerHTML = `
    <div class="setting-row">
      <div><strong>Whitelist</strong><div class="desc">Nur eingetragene Spieler dürfen rein. Wirkt sofort.</div></div>
      <input type="checkbox" role="switch" class="switch" id="wl-toggle" aria-label="Whitelist" ${w.settings.whitelist ? 'checked' : ''}>
    </div>
    ${running ? '' : '<p class="notice warn">Starte den Server, um Spieler hinzuzufügen oder zu ändern.</p>'}
    <form class="inline" id="player-form">
      <input id="player-name" placeholder="Minecraft-Name" pattern="\\w{3,16}" required aria-label="Minecraft-Name" ${running ? '' : 'disabled'}>
      <select id="player-action" aria-label="Aktion" ${running ? '' : 'disabled'}>
        <option value="whitelist add">Zur Whitelist</option><option value="op">Zum OP machen</option>
        <option value="deop">OP entfernen</option><option value="kick">Kicken</option>
        <option value="ban">Bannen</option><option value="pardon">Entbannen</option>
      </select>
      <button class="btn primary" ${running ? '' : 'disabled'}>Ausführen</button>
    </form>
    <div class="cols">
      <div><h3>Online (${p.online.length})</h3><ul class="list">${list(p.online)}</ul></div>
      <div><h3>Whitelist ${w.settings.whitelist ? '' : '(aus)'}</h3><ul class="list">${list(p.whitelist, 'whitelist remove')}</ul></div>
    </div>
    <h3>Operatoren</h3><ul class="list">${list(p.ops, 'deop')}</ul>`;
  $('#wl-toggle').onchange = e => {
    const on = e.target.checked;
    act(e.target, () => api(`/api/servers/${w.id}`, { method: 'PATCH', body: { settings: { whitelist: on } } }), on ? 'Whitelist an' : 'Whitelist aus').then(renderTab);
  };
  $('#player-form').onsubmit = e => {
    e.preventDefault();
    player(e.submitter, $('#player-action').value, $('#player-name').value.trim());
  };
}

async function player(btn, action, name) {
  await act(btn, () => api(`/api/servers/${current}/players`, { body: { action, name } }), 'Erledigt');
  setTimeout(renderTab, 500); // files on disk update a moment after the command
}

// Collapsible lists in the Mods tab; which ones are closed survives re-renders and reloads.
const closedSections = new Set(JSON.parse(localStorage.closedSections || '[]'));
const section = (key, title, count, body) => `<details class="sec" data-sec="${key}" ${closedSections.has(key) ? '' : 'open'}>
  <summary><h3>${title}</h3><span class="count">${count}</span></summary>${body}</details>`;
const EXTRA = { shader: 'Shader', resourcepack: 'Ressourcenpaket', datapack: 'Datenpaket' };
const hasSlug = (w, slug) => [...w.mods, ...w.clientMods, ...(w.extras ?? [])].some(x => x.slug === slug);
// "Entfernen" button: runs the given api(...) call, then redraws the tab.
const removeBtn = call => `<button class="btn small" onclick="act(this, () => ${call}, 'Entfernt').then(renderTab)">Entfernen</button>`;
function tabMods(w) {
  const modItem = (m, client) => `<li><span class="grow"><a href="https://modrinth.com/mod/${h(m.slug)}" target="_blank" rel="noopener">${h(m.title)}</a></span>
    ${client ? `<span class="tag">${client}</span>` : ''}
    ${removeBtn(`api('/api/servers/${w.id}/mods/${h(m.slug)}', {method:'DELETE'})`)}</li>`;
  const abc = (list, key = x => x.title ?? x.slug) => [...list].sort((a, b) => String(key(a)).localeCompare(String(key(b)), 'de', { sensitivity: 'base' }));
  const mods = abc(w.mods), jars = abc(w.jars, j => j), packs = abc(w.packs ?? [], p => p.name);
  const friends = abc([...w.mods.filter(m => m.clientToo).map(m => [m, 'Pflicht']), ...w.clientMods.map(m => [m, 'optional'])], ([m]) => m.title ?? m.slug)
    .map(([m, tag]) => modItem(m, tag));
  const extras = abc(w.extras ?? []);
  $('#tab-body').innerHTML = `
    <p class="hint">Änderungen an Mods wirken beim nächsten Start des Servers.</p>
    <h3>Mods suchen (Modrinth)</h3>
    <form class="inline" id="search-form">
      <input id="q" placeholder="z.B. lithium, chunky, terralith" aria-label="Suche">
      <select id="q-type" aria-label="Typ"><option value="mod">Mods</option><option value="shader">Shader</option><option value="resourcepack">Ressourcenpakete</option><option value="datapack">Datenpakete</option><option value="modpack">Modpacks</option></select>
      <button class="btn primary">Suchen</button>
    </form>
    <ul class="list" id="results" style="margin-top:10px" hidden></ul>

    ${section('server', 'Server-Mods', w.mods.length, `
      <ul class="list">${mods.map(m => modItem(m)).join('') || '<li class="none">Keine</li>'}</ul>`)}

    ${section('friends', 'Mods für Freunde', friends.length, `
      <p class="hint">Diese Mods braucht jeder bei sich. „Pflicht“ heißt: ohne sie kommt man nicht auf den Server.</p>
      <ul class="list">${friends.join('') || '<li class="none">Keine. Deine Freunde joinen mit normalem Minecraft.</li>'}</ul>`)}

    ${section('extras', 'Shader, Ressourcen- und Datenpakete', extras.length, `
      <p class="hint">Shader und Ressourcenpakete sind fürs Modpack deiner Freunde (Shader bringen Iris mit). Datenpakete laufen auf dem Server.</p>
      <ul class="list">${extras.map(e => modItem(e, EXTRA[e.type])).join('') || '<li class="none">Keine</li>'}</ul>`)}

    ${section('jars', 'Eigene .jar-Dateien', jars.length, `
      <ul class="list">${jars.map(j => `<li><span class="grow">${h(j)}</span>
        ${removeBtn(`api('/api/servers/${w.id}/jars/${encodeURIComponent(j)}', {method:'DELETE'})`)}</li>`).join('') || '<li class="none">Keine</li>'}</ul>
      <label class="btn small" style="display:inline-flex;margin-top:8px">.jar hochladen<input type="file" accept=".jar" multiple hidden id="jar-input"></label>`)}

    ${section('modpack', 'Modpacks', (w.packs ?? []).length + (w.modpack ? 1 : 0), `
      <p class="hint">Modpacks von Modrinth (oben suchen) und hochgeladene .mrpack-Dateien werden ausgepackt: Mods, Shader und Ressourcenpakete landen in den Listen oben. Entfernen nimmt genau das wieder raus, was das Modpack hinzugefügt hat.</p>
      <ul class="list">${packs.map(p => `<li><span class="grow">${h(p.name)}<div class="desc">Minecraft ${h(p.mc)} · ${p.count} hinzugefügt · ${p.slug ? 'von Modrinth' : 'hochgeladen'} am ${new Date(p.date).toLocaleDateString('de-DE')}</div></span>
          ${removeBtn(`api('/api/servers/${w.id}/packs/${p.date}', {method:'DELETE'})`)}</li>`).join('')}
        ${w.modpack ? `<li><span class="grow">${h(w.modpack === '/data/modpack.mrpack' ? 'Hochgeladene .mrpack-Datei' : w.modpack)}<div class="desc">Ganzes Modpack, legt die Minecraft-Version fest</div></span>
            ${removeBtn(`api('/api/servers/${w.id}', {method:'PATCH', body:{modpack:null}})`)}</li>` : ''}
        ${(w.packs ?? []).length || w.modpack ? '' : '<li class="none">Noch keine</li>'}</ul>
      <label class="btn small" style="display:inline-flex;margin-top:8px">.mrpack hochladen<input type="file" accept=".mrpack" hidden id="mrpack-input"></label>`)}`;
  document.querySelectorAll('details.sec').forEach(d => d.ontoggle = () => {
    d.open ? closedSections.delete(d.dataset.sec) : closedSections.add(d.dataset.sec);
    localStorage.closedSections = JSON.stringify([...closedSections]);
  });

  $('#search-form').onsubmit = async e => {
    e.preventDefault();
    const type = $('#q-type').value;
    const res = $('#results');
    res.hidden = false;
    res.innerHTML = '<li class="none">Suche …</li>';
    try {
      const params = new URLSearchParams({ q: $('#q').value, type, version: w.modpack ? '' : w.version });
      const added = m => type === 'modpack' ? (server().packs ?? []).some(p => p.slug === m.slug) : hasSlug(server(), m.slug);
      const item = (m, i) => `<li class="fade-in" style="--i:${i - hits.length}">
        ${m.icon ? `<img src="${h(m.icon)}" alt="" loading="lazy">` : ''}
        <span class="grow"><strong>${h(m.title)}</strong><div class="desc">${h(m.description)}</div></span>
        ${type !== 'mod' ? '' : m.clientOnly ? '<span class="tag">nur Client</span>' : m.clientToo ? '<span class="tag">auch bei Freunden nötig</span>' : ''}
        ${added(m) ? '<button class="btn small" disabled>Hinzugefügt</button>' : `<button class="btn small" data-i="${i}">Hinzufügen</button>`}</li>`;
      const hits = [];
      let next = 0; // Modrinth offset of the next page; null = no more
      const load = async () => {
        const { hits: page, next: n } = await api(`/api/modrinth/search?${params}&offset=${next}`);
        next = n;
        if (!hits.length) res.innerHTML = ''; // drop "Suche …"
        res.querySelector('.more-row')?.remove();
        res.insertAdjacentHTML('beforeend', page.map((m, i) => item(m, hits.length + i)).join(''));
        hits.push(...page);
        if (next !== null) res.insertAdjacentHTML('beforeend', '<li class="more-row"><button class="btn small more">Mehr laden</button></li>');
        if (!hits.length) res.innerHTML = `<li class="none">Nichts gefunden für ${type === 'mod' ? 'Fabric' : 'Minecraft'} ${h(w.version)}.</li>`;
      };
      await load();
      res.onclick = ev => {
        const more = ev.target.closest('button.more');
        if (more) { more.disabled = true; more.textContent = 'Lädt …'; return load().catch(err => { toast(err.message, true); more.disabled = false; more.textContent = 'Mehr laden'; }); }
        const b = ev.target.closest('button[data-i]');
        if (!b) return;
        const m = hits[b.dataset.i];
        const call = type === 'modpack'
          ? () => { toast(`${m.title} wird geladen und ausgepackt …`); return api(`/api/servers/${w.id}/modpacks`, { body: { slug: m.slug } }).then(r => applyPack(w, r)).then(packDone); }
          : () => api(`/api/servers/${w.id}/mods`, { body: { ...m, type } });
        act(b, call, type === 'modpack' ? null : type === 'mod' && m.clientOnly ? `${m.title} steht jetzt in der Liste für Freunde` : `${m.title} hinzugefügt`).then(() => {
          // Keep the search open so several mods can be added in a row.
          const q = $('#q').value;
          renderTab();
          $('#results').replaceWith(res); $('#q').value = q; $('#q-type').value = type;
          if (server() && added(m)) { b.textContent = 'Hinzugefügt'; b.disabled = true; }
        });
      };
    } catch (err) { res.innerHTML = `<li class="error">${h(err.message)}</li>`; }
  };
  $('#jar-input').onchange = async e => {
    for (const f of e.target.files) {
      await act(null, () => api(`/api/servers/${w.id}/jars?name=${encodeURIComponent(f.name)}`, { raw: f }), `${f.name} hochgeladen`);
    }
    renderTab();
  };
  $('#mrpack-input').onchange = async e => {
    const f = e.target.files[0];
    if (f) await act(null, () => { toast(`${f.name} wird ausgepackt …`); return api(`/api/servers/${w.id}/mrpack`, { raw: f }).then(r => applyPack(w, r)).then(packDone); });
    renderTab();
  };
}

/** Toast after a modpack was unpacked, with what didn't fit. */
// Old dashboard: no question, what doesn't fit the server's version is simply left out.
function applyPack(w, r) {
  if (r.incompatible.length) toast(`Nicht passend, ausgelassen: ${r.incompatible.map(i => i.title).join(', ')}`);
  return api(`/api/servers/${w.id}/packs/apply`, { body: { token: r.token } });
}

function packDone(r) {
  const w = r.server;
  const notes = [r.mc && r.mc !== w.version && !w.modpack ? `Das Modpack ist für Minecraft ${r.mc}, der Server für ${w.version}. Geladen wird jeweils die Version für ${w.version}.` : '',
    r.skipped.length ? `Nicht übernommen: ${r.skipped.join(', ')}` : ''].filter(Boolean);
  toast(`Modpack ausgepackt. ${notes.join(' ')}`, notes.length > 0);
}

// Export buttons in the join panel, visible on every tab of a server.
function friendsPack(w) {
  if (w.modpack && w.modpack !== '/data/modpack.mrpack')
    return `<div class="pack-row"><span class="hint">Dieser Server läuft mit einem ganzen Modpack. Deine Freunde installieren dasselbe: <a href="https://modrinth.com/modpack/${h(w.modpack)}" target="_blank" rel="noopener">${h(w.modpack)} auf Modrinth</a>.</span></div>`;
  return `<div class="pack-row">
    <button class="btn small" onclick="downloadPack(this, '${w.id}', true)">Nur Mods exportieren</button>
    <button class="btn small" onclick="downloadPack(this, '${w.id}')">Alles exportieren (mit Shadern und Ressourcenpaketen)</button>
    <span class="hint">Für deine Freunde: in der Modrinth App oder im Prism Launcher öffnen.${w.jars.length ? ' Hochgeladene .jar-Dateien sind nicht dabei.' : ''}</span></div>`;
}

async function downloadPack(btn, id, modsOnly) {
  await act(btn, async () => {
    const r = await fetch(`/api/servers/${id}/friends.mrpack${modsOnly ? '?only=mods' : ''}`);
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Fehler ${r.status}`);
    const name = r.headers.get('content-disposition')?.match(/filename="?([^";]+)/)?.[1] ?? 'server.mrpack';
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await r.blob()), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'Modpack heruntergeladen');
}

async function tabBackups(w) {
  const body = $('#tab-body');
  const list = await api(`/api/servers/${w.id}/backups`).catch(() => []);
  if (current !== w.id || tab !== 'backups') return;
  const size = b => b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${(b / 1e6).toFixed(1)} MB`;
  body.innerHTML = `
    <p class="hint">Automatisch beim Stoppen und alle 6 Stunden, solange der Server läuft. Die letzten 10 bleiben erhalten, im Ordner <code>backups/</code>.</p>
    <button class="btn primary" onclick="act(this, () => api('/api/servers/${w.id}/backups', {body:{}}), 'Backup läuft').then(() => setTimeout(renderTab, 3000))">Backup jetzt</button>
    <ul class="list" style="margin-top:14px">${list.map(b => `<li>
      <span class="grow">${new Date(b.time).toLocaleString('de-DE')}<div class="desc">${size(b.size)}</div></span>
      <button class="btn small" onclick="restore(this,'${h(b.file)}')">Wiederherstellen</button>
      <button class="btn small danger" onclick="delBackup(this,'${h(b.file)}')">Löschen</button></li>`).join('') || '<li class="none">Noch keine Backups</li>'}</ul>`;
}

async function restore(btn, file) {
  if (server().status !== 'stopped') return toast('Stoppe den Server zuerst, dann kannst du ein Backup wiederherstellen.', true);
  if (!await ask({ title: 'Backup wiederherstellen?', text: 'Der Server wird auf diesen Stand zurückgesetzt. Der aktuelle Stand wird vorher als Backup gesichert.', ok: 'Wiederherstellen' })) return;
  act(btn, () => api(`/api/servers/${current}/backups/${file}/restore`, { body: {} }), 'Wird wiederhergestellt').then(() => setTimeout(renderTab, 3000));
}

async function delBackup(btn, file) {
  if (!await ask({ title: 'Backup löschen?', text: 'Das Backup wird endgültig gelöscht.', ok: 'Löschen', danger: true })) return;
  act(btn, () => api(`/api/servers/${current}/backups/${file}`, { method: 'DELETE' }), 'Gelöscht').then(renderTab);
}

async function tabSettings(w) {
  const versions = await loadVersions();
  if (current !== w.id || tab !== 'settings') return;
  const s = w.settings;
  const opt = (obj, val) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === val ? 'selected' : ''}>${v}</option>`).join('');
  $('#tab-body').innerHTML = `
    <form class="form" id="settings-form">
      <p class="hint">Änderungen wirken beim nächsten Start des Servers.</p>
      <fieldset><legend>Allgemein</legend>
      <label>Name <input name="name" value="${h(w.name)}" maxlength="40" required></label>
      <div class="row">
        <label>Minecraft-Version <select name="version" ${w.modpack ? 'disabled' : ''}>${versions.map(v => `<option ${v === w.version ? 'selected' : ''}>${h(v)}</option>`).join('')}</select></label>
        <label>RAM in GB <input name="memory" type="number" min="1" max="64" step="1" required value="${parseInt(w.memory)}"></label>
      </div>
      </fieldset>
      <fieldset><legend>Spiel</legend>
      <div class="row">
        <label>Spielmodus <select name="mode">${opt(MODES, s.mode)}</select></label>
        <label>Schwierigkeit <select name="difficulty">${opt({ peaceful: 'Friedlich', easy: 'Leicht', normal: 'Normal', hard: 'Schwer' }, s.difficulty)}</select></label>
      </div>
      <div class="row">
        <label>Max. Spieler <input name="maxPlayers" type="number" min="1" max="100" value="${s.maxPlayers}"></label>
        <label>Beschreibung (MOTD) <input name="motd" value="${h(s.motd)}" maxlength="60"></label>
      </div>
      <label>Seed <input name="seed" value="${h(s.seed)}" maxlength="40"><span class="hint">Wirkt nur, solange der Server noch nie gestartet wurde.</span></label>
      <label class="check"><input type="checkbox" name="pvp" ${s.pvp ? 'checked' : ''}> PvP</label>
      </fieldset>
      <fieldset><legend>Zugang</legend>
      <label class="check"><input type="checkbox" name="whitelist" ${s.whitelist ? 'checked' : ''}> Whitelist (nur eingetragene Spieler)</label>
      <label class="check"><input type="checkbox" name="onlineMode" ${s.onlineMode ? 'checked' : ''}> Nur gekaufte Accounts (online-mode)</label>
      <label>Adresse für Freunde <input name="address" value="${h(w.address)}" placeholder="z.B. abc-xyz.gl.joinmc.link">
        <span class="hint">Wird mit playit.gg automatisch gefüllt. Hat das nicht geklappt, leg auf playit.gg einen Minecraft-Java-Tunnel zu <code>10.77.1.${w.port - 25555}</code> Port 25565 an und trag die Adresse hier ein. LAN-Port: ${w.port}.</span></label>
      </fieldset>
      <div><button class="btn primary">Änderungen speichern</button></div>
    </form>
    <fieldset class="danger-zone"><legend>Server löschen</legend>
      <p class="hint">Löscht den Server und seinen playit-Tunnel. Die Backups im Ordner <code>backups/</code> bleiben erhalten.</p>
      <div><button class="btn danger" id="delete-server">Server löschen …</button></div>
    </fieldset>`;
  $('#settings-form').onsubmit = e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const body = {
      name: f.get('name'), memory: `${f.get('memory')}G`, address: f.get('address'),
      settings: { mode: f.get('mode'), difficulty: f.get('difficulty'), maxPlayers: f.get('maxPlayers'), motd: f.get('motd'), seed: f.get('seed'),
        whitelist: f.has('whitelist'), pvp: f.has('pvp'), onlineMode: f.has('onlineMode') },
    };
    if (f.get('version')) body.version = f.get('version');
    act(e.submitter, () => api(`/api/servers/${w.id}`, { method: 'PATCH', body }), w.status === 'stopped' ? 'Gespeichert' : 'Gespeichert. Neu starten, damit es wirkt.');
  };
  $('#delete-server').onclick = async e => {
    if (!await ask({ title: `„${w.name}“ löschen?`, text: 'Der Server wird gestoppt und gelöscht. Wiederherstellen geht nur noch aus einem Backup im Ordner backups/.', ok: 'Server löschen', danger: true })) return;
    act(e.target, () => api(`/api/servers/${w.id}`, { method: 'DELETE' }), 'Server gelöscht').then(() => { location.hash = '#/'; });
  };
}

// ---------- create ----------
let versionCache;
async function loadVersions() {
  versionCache ??= await api('/api/versions').then(r => r.versions).catch(() => []);
  return versionCache;
}

async function openCreate() {
  $('#create-error').textContent = '';
  $('#create-form').reset();
  const versions = await loadVersions();
  $('#version-select').innerHTML = versions.map(v => `<option>${h(v)}</option>`).join('');
  $('#create-dialog').showModal();
}
$('#new-server').onclick = openCreate;

$('#create-form').onsubmit = async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  const btn = e.submitter;
  btn.disabled = true;
  try {
    const { server: w, tunnelError } = await api('/api/servers', { body: {
      name: f.get('name'), version: f.get('version'), memory: `${f.get('memory')}G`,
      settings: { mode: f.get('mode'), difficulty: f.get('difficulty'), seed: f.get('seed'), whitelist: f.has('whitelist') },
    } });
    $('#create-dialog').close();
    toast(tunnelError ? `Server angelegt. playit-Tunnel fehlgeschlagen: ${tunnelError}` : 'Server angelegt. Jetzt starten!');
    confetti();
    await refresh();
    location.hash = `#/server/${w.id}`;
  } catch (err) {
    $('#create-error').textContent = err.message;
  } finally { btn.disabled = false; }
};

refresh().then(renderTab);
setInterval(refresh, 3000);
