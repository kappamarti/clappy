"""Imposta nomi e parole segrete delle due persone. Uso: python crea_utenti.py
Si puo' rieseguire per cambiarle; i messaggi restano."""
from app import (MAX_NOME, NOMI, apri_db, cartella_dati, errore_parola, maiuscole,
                 prepara_dati, salva_utente)

if __name__ == "__main__":
    prepara_dati(cartella_dati())
    con = apri_db(cartella_dati())
    for ruolo, predefinito in NOMI.items():
        riga = con.execute("SELECT nome FROM utenti WHERE ruolo = ?", (ruolo,)).fetchone()
        attuale = riga["nome"] if riga else predefinito
        while True:
            nome = maiuscole(input(f"Nome {ruolo} [{attuale}]: ")[:MAX_NOME]) or attuale
            altro = con.execute("SELECT 1 FROM utenti WHERE nome = ? AND ruolo != ?",
                                (nome, ruolo)).fetchone()
            if not altro:
                break
            print("Nome gia' usato dall'altra persona.")
        while True:
            parola = input(f"Parola segreta {ruolo}: ")
            errore = errore_parola(con, ruolo, parola)
            if not errore:
                break
            print(errore)
        salva_utente(con, ruolo, nome, parola)
    con.close()
    print("Fatto! Maiuscole e minuscole non contano.")
