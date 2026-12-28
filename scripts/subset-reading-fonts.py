"""Rebuild the optional PI-YUN reading fonts from the four upstream files in a directory."""

import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "public/fonts/reading"
SOURCES = (
    ("serif", "SourceHanSerifCN-Regular.otf", "Song"),
    ("wenkai", "LXGWWenKai-Regular.ttf", "Kai"),
)


def character_sets():
    # Keep the two small browser previews independent of the selected typeface.
    yield "sample", set(map(ord, "海风 Aa 123"))
    yield "latin", (set(range(0x20, 0x250)) | set(range(0x400, 0x500))
                    | set(range(0x2000, 0x2070)) | set(map(ord, "€™→←↑↓")))
    ui = set(range(0x3000, 0x3040)) | set(range(0xff01, 0xff60)) | set(map(ord, "海风海風"))
    for language in ("zh-CN", "zh-TW"):
        messages = (ROOT / f"lib/i18n/messages/{language}.ts").read_text("utf-8")
        ui.update(ord(ch) for ch in messages if 0x3000 <= ord(ch) <= 0x9fff)
    yield "ui", ui
    # GB 2312 has two disjoint levels of Han characters and five unused positions.
    for name, rows in (("text", range(16, 56)), ("rare", range(56, 88))):
        characters = {
            ord(bytes((row + 160, column + 160)).decode("gb2312"))
            for row in rows for column in range(1, 95)
            if row != 55 or column < 90
        }
        yield name, characters - ui


def rename(font, family):
    # Give all derivatives their own family and PostScript names. Keep copyright and OFL.
    ps_name = family.replace(" ", "")
    for record in font["name"].names:
        if record.nameID in (1, 3, 4, 6):
            name = ps_name if record.nameID == 6 else family
            record.string = name.encode(record.getEncoding())
    if "CFF " in font:
        cff = font["CFF "].cff
        cff.fontNames = [ps_name]
        top = cff.topDictIndex[0]
        top.FullName = top.FamilyName = family
        for index, dictionary in enumerate(getattr(top, "FDArray", ())):
            dictionary.FontName = f"{ps_name}-{index}"


def build(directory):
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for stem, source, face in SOURCES:
        license_file = f"{stem}-OFL.txt"
        (OUTPUT / license_file).write_bytes((directory / license_file).read_bytes())
        for kind, characters in character_sets():
            options = subset.Options()
            options.hinting = False
            options.layout_features = ["kern", "liga", "mark", "mkmk"]
            options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
            subsetter = subset.Subsetter(options)
            subsetter.populate(unicodes=characters)
            with TTFont(directory / source, recalcTimestamp=False) as font:
                subsetter.subset(font)
                rename(font, f"PI-YUN {face} {kind.title()}")
                font.flavor = "woff2"
                target = OUTPUT / f"{stem}-{kind}.woff2"
                font.save(target)
                print(target.name, target.stat().st_size, flush=True)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python scripts/subset-reading-fonts.py <source-directory>")
    build(Path(sys.argv[1]))
