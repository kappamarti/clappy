'use strict';
const modulo = document.getElementById('login'), parola = modulo.elements.parola;
const errore = modulo.querySelector('p');
let inCorso = false;
document.getElementById('soft-ok').textContent = 'Entra';
document.getElementById('soft-indietro').textContent = 'Canc';
document.addEventListener('modo', (e) => { document.getElementById('titolo').textContent = e.detail; });
Tasti.annunciaModo();
document.addEventListener('tasto', ({ detail: t }) => {
  if (Avvio.attivo) Avvio.salta();
  else if (t === 'ok' || t === 'chiama') modulo.requestSubmit();
  else if (t === 'indietro') Tasti.cancella(parola);
  else Tasti.scrivi(parola, t);
});

// Si entra senza cambiare pagina: cosi' il tocco su "Entra" permette anche la musichetta.
modulo.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (inCorso || Avvio.attivo) return;
  inCorso = true;
  Tasti.audioPronto();
  errore.textContent = 'Attendi...';
  try {
    const r = await fetch('/login', { method: 'POST', body: new FormData(modulo), headers: { 'X-Clappy': '1' } });
    const d = await r.json();
    if (!r.ok) { errore.textContent = d.errore; return; }
    errore.textContent = '';
    const entra = () => { location.href = '/'; };
    if (d.ruolo === 'admin') { entra(); return; }
    try { sessionStorage.setItem('clappy-acceso', '1'); } catch { /* memoria bloccata */ }
    parola.blur();
    Avvio.accendi(d.avvio, entra);
  } catch {
    errore.textContent = 'Rete assente. Riprova';
  } finally { inCorso = false; }
});
