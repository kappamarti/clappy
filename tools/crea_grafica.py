"""Rigenera le icone dell'app in static/. Uso: python tools/crea_grafica.py"""
from pathlib import Path

from PIL import Image, ImageDraw

STATIC = Path(__file__).resolve().parent.parent / "static"


def crea_icona(lato):
    img = Image.new("RGB", (1024, 1024), "#e67abc")
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((302, 130, 722, 520), 70, fill="#ffd0e5")
    d.rounded_rectangle((302, 530, 722, 900), 70, fill="#ffd0e5")
    d.rectangle((400, 500, 624, 550), fill="#dd86b3")
    d.rounded_rectangle((330, 158, 694, 492), 48, fill="#56465f")
    d.rectangle((366, 200, 658, 450), fill="#a9c4ee")
    d.rectangle((366, 283, 658, 367), fill="#f3a0d3")
    d.rectangle((366, 367, 658, 450), fill="#f4dc95")
    for dx in (0, 70):
        d.line([(420 + dx, 330), (465 + dx, 375), (545 + dx, 275)], fill="#fff", width=24, joint="curve")
    d.rounded_rectangle((338, 575, 686, 865), 48, fill="#f5169a")
    for y in (625, 705, 785):
        for x in (390, 490, 590):
            d.ellipse((x, y, x + 44, y + 44), fill="#fff")
    img.resize((lato, lato), Image.LANCZOS).save(STATIC / f"icona-{lato}.png")


if __name__ == "__main__":
    crea_icona(192)
    crea_icona(512)
