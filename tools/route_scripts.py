"""从 Ren'Py 的菜单、跳转和赋值建立本机路线对照图。仅解释静态语句。"""

import ast
from collections import defaultdict, deque
from copy import copy
from dataclasses import dataclass, field, replace
from functools import cached_property, lru_cache
from heapq import heappop, heappush
from itertools import count
from operator import eq, ge, gt, is_, is_not, le, lt, ne
import re


DISTANCE_CACHE_SIZE = 128
EFFECT_CACHE_SIZE = 1024
UNKNOWN = object()
OPTION = re.compile(r'''^"(?:[^"\\]|\\.)*"\s*(?:if\s+(.+?))?\s*:\s*(?:#.*)?$''')
CONDITION = re.compile(r'^(if|elif)\s+(.+?):\s*(?:#.*)?$')
ASSIGN = re.compile(r'^(\w+)\s*(=(?!=)|\+=|-=)\s*(.+)$')
MENU_ACTIONS = 'config.menu_actions'
INCLUDE_DISABLED = 'config.menu_include_disabled'
MENU_DEFAULTS = {MENU_ACTIONS: True, INCLUDE_DISABLED: False}
MENU_SETTING = re.compile(r'^(config\.(?:menu_include_disabled|menu_actions))\s*=(?!=)\s*(.+)$')
GRANT = re.compile(r'''(?:gallery_(\w+)\.unlock_item\(\s*(\d+)|achievement\.grant\(["'](\w+)["'])''')
COMPARISONS = {
    ast.Eq: eq, ast.NotEq: ne, ast.Is: is_, ast.IsNot: is_not, ast.Gt: gt,
    ast.GtE: ge, ast.Lt: lt, ast.LtE: le,
}


def expression(source):
    try:
        return ast.parse(source, mode='eval').body
    except SyntaxError:
        return None


def read_names(expr):
    if expr is None:
        return set()
    return {node.id if isinstance(node, ast.Name) else ast.unparse(node)
            for node in ast.walk(expr) if isinstance(node, (ast.Name, ast.Attribute))}


def state_key(state):
    """Python 中布尔值和整数可相等，脚本的 is 判断仍会区分它们。"""
    return frozenset((name, type(value), value) for name, value in state.items())


def same_value(left, right):
    return type(left) is type(right) and left == right


def truth_of(expr, lookup):
    """条件只关心真假。即使部分输入未知，短路逻辑仍可能确定整体真假。"""
    if isinstance(expr, ast.BoolOp):
        decisive = isinstance(expr.op, ast.Or)
        result = not decisive
        for item in expr.values:
            flag = truth_of(item, lookup)
            if flag is UNKNOWN:
                result = UNKNOWN
            elif flag == decisive:
                return decisive
        return result
    value = value_of(expr, lookup)
    return UNKNOWN if value is UNKNOWN else bool(value)


def value_of(expr, lookup):
    if isinstance(expr, ast.Constant):
        return expr.value
    if isinstance(expr, ast.Name):
        return lookup(expr.id)
    if isinstance(expr, ast.Attribute) and isinstance(expr.value, ast.Name):
        return lookup(expr.value.id + '.' + expr.attr)
    if isinstance(expr, ast.UnaryOp):
        if isinstance(expr.op, ast.Not):
            flag = truth_of(expr.operand, lookup)
            return UNKNOWN if flag is UNKNOWN else not flag
        operand = value_of(expr.operand, lookup)
        if isinstance(expr.op, ast.USub) and isinstance(operand, int):
            return -operand
    if isinstance(expr, ast.BoolOp):
        # 比较与赋值读取 Python 短路表达式实际返回的操作数。
        decisive = isinstance(expr.op, ast.Or)
        for item in expr.values:
            value = value_of(item, lookup)
            if value is UNKNOWN or bool(value) == decisive:
                return value
        return value
    if isinstance(expr, ast.Compare):
        left = value_of(expr.left, lookup)
        for operation, target in zip(expr.ops, expr.comparators):
            right = value_of(target, lookup)
            compare = COMPARISONS.get(type(operation))
            if compare is None or left is UNKNOWN or right is UNKNOWN:
                return UNKNOWN
            if (isinstance(operation, (ast.Is, ast.IsNot)) and left is not None and right is not None
                    and not isinstance(left, bool) and not isinstance(right, bool)):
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
    stop: str | None = None
    extra_at: tuple = ()


@dataclass(frozen=True)
class SequenceProof:
    status: str
    exact: PathCheck
    path: PathCheck
    restricted: PathCheck | None = None
    missing_menu: str | None = None
    options: tuple = ()


def parse_script(file, lines, effects=None):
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
        if effects and ref in effects:
            item = effects[ref]
        elif line.startswith('label '):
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
            if code.startswith('renpy.full_restart('):
                item = Statement(ref, 'restart')
            elif code.startswith('renpy.quit('):
                item = Statement(ref, 'return')
            elif match := GRANT.match(code):
                item = Statement(ref, 'grant', match[3] or f'{match[1]}_{match[2]}')
            elif match := MENU_SETTING.match(code):
                item = Statement(ref, 'setting', (match[1], '=', expression(match[2])))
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
    def __init__(self, scripts, *, effects=None):
        blocks = [parse_script(file, lines, effects) for file, lines in scripts.items()]
        self.statements = {s.ref: s for block in blocks for s in flatten(block)}
        self.labels = {}
        self.grants = defaultdict(list)
        self.defaults = {}
        self.read = set()
        self.arcs = {}
        self.menu_exits = {}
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
                if not any(isinstance(item.payload, ast.Constant) and item.payload.value is True
                           for item in stmt.children):
                    self.menu_exits[stmt.ref] = next_ref
            elif stmt.kind == 'jump':
                self.arcs[stmt.ref] = (self.labels.get(stmt.payload),)
            elif stmt.kind in ('return', 'restart'):
                self.arcs[stmt.ref] = ()
            elif stmt.kind == 'label':
                self.arcs[stmt.ref] = (self._compile(stmt.children, next_ref),)
            else:
                self.arcs[stmt.ref] = (next_ref,)
            next_ref = stmt.ref
        return next_ref

    @cached_property
    def visibility_graph(self):
        """排除可选性时放宽全条件菜单，所有选项隐藏时引擎会继续执行菜单后的语句。"""
        graph = copy(self)
        graph.defaults = {}
        graph.arcs = self.arcs.copy()
        graph.reverse = self.reverse.copy()
        for menu, target in self.menu_exits.items():
            if target is None:
                continue
            graph.arcs[menu] = (*graph.arcs[menu], target)
            graph.reverse[target] = [*graph.reverse.get(target, ()), menu]
        return graph

    @cached_property
    def counter_floors(self):
        """只与整数常量比较的计数器，递增或写入固定整数时可合并超过最大阈值的状态。"""
        increasing = set()
        excluded = set()
        maximum = {}
        for stmt in self.statements.values():
            if stmt.kind in ('assign', 'default', 'setting'):
                name, op, expr = stmt.payload
                if stmt.kind == 'assign':
                    integer = isinstance(expr, ast.Constant) and type(expr.value) is int
                    if op == '+=' and integer and expr.value >= 0:
                        increasing.add(name)
                    elif op != '=' or not integer:
                        # 写入固定整数会覆盖旧值。减计数或依赖其他变量的写入则保留各次来路。
                        excluded.add(name)
            elif stmt.kind in ('if', 'elif', 'option'):
                expr = stmt.payload
            else:
                continue
            if expr is None:
                continue
            compared = set()
            for node in ast.walk(expr):
                if (isinstance(node, ast.Compare) and len(node.ops) == 1 and isinstance(node.left, ast.Name)
                        and isinstance(node.comparators[0], ast.Constant) and type(node.comparators[0].value) is int
                        and not isinstance(node.ops[0], (ast.Is, ast.IsNot))):
                    compared.add(node.left)
                    key, bound = node.left.id, node.comparators[0].value
                    maximum[key] = max(maximum.get(key, bound), bound)
            excluded.update(node.id for node in ast.walk(expr) if isinstance(node, ast.Name) and node not in compared)
        return {k: maximum[k] + 1 for k in increasing.intersection(maximum) - excluded}

    def includes_disabled(self, state):
        actions = state.get(MENU_ACTIONS, MENU_DEFAULTS[MENU_ACTIONS])
        show = state.get(INCLUDE_DISABLED, MENU_DEFAULTS[INCLUDE_DISABLED])
        if actions is False or show is False:
            return False
        return UNKNOWN if actions is UNKNOWN or show is UNKNOWN else bool(actions and show)

    def empty_menu(self, ref, state):
        if ref not in self.menu_exits or self.includes_disabled(state) is not False:
            return False

        def lookup(name):
            return state.get(name, self.defaults.get(name, UNKNOWN))

        return all(truth_of(item.payload, lookup) is False for item in self.statements[ref].children)

    def dependencies(self, refs):
        """条件及赋值会读取的事实，包括累加前的值。"""
        inputs = set()
        for ref in refs:
            stmt = self.statements[ref]
            if stmt.kind in ('if', 'elif', 'option'):
                expr = stmt.payload
            elif stmt.kind == 'assign':
                name, op, expr = stmt.payload
                if op != '=':
                    inputs.add(name)
            else:
                continue
            inputs.update(read_names(expr))
        return inputs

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
    def _next_effect(self, ref, observe=()):
        while ref:
            stmt = self.statements[ref]
            if (stmt.kind == 'else' or stmt.kind == 'assign'
                    and stmt.payload[0] not in self.read and stmt.payload[0] not in observe):
                ref = self.arcs[ref][0]
            elif stmt.kind in ('if', 'elif'):
                left, right = (self._next_effect(node, observe) for node in self.arcs[ref])
                return left if left == right else ref
            else:
                break
        return ref

    def _setting_join(self, branches, state, observe):
        """未知分支若只改变禁用项的显示方式，保留设置差异并继续核对剧情。"""
        ends = set()
        settings = set()
        for ref in branches:
            while ref and self.statements[ref].kind == 'setting':
                name = self.statements[ref].payload[0]
                if name in observe:
                    return
                settings.add(name)
                ref = self._next_effect(self.arcs[ref][0], observe)
            ends.add(ref)
        if settings and len(ends) == 1:
            return tuple(ends), {**state, **dict.fromkeys(settings, UNKNOWN)}, False

    def _advance(self, ref, state, observe=()):
        stmt = self.statements[ref]
        next_refs = self.arcs[ref]

        def lookup(name):
            return state.get(name, self.defaults.get(name, UNKNOWN))

        # 至少有一项可选或确定显示禁用项时，玩家仍会停留在菜单上。
        if (stmt.kind == 'menu' and len(next_refs) > len(stmt.children)
                and ((lookup(MENU_ACTIONS) is True and lookup(INCLUDE_DISABLED) is True)
                     or any(truth_of(item.payload, lookup) is True for item in stmt.children))):
            next_refs = self.arcs[ref][:-1]
        uncertain = False
        if stmt.kind in ('assign', 'setting'):
            name, op, expr = stmt.payload
            if stmt.kind == 'setting' or name in self.read or name in observe:
                value = value_of(expr, lookup)
                if op != '=':
                    prior = lookup(name)
                    if isinstance(prior, int) and isinstance(value, int):
                        value = prior + value if op == '+=' else prior - value
                    else:
                        value = UNKNOWN
                if not same_value(value, lookup(name)):
                    state = {**state, name: value}
        if stmt.kind in ('if', 'elif', 'option'):
            result = truth_of(stmt.payload, lookup)
            if result is UNKNOWN:
                if stmt.kind == 'option':
                    uncertain = True
                else:
                    branches = {self._next_effect(r, observe) for r in next_refs}
                    if len(branches) > 1:
                        if joined := self._setting_join(branches, state, observe):
                            return joined
                        uncertain = True
            elif stmt.kind == 'option':
                if not result:
                    return (), state, False
            else:
                next_refs = (next_refs[0] if result else next_refs[1],)
        return next_refs, state, uncertain

    def follow(self, start, milestones, **options):
        return next(self.follow_paths(start, milestones, **options))

    def follow_paths(self, start, milestones, *, facts=None, barriers=(), excluded=(), preferred=(),
               required=(), observe=(), budget=None, stop_on=(), forbidden_extra=(),
               allow_extra=True, prefer_known=False, accept=None, extra_after=0, stop_after=0, grant_after=0):
        """地图和攻略分别保持原顺序。同一次选择可同时满足两者，补充对话不能替代指定的操作。"""
        current = self.labels.get(start, start)
        groups = tuple(tuple(group) for group in milestones)
        instructions = tuple(tuple(group) for group in required)
        if current not in self.arcs or not groups:
            yield PathCheck('unmapped')
            return
        for group in (*groups, *instructions):
            if not group or any(ref not in self.arcs for ref in group):
                yield PathCheck('unmapped')
                return
        boundaries = frozenset(self.labels.get(name, name) for name in barriers) | set(excluded)
        hints = set(preferred)
        remaining = budget if budget is not None else len(self.arcs)
        distances = {}
        queue = []
        serial = count()
        seen = set()
        rejected = set()
        furthest = 0
        conditional = None
        forbidden_extra = frozenset(forbidden_extra)

        def enqueue(ref, index, step, state, cost, picked, extra, unknown, rewards):
            pending = []
            if index < len(groups):
                pending.append(groups[index])
            if step < len(instructions):
                pending.append(instructions[step])
            distance = 0
            for group in pending:
                if group not in distances:
                    distances[group] = self.visibility_graph.distances(group, boundaries)
                length = distances[group].get(ref)
                if length is None and cost:
                    return
                distance = max(distance, length or 0)
            priority = (prefer_known and bool(unknown), -(index + step), cost + distance, distance)
            heappush(queue, (priority, next(serial), ref, index, step, state, cost,
                             picked, extra, unknown, rewards))

        enqueue(current, 0, 0, dict(facts or {}), 0, (), (), (), ())
        while queue:
            _, _, ref, index, step, state, cost, picked, extra, unknown, rewards = heappop(queue)
            signature = (ref, index, step, state_key(state),
                         prefer_known and bool(unknown), self.reward_order(rewards) if accept else ())
            if signature in seen:
                continue
            seen.add(signature)
            if not remaining:
                yield PathCheck('limit', reached=furthest)
                return
            remaining -= 1
            if self.empty_menu(ref, state):
                target = self.menu_exits[ref]
                if target is not None and target not in boundaries:
                    enqueue(target, index, step, state, cost + 1, picked, extra, unknown, rewards)
                continue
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
                if not hit and not selected and index >= extra_after:
                    if not allow_extra or ref in forbidden_extra:
                        continue
                    extra += ((index, ref),)
            if uncertain:
                unknown += (ref,)
            if self.statements[ref].kind == 'grant' and index >= grant_after:
                rewards += (ref,)
            if hit:
                index += 1
                if index > furthest:
                    furthest = index
                    rejected.clear()
            if selected:
                step += 1
            if index == len(groups) and step == len(instructions):
                values = tuple((k, value) for k in observe
                               if (value := updated.get(k, self.defaults.get(k, UNKNOWN))) is not UNKNOWN)
                result = PathCheck('conditional' if unknown else 'matched', picked,
                                   tuple(r for _, r in extra), unknown, index, grants=rewards,
                                   values=values, stop=ref, extra_at=extra)
                if accept and not accept(result):
                    continue
                if not prefer_known or not unknown:
                    yield result
                elif conditional is None:
                    conditional = result
                continue
            if ref in stop_on and index >= stop_after:
                continue
            for target in following:
                if target is None or target in boundaries:
                    continue
                weight = 1
                if target in self.choices and target not in hints:
                    weight += len(hints)
                enqueue(target, index, step, updated, cost + weight, picked, extra, unknown, rewards)
        yield conditional or PathCheck('blocked', reached=furthest, blocked=tuple(sorted(rejected)))

    def reward_keys(self, refs):
        return frozenset(self.statements[ref].payload for ref in refs)

    def reward_order(self, refs):
        return tuple(self.statements[ref].payload for ref in refs)

    def effect(self, result):
        return result.stop, result.values, self.reward_order(result.grants)

    def prove_sequence(self, start, milestones, *, example=None, observe=(), accept=None,
                       prefer_known_supplement=True, **scope):
        """用同一组事实比较显式操作与补选，在同一停点核对状态和授予。"""
        steps = tuple(tuple(group) for group in milestones)
        if example is not None and (example.status != 'matched' or not example.stop):
            raise ValueError('补选对照需要可以重放的脚本停点')

        def matches(result):
            return ((accept is None or accept(result))
                    and (example is None or self.effect(result) == self.effect(example)))

        settings = dict(scope, observe=observe, prefer_known=True)
        settings.setdefault('budget', len(self.arcs) * (len(steps) + 1))
        validation = matches if accept is not None or example is not None else None
        exact = self.follow(start, steps, allow_extra=False, accept=validation, **settings)
        if example is not None:
            # 固定实际操作的次数和顺序，同时复查对照是否来自相同的起点和事实。
            replay = self.follow(start, steps, required=tuple((ref,) for ref in example.choices),
                                 allow_extra=False, accept=lambda result: (result.choices == example.choices
                                                                          and matches(result)), **settings)
            if replay.status != 'matched':
                status = 'different' if replay.status == 'blocked' else replay.status
                return SequenceProof(status, exact, replay)
        if exact.status == 'matched':
            if example is not None and example.extra:
                status = 'optional' if len(exact.values) == len(observe) else 'conditional'
                return SequenceProof(status, exact, example, exact)
            return SequenceProof('exact', exact, exact)
        if exact.status in ('limit', 'conditional', 'unmapped'):
            return SequenceProof(exact.status, exact, exact)

        supplemental_scope = dict(settings, prefer_known=prefer_known_supplement)
        supplemented = example or self.follow(start, steps, accept=validation, **supplemental_scope)
        if supplemented.status != 'matched':
            if supplemented.status == 'blocked' and validation is not None:
                other = self.follow(start, steps, **supplemental_scope)
                status = 'different' if other.status == 'matched' else other.status
                return SequenceProof(status, exact, other)
            return SequenceProof(supplemented.status, exact, supplemented)

        if validation is not None:
            other = self.follow(start, steps, allow_extra=False, **settings)
            if other.status == 'matched':
                status = 'different' if len(other.values) == len(observe) else 'conditional'
                return SequenceProof(status, exact, supplemented, other)
            if other.status != 'blocked':
                return SequenceProof(other.status, exact, supplemented, other)

        _, missing = supplemented.extra_at[0]
        menu = next(ref for ref in self.reverse[missing] if self.statements[ref].kind == 'menu')
        alternatives = tuple(self.arcs[menu])
        restricted = self.follow(start, steps, forbidden_extra=alternatives, accept=validation, **supplemental_scope)
        if restricted.status in ('limit', 'conditional'):
            return SequenceProof(restricted.status, exact, supplemented, restricted)
        return SequenceProof('required', exact, supplemented, restricted,
                             menu if restricted.status == 'blocked' else None, alternatives)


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
