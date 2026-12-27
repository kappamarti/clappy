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
        self.anna, self.beppe = self.entra("Anna", "prova-anna"), self.entra("beppe", "prova-beppe")

    def entra(self, nome, password):
        c = self.app.test_client()
        self.assertEqual(c.post("/login", data={"nome": nome, "password": password}).status_code, 302)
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
            self.assertEqual(c.post("/login", data={"nome": "Anna", "password": "no"}).status_code, 401)
        r = c.post("/login", data={"nome": "Anna", "password": "prova-anna"})
        self.assertEqual(r.status_code, 429)

    def test_cambio_password_scollega(self):
        con = apri_db(self.tmp.name)
        salva_utente(con, "admin", "Anna", "nuova-password")
        con.close()
        self.assertEqual(self.anna.get("/api/messaggi").status_code, 401)


if __name__ == "__main__":
    unittest.main()
