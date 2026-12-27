'use strict';
const modulo = document.getElementById('login'), parola = modulo.elements.parola;
document.getElementById('soft-ok').textContent = 'Entra';
document.getElementById('soft-indietro').textContent = 'Canc';
document.addEventListener('modo', (e) => { document.getElementById('titolo').textContent = e.detail; });
Tasti.annunciaModo(parola);
document.addEventListener('tasto', ({ detail: t }) => {
  if (t === 'ok' || t === 'chiama') modulo.requestSubmit();
  else if (t === 'indietro') Tasti.cancella(parola);
  else Tasti.scrivi(parola, t);
});
