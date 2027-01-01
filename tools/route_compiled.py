"""用 Ren'Py 编译结果独立核对菜单顺序、选择条件与剧情分支。"""

import ast
from collections import Counter
from dataclasses import dataclass
import io
from pathlib import Path
import pickle
import re
from struct import Struct
import zlib

from extract_game import GameArchive
from route_scripts import expression


HEADER = b'RENPY RPC2'
SLOT = Struct('<III')
RUNTIME_SLOTS = (2, 1)
CAPTION = re.compile(r'^\s*("(?:[^"\\]|\\.)*")')


@dataclass(frozen=True)
class CompiledOption:
    caption: str
    guard: str
    line: int | None = None


def menu_data(source):
    """Ren'Py 先读取转换后的脚本槽，只有原始脚本槽时使用原始槽。"""
    if not source.startswith(HEADER):
        raise ValueError('需要 Ren’Py RPC2 编译脚本')
    slots = {}
    offset = len(HEADER)
    while True:
        slot, start, length = SLOT.unpack_from(source, offset)
        if not slot:
            break
        slots[slot] = (start, length)
        offset += SLOT.size
    for slot in RUNTIME_SLOTS:
        if slot in slots:
            start, length = slots[slot]
            return zlib.decompress(source[start:start + length])
    raise ValueError('未找到可读取的编译脚本槽')


class ScriptNode:
    """游戏对象仅作数据占位，省略渲染、对白和脚本执行。"""
    def __new__(cls, *args, **kwargs):
        return object.__new__(cls)

    def __setstate__(self, state):
        pass


class Condition(ScriptNode):
    def __new__(cls, text, filename, line, *args):
        node = object.__new__(cls)
        node.text, node.line = text, line
        return node


def read_script(payload):
    menus = {}
    controls = {}

    class Menu(ScriptNode):
        def __setstate__(self, state):
            fields = state[-1]
            choices = []
            for caption, guard, block in fields['items']:
                if block is None:
                    continue
                if isinstance(guard, Condition):
                    choices.append(CompiledOption(caption, guard.text, guard.line))
                else:
                    choices.append(CompiledOption(caption, guard))
            menus[fields['linenumber']] = choices

    class Label(ScriptNode):
        def __setstate__(self, state):
            fields = state[-1]
            controls[fields['linenumber']] = 'label', fields['name']

    class Jump(ScriptNode):
        def __setstate__(self, state):
            fields = state[-1]
            controls[fields['linenumber']] = 'jump', None if fields['expression'] else fields['target']

    class Call(ScriptNode):
        def __setstate__(self, state):
            fields = state[-1]
            controls[fields['linenumber']] = 'call', fields['label']

    class Branch(ScriptNode):
        def __setstate__(self, state):
            for index, (guard, _) in enumerate(state[-1]['entries']):
                if isinstance(guard, Condition):
                    controls[guard.line] = ('elif' if index else 'if'), guard.text

    nodes = {'Menu': Menu, 'PyExpr': Condition, 'Label': Label, 'Jump': Jump, 'Call': Call, 'If': Branch}

    class MenuReader(pickle.Unpickler):
        def find_class(self, module, name):
            if module == 'renpy.ast':
                return nodes.get(name, ScriptNode)
            if module == 'renpy.revertable':
                return {'RevertableList': list, 'RevertableDict': dict, 'RevertableSet': set}.get(name, ScriptNode)
            if module.startswith('renpy.'):
                return ScriptNode
            if module == '__builtin__' and name == 'set':
                return set
            raise ValueError(f'编译菜单中出现其他类型 {module}.{name}')

    MenuReader(io.BytesIO(payload), encoding='utf-8').load()
    return menus, controls


def same_expression(guard, source):
    expected = expression(source)
    return guard is not None and expected is not None and ast.dump(guard) == ast.dump(expected)


def compare_controls(flow, nodes):
    """初始化代码和界面函数中的 Python 条件处于剧情标签之外。"""
    reached = set()
    paths = list(flow.labels.values())
    while paths:
        ref = paths.pop()
        if ref and ref not in reached:
            reached.add(ref)
            paths.extend(flow.visibility_graph.arcs[ref])
    for ref in sorted(reached - nodes.keys()):
        if flow.statements[ref].kind in ('label', 'jump', 'if', 'elif'):
            yield {'kind': '编译分支', 'case': ref, 'reason': '剧情语句缺少对应的编译节点'}
    for ref, (kind, value) in nodes.items():
        stmt = flow.statements.get(ref)
        if kind == 'call':
            yield {'kind': '编译分支', 'case': ref, 'reason': '需核对剧情调用的返回位置及赋值'}
        elif not stmt or kind != stmt.kind:
            yield {'kind': '编译分支', 'case': ref, 'reason': f'源码解析缺少对应的 {kind} 语句'}
        elif kind in ('if', 'elif') and not same_expression(stmt.payload, value):
            yield {'kind': '编译分支', 'case': ref, 'reason': '剧情条件不同或需要解析'}
        elif kind in ('label', 'jump') and stmt.payload != value:
            yield {'kind': '编译分支', 'case': ref, 'reason': '标签或跳转目标不同'}


def compare_menus(flow, scripts, compiled):
    def difference(ref, reason):
        return {'kind': '编译菜单', 'case': ref, 'reason': reason}

    menus = {ref for ref, stmt in flow.statements.items() if stmt.kind == 'menu'}
    for menu in sorted(menus - compiled.keys()):
        yield difference(menu, '编译脚本缺少对应菜单')
    for menu in sorted(compiled.keys() - menus):
        yield difference(menu, '源码解析缺少对应菜单')
    for menu in sorted(menus & compiled.keys()):
        refs = flow.arcs[menu]
        if len(refs) != len(compiled[menu]):
            yield difference(menu, f'选项数量不同，源码 {len(refs)}，编译脚本 {len(compiled[menu])}')
            continue
        for ref, item in zip(refs, compiled[menu]):
            file, line = ref.rsplit(':', 1)
            caption = CAPTION.match(scripts[file][int(line) - 1])
            # 引擎先合并空白，再解释选项文字中的转义字符。
            if not caption or ast.literal_eval(re.sub(r'\s+', ' ', caption[1])) != item.caption:
                yield difference(ref, '选项顺序或文字不同')
            if item.line is not None and int(line) != item.line:
                yield difference(ref, f'编译条件位于第 {item.line} 行')
            if not same_expression(flow.statements[ref].payload, item.guard):
                yield difference(ref, '选项条件不同或需要解析')


def check_compiled(game, flow, scripts, summary):
    archive = GameArchive(game / 'game' / 'archive.rpa')
    compiled = {}
    nodes = {}
    with archive.archive:
        files = [name for name in archive.index if name.endswith('.rpyc') and not name.startswith('tl/')]
        for name in files:
            menus, controls = read_script(menu_data(archive.load(name)))
            stem = Path(name).stem
            compiled.update({f'{stem}:{line}': items for line, items in menus.items()})
            if name.startswith('scripts/'):
                nodes.update({f'{stem}:{line}': value for line, value in controls.items()})
    issues = list(compare_menus(flow, scripts, compiled))
    issues.extend(compare_controls(flow, nodes))
    kinds = Counter(kind for kind, _ in nodes.values())
    summary.update({
        '编译脚本': len(files), '编译菜单': len(compiled), '编译选项': sum(map(len, compiled.values())),
        '编译带条件选项': sum(item.line is not None for items in compiled.values() for item in items),
        '编译剧情标签': kinds['label'], '编译跳转': kinds['jump'], '编译分支条件': kinds['if'] + kinds['elif'],
        '编译脚本差异': len(issues),
    })
    return issues
