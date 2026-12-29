"""核对攻略选项所在的游戏菜单和官方简中翻译。"""
import argparse
import ast
import json
import re
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LITERAL = r'"(?:[^"\\]|\\.)*"'
MENU_OPTION = re.compile(rf"^\s+({LITERAL})\s*(?:if\s+.*?)?:\s*(?:#.*)?$")
STYLE = re.compile(r"\{/?(?:i|b|u|s|alpha|color|size)(?:=[^}]*)?\}")
BULLET = re.compile(r"^\s*[•-]\s*")


def render_option(value):
    return BULLET.sub("", STYLE.sub("", value)).replace("[[", "[").replace("{{", "{").strip()


def translation_key(value):
    return value.replace("\N{NO-BREAK SPACE}", " ")


def menu_option(line):
    match = MENU_OPTION.fullmatch(line)
    if not match:
        raise ValueError(f"没有在指定位置找到菜单选项：{line.strip()}")
    return ast.literal_eval(match.group(1))


def translated_option(line, keyword):
    prefix = keyword + " "
    if not line.strip().startswith(prefix):
        raise ValueError(f"没有在指定位置找到翻译 {keyword}：{line.strip()}")
    return ast.literal_eval(line.strip()[len(prefix):])


def verify(game_scripts, catalog):
    @lru_cache(maxsize=None)
    def contents(path):
        return (game_scripts / path).read_text("utf-8-sig").splitlines()

    verify_options(contents, catalog)


def verify_options(contents, catalog):
    for code, item in catalog["options"].items():
        source, source_line = item["source"]
        locale, locale_line = item["translation"]
        english = menu_option(contents(source)[source_line - 1])
        old = translated_option(contents(locale)[locale_line - 2], "old")
        if translation_key(old) != translation_key(english):
            raise ValueError(f"{code} 中英翻译条目的英文与游戏脚本不一致")
        chinese = translated_option(contents(locale)[locale_line - 1], "new")
        if item["label"] != [render_option(chinese), render_option(english)]:
            raise ValueError(f"{code} 攻略选项的文字与游戏脚本不一致")
    print(f"已核对 {len(catalog['options'])} 组选项的中英原文和脚本行号。")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scripts", type=Path, help="本机游戏脚本解包目录")
    args = parser.parse_args()
    data = json.loads((ROOT / "src" / "data" / "choices.json").read_text("utf8"))
    verify(args.scripts, data)
