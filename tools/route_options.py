"""按游戏脚本核对菜单中的朗读变体。"""

import ast
from collections import defaultdict
from dataclasses import dataclass
import re

from choices_verify import MENU_OPTION, menu_option
from route_scripts import UNKNOWN, expression, truth_of


VOICING_OFF = 'preferences.self_voicing == False'
VOICING_TEST = ast.dump(expression(VOICING_OFF))
VOICING_SETTING = ast.dump(expression('preferences.self_voicing'))
JUMP = re.compile(r'jump\s+\w+\s*(?:#.*)?')


@dataclass(frozen=True)
class MenuChoice:
    ref: str
    condition: str | None


@dataclass(frozen=True)
class VoicingGroup:
    menu: str
    primary: MenuChoice
    variants: tuple[MenuChoice, ...]
    entry: str

    def visibility(self, self_voicing, facts):
        """返回实际可见与条件未知的选项引用，两者均保持游戏菜单顺序。"""
        visible, unknown = [], []
        for choice in sorted((self.primary, *self.variants), key=option_line):
            guard = expression(choice.condition or 'True')
            guard = VoicingSetting(self_voicing).visit(guard)
            state = truth_of(guard, lambda name: facts.get(name, UNKNOWN))
            if state is UNKNOWN:
                unknown.append(choice.ref)
            elif state:
                visible.append(choice.ref)
        return tuple(visible), tuple(unknown)


class VoicingSetting(ast.NodeTransformer):
    def __init__(self, enabled):
        self.enabled = enabled

    def visit_Attribute(self, node):
        if ast.dump(node) == VOICING_SETTING:
            return ast.Constant(self.enabled)
        return self.generic_visit(node)


def option_line(choice):
    return int(choice.ref.rsplit(':', 1)[1])


def conjuncts(guard):
    if isinstance(guard, ast.BoolOp) and isinstance(guard.op, ast.And):
        return tuple(term for item in guard.values for term in conjuncts(item))
    if isinstance(guard, ast.Constant) and guard.value is True:
        return ()
    return (ast.dump(guard),)


def body_start(scripts, ref):
    file, line = ref.rsplit(':', 1)
    for number, raw in enumerate(scripts[file][int(line):], start=int(line) + 1):
        text = raw.strip()
        if text and not text.startswith('#'):
            return f'{file}:{number}', text
    return None, ''


def discover_voicing_groups(flow, scripts):
    """发现同菜单、同文、同守卫基式且选中后立即到达同一入口的朗读变体。

    返回以主项引用为键的分组。变体额外要求朗读关闭，保留其原始守卫和引用。
    """
    groups = {}
    for menu, statement in flow.statements.items():
        if statement.kind != 'menu':
            continue
        primary, variants = defaultdict(list), defaultdict(list)
        for ref in flow.arcs[menu]:
            script, line = ref.rsplit(':', 1)
            source = scripts[script][int(line) - 1]
            match = MENU_OPTION.fullmatch(source)
            if not match:
                continue
            choice = MenuChoice(ref, match['condition'])
            guard = expression(choice.condition or 'True')
            if guard is None:
                continue
            terms = conjuncts(guard)
            body, text = body_start(scripts, ref)
            children = flow.statements[ref].children
            if not children or children[0].ref != body or flow.arcs[ref] != (body,):
                continue
            if VOICING_TEST in terms and JUMP.fullmatch(text) and flow.statements[body].kind == 'jump':
                entry, = flow.arcs[body]
                base = tuple(term for term in terms if term != VOICING_TEST)
                if entry and terms.count(VOICING_TEST) == 1 and not any(VOICING_SETTING in t for t in base):
                    variants[(menu_option(source), entry, base)].append(choice)
            elif flow.statements[body].kind == 'label' and not any(VOICING_SETTING in t for t in terms):
                primary[(menu_option(source), body, terms)].append(choice)
        for signature, equivalent in variants.items():
            originals = primary[signature]
            if len(originals) == 1:
                original, = originals
                groups[original.ref] = VoicingGroup(menu, original, tuple(equivalent), signature[1])
    return groups
