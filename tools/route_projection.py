"""从开局联合遍历指定变量，分别保留各目标菜单的完整取值组合。"""

import ast
from collections import defaultdict, deque
from functools import cache
from itertools import product

from route_history import known_facts
from route_scripts import MENU_DEFAULTS, UNKNOWN, read_names, state_key


def initial_values(flow, fields):
    if MENU_DEFAULTS.keys() & fields:
        return {**MENU_DEFAULTS, **flow.defaults}
    return flow.defaults


def case_key(state, floors):
    """只合并后续比较等价的计数。报告保留首次到达时的实际值。"""
    if not floors:
        return state_key(state)
    return state_key({k: min(v, floors[k]) if k in floors and type(v) is int else v
                      for k, v in state.items()})


def increasing_limits(flow, guard, upstream):
    """等式是必要条件且计数只增时，一旦超过目标值，后续回到该菜单也无法满足等式。"""
    terms = guard.values if isinstance(guard, ast.BoolOp) and isinstance(guard.op, ast.And) else (guard,)
    limits = {}
    for term in terms:
        if (isinstance(term, ast.Compare) and len(term.ops) == 1 and isinstance(term.ops[0], ast.Eq)
                and isinstance(term.left, ast.Name) and isinstance(term.comparators[0], ast.Constant)
                and type(term.comparators[0].value) is int):
            limits[term.left.id] = term.comparators[0].value
    for ref in upstream:
        stmt = flow.statements[ref]
        if stmt.kind == 'assign' and stmt.payload[0] in limits:
            name, op, delta = stmt.payload
            if op != '+=' or not isinstance(delta, ast.Constant) or type(delta.value) is not int or delta.value < 0:
                del limits[name]
    return limits

def string_domains(flow, fields, matches):
    """字符串赋值须可枚举，其他跟踪变量的赋值也须与分组独立。"""
    domains = {}
    for key, literals in matches.items():
        initial = flow.defaults.get(key)
        if (key not in fields or not isinstance(initial, str) or not isinstance(literals, (tuple, list))
                or not literals or not all(isinstance(value, str) for value in literals)):
            return
        domains[key] = {initial}
    for stmt in flow.statements.values():
        if stmt.kind not in ('assign', 'setting'):
            continue
        key, op, expr = stmt.payload
        if key in matches:
            if op != '=' or not isinstance(expr, ast.Constant) or not isinstance(expr.value, str):
                return
            domains[key].add(expr.value)
        elif key in fields and matches.keys() & read_names(expr):
            return
    return {key: sorted(values) for key, values in domains.items()}


def group_test(expr, matches):
    """只根据组内真值一致的比较剪枝，其余条件保留所有出口。"""
    if not matches or not matches.keys() & read_names(expr):
        return True
    if isinstance(expr, ast.BoolOp):
        return all(group_test(term, matches) for term in expr.values)
    return (isinstance(expr, ast.Compare) and len(expr.ops) == 1 and isinstance(expr.ops[0], (ast.Eq, ast.NotEq))
            and isinstance(expr.left, ast.Name) and expr.left.id in matches
            and isinstance(expr.comparators[0], ast.Constant)
            and expr.comparators[0].value in matches[expr.left.id])


def expanded_cases(state, names, matches, domains):
    """在目标菜单还原组内全部可能值，后继仍逐个取值核对。"""
    if not matches:
        yield {k: state[k] for k in names if k in state}
        return
    keys = [key for key in names if key in state]
    options = []
    for key in keys:
        if key in matches and state[key] not in matches[key]:
            options.append([v for v in domains[key] if v not in matches[key]])
        else:
            options.append([state[key]])
    for values in product(*options):
        yield dict(zip(keys, values, strict=True))


def arrival_proofs(flow, start, fields, menus, *, accepts=None, guard=None, budget=None, names=None, matches=None):
    """多个菜单共享同一次遍历。超出预算、存在反例或写入范围未知时，整组保持待核。"""
    graph = flow.visibility_graph
    source = flow.labels.get(start)
    upstream = graph.distances(tuple(sorted(menus)), frozenset())
    if source not in upstream:
        return {}
    matches = matches or {}
    groups = {k: (v,) if isinstance(v, str) else v for k, v in matches.items()}
    domains = string_domains(flow, fields, groups) if groups else {}
    if domains is None:
        return {}
    observe = tuple(sorted(fields))
    names = observe if names is None else sorted(names)
    limits = increasing_limits(flow, guard, upstream) if guard is not None else {}
    floors = {k: v for k, v in flow.counter_floors.items() if k in fields}
    initial = known_facts(initial_values(flow, fields), {}, observe)
    kept = {source, *menus}
    if MENU_DEFAULTS.keys() <= fields:
        kept.update(flow.menu_exits.keys() & upstream.keys())
    for ref in upstream:
        stmt = flow.statements[ref]
        if stmt.kind in ('assign', 'setting') and stmt.payload[0] in fields:
            kept.add(ref)
        elif (stmt.kind in ('if', 'elif', 'option') and fields.intersection(read_names(stmt.payload))
              and group_test(stmt.payload, groups)):
            kept.add(ref)

    @cache
    def following(origin):
        # 跳过与所查事实无关的语句时，仍要展开全部出口，包括回到同一菜单的路径。
        stack = [origin]
        visited = set()
        while stack:
            ref = stack.pop()
            if ref in upstream and ref not in visited:
                visited.add(ref)
                if ref not in kept:
                    stack.extend(graph.arcs[ref])
        return sorted(visited & kept)

    pending = deque([(source, initial, None)])
    # 多条语句常共享一组前史，每种取值组合只保存一份。
    ids = {}
    visited = defaultdict(set)
    states = 0
    cases = defaultdict(dict)
    writes = defaultdict(set)
    if budget is None:
        budget = len(flow.arcs) * (len(fields) + 1)
    while pending:
        ref, state, key = pending.popleft()
        if key is None:
            signature = state
            if matches:
                # 各指定值分别保留，只有其余取值共用状态。
                signature = {k: None if k in groups and v not in groups[k] else v for k, v in state.items()}
            key = ids.setdefault(case_key(signature, floors), len(ids))
        if key in visited[ref]:
            continue
        if states >= budget:
            return {}
        visited[ref].add(key)
        states += 1
        if ref in menus:
            for values in expanded_cases(state, names, groups, domains):
                if accepts is not None and not accepts(values if matches else state):
                    return {}
                cases[ref][state_key(values)] = values
        stmt = flow.statements[ref]
        if stmt.kind in ('assign', 'setting'):
            writes[stmt.payload[0]].add(ref)
        # 分组时单个代表值无法决定全条件菜单的显示，自动续行和各个选项都要保留。
        if matches and stmt.kind == 'menu':
            arcs, after = graph.arcs[ref], state
        else:
            arcs, after, _ = graph._advance(ref, state, observe)
        if after is not state:
            after = {k: v for k, v in after.items() if k in fields and v is not UNKNOWN}
        if any(isinstance(after.get(k), int) and after[k] > upper for k, upper in limits.items()):
            continue
        next_key = key if after is state else None
        for node in arcs:
            pending.extend((dest, after, next_key) for dest in following(node))
    evidence = {'start': start, 'fields': list(observe), 'initial': initial, 'limits': limits,
                'counterFloors': floors, 'states': states,
                'writes': {k: sorted(refs) for k, refs in sorted(writes.items())}}
    if matches:
        evidence.update(matches=matches, domains=domains)
    return {menu: dict(evidence, cases=list(values.values())) for menu, values in cases.items()}
