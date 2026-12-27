'use strict';
const $ = (id) => document.getElementById(id);
const ALTRO = $('app').dataset.altro, ADMIN = $('app').dataset.ruolo === 'admin';
const ATTESA_VISIBILE = 3000, ATTESA_NASCOSTA = 20000;

const chat = document.querySelector('.chat'), testo = $('testo'), file = $('file');
const voci = [...document.querySelectorAll('.menu button')];
let schermo = 'home', voce = 0;
let messaggi = [], altriVecchi = false, consegnato = 0, letto = 0, nonLetti = 0, segnatoLetto = 0;
let foto = null, invioInCorso = false, primaVolta = true, revisione = null;

/* ---------- Schermate ---------- */
const SCHERMI = {
  home: { titolo: 'CLAPPY', ok: 'Menu', indietro: 'Scrivi' },
  menu: { titolo: 'Menu', ok: 'OK', indietro: 'Indietro' },
  chat: { titolo: ALTRO, ok: 'Scrivi', indietro: 'Indietro' },
  scrivi: { titolo: 'A: ' + ALTRO, ok: 'Invia', indietro: 'Indietro' },
  controllo: { titolo: 'Controllo', ok: 'Salva', indietro: 'Indietro' },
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
  else if (nome === 'scrivi') {
    mostra('scrivi');
    Tasti.annunciaModo();
    // L'admin puo' usare la tastiera dello smartphone: si apre solo toccando il testo,
    // cosi' non copre i tasti di Clappy.
    if (!ADMIN || matchMedia('(hover: hover)').matches) testo.focus();
  }
  else if (nome === 'foto') file.click();
  else if (nome === 'controllo') mostra('controllo');
  else if (nome === 'elimina') eliminaChat();
  else if (nome === 'suoni') { Tasti.cambiaMuto(); scriviSuoni(); }
  else if (nome === 'esci') {
    try { await chiama('/api/esci', { method: 'POST' }); location.href = '/login'; } catch { senzaRete(true); }
  }
}
const scriviSuoni = () => { $('voce-suoni').textContent = 'Suoni: ' + (Tasti.muto ? 'no' : 'sì'); };

voci.forEach((v, i) => v.addEventListener('click', () => { Tasti.click(); scegli(i); apri(v.dataset.voce); }));

document.addEventListener('tasto', ({ detail: t }) => {
  if (!$('avvio').hidden) { premiInAvvio(); return; }
  if (t === 'chiudi') { mostra('home'); return; }
  if (t === 'chiama') { if (schermo === 'scrivi') invia(); else apri('scrivi'); return; }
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
  } else if (schermo === 'controllo') {
    const campo = document.activeElement?.matches('#controllo input') ? document.activeElement : null;
    if (t === 'ok') salvaControllo();
    else if (t === 'indietro') { if (campo?.value) Tasti.cancella(campo); else mostra('menu'); }
    else if (t === 'su' || t === 'giu') document.querySelector('.controllo').scrollBy({ top: t === 'su' ? -90 : 90 });
    else if (campo) Tasti.scrivi(campo, t);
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
      if (revisione !== null && d.revisione !== revisione) {
        // L'admin ha cancellato qualcosa: si riparte dalla conversazione aggiornata.
        const visti = messaggi.at(-1)?.id ?? 0;
        d = await chiama('/api/messaggi?dopo=0');
        messaggi = d.messaggi;
        altriVecchi = d.altri;
        revisione = d.revisione;
        nuovi = messaggi.filter((m) => m.id > visti);
        disegna(false);
        break;
      }
      revisione = d.revisione;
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
  svg.setAttribute('viewBox', '0 0 19 11');
  svg.setAttribute('class', 'spunte ' + stato);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', stato);
  svg.dataset.id = m.id;
  const segno = document.createElementNS(NS, 'path');
  segno.setAttribute('d', stato === 'inviato' ? 'M7 6l3.5 3.5L18 2' : 'M1 6l3.500 3.500L12 2M8.500 8.500l1 1L17.500 2');
  svg.append(segno);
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
    const b = el('button', 'foto'), img = el('img');
    b.type = 'button';
    b.setAttribute('aria-label', 'Ingrandisci la foto');
    img.alt = '';
    // Quando la foto si carica la chat si allunga: resta in fondo se lo eri.
    img.addEventListener('load', () => {
      if (chat.scrollHeight - chat.scrollTop - chat.clientHeight < img.offsetHeight + 60) chat.scrollTop = chat.scrollHeight;
    });
    img.src = m.foto;
    b.append(img);
    b.addEventListener('click', () => {
      Tasti.click();
      posizioneChat = chat.scrollTop;
      $('foto-grande').src = m.foto;
      mostra('visore');
    });
    div.append(b);
  }
  if (m.testo) { const p = el('p', 'corpo'); conLink(p, m.testo); div.append(p); }
  const piede = el('p', 'piede', quando.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }));
  if (m.mio) piede.append(spunte(m));
  if (ADMIN) {
    const x = el('button', 'cancella', '×');
    x.type = 'button';
    x.setAttribute('aria-label', 'Cancella messaggio');
    const cancella = conConferma(x, 'Cancellare?', () => chiama('/api/messaggi/' + m.id, { method: 'DELETE' }));
    x.addEventListener('click', () => { Tasti.click(); cancella(); });
    piede.prepend(x);
  }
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

/* ---------- Scrittura ---------- */
testo.addEventListener('input', () => {
  $('contatore').textContent = testo.value.length;
  $('errore').textContent = '';
  aggiornaTasti();
});
document.addEventListener('modo', (e) => {
  $('modo').textContent = e.detail;
  if (schermo === 'controllo') $('titolo').textContent = 'Controllo: ' + e.detail;
});

let urlFoto = null;
function allega(nuova) {
  foto = nuova;
  if (urlFoto) URL.revokeObjectURL(urlFoto);
  urlFoto = nuova && URL.createObjectURL(nuova);
  $('allegato').hidden = !nuova;
  if (nuova) $('anteprima').src = urlFoto;
}
$('allega').addEventListener('click', () => { if (!invioInCorso) file.click(); });
$('togli').addEventListener('click', () => { if (!invioInCorso) allega(null); });
file.addEventListener('change', () => {
  if (file.files[0]) { $('errore').textContent = ''; allega(file.files[0]); mostra('scrivi'); Tasti.annunciaModo(); }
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

/* ---------- Controllo (solo admin) ---------- */
// Il primo tocco chiede conferma, il secondo entro 4 secondi esegue.
function conConferma(bottone, domanda, azione) {
  const normale = bottone.textContent;
  let attesa = 0;
  const ripristina = () => { attesa = 0; bottone.textContent = normale; bottone.classList.remove('conferma'); };
  return async () => {
    if (bottone.disabled) return;
    if (!attesa) {
      bottone.textContent = domanda;
      bottone.classList.add('conferma');
      attesa = setTimeout(ripristina, 4000);
      return;
    }
    clearTimeout(attesa);
    ripristina();
    bottone.disabled = true;
    try { await azione(); await aggiorna(); } catch { senzaRete(true); }
    bottone.disabled = false;
  };
}
const eliminaChat = ADMIN && conConferma($('elimina'), 'Eliminare tutto?', async () => {
  await chiama('/api/messaggi', { method: 'DELETE' });
  mostra('chat');
});

let salvataggio = false;
async function salvaControllo() {
  if (salvataggio) return;
  salvataggio = true;
  $('esito').textContent = 'Salvo...';
  try {
    await chiama('/api/controllo', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(new FormData($('controllo')))),
    });
    location.reload(); // riparte con i nomi nuovi
  } catch (e) {
    $('esito').textContent = e.risposta ? e.message : 'Rete assente. Riprova';
    $('esito').scrollIntoView({ block: 'nearest' });
    salvataggio = false;
  }
}
if (ADMIN) {
  $('controllo').addEventListener('focusin', (e) => {
    if (e.target.matches('input')) Tasti.annunciaModo();
  });
  $('controllo').addEventListener('submit', (e) => { e.preventDefault(); salvaControllo(); });
  $('controllo').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); salvaControllo(); }
  });
}

/* ---------- Accensione del telefono ---------- */
const DURATA_AVVIO = 4500;
let fineAvvio = 0;

function accendi(url) {
  $('avvio').hidden = false;
  $('spento').hidden = true;
  $('acceso').hidden = false;
  $('foto-avvio').hidden = !url;
  $('logo-avvio').hidden = !!url;
  if (url) $('foto-avvio').src = url;
  Tasti.accensione();
  clearTimeout(fineAvvio);
  fineAvvio = setTimeout(finisciAvvio, DURATA_AVVIO);
}
function finisciAvvio() {
  clearTimeout(fineAvvio);
  $('avvio').hidden = $('acceso').hidden = true;
}
// Primo tasto: accende. Durante l'accensione: salta la presentazione.
function premiInAvvio() {
  if (!$('spento').hidden) accendi(urlAvvio);
  else if (!$('acceso').hidden) { Tasti.zitto(); finisciAvvio(); }
}
$('avvio').addEventListener('click', premiInAvvio);

let urlAvvio = $('app').dataset.avvio;
async function preparaAvvio() {
  if (urlAvvio) {
    const img = new Image();
    img.src = urlAvvio;
    try { await img.decode(); } catch { urlAvvio = ''; }
  }
  if (await Tasti.audioPronto()) accendi(urlAvvio);
  else $('spento').hidden = false;
}
if (ADMIN) {
  $('cambia-avvio').addEventListener('click', () => { Tasti.click(); $('file-avvio').click(); });
  $('file-avvio').addEventListener('change', async (e) => {
    const scelta = e.target.files[0];
    e.target.value = '';
    if (!scelta) return;
    const corpo = new FormData();
    corpo.append('foto', scelta);
    $('esito').textContent = 'Carico...';
    try {
      const d = await chiama('/api/avvio', { method: 'POST', body: corpo });
      $('esito').textContent = 'Foto salvata';
      accendi(d.foto); // anteprima di cio' che vedra' il destinatario
    } catch (err) { $('esito').textContent = err.risposta ? err.message : 'Rete assente. Riprova'; }
  });
} else preparaAvvio();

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
