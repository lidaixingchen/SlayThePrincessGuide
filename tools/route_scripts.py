"""从 Ren'Py 的菜单、跳转和赋值建立本机路线对照图。仅解释静态语句。"""

import ast
from collections import defaultdict, deque
from dataclasses import dataclass, field
from functools import lru_cache
from heapq import heappop, heappush
from itertools import count
from operator import eq, ge, gt, le, lt, ne
import re


DISTANCE_CACHE_SIZE = 128
EFFECT_CACHE_SIZE = 1024
UNKNOWN = object()
OPTION = re.compile(r'''^"(?:[^"\\]|\\.)*"\s*(?:if\s+(.+?))?\s*:\s*(?:#.*)?$''')
CONDITION = re.compile(r'^(if|elif)\s+(.+?):\s*(?:#.*)?$')
ASSIGN = re.compile(r'^(\w+)\s*(=(?!=)|\+=|-=)\s*(.+)$')
GRANT = re.compile(r'''(?:gallery_(\w+)\.unlock_item\(\s*(\d+)|achievement\.grant\(["'](\w+)["'])''')
COMPARISONS = {
    ast.Eq: eq, ast.NotEq: ne, ast.Is: eq, ast.IsNot: ne, ast.Gt: gt,
    ast.GtE: ge, ast.Lt: lt, ast.LtE: le,
}


def expression(source):
    try:
        return ast.parse(source, mode='eval').body
    except SyntaxError:
        return None


def value_of(expr, lookup):
    if isinstance(expr, ast.Constant):
        return expr.value
    if isinstance(expr, ast.Name):
        return lookup(expr.id)
    if isinstance(expr, ast.UnaryOp):
        operand = value_of(expr.operand, lookup)
        if operand is not UNKNOWN:
            if isinstance(expr.op, ast.Not):
                return not operand
            if isinstance(expr.op, ast.USub) and isinstance(operand, int):
                return -operand
    if isinstance(expr, ast.BoolOp):
        decisive = isinstance(expr.op, ast.Or)
        result = not decisive
        for item in expr.values:
            flag = value_of(item, lookup)
            if flag is UNKNOWN:
                result = UNKNOWN
            elif bool(flag) == decisive:
                return decisive
        return result
    if isinstance(expr, ast.Compare):
        left = value_of(expr.left, lookup)
        for operation, target in zip(expr.ops, expr.comparators):
            right = value_of(target, lookup)
            compare = COMPARISONS.get(type(operation))
            if compare is None or left is UNKNOWN or right is UNKNOWN:
                return UNKNOWN
            try:
                if not compare(left, right):
                    return False
            except TypeError:
                return UNKNOWN
            left = right
        return True
    return UNKNOWN


@dataclass
class Statement:
    ref: str
    kind: str
    payload: object = None
    children: list = field(default_factory=list)


@dataclass(frozen=True)
class PathCheck:
    status: str
    choices: tuple = ()
    extra: tuple = ()
    unknown: tuple = ()
    reached: int = 0
    blocked: tuple = ()
    grants: tuple = ()
    values: tuple = ()


def parse_script(file, lines):
    top = Statement('', 'root')
    parents = [(-1, top)]
    for number, raw in enumerate(lines, 1):
        line = raw.strip()
        if not line or line.startswith('#'):
            continue
        indent = len(raw) - len(raw.lstrip())
        while parents[-1][0] >= indent:
            parents.pop()
        ref = f'{file}:{number}'
        if line.startswith('label '):
            item = Statement(ref, 'label', line.split()[1].rstrip(':'))
        elif line.startswith('jump '):
            item = Statement(ref, 'jump', line.split()[1])
        elif line.startswith('menu:'):
            item = Statement(ref, 'menu')
        elif line.startswith('return'):
            item = Statement(ref, 'return')
        elif line.startswith('else:'):
            item = Statement(ref, 'else')
        elif match := CONDITION.match(line):
            item = Statement(ref, match[1], expression(match[2]))
        elif match := OPTION.match(line):
            item = Statement(ref, 'option', expression(match[1] or 'True'))
        elif line.startswith(('$', 'default ', 'achievement.grant(', 'gallery_')):
            code = line.removeprefix('$').removeprefix('default ').lstrip()
            if code.startswith(('renpy.quit(', 'renpy.full_restart(')):
                item = Statement(ref, 'return')
            elif match := GRANT.match(code):
                item = Statement(ref, 'grant', match[3] or f'{match[1]}_{match[2]}')
            elif match := ASSIGN.match(code):
                operation = 'default' if line.startswith('default ') else 'assign'
                item = Statement(ref, operation, (match[1], match[2], expression(match[3])))
            else:
                continue
        else:
            continue
        parents[-1][1].children.append(item)
        if item.kind in ('label', 'menu', 'option', 'if', 'elif', 'else'):
            parents.append((indent, item))
    return top.children


def flatten(items):
    for statement in items:
        yield statement
        yield from flatten(statement.children)


class ScriptFlow:
    def __init__(self, scripts):
        blocks = [parse_script(file, lines) for file, lines in scripts.items()]
        self.statements = {s.ref: s for block in blocks for s in flatten(block)}
        self.labels = {}
        self.grants = defaultdict(list)
        self.defaults = {}
        self.read = set()
        self.arcs = {}
        self.reverse = defaultdict(list)
        self.choices = set()
        for ref, stmt in self.statements.items():
            if stmt.kind == 'label':
                self.labels[stmt.payload] = ref
            elif stmt.kind == 'grant':
                self.grants[stmt.payload].append(ref)
            elif stmt.kind == 'default':
                name, _, expr = stmt.payload
                self.defaults[name] = value_of(expr, lambda _: UNKNOWN)
            elif stmt.kind == 'option':
                self.choices.add(ref)
            if stmt.kind in ('if', 'elif', 'option') and stmt.payload is not None:
                self.read.update(x.id for x in ast.walk(stmt.payload) if isinstance(x, ast.Name))
        dependencies = defaultdict(set)
        for stmt in self.statements.values():
            if stmt.kind == 'assign':
                name, _, expr = stmt.payload
                if expr is not None:
                    dependencies[name].update(x.id for x in ast.walk(expr) if isinstance(x, ast.Name))
        pending = list(self.read)
        while pending:
            name = pending.pop()
            for source in dependencies[name] - self.read:
                self.read.add(source)
                pending.append(source)
        for block in blocks:
            self._compile(block, None)
        for source, next_refs in self.arcs.items():
            for target in set(next_refs):
                if target is not None:
                    self.reverse[target].append(source)

    def _compile(self, body, continuation):
        # 同级 if / elif / else 只有一个分支能进入，共用链尾的后继。
        next_ref = continuation
        index = len(body)
        while index:
            index -= 1
            stmt = body[index]
            if stmt.kind in ('if','elif','else'):
                after = next_ref
                while True:
                    branch = self._compile(stmt.children, after)
                    self.arcs[stmt.ref] = (branch,) if stmt.kind == 'else' else (branch, next_ref)
                    next_ref = stmt.ref
                    if stmt.kind == 'if' or not index:
                        break
                    index -= 1
                    stmt = body[index]
                continue
            if stmt.kind == 'menu':
                options = []
                for choice in stmt.children:
                    if choice.kind != 'option':
                        raise ValueError(f'{choice.ref} 菜单结构需要核对')
                    self.arcs[choice.ref] = (self._compile(choice.children, next_ref),)
                    options.append(choice.ref)
                self.arcs[stmt.ref] = tuple(options)
            elif stmt.kind == 'jump':
                self.arcs[stmt.ref] = (self.labels.get(stmt.payload),)
            elif stmt.kind == 'return':
                self.arcs[stmt.ref] = ()
            elif stmt.kind == 'label':
                self.arcs[stmt.ref] = (self._compile(stmt.children, next_ref),)
            else:
                self.arcs[stmt.ref] = (next_ref,)
            next_ref = stmt.ref
        return next_ref

    @lru_cache(maxsize=DISTANCE_CACHE_SIZE)
    def distances(self, targets, barriers):
        result = dict.fromkeys(targets, 0)
        queue = deque(targets)
        while queue:
            ref = queue.popleft()
            if ref in barriers:
                continue
            for prev in self.reverse.get(ref, ()):
                if prev not in result:
                    result[prev] = result[ref] + 1
                    queue.append(prev)
        return result

    @lru_cache(maxsize=EFFECT_CACHE_SIZE)
    def _next_effect(self, ref):
        while ref:
            stmt = self.statements[ref]
            if stmt.kind == 'else' or stmt.kind == 'assign' and stmt.payload[0] not in self.read:
                ref = self.arcs[ref][0]
            elif stmt.kind in ('if', 'elif'):
                left, right = (self._next_effect(node) for node in self.arcs[ref])
                return left if left == right else ref
            else:
                break
        return ref

    def _advance(self, ref, state, observe=()):
        stmt = self.statements[ref]
        next_refs = self.arcs[ref]

        def lookup(name):
            return state.get(name, self.defaults.get(name, UNKNOWN))

        uncertain = False
        if stmt.kind == 'assign':
            name, op, expr = stmt.payload
            if name in self.read or name in observe:
                value = value_of(expr, lookup)
                if op != '=':
                    prior = lookup(name)
                    if isinstance(prior, int) and isinstance(value, int):
                        value = prior + value if op == '+=' else prior - value
                    else:
                        value = UNKNOWN
                if value != lookup(name):
                    state = {**state, name: value}
        if stmt.kind in ('if', 'elif', 'option'):
            result = value_of(stmt.payload, lookup)
            if result is UNKNOWN:
                uncertain = stmt.kind == 'option' or len({self._next_effect(r) for r in next_refs}) > 1
            elif stmt.kind == 'option':
                if not result:
                    return (), state, False
            else:
                next_refs = (next_refs[0] if result else next_refs[1],)
        return next_refs, state, uncertain

    def follow(self, start, milestones, *, facts=None, barriers=(), excluded=(), preferred=(),
               required=(), observe=(), budget=None, stop_on=()):
        """地图和攻略分别保持原顺序。同一次选择可同时满足两者，补充对话不能替代指定的操作。"""
        current = self.labels.get(start, start)
        groups = tuple(tuple(group) for group in milestones)
        instructions = tuple(tuple(group) for group in required)
        if current not in self.arcs or not groups:
            return PathCheck('unmapped')
        for group in (*groups, *instructions):
            if not group or any(ref not in self.arcs for ref in group):
                return PathCheck('unmapped')
        boundaries = frozenset(self.labels.get(name, name) for name in barriers) | set(excluded)
        hints = set(preferred)
        remaining = budget if budget is not None else len(self.arcs)
        distances = {}
        queue = []
        serial = count()
        seen = set()
        rejected = set()
        furthest = 0

        def enqueue(ref, index, step, state, cost, picked, extra, unknown, rewards):
            pending = []
            if index < len(groups):
                pending.append(groups[index])
            if step < len(instructions):
                pending.append(instructions[step])
            distance = 0
            for group in pending:
                if group not in distances:
                    distances[group] = self.distances(group, boundaries)
                length = distances[group].get(ref)
                if length is None and cost:
                    return
                distance = max(distance, length or 0)
            priority = (-(index + step), cost + distance, distance)
            heappush(queue, (priority, next(serial), ref, index, step, state, cost,
                             picked, extra, unknown, rewards))

        enqueue(current, 0, 0, dict(facts or {}), 0, (), (), (), ())
        while queue:
            _, _, ref, index, step, state, cost, picked, extra, unknown, rewards = heappop(queue)
            signature = (ref, index, step, frozenset(state.items()))
            if signature in seen:
                continue
            seen.add(signature)
            if not remaining:
                return PathCheck('limit', reached=furthest)
            remaining -= 1
            following, updated, uncertain = self._advance(ref, state, observe)
            choice = self.statements[ref].kind == 'option'
            hit = index < len(groups) and ref in groups[index]
            selected = step < len(instructions) and ref in instructions[step]
            if choice and not following:
                if hit or selected:
                    rejected.add(ref)
                continue
            if choice:
                picked += (ref,)
                if not hit and not selected:
                    extra += (ref,)
            if uncertain:
                unknown += (ref,)
            if self.statements[ref].kind == 'grant':
                rewards += (ref,)
            if hit:
                index += 1
                if index > furthest:
                    furthest = index
                    rejected.clear()
            if selected:
                step += 1
            if index == len(groups) and step == len(instructions):
                values = tuple((k, updated[k]) for k in observe if updated.get(k, UNKNOWN) is not UNKNOWN)
                return PathCheck('conditional' if unknown else 'matched', picked, extra, unknown, index,
                                 grants=rewards, values=values)
            if ref in stop_on:
                continue
            for target in following:
                if target is None or target in boundaries:
                    continue
                weight = 1
                if target in self.choices and target not in hints:
                    weight += len(hints)
                enqueue(target, index, step, updated, cost + weight, picked, extra, unknown, rewards)
        return PathCheck('blocked', reached=furthest, blocked=tuple(sorted(rejected)))


def compare_grants(flow, first, second):
    """仅在中间没有新选择且所有控制流都到达另一授予点时判为同次。"""
    def follows(source, target):
        queue = deque([target])
        guaranteed = {target}
        while queue:
            for ref in flow.reverse[queue.popleft()]:
                if ref in guaranteed or flow.statements[ref].kind == 'menu':
                    continue
                if all(step in guaranteed for step in flow.arcs[ref]):
                    if ref == source:
                        return True
                    guaranteed.add(ref)
                    queue.append(ref)
        return False

    return 'together' if follows(first, second) or follows(second, first) else 'separate'
