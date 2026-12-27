"""python -m unittest discover tests"""
import io
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app import MAX_TENTATIVI, apri_db, create_app, salva_utente  # noqa: E402

H = {"X-Clappy": "1"}


class TestClappy(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.app = create_app(self.tmp.name)
        con = apri_db(self.tmp.name)
        salva_utente(con, "admin", "Anna", "prova-anna")
        salva_utente(con, "destinatario", "Beppe", "prova-beppe")
        con.close()
        self.anna, self.beppe = self.entra("prova-anna"), self.entra(" Prova-BEPPE ")

    def entra(self, parola):
        c = self.app.test_client()
        self.assertEqual(c.post("/login", data={"parola": parola}).status_code, 302)
        return c

    def invia(self, c, **dati):
        return c.post("/api/invia", data=dati, headers=H)

    def stato(self, c, dopo=0):
        return c.get(f"/api/messaggi?dopo={dopo}").get_json()

    def test_spunte(self):
        self.assertEqual(self.invia(self.anna, testo="ciao").status_code, 201)
        s = self.stato(self.anna)
        self.assertEqual((s["consegnato"], s["letto"]), (0, 0))
        r = self.stato(self.beppe)
        self.assertEqual((r["non_letti"], r["messaggi"][0]["mio"]), (1, False))
        self.stato(self.beppe, 1)
        s = self.stato(self.anna)
        self.assertEqual((s["consegnato"], s["letto"]), (1, 0))
        self.beppe.post("/api/letto", json={"id": 1}, headers=H)
        self.assertEqual(self.stato(self.anna)["letto"], 1)
        self.assertEqual(self.stato(self.beppe)["non_letti"], 0)

    def test_letto_non_supera_i_messaggi_esistenti(self):
        self.beppe.post("/api/letto", json={"id": 999}, headers=H)
        self.invia(self.anna, testo="dopo")
        self.assertEqual(self.stato(self.anna)["letto"], 0)

    def test_foto(self):
        b = io.BytesIO()
        Image.new("RGBA", (3000, 1000), (255, 0, 0, 128)).save(b, "PNG")
        b.seek(0)
        self.assertEqual(self.invia(self.beppe, foto=(b, "x.png")).status_code, 201)
        url = self.stato(self.anna)["messaggi"][0]["foto"]
        with self.anna.get(url) as r:
            self.assertEqual(Image.open(io.BytesIO(r.data)).size, (1600, 533))
        self.assertEqual(self.app.test_client().get(url).status_code, 401)

    def test_rifiuti(self):
        falsa = (io.BytesIO(b"<script>"), "x.jpg")
        self.assertEqual(self.invia(self.anna, foto=falsa).status_code, 400)
        self.assertEqual(self.invia(self.anna, testo="  ").status_code, 400)
        self.assertEqual(self.invia(self.anna, testo="a" * 2001).status_code, 400)
        self.assertEqual(self.anna.post("/api/invia", data={"testo": "x"}).status_code, 403)
        self.assertEqual(self.app.test_client().get("/api/messaggi").status_code, 401)

    def test_blocco_tentativi(self):
        c = self.app.test_client()
        for _ in range(MAX_TENTATIVI):
            self.assertEqual(c.post("/login", data={"parola": "no"}).status_code, 401)
        r = c.post("/login", data={"parola": "prova-anna"})
        self.assertEqual(r.status_code, 429)

    def test_cambio_parola_scollega(self):
        con = apri_db(self.tmp.name)
        salva_utente(con, "admin", "Anna", "nuova-password")
        con.close()
        self.assertEqual(self.anna.get("/api/messaggi").status_code, 401)

    def test_admin_cancella(self):
        b = io.BytesIO()
        Image.new("RGB", (9, 9)).save(b, "PNG")
        b.seek(0)
        self.invia(self.beppe, foto=(b, "x.png"))
        self.invia(self.beppe, testo="due")
        prima = self.stato(self.beppe)["revisione"]
        for url in ("/api/messaggi/1", "/api/messaggi"):
            self.assertEqual(self.beppe.delete(url, headers=H).status_code, 403)
            self.assertEqual(self.anna.delete(url).status_code, 403)
        self.assertEqual(self.anna.delete("/api/messaggi/1", headers=H).status_code, 200)
        s = self.stato(self.beppe)
        self.assertEqual([m["id"] for m in s["messaggi"]], [2])
        self.assertNotEqual(s["revisione"], prima)
        self.assertEqual(list((Path(self.tmp.name) / "foto").iterdir()), [])
        self.anna.delete("/api/messaggi", headers=H)
        self.assertEqual(self.stato(self.beppe)["messaggi"], [])

    def controllo(self, c, **d):
        base = {"nome_admin": "Anna", "nome_destinatario": "Beppe"}
        return c.post("/api/controllo", json=base | d, headers=H).status_code

    def test_controllo(self):
        self.assertEqual(self.controllo(self.beppe), 403)
        for sbagliato in ({"parola_admin": "ab"}, {"parola_destinatario": "PROVA-ANNA"},
                          {"parola_admin": "uguale", "parola_destinatario": "UGUALE"},
                          {"nome_admin": ""}, {"nome_admin": "beppe"}):
            self.assertEqual(self.controllo(self.anna, **sbagliato), 400, sbagliato)
        self.assertEqual(self.controllo(self.anna, nome_admin="Beppe", nome_destinatario="Anna",
                                        parola_admin="nuova", parola_destinatario="altra"), 200)
        self.assertEqual(self.anna.get("/api/messaggi").status_code, 200)
        self.assertEqual(self.beppe.get("/api/messaggi").status_code, 401)
        self.entra("NUOVA")

    def test_foto_di_avvio(self):
        def png():
            b = io.BytesIO()
            Image.new("RGB", (20, 40)).save(b, "PNG")
            b.seek(0)
            return {"foto": (b, "x.png")}
        self.assertEqual(self.beppe.post("/api/avvio", data=png(), headers=H).status_code, 403)
        self.assertEqual(self.anna.post("/api/avvio", headers=H).status_code, 400)
        url = self.anna.post("/api/avvio", data=png(), headers=H).get_json()["foto"]
        with self.beppe.get(url) as r:
            self.assertEqual(r.mimetype, "image/jpeg")
        self.assertEqual(self.app.test_client().get(url).status_code, 401)
        self.assertIn(b"/avvio.jpg?v=", self.beppe.get("/").data)

    def test_maiuscole(self):
        self.controllo(self.anna, nome_destinatario=" beppe de luca ")
        self.assertIn("Beppe De Luca", self.anna.get("/").get_data(as_text=True))

    def test_tastiera_dello_smartphone_solo_per_admin(self):
        self.assertNotIn('inputmode="none"', self.anna.get("/").get_data(as_text=True))
        self.assertIn('inputmode="none"', self.beppe.get("/").get_data(as_text=True))

    def test_login_dal_telefonino(self):
        c = self.app.test_client()
        r = c.post("/login", data={"parola": "no"}, headers=H)
        self.assertEqual((r.status_code, r.get_json()["errore"]), (401, "Parola sbagliata"))
        r = c.post("/login", data={"parola": "prova-beppe"}, headers=H)
        self.assertEqual(r.get_json(), {"ruolo": "destinatario", "avvio": ""})
        self.assertEqual(c.get("/api/messaggi").status_code, 200)

    def test_suono(self):
        wav = b"RIFF\x24\0\0\0WAVEfmt " + bytes(64)

        def manda(c, **d):
            return c.post("/api/suono", data={"inizio": "1,5", "durata": "4"} | d, headers=H).status_code
        self.assertEqual(self.beppe.get("/suono").status_code, 404)
        self.assertEqual(manda(self.beppe), 403)
        for sbagliato in ({"durata": "99"}, {"inizio": "nan"}, {"inizio": "boh"},
                          {"suono": (io.BytesIO(b"<html>ciao</html>"), "x.mp3")}):
            self.assertEqual(manda(self.anna, **sbagliato), 400, sbagliato)
        self.assertEqual(manda(self.anna, suono=(io.BytesIO(wav), "x.wav")), 200)
        self.assertEqual(manda(self.anna, durata="3"), 200)  # il file resta
        r = self.beppe.get("/api/suono").get_json()
        self.assertEqual((r["inizio"], r["durata"], self.stato(self.beppe)["suono"]), (1.5, 3, 2))
        with self.beppe.get(r["file"]) as t:
            self.assertEqual((t.data, t.mimetype), (wav, "audio/wav"))
        self.assertEqual(self.app.test_client().get(r["file"]).status_code, 401)

    def test_pacco(self):
        def manda(c, **d):
            return c.post("/api/pacco", json=d, headers=H).status_code
        self.assertEqual(manda(self.beppe, stato=1), 403)
        for sbagliato in ({}, {"stato": 6}, {"stato": -1}, {"stato": True}, {"stato": 1, "nota": "a" * 121}):
            self.assertEqual(manda(self.anna, **sbagliato), 400, sbagliato)
        self.assertEqual(manda(self.anna, stato=0), 201)
        self.assertEqual(manda(self.anna, stato=2, nota=" A Bologna "), 201)
        r = self.beppe.get("/api/pacco").get_json()
        self.assertEqual([(t["stato"], t["nota"]) for t in r["tappe"]], [(2, "A Bologna"), (0, "")])
        self.assertEqual(self.stato(self.beppe)["pacco"], 2)
        self.assertEqual(self.beppe.delete("/api/pacco/2", headers=H).status_code, 403)
        self.assertEqual(self.anna.delete("/api/pacco/2", headers=H).status_code, 200)
        self.assertEqual(self.stato(self.beppe)["pacco"], 1)

    def test_solo_il_login_scrive_il_cookie(self):
        self.assertNotIn("Set-Cookie", self.anna.get("/api/messaggi").headers)
        self.anna.post("/api/esci", headers=H)
        self.assertEqual(self.anna.get("/api/messaggi").status_code, 401)


if __name__ == "__main__":
    unittest.main()
