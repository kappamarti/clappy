'use strict';
// Accensione del telefono: foto (o logo) a tutto schermo con la musichetta.
const Avvio = (() => {
  const DURATA = 4500, ATTESA_FOTO = 8000;
  const $a = (id) => document.getElementById(id);
  let timer = 0, allaFine = null;

  async function caricata(url) {
    const img = $a('foto-avvio');
    img.src = url;
    try {
      await Promise.race([img.decode(), new Promise((_, no) => { setTimeout(no, ATTESA_FOTO); })]);
      return true;
    } catch { return false; }
  }

  async function accendi(url, fine) {
    clearTimeout(timer);
    allaFine = fine;
    $a('avvio').hidden = false;
    $a('acceso').hidden = true;
    const conFoto = !!url && await caricata(url);
    $a('foto-avvio').hidden = !conFoto;
    $a('logo-avvio').hidden = conFoto;
    $a('acceso').hidden = false;
    timer = setTimeout(finisci, DURATA);
    // Riaprendo l'app senza toccarla il browser puo' vietare i suoni: la foto parte lo stesso.
    if (await Tasti.audioPronto()) Tasti.accensione();
  }

  function finisci() {
    if (!timer) return;
    clearTimeout(timer);
    timer = 0;
    if (allaFine) allaFine();
    else $a('avvio').hidden = true;
  }

  function salta() {
    if (!timer) return; // la foto sta ancora arrivando
    Tasti.zitto();
    finisci();
  }
  $a('avvio').addEventListener('click', salta);

  return { accendi, salta, get attivo() { return !$a('avvio').hidden; } };
})();
