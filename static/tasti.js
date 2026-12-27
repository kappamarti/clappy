'use strict';
// Suoni, tasti fisici e scrittura a tocchi ripetuti (multi-tap).
const Tasti = (() => {
  const LETTERE = {
    1: '.,?!\'"-()1', 2: 'abcàáä2', 3: 'defèé3', 4: 'ghiìí4', 5: 'jkl5', 6: 'mnoòóöñ6',
    7: 'pqrs7', 8: 'tuvùúü8', 9: 'wxyz9', 0: ' 0', '*': '@/:;_&%€+=#*',
  };
  // Abc = maiuscola automatica solo all'inizio.
  const MODI = ['Abc', 'abc', 'ABC', '123'];
  // Dove va la maiuscola automatica: a inizio frase, oppure a inizio di ogni nome.
  const INIZIO = { frasi: /(^|[.!?]\s+|\n\s*)$/, nomi: /(^|\s)$/ };
  let audio = null, brano = null, modo = 'Abc', ultimo = null;
  let muto = false;
  try { muto = localStorage.getItem('clappy-muto') === '1'; } catch { /* memoria bloccata */ }

  function nota(freq, inizio, durata, volume = 0.05) {
    if (muto) return;
    audio ??= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
    const o = audio.createOscillator(), v = audio.createGain(), t = audio.currentTime + inizio;
    o.type = 'square';
    o.frequency.value = freq;
    v.gain.setValueAtTime(volume, t);
    v.gain.setValueAtTime(0, t + durata);
    o.connect(v).connect(audio.destination);
    o.start(t);
    o.stop(t + durata + 0.02);
  }
  const click = () => nota(1500, 0, 0.035, 0.025);

  // Tiene in memoria solo il pezzetto di traccia che serve per la notifica.
  async function caricaBrano(origine, inizio, durata) { // origine: File oppure indirizzo
    const dati = await (origine instanceof Blob ? origine : await fetch(origine)).arrayBuffer();
    const intero = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(dati);
    const da = Math.floor(inizio * intero.sampleRate);
    const quanti = Math.min(Math.floor(durata * intero.sampleRate), intero.length - da);
    if (quanti <= 0) throw new Error('La traccia finisce prima del secondo scelto');
    const pezzo = new AudioBuffer({ numberOfChannels: intero.numberOfChannels, length: quanti, sampleRate: intero.sampleRate });
    for (let c = 0; c < intero.numberOfChannels; c++) {
      pezzo.copyToChannel(intero.getChannelData(c).subarray(da, da + quanti), c);
    }
    return pezzo;
  }
  let sorgente = null;
  function suonaBrano(pezzo) {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
    sorgente?.stop();
    sorgente = audio.createBufferSource();
    const v = audio.createGain(), t = audio.currentTime;
    v.gain.setValueAtTime(1, t + Math.max(0, pezzo.duration - 0.4));
    v.gain.linearRampToValueAtTime(0, t + pezzo.duration);
    sorgente.buffer = pezzo;
    sorgente.connect(v).connect(audio.destination);
    sorgente.start();
  }

  function suoneria() { // la traccia del regalo, oppure "SMS" in codice Morse
    if (brano && !muto) {
      suonaBrano(brano);
      navigator.vibrate?.([200, 100, 200]);
      return;
    }
    let t = 0;
    for (const s of '... -- ...') {
      if (s === ' ') { t += 0.14; continue; }
      const d = s === '-' ? 0.24 : 0.08;
      nota(1050, t, d);
      t += d + 0.07;
    }
    if (!muto) navigator.vibrate?.([200, 100, 200]);
  }

  function accensione() { // melodia originale, in stile telefonino
    const note = [[659, 1], [784, 1], [988, 1], [1319, 2], [1175, 1], [988, 1], [1047, 2],
      [880, 1], [1047, 1], [1319, 1], [1568, 2], [1480, 1], [1319, 1], [1568, 1], [1976, 4]];
    let t = 0.15;
    for (const [freq, tempi] of note) {
      nota(freq, t, tempi * 0.15 - 0.03);
      t += tempi * 0.15;
    }
    if (!muto) navigator.vibrate?.(250);
  }

  // I browser bloccano i suoni finche' non si tocca la pagina: qui si scopre se e' il caso.
  async function audioPronto() {
    if (muto) return true;
    audio ??= new AudioContext();
    if (audio.state !== 'running') {
      await Promise.race([audio.resume().catch(() => {}), new Promise((r) => { setTimeout(r, 300); })]);
    }
    return audio.state === 'running';
  }

  function zitto() {
    sorgente = null;
    audio?.close();
    audio = null;
  }

  const annunciaModo = () => document.dispatchEvent(new CustomEvent('modo', { detail: modo }));

  function scrivi(campo, tasto) {
    if ('numeri' in campo.dataset) { // qui servono solo cifre; * fa il punto
      const c = tasto === '*' ? '.' : tasto;
      if (c === '#' || (campo.maxLength > 0 && campo.value.length >= campo.maxLength)) return;
      campo.setRangeText(c, campo.selectionStart, campo.selectionEnd, 'end');
      campo.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if (tasto === '#') {
      modo = MODI[(MODI.indexOf(modo) + 1) % MODI.length];
      ultimo = null;
      annunciaModo();
      return;
    }
    const giro = LETTERE[tasto], ora = Date.now();
    if (!giro) return;
    let inizio = campo.selectionStart, fine = campo.selectionEnd, i = 0;
    if (modo !== '123' && ultimo && ultimo.campo === campo && ultimo.tasto === tasto
        && ora - ultimo.ora < 1000 && inizio === fine && campo.value.length === ultimo.lunghezza
        && inizio === ultimo.pos) {
      i = (ultimo.i + 1) % giro.length;
      inizio -= 1;
    } else if (campo.maxLength > 0 && campo.value.length - (fine - inizio) >= campo.maxLength) return;
    let c = modo === '123' ? tasto : giro[i];
    const automatica = modo === 'Abc'
      && (INIZIO[campo.dataset.maiuscole] ?? INIZIO.frasi).test(campo.value.slice(0, inizio));
    if (modo === 'ABC' || automatica) c = c.toUpperCase();
    campo.setRangeText(c, inizio, fine, 'end');
    ultimo = { campo, tasto, i, ora, pos: campo.selectionStart, lunghezza: campo.value.length };
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function cancella(campo) {
    let a = campo.selectionStart;
    const b = campo.selectionEnd;
    if (a === b) {
      if (!a) return;
      a -= /[\uDC00-\uDFFF]/.test(campo.value[a - 1]) && a > 1 ? 2 : 1;
    }
    campo.setRangeText('', a, b, 'end');
    ultimo = null;
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  }

  const premi = (tasto) => document.dispatchEvent(new CustomEvent('tasto', { detail: tasto }));

  // Non togliere il fuoco al campo di testo quando si preme un tasto.
  document.addEventListener('mousedown', (e) => {
    if (e.target.closest('[data-tasto]')) e.preventDefault();
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tasto]');
    if (!b) return;
    click();
    premi(b.dataset.tasto);
  });

  // Tastiera del computer
  const FRECCE = { ArrowUp: 'su', ArrowDown: 'giu', Escape: 'indietro' };
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const inTesto = e.target.matches('input, textarea');
    if (FRECCE[e.key] && !(inTesto && e.key !== 'Escape')) {
      e.preventDefault();
      premi(FRECCE[e.key]);
    } else if (e.key === 'Enter' && !e.shiftKey && !e.repeat
        && (e.target.matches('textarea') || !e.target.closest('button, a, input'))) {
      e.preventDefault();
      premi('ok');
    }
  });

  return {
    caricaBrano, suonaBrano,
    set brano(b) { brano = b; },
    scrivi, cancella, annunciaModo, suoneria, click, accensione, audioPronto, zitto,
    get muto() { return muto; },
    cambiaMuto() {
      muto = !muto;
      try { localStorage.setItem('clappy-muto', muto ? '1' : '0'); } catch { /* memoria bloccata */ }
      click();
    },
  };
})();
