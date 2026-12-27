'use strict';
const modulo = document.getElementById('login');
const campi = [modulo.elements.nome, modulo.elements.password];
let attivo = campi[0];
document.getElementById('soft-ok').textContent = 'Entra';
document.getElementById('soft-indietro').textContent = 'Canc';
for (const c of campi) c.addEventListener('focus', () => { attivo = c; });
document.addEventListener('modo', (e) => { document.getElementById('titolo').textContent = e.detail; });
document.addEventListener('tasto', ({ detail: t }) => {
  if (t === 'ok' || t === 'chiama') modulo.requestSubmit();
  else if (t === 'indietro') Tasti.cancella(attivo);
  else if (t === 'su' || t === 'giu') campi[t === 'su' ? 0 : 1].focus();
  else Tasti.scrivi(attivo, t);
});
