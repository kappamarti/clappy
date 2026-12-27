'use strict';
const $ = (id) => document.getElementById(id);
const ALTRO = $('app').dataset.altro;
const INCHIOSTRO = [28, 40, 8];
const ATTESA_VISIBILE = 3000, ATTESA_NASCOSTA = 20000;

const chat = document.querySelector('.chat'), testo = $('testo'), file = $('file');
const voci = [...document.querySelectorAll('.menu button')];
let schermo = 'home', voce = 0;
let messaggi = [], altriVecchi = false, consegnato = 0, letto = 0, nonLetti = 0, segnatoLetto = 0;
let foto = null, invioInCorso = false, primaVolta = true;

/* ---------- Schermate ---------- */
const SCHERMI = {
  home: { titolo: 'CLAPPY', ok: 'Menu', indietro: 'Scrivi' },
  menu: { titolo: 'Menu', ok: 'OK', indietro: 'Indietro' },
  chat: { titolo: ALTRO, ok: 'Scrivi', indietro: 'Indietro' },
  scrivi: { titolo: 'A: ' + ALTRO, ok: 'Invia', indietro: 'Indietro' },
  visore: { titolo: 'Foto', ok: '', indietro: 'Indietro' },
};

function mostra(nome) {
  schermo = nome;
  for (const s of document.querySelectorAll('[data-schermo]')) s.hidden = s.dataset.schermo !== nome;
  $('titolo').textContent = SCHERMI[nome].titolo;
  if (nome === 'menu') scegli(0);
  if (nome === 'chat') { chat.scrollTop = chat.scrollHeight; segnaLetto(); }
  if (nome !== 'scrivi') testo.blur();
  aggiornaTasti();
}

function aggiornaTasti() {
  let { ok, indietro } = SCHERMI[schermo];
  if (schermo === 'home' && nonLetti) ok = 'Leggi';
  if (schermo === 'scrivi') {
    if (invioInCorso) ok = 'Invio...';
    if (testo.value) indietro = 'Canc';
  }
  $('soft-ok').textContent = ok;
  $('soft-indietro').textContent = indietro;
}

function scegli(i) {
  voce = (i + voci.length) % voci.length;
  voci.forEach((v, n) => v.classList.toggle('scelta', n === voce));
  voci[voce].scrollIntoView({ block: 'nearest' });
}

async function apri(nome) {
  if (nome === 'chat') mostra('chat');
  else if (nome === 'scrivi') { mostra('scrivi'); testo.focus(); }
  else if (nome === 'foto') file.click();
  else if (nome === 'suoni') { Tasti.cambiaMuto(); scriviSuoni(); }
  else if (nome === 'esci') {
    try { await chiama('/api/esci', { method: 'POST' }); location.href = '/login'; } catch { senzaRete(true); }
  }
}
const scriviSuoni = () => { $('voce-suoni').textContent = 'Suoni: ' + (Tasti.muto ? 'no' : 'sì'); };

voci.forEach((v, i) => v.addEventListener('click', () => { Tasti.click(); scegli(i); apri(v.dataset.voce); }));

document.addEventListener('tasto', ({ detail: t }) => {
  if (schermo === 'home') {
    if (t === 'ok') mostra(nonLetti ? 'chat' : 'menu');
    else if (t === 'indietro') apri('scrivi');
    else if (t === 'su' || t === 'giu') mostra('menu');
  } else if (schermo === 'menu') {
    if (t === 'ok') apri(voci[voce].dataset.voce);
    else if (t === 'indietro') mostra('home');
    else if (t === 'su') scegli(voce - 1);
    else if (t === 'giu') scegli(voce + 1);
    else if (voci[t - 1]) { scegli(t - 1); apri(voci[t - 1].dataset.voce); }
  } else if (schermo === 'chat') {
    if (t === 'ok') apri('scrivi');
    else if (t === 'indietro') mostra('home');
    else if (t === 'su' || t === 'giu') chat.scrollBy({ top: t === 'su' ? -120 : 120 });
  } else if (schermo === 'scrivi') {
    if (t === 'ok') invia();
    else if (invioInCorso) return;
    else if (t === 'indietro') { if (testo.value) Tasti.cancella(testo); else mostra('chat'); }
    else if (t === 'su' || t === 'giu') testo.scrollBy({ top: t === 'su' ? -50 : 50 });
    else Tasti.scrivi(testo, t);
  } else if (schermo === 'visore' && t === 'indietro') mostraDopoVisore();
});

/* ---------- Rete ---------- */
async function chiama(url, opzioni = {}) {
  const r = await fetch(url, { ...opzioni, headers: { 'X-Clappy': '1', ...opzioni.headers } });
  if (r.status === 401) { location.href = '/login'; throw new Error('Accesso scaduto'); }
  const dati = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(dati.errore || 'Errore del server'), { risposta: true });
  return dati;
}
const senzaRete = (assente) => $('segnale').classList.toggle('assente', assente);

let coda = Promise.resolve(), timer = 0;
const aggiorna = () => (coda = coda.then(scarica)); // una richiesta alla volta

async function scarica() {
  clearTimeout(timer);
  let attesa = document.hidden ? ATTESA_NASCOSTA : ATTESA_VISIBILE;
  try {
    let d, nuovi = [];
    do {
      const dopo = messaggi.at(-1)?.id ?? 0;
      d = await chiama('/api/messaggi?dopo=' + dopo);
      if (!dopo) altriVecchi = d.altri;
      messaggi.push(...d.messaggi);
      nuovi.push(...d.messaggi);
      if (!dopo) break;
    } while (d.altri);
    senzaRete(false);
    const spunteCambiate = d.consegnato !== consegnato || d.letto !== letto;
    ({ consegnato, letto, non_letti: nonLetti } = d);
    if (nuovi.length || primaVolta) disegna(nuovi.some((m) => m.mio));
    else if (spunteCambiate) aggiornaSpunte();
    if (!primaVolta && nuovi.some((m) => !m.mio)) Tasti.suoneria();
    primaVolta = false;
    segnaLetto();
    disegnaAvviso();
    // Conferma subito la consegna, senza aspettare il prossimo giro.
    if (nuovi.some((m) => !m.mio)) attesa = 300;
  } catch (e) {
    console.warn(e);
    senzaRete(true);
  }
  clearTimeout(timer);
  timer = setTimeout(aggiorna, attesa);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) aggiorna(); });

// "Letto" solo se la conversazione e' davvero davanti agli occhi.
async function segnaLetto() {
  if (schermo !== 'chat' || document.hidden) return;
  const id = messaggi.findLast((m) => !m.mio)?.id ?? 0;
  if (!nonLetti || id <= segnatoLetto) return;
  try {
    await chiama('/api/letto', {
      method: 'POST', body: JSON.stringify({ id }), headers: { 'Content-Type': 'application/json' },
    });
    segnatoLetto = id;
    nonLetti = 0;
    disegnaAvviso();
  } catch { senzaRete(true); }
}

function disegnaAvviso() {
  $('avviso').hidden = !nonLetti;
  $('avviso-testo').textContent = nonLetti === 1 ? '1 nuovo messaggio' : nonLetti + ' nuovi messaggi';
  document.title = (nonLetti ? `(${nonLetti}) ` : '') + 'CLAPPY';
  aggiornaTasti();
}

/* ---------- Conversazione ---------- */
const el = (tag, classe, contenuto) => {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (contenuto) e.textContent = contenuto;
  return e;
};

function conLink(dove, stringa) {
  const re = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;
  let fine = 0;
  for (const m of stringa.matchAll(re)) {
    const url = m[0].replace(/[.,;:!?)\]}'’]+$/, '');
    dove.append(stringa.slice(fine, m.index));
    const a = el('a', '', url);
    a.href = /^http/i.test(url) ? url : 'https://' + url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    dove.append(a);
    fine = m.index + url.length;
  }
  dove.append(stringa.slice(fine));
}

function spunte(m) {
  const stato = m.id <= letto ? 'letto' : m.id <= consegnato ? 'consegnato' : 'inviato';
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 12 6');
  svg.setAttribute('class', 'spunte ' + stato);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', stato);
  svg.dataset.id = m.id;
  const segno = [[0, 3], [1, 4], [2, 5], [3, 4], [4, 3], [5, 2], [6, 1]];
  for (const dx of stato === 'inviato' ? [5] : [0, 5]) {
    for (const [x, y] of segno) {
      const r = document.createElementNS(NS, 'rect');
      for (const [k, v] of Object.entries({ x: x + dx, y: y - 1, width: 1, height: 2 })) r.setAttribute(k, v);
      svg.append(r);
    }
  }
  return svg;
}

function aggiornaSpunte() {
  for (const m of messaggi) {
    if (m.mio) document.querySelector(`.spunte[data-id="${m.id}"]`)?.replaceWith(spunte(m));
  }
}

function disegna(inFondo) {
  const eraInFondo = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 60;
  const lista = $('messaggi');
  $('precedenti').hidden = !altriVecchi;
  const giaDisegnati = new Map([...lista.querySelectorAll('.msg')].map((e) => [+e.dataset.id, e]));
  const nodi = [];
  let giorno = '';
  for (const m of messaggi) {
    const quando = new Date(m.creato * 1000);
    const g = quando.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
    if (g !== giorno) nodi.push(el('p', 'giorno', giorno = g));
    nodi.push(giaDisegnati.get(m.id) ?? creaMessaggio(m, quando));
  }
  if (!nodi.length) nodi.push(el('p', 'vuoto', 'Nessun messaggio'));
  lista.replaceChildren(...nodi);
  aggiornaSpunte();
  if (inFondo || eraInFondo) chat.scrollTop = chat.scrollHeight;
}

function creaMessaggio(m, quando) {
  const div = el('div', 'msg' + (m.mio ? ' mio' : ''));
  div.dataset.id = m.id;
  if (m.foto) {
    const b = el('button', 'foto'), tela = el('canvas');
    b.type = 'button';
    b.setAttribute('aria-label', 'Apri la foto a colori');
    b.append(tela);
    b.addEventListener('click', () => {
      Tasti.click();
      posizioneChat = chat.scrollTop;
      $('foto-grande').src = m.foto;
      mostra('visore');
    });
    retina(m.foto, tela, 112);
    div.append(b);
  }
  if (m.testo) { const p = el('p', 'corpo'); conLink(p, m.testo); div.append(p); }
  const piede = el('p', 'piede', quando.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }));
  if (m.mio) piede.append(spunte(m));
  div.append(piede);
  return div;
}

let posizioneChat = 0;
function mostraDopoVisore() {
  mostra('chat');
  chat.scrollTop = posizioneChat;
}

$('precedenti').addEventListener('click', async () => {
  try {
    const d = await chiama('/api/messaggi?prima=' + messaggi[0].id);
    const daSotto = chat.scrollHeight - chat.scrollTop;
    const primo = messaggi[0].id;
    messaggi.unshift(...d.messaggi.filter((m) => m.id < primo));
    altriVecchi = d.altri;
    disegna(false);
    chat.scrollTop = chat.scrollHeight - daSotto;
  } catch { senzaRete(true); }
});

/* Foto a 1 bit con retino di Bayer, come su un vero LCD. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
async function retina(url, tela, lato) {
  // Riserva subito lo spazio, cosi' la conversazione non salta.
  tela.width = tela.height = lato;
  tela.style.width = lato * 2 + 'px';
  const img = new Image();
  img.src = url;
  try { await img.decode(); } catch { return; }
  const eraInFondo = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 60;
  const scala = lato / Math.max(img.naturalWidth, img.naturalHeight);
  const w = Math.max(1, Math.round(img.naturalWidth * scala));
  const h = Math.max(1, Math.round(img.naturalHeight * scala));
  tela.width = w;
  tela.height = h;
  tela.style.width = w * 2 + 'px';
  const c = tela.getContext('2d');
  c.imageSmoothingQuality = 'high';
  c.drawImage(img, 0, 0, w, h);
  const d = c.getImageData(0, 0, w, h), p = d.data;
  const luci = new Float32Array(w * h);
  for (let i = 0; i < luci.length; i++) {
    const a = p[i * 4 + 3] / 255;
    luci[i] = (p[i * 4] * 0.3 + p[i * 4 + 1] * 0.59 + p[i * 4 + 2] * 0.11) * a + 255 * (1 - a);
  }
  // Allarga il contrasto fra il 2% piu' scuro e il 2% piu' chiaro.
  const ord = luci.slice().sort(), lo = ord[Math.floor(ord.length * 0.02)], hi = ord[Math.floor(ord.length * 0.98)];
  for (let i = 0; i < luci.length; i++) {
    const l = hi - lo > 20 ? (luci[i] - lo) / (hi - lo) : luci[i] / 255;
    const soglia = (BAYER[(Math.floor(i / w) % 4) * 4 + (i % w) % 4] + 0.5) / 16;
    p.set([...INCHIOSTRO, l < soglia ? 255 : 0], i * 4);
  }
  c.putImageData(d, 0, 0);
  if (eraInFondo) chat.scrollTop = chat.scrollHeight;
}

/* ---------- Scrittura ---------- */
testo.addEventListener('input', () => {
  $('contatore').textContent = testo.value.length;
  $('errore').textContent = '';
  aggiornaTasti();
});
document.addEventListener('modo', (e) => { $('modo').textContent = e.detail; });

let urlFoto = null;
function allega(nuova) {
  foto = nuova;
  if (urlFoto) URL.revokeObjectURL(urlFoto);
  urlFoto = nuova && URL.createObjectURL(nuova);
  $('allegato').hidden = !nuova;
  if (nuova) retina(urlFoto, $('anteprima'), 40);
}
$('allega').addEventListener('click', () => { if (!invioInCorso) file.click(); });
$('togli').addEventListener('click', () => { if (!invioInCorso) allega(null); });
file.addEventListener('change', () => {
  if (file.files[0]) { $('errore').textContent = ''; allega(file.files[0]); mostra('scrivi'); }
  file.value = '';
});
testo.addEventListener('paste', (e) => {
  const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/'));
  if (f) { e.preventDefault(); allega(f); }
});

async function invia() {
  if (invioInCorso) return;
  if (!testo.value.trim() && !foto) { $('errore').textContent = 'Messaggio vuoto'; return; }
  const corpo = new FormData();
  corpo.append('testo', testo.value);
  if (foto) corpo.append('foto', foto);
  invioInCorso = testo.readOnly = true;
  $('errore').textContent = '';
  aggiornaTasti();
  try {
    await chiama('/api/invia', { method: 'POST', body: corpo });
    testo.value = '';
    $('contatore').textContent = 0;
    allega(null);
    await aggiorna();
    if (schermo === 'scrivi') mostra('chat');
  } catch (e) {
    $('errore').textContent = e.risposta ? e.message : 'Rete assente. Riprova';
  } finally {
    invioInCorso = testo.readOnly = false;
    aggiornaTasti();
  }
}

/* ---------- Avvio ---------- */
function orologio() {
  const ora = new Date();
  $('ora').textContent = ora.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  $('data').textContent = ora.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
}
orologio();
setInterval(orologio, 1000);
scriviSuoni();
mostra('home');
aggiorna();
