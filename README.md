# CLAPPY

Un telefonino d'altri tempi nel browser: un **admin** (mittente) e un **destinatario** si scambiano
messaggi, link e foto su un cellulare a conchiglia rosa.

- ✓ inviato · ✓✓ consegnato · ✓✓ **blu** letto (la conversazione è stata aperta davvero)
- Foto nella chat, ingrandite toccandole
- Si scrive con i tasti del telefonino (`#` cambia Abc/abc/ABC/123; con Abc la maiuscola a inizio frase è automatica): la tastiera dello smartphone
  si apre solo all'admin, toccando il testo
- Quando il destinatario apre l'app il telefono "si accende" con foto e musichetta. La foto si carica da
  **Controllo → Foto di accensione** e resta in `dati/`, fuori dalla repo.
  In alternativa carica un JPEG chiamato `avvio.jpg` in `~/clappy/dati/` dalla pagina **Files** di PythonAnywhere
- Solo due persone: si entra con una **parola segreta**, che decide anche il ruolo (maiuscole e minuscole non contano)
- L'admin ha il menu **Controllo**: nomi, parole segrete, foto di accensione. Solo l'admin può eliminare: un messaggio
  con la ×, tutta la chat con **Menu → Elimina chat**
- **Traccia il mio regalo**: lo stato del pacco, che l'admin aggiorna a mano; il destinatario vede l'avviso delle novità
- **Suono dei messaggi**: l'admin sceglie un file da **Controllo** (MP3, M4A, OGG, WAV, max 20 MB); senza, resta il bip
- Si installa dal browser con "Aggiungi a schermata Home"

Flask + SQLite, nessun servizio esterno. I messaggi arrivano con un controllo ogni 3 secondi mentre
la pagina è aperta; ad app chiusa non arrivano notifiche.

## Provarlo sul computer (Windows)

```powershell
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python tools\demo.py
```

Apri <http://localhost:5055>. Parole segrete di prova in `tools/demo.py`; per usarli insieme apri il secondo in
una finestra in incognito. Test: `.venv\Scripts\python -m unittest discover tests`.

## Pubblicarlo su PythonAnywhere

Sostituisci `UTENTE` con il tuo nome utente PythonAnywhere.

1. **Consoles → Bash**:

   ```bash
   git clone https://github.com/kappamarti/clappy.git ~/clappy
   python3 -m venv ~/.virtualenvs/clappy
   ~/.virtualenvs/clappy/bin/pip install -r ~/clappy/requirements.txt
   cd ~/clappy && ~/.virtualenvs/clappy/bin/python crea_utenti.py
   python3 --version
   ```

   `crea_utenti.py` chiede nome e parola segreta delle due persone. Le parole si salvano solo
   cifrate in `dati/`: non scriverle nel codice, la repo è pubblica.
2. **Web → Add a new web app → Manual configuration**, con la stessa versione di Python stampata sopra.
3. Nella pagina **Web** imposta:
   - Source code: `/home/UTENTE/clappy`
   - Virtualenv: `/home/UTENTE/.virtualenvs/clappy`
   - Static files: URL `/static/` → `/home/UTENTE/clappy/static`
   - **Force HTTPS: Enabled**
4. Apri il **WSGI configuration file** e sostituisci tutto con:

   ```python
   import sys
   sys.path.insert(0, "/home/UTENTE/clappy")
   from wsgi import application
   ```
5. **Reload**, poi apri `https://UTENTE.pythonanywhere.com`.

Aggiornare: `cd ~/clappy && git pull`, poi **Reload**.
Cambiare una parola segreta: menu **Controllo**, oppure riesegui `crea_utenti.py`. Chi usava la vecchia
parola viene scollegato.

## Dati

Database, foto, suono e chiave segreta stanno in `dati/`, esclusa da git: per un backup copia quella cartella.
I messaggi non sono cifrati sul server.

## Cambiare aspetto

Colori e forme sono in `static/telefono.css` (le variabili in cima sono la "cover").
Le icone si rigenerano con `tools/crea_grafica.py`.
