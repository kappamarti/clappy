"""CLAPPY - messaggi fra un mittente (admin) e un destinatario, su un telefonino d'epoca."""
import math
import os
import secrets
import sqlite3
import time
import uuid
from functools import wraps
from pathlib import Path

from flask import (Flask, abort, g, jsonify, redirect, render_template, request,
                   send_from_directory, session, url_for)
from PIL import Image, ImageOps
from werkzeug.security import check_password_hash, generate_password_hash

BASE = Path(__file__).resolve().parent
MAX_TESTO = 2000
MAX_NOME = 20
MIN_PAROLA, MAX_PAROLA = 3, 100
MAX_NOTA = 120
STATI_PACCO = ("Ordinato", "In preparazione", "Spedito", "In transito", "In consegna", "Consegnato")
NOMI = {"admin": "Admin", "destinatario": "Destinatario"}
MAX_LATO_FOTO = 1600
PAGINA = 100
MAX_TENTATIVI, FINESTRA_TENTATIVI = 10, 15 * 60

SCHEMA = """
CREATE TABLE IF NOT EXISTS utenti (
    id INTEGER PRIMARY KEY,
    ruolo TEXT NOT NULL UNIQUE CHECK (ruolo IN ('admin', 'destinatario')),
    nome TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password TEXT NOT NULL,
    consegnato_id INTEGER NOT NULL DEFAULT 0,  -- ultimo messaggio arrivato sul suo telefono
    letto_id INTEGER NOT NULL DEFAULT 0        -- ultimo messaggio che ha letto
);
CREATE TABLE IF NOT EXISTS messaggi (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    utente_id INTEGER NOT NULL REFERENCES utenti(id),
    testo TEXT NOT NULL,
    foto TEXT,
    creato REAL NOT NULL
);
-- Cresce a ogni cancellazione: dice ai telefoni di ricaricare la conversazione.
CREATE TABLE IF NOT EXISTS revisione (id INTEGER PRIMARY KEY CHECK (id = 1), numero INTEGER NOT NULL);
INSERT OR IGNORE INTO revisione VALUES (1, 0);
-- Suono dei messaggi: inizio e durata scelgono quale pezzo del file far sentire.
CREATE TABLE IF NOT EXISTS suono (
    id INTEGER PRIMARY KEY CHECK (id = 1), inizio REAL NOT NULL, durata REAL NOT NULL,
    tipo TEXT NOT NULL, versione INTEGER NOT NULL);
INSERT OR IGNORE INTO suono VALUES (1, 0, 5, '', 0);
-- Traccia il mio regalo: gli aggiornamenti del pacco, scritti a mano dall'admin.
CREATE TABLE IF NOT EXISTS pacco (
    id INTEGER PRIMARY KEY AUTOINCREMENT, stato INTEGER NOT NULL,
    nota TEXT NOT NULL, creato REAL NOT NULL);
CREATE TABLE IF NOT EXISTS tentativi (ip TEXT NOT NULL, quando REAL NOT NULL);
"""


def cartella_dati():
    return Path(os.environ.get("CLAPPY_DATI", BASE / "dati"))


def apri_db(dati):
    con = sqlite3.connect(Path(dati) / "clappy.db", timeout=10)
    con.row_factory = sqlite3.Row
    return con


def prepara_dati(dati):
    """Crea cartelle e tabelle; restituisce la chiave segreta delle sessioni."""
    dati = Path(dati)
    (dati / "foto").mkdir(parents=True, exist_ok=True)
    con = apri_db(dati)
    con.executescript(SCHEMA)
    con.commit()
    con.close()
    chiave = dati / "chiave_segreta"
    if not chiave.exists():
        # Scrittura atomica: due processi all'avvio non devono avere chiavi diverse.
        tmp = dati / f"chiave.{uuid.uuid4().hex}"
        tmp.write_text(secrets.token_hex(32))
        try:
            os.link(tmp, chiave)
        except FileExistsError:
            pass
        finally:
            tmp.unlink()
    return chiave.read_text().strip()


def normalizza(parola):
    """Maiuscole e minuscole sono uguali: sui tasti del telefonino e' piu' comodo."""
    return " ".join(parola.split()).upper()


def tipo_audio(testa):
    """Riconosce il formato dai primi byte del file: del nome non ci si fida."""
    if testa[:3] == b"ID3" or (len(testa) > 1 and testa[0] == 0xFF and testa[1] & 0xE0 == 0xE0):
        return "audio/mpeg"
    if testa[4:8] == b"ftyp":
        return "audio/mp4"
    if testa[:4] == b"OggS":
        return "audio/ogg"
    if testa[:4] == b"RIFF" and testa[8:12] == b"WAVE":
        return "audio/wav"
    return None


def maiuscole(nome):
    """'anna maria' -> 'Anna Maria', senza toccare le altre lettere."""
    return " ".join(p[0].upper() + p[1:] for p in nome.split())


def di_chi_e(con, parola):
    """L'utente a cui appartiene la parola segreta, oppure None."""
    trovato = None
    for u in con.execute("SELECT * FROM utenti").fetchall():
        if check_password_hash(u["password"], normalizza(parola)):
            trovato = u
    return trovato


def errore_parola(con, ruolo, parola):
    if not MIN_PAROLA <= len(normalizza(parola)) <= MAX_PAROLA:
        return f"Parola: minimo {MIN_PAROLA} lettere"
    altro = di_chi_e(con, parola)
    if altro and altro["ruolo"] != ruolo:
        return "Le due parole devono essere diverse"
    return None


def salva_utente(con, ruolo, nome, parola):
    con.execute(
        """INSERT INTO utenti (ruolo, nome, password) VALUES (?, ?, ?)
           ON CONFLICT(ruolo) DO UPDATE SET nome = excluded.nome, password = excluded.password""",
        (ruolo, nome, generate_password_hash(normalizza(parola))))
    con.commit()


def create_app(dati=None):
    dati = Path(dati or cartella_dati()).resolve()
    app = Flask(__name__)
    app.config.update(
        SECRET_KEY=prepara_dati(dati),
        MAX_CONTENT_LENGTH=20 * 1024 * 1024,
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        # Su PythonAnywhere il sito e' in HTTPS; in locale no.
        SESSION_COOKIE_SECURE="PYTHONANYWHERE_DOMAIN" in os.environ,
        PERMANENT_SESSION_LIFETIME=60 * 60 * 24 * 90,
        # Altrimenti una richiesta in corso durante l'uscita rimetterebbe il cookie.
        SESSION_REFRESH_EACH_REQUEST=False,
    )

    def db():
        if "db" not in g:
            g.db = apri_db(dati)
        return g.db

    @app.teardown_appcontext
    def chiudi_db(_exc):
        con = g.pop("db", None)
        if con is not None:
            con.close()

    @app.url_defaults
    def versione_dei_file(endpoint, valori):
        """Dopo un aggiornamento il telefono scarica subito i file nuovi."""
        if endpoint == "static" and "filename" in valori:
            percorso = Path(app.static_folder) / valori["filename"]
            if percorso.is_file():
                valori["v"] = int(percorso.stat().st_mtime)

    @app.before_request
    def carica_utente():
        g.io = None
        if request.endpoint != "static" and session.get("uid"):
            g.io = db().execute("SELECT * FROM utenti WHERE id = ?", (session["uid"],)).fetchone()
            # Cambiare la parola segreta scollega i telefoni gia' connessi.
            if g.io and session.get("v") != g.io["password"][-12:]:
                g.io = None

    @app.after_request
    def sicurezza(r):
        r.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'")
        r.headers["X-Content-Type-Options"] = "nosniff"
        r.headers["Referrer-Policy"] = "no-referrer"
        if request.path.startswith("/api/"):
            r.headers["Cache-Control"] = "no-store"
        return r

    def api(f):
        @wraps(f)
        def dentro(*a, **k):
            if g.io is None:
                return jsonify(errore="Accesso scaduto"), 401
            # Header che un form di un altro sito non puo' inviare (anti-CSRF).
            if request.method != "GET" and request.headers.get("X-Clappy") != "1":
                return jsonify(errore="Richiesta non valida"), 403
            return f(*a, **k)
        return dentro

    def solo_admin(f):
        @wraps(f)
        def dentro(*a, **k):
            if g.io["ruolo"] != "admin":
                return jsonify(errore="Solo l'admin puo' farlo"), 403
            return f(*a, **k)
        return dentro

    def url_avvio():
        foto_avvio = dati / "avvio.jpg"
        if not foto_avvio.exists():
            return ""
        return url_for("foto_di_avvio", v=foto_avvio.stat().st_mtime_ns)

    @app.get("/")
    def telefono():
        if g.io is None:
            return redirect(url_for("login"))
        altro = db().execute("SELECT nome FROM utenti WHERE id != ?", (g.io["id"],)).fetchone()
        return render_template("telefono.html", io=g.io, avvio=url_avvio(),
                               altro=altro["nome"] if altro else "?")

    @app.route("/login", methods=["GET", "POST"])
    def login():
        if g.io is not None:
            return redirect(url_for("telefono"))
        if request.method == "GET":
            pronto = db().execute("SELECT COUNT(*) FROM utenti").fetchone()[0] == 2
            return render_template(
                "login.html", errore=None if pronto else "Esegui prima crea_utenti.py")
        con_js = request.headers.get("X-Clappy") == "1"

        def rifiuta(errore, codice):
            if con_js:
                return jsonify(errore=errore), codice
            return render_template("login.html", errore=errore), codice

        ip = request.headers.get("X-Real-IP") or request.remote_addr or "?"
        ora = time.time()
        con = db()
        con.execute("DELETE FROM tentativi WHERE quando < ?", (ora - FINESTRA_TENTATIVI,))
        falliti = con.execute("SELECT COUNT(*) FROM tentativi WHERE ip = ?", (ip,)).fetchone()[0]
        if falliti >= MAX_TENTATIVI:
            con.commit()
            return rifiuta("SIM bloccata. Riprova fra 15 min", 429)
        u = di_chi_e(con, request.form.get("parola", "")[:MAX_PAROLA])
        if u is None:
            con.execute("INSERT INTO tentativi VALUES (?, ?)", (ip, ora))
            con.commit()
            return rifiuta("Parola sbagliata", 401)
        con.execute("DELETE FROM tentativi WHERE ip = ?", (ip,))
        con.commit()
        session.clear()
        session.permanent = True
        session["uid"], session["v"] = u["id"], u["password"][-12:]
        if con_js:
            return jsonify(ruolo=u["ruolo"], avvio=url_avvio())
        return redirect(url_for("telefono"))

    @app.post("/api/esci")
    @api
    def esci():
        session.clear()
        return jsonify(ok=True)

    def leggi_id(valore):
        try:
            return max(0, int(valore))
        except (TypeError, ValueError):
            abort(400)

    def avanza(colonna, fino_a):
        """Sposta in avanti (mai indietro) il segno di consegna o di lettura."""
        con = db()
        massimo = con.execute("SELECT COALESCE(MAX(id), 0) FROM messaggi").fetchone()[0]
        fino_a = min(fino_a, massimo)
        if fino_a > g.io[colonna]:
            con.execute(f"UPDATE utenti SET {colonna} = MAX({colonna}, ?) WHERE id = ?",
                        (fino_a, g.io["id"]))
            con.commit()

    def in_json(m):
        return {"id": m["id"], "mio": m["utente_id"] == g.io["id"], "testo": m["testo"],
                "foto": url_for("foto", nome=m["foto"]) if m["foto"] else None,
                "creato": m["creato"]}

    @app.get("/api/messaggi")
    @api
    def messaggi():
        con = db()
        if "prima" in request.args:  # messaggi piu' vecchi
            righe = con.execute("SELECT * FROM messaggi WHERE id < ? ORDER BY id DESC LIMIT ?",
                                (leggi_id(request.args["prima"]), PAGINA)).fetchall()[::-1]
            return jsonify(messaggi=[in_json(m) for m in righe], altri=len(righe) == PAGINA)
        dopo = leggi_id(request.args.get("dopo", 0))
        if dopo:
            # Il telefono dichiara di avere gia' ricevuto tutto fino a "dopo".
            avanza("consegnato_id", dopo)
            righe = con.execute("SELECT * FROM messaggi WHERE id > ? ORDER BY id LIMIT ?",
                                (dopo, PAGINA)).fetchall()
        else:
            righe = con.execute("SELECT * FROM messaggi ORDER BY id DESC LIMIT ?",
                                (PAGINA,)).fetchall()[::-1]
        altro = con.execute("SELECT consegnato_id, letto_id FROM utenti WHERE id != ?",
                            (g.io["id"],)).fetchone()
        non_letti = con.execute(
            "SELECT COUNT(*) FROM messaggi WHERE id > ? AND utente_id != ?",
            (g.io["letto_id"], g.io["id"])).fetchone()[0]
        return jsonify(messaggi=[in_json(m) for m in righe], altri=len(righe) == PAGINA,
                       consegnato=altro["consegnato_id"] if altro else 0,
                       letto=altro["letto_id"] if altro else 0, non_letti=non_letti,
                       suono=con.execute("SELECT versione FROM suono").fetchone()[0],
                       pacco=con.execute("SELECT COALESCE(MAX(id), 0) FROM pacco").fetchone()[0],
                       revisione=con.execute("SELECT numero FROM revisione").fetchone()[0])

    @app.post("/api/letto")
    @api
    def letto():
        fino_a = leggi_id((request.get_json(silent=True) or {}).get("id"))
        avanza("consegnato_id", fino_a)
        avanza("letto_id", fino_a)
        return jsonify(ok=True)

    def salva_foto(file, percorso):
        """Ricomprime sempre: verifica che sia un'immagine e toglie i metadati (GPS compreso)."""
        try:
            with Image.open(file.stream, formats=["JPEG", "PNG", "GIF", "WEBP"]) as img:
                img.draft("RGB", (MAX_LATO_FOTO, MAX_LATO_FOTO))
                img = ImageOps.exif_transpose(img)
                img.thumbnail((MAX_LATO_FOTO, MAX_LATO_FOTO))
                img = img.convert("RGBA")
                sfondo = Image.new("RGB", img.size, "white")
                sfondo.paste(img, mask=img.getchannel("A"))
        except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
            return False
        sfondo.save(percorso, "JPEG", quality=85)
        return True

    @app.post("/api/invia")
    @api
    def invia():
        testo = request.form.get("testo", "").strip()
        file = request.files.get("foto")
        if len(testo) > MAX_TESTO:
            return jsonify(errore="Messaggio troppo lungo"), 400
        nome = None
        if file and file.filename:
            nome = uuid.uuid4().hex + ".jpg"
            if not salva_foto(file, dati / "foto" / nome):
                return jsonify(errore="Foto non valida"), 400
        if not testo and not nome:
            return jsonify(errore="Messaggio vuoto"), 400
        db().execute("INSERT INTO messaggi (utente_id, testo, foto, creato) VALUES (?, ?, ?, ?)",
                     (g.io["id"], testo, nome, time.time()))
        db().commit()
        return jsonify(ok=True), 201

    def cancella(condizione="", valori=()):
        con = db()
        foto_tolte = con.execute(
            f"SELECT foto FROM messaggi {condizione}", valori).fetchall()
        con.execute(f"DELETE FROM messaggi {condizione}", valori)
        con.execute("UPDATE revisione SET numero = numero + 1")
        con.commit()
        for riga in foto_tolte:
            if riga["foto"]:
                try:
                    (dati / "foto" / riga["foto"]).unlink(missing_ok=True)
                except OSError:
                    app.logger.warning("Foto non cancellata: %s", riga["foto"])
        return jsonify(ok=True)

    @app.delete("/api/messaggi/<int:mid>")
    @api
    @solo_admin
    def cancella_messaggio(mid):
        return cancella("WHERE id = ?", (mid,))

    @app.delete("/api/messaggi")
    @api
    @solo_admin
    def svuota_chat():
        return cancella()

    @app.post("/api/controllo")
    @api
    @solo_admin
    def controllo():
        """Cambia nomi e parole segrete. Una parola lasciata vuota resta com'e'."""
        con, d = db(), request.get_json(silent=True) or {}
        nuovi, parole = {}, {}
        for ruolo in NOMI:
            nome, parola = d.get(f"nome_{ruolo}"), d.get(f"parola_{ruolo}", "")
            if not isinstance(nome, str) or not isinstance(parola, str):
                abort(400)
            nuovi[ruolo] = maiuscole(nome)
            if not 0 < len(nuovi[ruolo]) <= MAX_NOME:
                return jsonify(errore=f"Nome: da 1 a {MAX_NOME} lettere"), 400
            if parola.strip():
                if errore := errore_parola(con, ruolo, parola):
                    return jsonify(errore=errore), 400
                parole[ruolo] = normalizza(parola)
        if nuovi["admin"].lower() == nuovi["destinatario"].lower():
            return jsonify(errore="I due nomi devono essere diversi"), 400
        if len(parole) == 2 and len(set(parole.values())) == 1:
            return jsonify(errore="Le due parole devono essere diverse"), 400
        # Nomi provvisori, cosi' si possono anche scambiare fra loro.
        con.execute("UPDATE utenti SET nome = '?' || id")
        for ruolo in NOMI:
            con.execute("UPDATE utenti SET nome = ? WHERE ruolo = ?", (nuovi[ruolo], ruolo))
            if ruolo in parole:
                impronta = generate_password_hash(parole[ruolo])
                con.execute("UPDATE utenti SET password = ? WHERE ruolo = ?", (impronta, ruolo))
                if ruolo == "admin":
                    session["v"] = impronta[-12:]  # chi sta cambiando resta collegato
        con.commit()
        return jsonify(ok=True)

    @app.post("/api/avvio")
    @api
    @solo_admin
    def cambia_foto_di_avvio():
        file, tmp = request.files.get("foto"), dati / f"avvio.{uuid.uuid4().hex}.tmp"
        if not file or not salva_foto(file, tmp):
            return jsonify(errore="Foto non valida"), 400
        os.replace(tmp, dati / "avvio.jpg")
        return jsonify(foto=url_for("foto_di_avvio", v=time.time_ns()))

    @app.get("/avvio.jpg")
    def foto_di_avvio():
        if g.io is None:
            abort(401)
        r = send_from_directory(dati, "avvio.jpg", mimetype="image/jpeg", max_age=86400)
        r.cache_control.public = False
        r.cache_control.private = True
        return r

    @app.get("/api/suono")
    @api
    def suono():
        r = db().execute("SELECT * FROM suono").fetchone()
        return jsonify(inizio=r["inizio"], durata=r["durata"],
                       file=url_for("file_suono", v=r["versione"]) if r["tipo"] else "")

    @app.post("/api/suono")
    @api
    @solo_admin
    def cambia_suono():
        try:
            inizio = float(request.form.get("inizio", "").replace(",", ".") or 0)
            durata = float(request.form.get("durata", "").replace(",", ".") or 5)
        except ValueError:
            return jsonify(errore="Inizio e durata sono in secondi"), 400
        if not (math.isfinite(inizio) and 0 <= inizio <= 3600 and 1 <= durata <= 15):
            return jsonify(errore="Durata da 1 a 15 secondi"), 400
        file, tipo = request.files.get("suono"), None
        if file and file.filename:
            tipo = tipo_audio(file.stream.read(12))
            if tipo is None:
                return jsonify(errore="Serve un file MP3, M4A, OGG o WAV"), 400
            file.stream.seek(0)
            tmp = dati / f"suono.{uuid.uuid4().hex}.tmp"
            file.save(tmp)
            os.replace(tmp, dati / "suono.audio")
        db().execute("""UPDATE suono SET inizio = ?, durata = ?, tipo = COALESCE(?, tipo),
                        versione = versione + 1""", (inizio, durata, tipo))
        db().commit()
        return jsonify(ok=True)

    @app.get("/suono")
    def file_suono():
        if g.io is None:
            abort(401)
        tipo = db().execute("SELECT tipo FROM suono").fetchone()[0]
        if not tipo:
            abort(404)
        r = send_from_directory(dati, "suono.audio", mimetype=tipo, max_age=86400)
        r.cache_control.public = False
        r.cache_control.private = True
        return r

    @app.get("/api/pacco")
    @api
    def pacco():
        righe = db().execute("SELECT * FROM pacco ORDER BY id DESC").fetchall()
        return jsonify(stati=STATI_PACCO, tappe=[dict(r) for r in righe])

    @app.post("/api/pacco")
    @api
    @solo_admin
    def aggiorna_pacco():
        d = request.get_json(silent=True) or {}
        stato, nota = d.get("stato"), d.get("nota", "")
        if type(stato) is not int or not 0 <= stato < len(STATI_PACCO) or not isinstance(nota, str):
            abort(400)
        nota = nota.strip()
        if len(nota) > MAX_NOTA:
            return jsonify(errore="Nota troppo lunga"), 400
        db().execute("INSERT INTO pacco (stato, nota, creato) VALUES (?, ?, ?)",
                     (stato, nota, time.time()))
        db().commit()
        return jsonify(ok=True), 201

    @app.delete("/api/pacco/<int:pid>")
    @api
    @solo_admin
    def cancella_tappa(pid):
        db().execute("DELETE FROM pacco WHERE id = ?", (pid,))
        db().commit()
        return jsonify(ok=True)

    @app.get("/foto/<nome>")
    def foto(nome):
        if g.io is None:
            abort(401)
        r = send_from_directory(dati / "foto", nome, mimetype="image/jpeg", max_age=86400)
        r.cache_control.public = False
        r.cache_control.private = True
        return r

    @app.errorhandler(413)
    def troppo_grande(_e):
        return jsonify(errore="File troppo grande (max 20 MB)"), 413

    return app


if __name__ == "__main__":
    create_app().run(port=int(os.environ.get("PORT", 5000)))
