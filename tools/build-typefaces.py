"""使用已安装的游戏与 Google Fonts 源字库重建攻略的浏览器字体。"""

import argparse
import io
import json
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont


SITE = Path(__file__).resolve().parents[1]
PUBLIC = SITE / "public"
GOOGLE_FONTS = "https://raw.githubusercontent.com/google/fonts/main/ofl/"
GAME_FONTS = Path("game/gui/fonts")
REN_PY = Path("renpy/common")
SOURCE_FILES = {".css", ".json", ".ts", ".vue"}
PORTABLE_SPACE = " \u00a0\u2009\u202f"
LATIN_LIMIT = 0x024F
PUNCTUATION = range(0x2000, 0x2070)
REQUIRED_LABELS = "再见公主路线步骤周目规划起点中点终局"
OFL_START = "This Font Software is licensed under the SIL Open Font License"
NAME_IDS = (1, 2, 3, 4, 6, 16, 17, 18, 20, 21, 22, 25)

FONTS = (
    ("ink.woff2", "Guide Brush", "Regular", "mashanzheng/MaShanZheng-Regular.ttf", None),
    ("serif.woff2", "Guide Serif SC", "Regular", None, GAME_FONTS / "tl/chinese/NotoSerifSC-VariableFont_wght.ttf"),
    ("labels.woff", "Guide Sans SC", "Regular", None, GAME_FONTS / "tl/chinese/NotoSansSC-VariableFont_wght.ttf"),
    ("book.woff2", "Guide Book", "Regular", "imfellenglish/IMFeENrm28P.ttf", None),
    ("book-italic.woff2", "Guide Book", "Italic", "imfellenglish/IMFeENit28P.ttf", None),
    ("narrator.woff2", "Guide Narrator", "Regular", None, REN_PY / "DejaVuSans.ttf"),
    ("princess.woff2", "Guide Princess", "Bold", None, GAME_FONTS / "AmaticSC-Bold.ttf"),
    ("eldritch.woff2", "Guide Eldritch", "Regular", None, GAME_FONTS / "EastSeaDokdo-Regular.ttf"),
)


def strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, list):
        for item in value:
            yield from strings(item)
    elif isinstance(value, dict):
        yield from value
        for item in value.values():
            yield from strings(item)


def corpus():
    chars = set(PORTABLE_SPACE + REQUIRED_LABELS)
    for path in [SITE / "index.html", *(SITE / "src").rglob("*")]:
        if not path.is_file() or path.suffix not in {*SOURCE_FILES, ".html"}:
            continue
        text = path.read_text(encoding="utf-8")
        if path.suffix == ".json":
            for value in strings(json.loads(text)):
                chars.update(char for char in value if char.isprintable())
        else:
            text = re.sub(r"(?m)^[ \t]*(?://[^\n]*|/\*[^\n]*\*/|<!--[^\n]*-->)\s*$", "", text)
            chars.update(char for char in text if char.isprintable())
    return chars


def download(source):
    return subprocess.check_output(
        ["curl.exe", "--fail", "--silent", "--show-error", "--location",
         "--connect-timeout", "15", "--max-time", "180", GOOGLE_FONTS + source]
    )


def name_font(font, family, style):
    names = font["name"]
    for name in NAME_IDS:
        names.removeNames(nameID=name)
    full = family if style == "Regular" else f"{family} {style}"
    postscript = family.replace(" ", "") + f"-{style}"
    for index, name in {1: family, 2: style, 3: postscript, 4: full, 6: postscript}.items():
        names.setName(name, index, 3, 1, 0x409)


def build(game, chars, google_fonts=None):
    with ThreadPoolExecutor() as executor:
        paths = {remote for _, _, _, remote, _ in FONTS if remote}
        downloads = {} if google_fonts else {path: executor.submit(download, path) for path in paths}

    notices = []
    for output, family, style, remote, source in FONTS:
        if not remote:
            path = game / source
        elif google_fonts:
            path = google_fonts / remote
        else:
            path = io.BytesIO(downloads[remote].result())
        with TTFont(path) as font:
            if output != "narrator.woff2":
                copyright_notice = font["name"].getDebugName(0)
                if family == "Guide Book":
                    copyright_notice += "\nCopyright (c) 2010, Igino Marini (mail@iginomarini.com)"
                notices.append(f"{family} · {output}\n{copyright_notice}")
            options = subset.Options()
            options.name_IDs = ["*"]
            options.layout_features = ["*"]
            options.hinting = True
            reducer = subset.Subsetter(options=options)
            reducer.populate(text="".join(sorted(chars)))
            reducer.subset(font)
            name_font(font, family, style)
            font.flavor = Path(output).suffix[1:]
            font.save(PUBLIC / output)
    license_path = PUBLIC / "OFL.txt"
    license_body = license_path.read_text(encoding="utf-8")
    license_body = license_body[license_body.index(OFL_START):]
    license_path.write_text("\n\n".join([*notices, license_body]), encoding="utf-8")
    notice = (game / REN_PY / "DejaVuSans.txt").read_text(encoding="utf-8")
    lines = (line.rstrip() for line in notice.strip().splitlines())
    (PUBLIC / "DejaVuSans.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")


def check(chars):
    maps = {}
    for output, *_ in FONTS:
        with TTFont(PUBLIC / output) as font:
            maps[output] = {chr(codepoint) for codepoint in font.getBestCmap()}

    def coverage(label, needed, files):
        supported = set().union(*(maps[file] for file in files))
        missing = "".join(sorted(needed - supported))
        matched = len(needed) - len(missing)
        print(f"{label} {matched}/{len(needed)}" + (f"；需后备字形 {missing}" if missing else ""))

    han = {char for char in chars if re.fullmatch(r"[\u3400-\u9fff\U00020000-\U000323af]", char)}
    latin = {char for char in chars if ord(char) <= LATIN_LIMIT}
    western = latin | {char for char in chars if ord(char) in PUNCTUATION}
    coverage("中文手写", han, ["ink.woff2"])
    coverage("中文正文", han, ["serif.woff2", "labels.woff"])
    coverage("中文地图", han, ["labels.woff"])
    coverage("英文书刊", western, ["book.woff2", "narrator.woff2"])
    coverage("全站", chars, maps.keys())
    labels = set(REQUIRED_LABELS)
    for output in ["ink.woff2", "serif.woff2", "labels.woff"]:
        if missing := labels - maps[output]:
            raise SystemExit(f"{output} 缺少攻略标题用字 {''.join(sorted(missing))}")
    if missing := han - maps["labels.woff"]:
        raise SystemExit(f"地图中文字体缺字 {''.join(sorted(missing))}")
    if missing := latin - maps["narrator.woff2"] - maps["book.woff2"]:
        raise SystemExit(f"英文界面字体缺字 {''.join(sorted(missing))}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--game", type=Path, help="游戏安装目录")
    parser.add_argument("--google-fonts", type=Path, help="本机 Google Fonts 源码的 ofl 目录")
    parser.add_argument("--check", action="store_true", help="检查当前字库的字符覆盖")
    args = parser.parse_args()
    if not args.game and not args.check:
        parser.error("请提供 --game 或 --check")
    used = corpus()
    if args.game:
        build(args.game, used, args.google_fonts)
    check(used)
