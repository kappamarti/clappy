"""Genera il font a pixel e le icone in static/. Serve solo per modificarli:
pip install fonttools pillow && python tools/crea_grafica.py
Glifi: classica matrice 5x7 (colonne, bit basso in alto), la stessa dei display LCD."""
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from PIL import Image, ImageDraw

STATIC = Path(__file__).resolve().parent.parent / "static"
ASCII = """0000000000 00005F0000 0007000700 147F147F14 242A7F2A12 2313086462 3649562050 0008070300
001C224100 0041221C00 2A1C7F1C2A 08083E0808 0080703000 0808080808 0000606000 2010080402
3E5149453E 00427F4000 7249494946 2141494D33 1814127F10 2745454539 3C4A494931 4121110907
3649494936 464949291E 0000140000 0040340000 0008142241 1414141414 0041221408 0201590906
3E415D594E 7C1211127C 7F49494936 3E41414122 7F4141413E 7F49494941 7F09090901 3E41415173
7F0808087F 00417F4100 2040413F01 7F08142241 7F40404040 7F021C027F 7F0408107F 3E4141413E
7F09090906 3E4151215E 7F09192946 2649494932 03017F0103 3F4040403F 1F2040201F 3F4038403F
6314081463 0304780403 6159494D43 007F414141 0204081020 004141417F 0402010204 4040404040
0003070800 2054547840 7F28444438 3844444428 384444287F 3854545418 00087E0902 18A4A49C78
7F08040478 00447D4000 2040403D00 7F10284400 00417F4000 7C04780478 7C08040478 3844444438
FC18242418 18242418FC 7C08040408 4854545424 04043F4424 3C4040207C 1C2040201C 3C4030403C
4428102844 4C9090907C 4464544C44 0008364100 0000770000 0041360800 0201020402""".split()


def pixel(colonne):
    return {(x, y) for x, c in enumerate(colonne) for y in range(8) if c >> y & 1}


def glifi():
    g = {chr(32 + i): pixel(bytes.fromhex(h)) for i, h in enumerate(ASCII)}
    grave, acuto = [(1, 0), (2, 1)], [(3, 0), (2, 1)]
    circonflesso, dieresi = [(1, 1), (2, 0), (3, 1)], [(1, 0), (3, 0)]
    g["ı"] = pixel([0, 0x44, 0x7C, 0x40, 0])
    basi = {"a": "a", "e": "e", "i": "ı", "o": "o", "u": "u"}
    for lettere, segno in (("àèìòù", grave), ("áéíóú", acuto),
                           ("âêîôû", circonflesso), ("äëïöü", dieresi)):
        for lettera, base in zip(lettere, "aeiou"):
            g[lettera] = g[basi[base]] | set(segno)
            g[lettera.upper()] = g[base.upper()] | {(x, y - 3) for x, y in segno}
    g["ñ"] = g["n"] | {(1, 1), (2, 0), (3, 1), (4, 0)}
    g["ç"] = g["c"] | {(2, 7)}
    g["’"] = g["‘"] = g["'"]
    g["“"] = g["”"] = g['"']
    g["–"] = g["—"] = g["-"]
    g["…"] = {(0, 6), (2, 6), (4, 6)}
    g["€"] = pixel([0x14, 0x3E, 0x55, 0x55, 0x41])
    g["°"] = {(1, 0), (2, 0), (0, 1), (3, 1), (0, 2), (3, 2), (1, 3), (2, 3)}
    g["\u00a0"] = set()
    return g


def crea_font():
    u = 100  # unita' per pixel
    nomi, mappa, forme, metriche = [".notdef"], {}, {}, {}
    forme[".notdef"], metriche[".notdef"] = TTGlyphPen(None).glyph(), (600, 0)
    for ch, px in glifi().items():
        nome = f"uni{ord(ch):04X}"
        nomi.append(nome)
        mappa[ord(ch)] = nome
        penna = TTGlyphPen(None)
        sinistra = min((x for x, _ in px), default=0)
        larghezza = max((x for x, _ in px), default=2) - sinistra + 1
        for x, y in px:
            # Un filo di sovrapposizione evita le righe chiare fra pixel vicini.
            x0, x1 = (x - sinistra) * u, (x - sinistra + 1) * u + 4
            y0, y1 = (6 - y) * u - 4, (7 - y) * u
            penna.moveTo((x0, y0))
            for p in ((x0, y1), (x1, y1), (x1, y0)):
                penna.lineTo(p)
            penna.closePath()
        forme[nome] = penna.glyph()
        metriche[nome] = ((larghezza + 1) * u, 0)
    fb = FontBuilder(800, isTTF=True)
    fb.setupGlyphOrder(nomi)
    fb.setupCharacterMap(mappa)
    fb.setupGlyf(forme)
    fb.setupHorizontalMetrics(metriche)
    fb.setupHorizontalHeader(ascent=850, descent=-150)
    fb.setupNameTable({"familyName": "Clappy LCD", "styleName": "Regular"})
    fb.setupOS2(sTypoAscender=850, sTypoDescender=-150, usWinAscent=1000, usWinDescent=200)
    fb.setupPost()
    fb.font.flavor = "woff"
    fb.save(STATIC / "clappy-lcd.woff")


def crea_icona(lato):
    img = Image.new("RGB", (32, 32), "#22345f")
    d = ImageDraw.Draw(img)
    d.rectangle((9, 3, 22, 28), fill="#0e1730")
    d.rectangle((10, 4, 21, 27), fill="#4a66a8")
    d.rectangle((11, 6, 20, 14), fill="#b4c84a")
    d.line([(12, 11), (13, 12), (16, 9)], fill="#1c2808")
    d.line([(15, 11), (16, 12), (19, 9)], fill="#1c2808")
    for y in (17, 20, 23):
        for x in (11, 15, 19):
            d.rectangle((x, y, x + 1, y + 1), fill="#e8ecf4")
    img.resize((lato, lato), Image.NEAREST).save(STATIC / f"icona-{lato}.png")


if __name__ == "__main__":
    crea_font()
    crea_icona(192)
    crea_icona(512)
