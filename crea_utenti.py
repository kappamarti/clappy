"""Crea i due utenti, oppure ne cambia nome e password. Uso: python crea_utenti.py"""
import sqlite3
from getpass import getpass

from app import apri_db, cartella_dati, prepara_dati, salva_utente

MIN_PASSWORD = 8


def chiedi(ruolo):
    while not (nome := input(f"Nome {ruolo}: ").strip()):
        pass
    while True:
        password = getpass(f"Password per {nome} (min {MIN_PASSWORD} caratteri, non si vede): ")
        if len(password) < MIN_PASSWORD:
            print("Troppo corta.")
        elif password != getpass("Ripeti la password: "):
            print("Le password non coincidono.")
        else:
            return nome, password


if __name__ == "__main__":
    prepara_dati(cartella_dati())
    con = apri_db(cartella_dati())
    for ruolo in ("admin", "destinatario"):
        esistente = con.execute("SELECT nome FROM utenti WHERE ruolo = ?", (ruolo,)).fetchone()
        if esistente and input(
                f"{ruolo}: esiste gia' ({esistente['nome']}). Modificarlo? [s/N] ").lower() != "s":
            continue
        while True:
            try:
                salva_utente(con, ruolo, *chiedi(ruolo))
                break
            except sqlite3.IntegrityError:
                print("Nome gia' usato dall'altro utente.")
    con.close()
    print("Fatto! Ora puoi accedere.")
