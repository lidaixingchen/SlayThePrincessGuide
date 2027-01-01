"""检查游戏脚本中的记忆格位、双语提示、成就定义与攻略引用。"""
import argparse
import ast
import json
import os
import re
from pathlib import Path

from choices_verify import verify_options
from extract_game import GameArchive, ROOT

CATALOG = ROOT / "src" / "data"
GALLERY = "scripts/_pristine_cut/gallery/gallery_staging.rpy"
TRANSLATION = "tl/chinese_simplified/" + GALLERY
REFERENCE = re.compile(r"(\w+)\.rpy:(\d+)")
HINT = re.compile(r'_\((".*")\)')
ACHIEVEMENT = re.compile(r"""\bachievement\.grant\(["'](\w+)["']""")
MEMORY = re.compile(r"\bgallery_(\w+)\.unlock_item\(\s*(\d+)")
STEAM_LANGUAGES = [b"schinese", b"english"]
STEAM_ICON_STATES = ("icon", "icon_gray")
STEAM_ICON_NAME = re.compile(rb"\x01%s\0([a-zA-Z0-9_-]+\.(?:jpe?g|png))\0")
STEAM_HIDDEN = re.compile(rb"\x02hidden\0([\x00\x01])\x00\x00\x00")
ACHIEVEMENT_DEFINITION = ROOT / "artifacts" / "成就素材" / "定义.json"


def read(name):
    return json.loads((CATALOG / (name + ".json")).read_text("utf8"))


def simplify(text):
    return re.sub(r"\{[^}]*\}", "", text).strip().replace("\\n", " ").replace("\n", " ")


def steam_definitions(path):
    rows = {}
    for item in re.split(b"\x01name\x00ACH_", path.read_bytes())[1:]:
        code = "ACH_" + item.split(b"\0")[0].decode()
        localized = []
        for lang in STEAM_LANGUAGES:
            matches = re.findall(b"\x01" + lang + b"\0([^\0]*)", item)
            localized.append([text.decode().strip() for text in matches])
        title, hint = zip(*localized)
        hidden = STEAM_HIDDEN.findall(item)
        icons = {state: re.findall(STEAM_ICON_NAME.pattern % state.encode(), item) for state in STEAM_ICON_STATES}
        if code in rows:
            raise ValueError(f"{code} 成就定义重复")
        if len(hidden) != 1 or any(len(names) != 1 for names in icons.values()):
            raise ValueError(f"{code} 隐藏标志或两态图标定义缺失或重复")
        rows[code] = {
            "title": list(title),
            "hint": list(hint),
            "hidden": hidden[0] == b"\x01",
            **{state: names[0].decode() for state, names in icons.items()},
        }
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("game", type=Path, help="游戏安装目录或 archive.rpa 路径")
    parser.add_argument("--schema", type=Path, default=os.getenv("STP_SCHEMA"), help="Steam 的本机成就定义")
    args = parser.parse_args()
    path = args.game / "game" / "archive.rpa" if args.game.is_dir() else args.game
    archive = GameArchive(path)
    lines = {}

    def script(key):
        if key not in lines:
            lines[key] = archive.load(key).decode("utf-8-sig").splitlines()
        return lines[key]

    scripts = read("scripts")
    groups = read("gallery")
    achievements = read("achievements")
    errors = []
    visited = set()
    events = set()

    def check_refs(item, expected, records):
        refs = REFERENCE.findall(item["grants"])
        if len(refs) == 0:
            errors.append(item["id"] + " 缺少来源")
        for name, pos in refs:
            text = script(scripts[name])[int(pos) - 1]
            if not re.search(expected, text) or text.lstrip().startswith("#"):
                errors.append(f"{item['id']} 请复查 {name}.rpy 第 {pos} 行")
            records.add((item["id"], name, pos))

    gallery, localized = script(GALLERY), script(TRANSLATION)
    for group in groups:
        key = group["key"]
        for index, cell in enumerate(group["cells"], start=1):
            code = cell["id"]
            english = gallery[cell["source"] - 1]
            chinese = localized[cell["translation"] - 1].strip()
            signature = f"gallery_{key}.items[{index - 1}].hint"
            if signature not in english.replace(" ", ""):
                errors.append(code + " 画廊索引")
            en = HINT.search(english)
            if not en or simplify(ast.literal_eval(en.group(1))) != cell["hint"][1]:
                errors.append(code + " 英文提示")
            if not chinese.startswith("new ") or simplify(ast.literal_eval(chinese[4:])) != cell["hint"][0]:
                errors.append(code + " 简中提示")
            check_refs(cell, rf"gallery_{key}\.unlock_item\(\s*{index}\b", visited)

    for badge in achievements:
        code = badge["id"]
        check_refs(badge, rf"""achievement\.grant\(["']{code}["']""", events)
    published = {badge["id"] for badge in achievements}
    sourced_memories = set()
    sourced_achievements = set()
    for filename in archive.index:
        if filename.startswith("scripts/") and filename.endswith(".rpy"):
            name = Path(filename).stem
            for pos, line in enumerate(script(filename), start=1):
                if line.lstrip().startswith("#"):
                    continue
                for key, number in MEMORY.findall(line):
                    sourced_memories.add((f"{key}_{number}", name, str(pos)))
                for code in ACHIEVEMENT.findall(line):
                    sourced_achievements.add((code, name, str(pos)))
    verify_options(script, read("choices"))
    archive.archive.close()
    granted = {item[0] for item in sourced_achievements}
    for code, name, pos in sorted(sourced_memories - visited):
        errors.append(f"{code} 记忆待收录 {name}.rpy 第 {pos} 行")
    for code, name, pos in sorted(sourced_achievements - events):
        if code in published:
            errors.append(f"{code} 成就待收录 {name}.rpy 第 {pos} 行")
    definitions = None
    if args.schema:
        definitions = steam_definitions(args.schema)
        for key in definitions.keys() ^ published:
            errors.append(key + " 成就目录")
        for badge in achievements:
            entry = definitions.get(badge["id"], {})
            if entry.get("title") != badge["title"] or entry.get("hint") != badge["hint"]:
                errors.append(badge["id"] + " Steam 双语定义")
        print(f"Steam 双语成就定义 {len(definitions)} 条")
    else:
        print("本次未提供 STP_SCHEMA，未核对 Steam 成就定义。")
    total = sum(len(g["cells"]) for g in groups)
    print(f"记忆 {len(groups)} 组，共 {total} 格，双语提示 {total * 2} 条，解锁位置 {len(visited)} 处")
    print(f"成就 {len(achievements)} 项，触发位置 {len(events)} 处")
    print("脚本中的额外标记", "、".join(sorted(granted - published)))
    if errors:
        for item in errors:
            print(item)
        raise SystemExit(f"待核对 {len(errors)} 项")
    if definitions is not None:
        ACHIEVEMENT_DEFINITION.parent.mkdir(parents=True, exist_ok=True)
        ACHIEVEMENT_DEFINITION.write_text(json.dumps(definitions, ensure_ascii=False, indent=2) + "\n", "utf-8")
        print(f"成就图标定义 {len(definitions) * len(STEAM_ICON_STATES)} 个状态")
    print("已核对所有引用和双语提示。")


if __name__ == "__main__":
    main()
