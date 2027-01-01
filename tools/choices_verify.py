"""核对攻略选项所在的游戏菜单和官方简中翻译。"""
import argparse
import ast
import json
import re
from collections import defaultdict
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LITERAL = r'"(?:[^"\\]|\\.)*"'
MENU_OPTION = re.compile(rf"^\s+({LITERAL})\s*(?:if\s+(?P<condition>.*?))?:\s*(?:#.*)?$")
STYLE = re.compile(r"\{/?(?:i|b|u|s|alpha|color|outlinecolor|size)(?:=[^}]*)?\}")
BULLET = re.compile(r"^\s*[•-]\s*")
LOCALE = "tl/chinese_simplified/"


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


def choice_records(contents, filenames, refs):
    """从归档文件名和源码读取函数提取给定菜单选项的中英词条。"""
    sources = {}
    translations = defaultdict(list)
    for path in sorted(filenames):
        if not path.endswith(".rpy"):
            continue
        if path.startswith("scripts/"):
            sources[Path(path).stem] = path
        elif path.startswith(LOCALE + "scripts/"):
            lines = contents(path)
            for number, (old, new) in enumerate(zip(lines, lines[1:]), start=2):
                if old.lstrip().startswith("old ") and new.lstrip().startswith("new "):
                    key = translation_key(translated_option(old, "old"))
                    translations[key].append((path, number, render_option(translated_option(new, "new"))))

    records = {}
    for ref in sorted(set(refs)):
        name, line = ref.rsplit(":", 1)
        source, number = sources[name], int(line)
        english = menu_option(contents(source)[number - 1])
        matches = translations[translation_key(english)]
        local = [entry for entry in matches if entry[0] == LOCALE + source]
        candidates = local or matches
        if len({entry[2] for entry in candidates}) != 1:
            raise ValueError(f"{ref} 的官方简中选项翻译缺失或不唯一")
        locale, locale_line, chinese = candidates[0]
        records[ref] = {
            "label": [chinese, render_option(english)],
            "source": [source, number],
            "translation": [locale, locale_line],
        }
    return records


def verify(game_scripts, catalog):
    @lru_cache(maxsize=None)
    def contents(path):
        return (game_scripts / path).read_text("utf-8-sig").splitlines()

    verify_options(contents, catalog)


def verify_options(contents, catalog):
    for code, item in catalog["options"].items():
        source, source_line = item["source"]
        locale, locale_line = item["translation"]
        if code != f"{Path(source).stem}:{source_line}":
            raise ValueError(f"{code} 的选项编号与脚本位置不一致")
        english = menu_option(contents(source)[source_line - 1])
        old = translated_option(contents(locale)[locale_line - 2], "old")
        if translation_key(old) != translation_key(english):
            raise ValueError(f"{code} 中英翻译条目的英文与游戏脚本不一致")
        chinese = translated_option(contents(locale)[locale_line - 1], "new")
        if item["label"] != [render_option(chinese), render_option(english)]:
            raise ValueError(f"{code} 攻略选项的文字与游戏脚本不一致")
    print(f"已核对 {len(catalog['options'])} 组选项的中英原文和脚本行号。")


def verify_conditional_coverage(flow, table, recommended):
    """从条件走法和游戏菜单编译需要登记的选项，保留脚本中的顺序。"""
    expected = defaultdict(set)

    def require(ref, menu=None):
        owners = [source for source in flow.reverse.get(ref, ())
                  if flow.statements[source].kind == 'menu' and ref in flow.choices]
        if len(owners) != 1 or menu is not None and owners[0] != menu:
            raise ValueError(f'条件攻略选项 {ref} 的脚本菜单归属不符：期望 {menu}，实际 {owners}')
        expected[owners[0]].add(ref)

    night = table['gameNight']
    empty = table['emptyReturn']
    for group in ('dinner', 'afterDinner', 'torches', 'shadowPreparation'):
        for ref in night[group]:
            require(ref, night['parlor'])
    for menu in (night['hospitality'], empty['first'], empty['sixth']):
        if not flow.arcs.get(menu) or flow.statements[menu].kind != 'menu':
            raise ValueError(f'{menu} 缺少条件攻略所需的脚本菜单及选项')
        expected[menu].update(flow.arcs[menu])
    for site in empty['sites']:
        for ref in site['leave']:
            require(ref, site['menu'])
        if 'explore' in site:
            require(site['explore'], site['menu'])
        for ref in site.get('prepare', ()):
            require(ref, site['blockedMenu'])
    for ref in (*empty['secondChapter'], *recommended):
        require(ref)

    declared = table['menus']
    for menu in sorted(expected.keys() | declared.keys()):
        selected = expected.get(menu, set())
        refs = [ref for ref in flow.arcs.get(menu, ()) if ref in selected]
        if not refs or declared.get(menu) != refs:
            raise ValueError(f'{menu} 的条件攻略选项登记不完整或顺序不符：'
                             f'期望 {refs}，实际 {declared.get(menu)}')


def verify_conditional_menus(flow, scripts, catalog, table):
    """条件攻略中的菜单只列出该走法所需的操作，顺序沿用游戏菜单。"""
    conditions = {}
    for menu, refs in table["menus"].items():
        statement = flow.statements.get(menu)
        if statement is None or statement.kind != "menu":
            raise ValueError(f"{menu} 缺少脚本菜单")
        missing = set(refs) - catalog["options"].keys()
        if missing:
            raise ValueError(f"{menu} 缺少选项登记：{sorted(missing)}")
        same_menu = [ref for ref in flow.arcs[menu] if ref in refs]
        if same_menu != refs:
            raise ValueError(f"{menu} 的所属菜单或选项顺序不符：{refs!r}")
        for ref in refs:
            source, line = ref.rsplit(":", 1)
            condition = MENU_OPTION.fullmatch(scripts[source][int(line) - 1])["condition"]
            if condition is not None:
                conditions[ref] = condition
    if conditions != table["conditions"]:
        mismatches = sorted(ref for ref in conditions.keys() | table["conditions"].keys()
                            if conditions.get(ref) != table["conditions"].get(ref))
        raise ValueError(f"菜单显示条件与游戏脚本不一致：{mismatches}")
    flee = {
        ref for ref in flow.choices
        if flow.statements[ref].payload is not None
        and any(isinstance(node, ast.Name) and node.id == "mound_can_attempt_flee"
                for node in ast.walk(flow.statements[ref].payload))
    }
    declared = [ref for site in table["emptyReturn"]["sites"] for ref in site["leave"]]
    if flee != set(declared) or len(set(declared)) != len(declared):
        missing = sorted(flee - set(declared))
        extra = sorted(set(declared) - flee)
        raise ValueError(f"离开菜单覆盖不一致：缺少 {missing}，多余 {extra}，请检查重复登记")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scripts", type=Path, help="本机游戏脚本解包目录")
    args = parser.parse_args()
    data = json.loads((ROOT / "src" / "data" / "choices.json").read_text("utf8"))
    verify(args.scripts, data)
