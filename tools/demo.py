"""Avvia una copia di prova su http://localhost:5055 con dati finti in dati-demo/.
Utenti: Admin / prova-admin  e  Amico / prova-amico. Solo per uso locale."""
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE))
from app import apri_db, create_app, salva_utente  # noqa: E402

if __name__ == "__main__":
    dati = BASE / "dati-demo"
    app = create_app(dati)
    con = apri_db(dati)
    if not con.execute("SELECT 1 FROM utenti").fetchone():
        salva_utente(con, "admin", "Admin", "prova-admin")
        salva_utente(con, "destinatario", "Amico", "prova-amico")
    con.close()
    app.run(host="localhost", port=5055)
