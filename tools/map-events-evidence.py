"""核对本机游戏中的事件触发引用，生成仅含定位信息的证据表。"""

import argparse
from collections import defaultdict
import json
import os
from pathlib import Path
import re

from extract_game import GameArchive, ROOT


DATA = ROOT / "src" / "data"
REFERENCE = re.compile(r"(\w+)\.rpy:(\d+)")
LABEL = re.compile(r"label (\w+)")
CONTROL = re.compile(r"(?:if |elif |else:|menu:|while |[\"'])")
STRUCTURAL_STOP = re.compile(r"\s*(?:jump |return\b|call |menu:|while |if |elif |else:|label )")
ENDING = re.compile(r'\s*\$ final_ending = "(\w+)"')
CREDITS = re.compile(r"\s*jump credits\b")


def read(name):
    return json.loads((DATA / f"{name}.json").read_text("utf8"))


def source_positions(lines):
    scene = ""
    scopes = []
    positions = {}
    for position, line in enumerate(lines, start=1):
        code = line.lstrip()
        if not code or code.startswith("#"):
            continue
        indent = len(line) - len(code)
        while scopes and scopes[-1][0] >= indent:
            scopes.pop()
        label = LABEL.match(code)
        if label:
            scene = label[1]
        positions[position] = (scene, tuple(start for _, start in scopes))
        if code.endswith(":") and CONTROL.match(code):
            scopes.append((indent, position))
    return positions


def verify(archive):
    files = read("scripts")
    groups = read("gallery")
    badges = read("achievements")
    entries = {
        cell["id"]: (cell, rf"gallery_{group['key']}\.unlock_item\(\s*{index}\b")
        for group in groups
        for index, cell in enumerate(group["cells"], start=1)
    }
    entries.update(
        (badge["id"], (badge, rf"""achievement\.grant\(["']{badge['id']}["']"""))
        for badge in badges
    )
    scripts = {}
    sources = defaultdict(list)
    by_scope = defaultdict(list)

    for item, (entry, signature) in entries.items():
        references = REFERENCE.findall(entry["grants"])
        if not references:
            raise ValueError(f"{item} 缺少脚本引用")
        for file, value in references:
            if file not in scripts:
                lines = archive.load(files[file]).decode("utf-8-sig").splitlines()
                scripts[file] = (lines, source_positions(lines))
            lines, positions = scripts[file]
            position = int(value)
            if position not in positions or not re.search(signature, lines[position - 1]):
                raise ValueError(f"{item} 请核对 {file}.rpy:{position}")
            scene, scope = positions[position]
            sources[item].append([file, position, scene, list(scope)])
            by_scope[file, scene, scope].append((position, item))

    # 在同一代码块内按实际分支边界切分，再用触发行号关联条目。
    together = []
    for (file, _, _), references in by_scope.items():
        lines, _ = scripts[file]
        run = []
        previous = 0
        for position, item in sorted(references):
            if any(STRUCTURAL_STOP.match(line) for line in lines[previous : position - 1]):
                if len({entry[0] for entry in run}) > 1:
                    together.append(run)
                run = []
            run.append([item, file, position])
            previous = position
        if len({entry[0] for entry in run}) > 1:
            together.append(run)

    return {"sources": dict(sources), "together": together}


def verify_credits(archive):
    scripts = read("scripts")
    declared = read("map-events")["creditEndings"]
    actual = set()
    for name, file in scripts.items():
        lines = archive.load(file).decode("utf-8-sig").splitlines()
        ending = None
        for line, code in enumerate(lines, start=1):
            setting = ENDING.match(code)
            if setting:
                ending = (setting[1], name, line)
            if CREDITS.match(code) and ending:
                if ending[0] != "good":
                    actual.add((*ending, line))
                ending = None
    expected = {(row["result"], row["script"], row["line"], row["credits"]) for row in declared}
    if actual != expected:
        raise ValueError("正常片尾结局需要核对")
    return len(actual)


def verify_conditions(archive):
    scripts = read("scripts")
    checks = read("map-events")["conditionEvidence"]
    loaded = {}
    for condition, anchors in checks.items():
        for script, line, token in anchors:
            if script not in loaded:
                loaded[script] = archive.load(scripts[script]).decode("utf-8-sig").splitlines()
            match = loaded[script][line - 1].lstrip()
            if match.startswith("#") or token not in match:
                raise ValueError(f"{condition} 请核对 {script}.rpy:{line}")
    return len(checks)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("game", nargs="?", type=Path, default=os.getenv("STP_GAME"))
    parser.add_argument("--write", action="store_true", help="更新事件证据文件")
    args = parser.parse_args()
    game = args.game
    if game is None:
        parser.error("请设置 STP_GAME 或提供本机游戏目录")
    path = game / "game" / "archive.rpa" if game.is_dir() else game
    archive = GameArchive(path)
    result = verify(archive)
    endings = verify_credits(archive)
    conditions = verify_conditions(archive)
    target = DATA / "map-events-evidence.json"
    lines = [
        "{",
        '  "sources": {',
        ",\n".join(f"    {json.dumps(item)}: {json.dumps(refs)}" for item, refs in result["sources"].items()),
        "  },",
        '  "together": [',
        ",\n".join("    " + json.dumps(group) for group in result["together"]),
        "  ]",
        "}",
    ]
    content = "\n".join(lines) + "\n"
    if args.write:
        target.write_text(content, encoding="utf8")
    elif target.read_text("utf8") != content:
        raise ValueError("事件证据与本机脚本不一致")
    total = sum(map(len, result["sources"].values()))
    print(f"已核对 {len(result['sources'])} 项、{total} 处触发引用、{len(result['together'])} 组同一代码块引用。")
    print(f"已核对 {endings} 种正常片尾结局。")
    print(f"已核对 {conditions} 组关键条件。")


if __name__ == "__main__":
    main()
