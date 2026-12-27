"""Avvia una copia di prova su http://localhost:5055 con dati finti in dati-demo/.
Parole segrete: DEMO ADMIN e DEMO AMICO. Solo per uso locale."""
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
        salva_utente(con, "admin", "Admin", "DEMO ADMIN")
        salva_utente(con, "destinatario", "Amico", "DEMO AMICO")
    con.close()
    app.run(host="localhost", port=5055)
