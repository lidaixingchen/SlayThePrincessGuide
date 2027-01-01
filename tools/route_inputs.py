"""核对已重放入口能否满足选择至首个停点之间的条件。"""

import ast
from collections import deque
from functools import cache

from route_history import known_facts
from route_scripts import MENU_DEFAULTS, UNKNOWN, read_names, state_key, truth_of


def case_key(state, floors):
    """只合并后续比较等价的计数。报告保留首次到达时的实际值。"""
    if not floors:
        return state_key(state)
    return state_key({k: min(v, floors[k]) if k in floors and type(v) is int else v
                      for k, v in state.items()})


class MenuInputs:
    def __init__(self, search, choice, menus, *, entries=None):
        self.search = search
        self.flow = search.flow
        self.model = search.model
        self.choice = choice
        self.menus = menus
        self.menu = next(ref for ref in self.flow.reverse[choice] if ref in menus)
        self.graph = self.flow.visibility_graph
        self.upstream = self.graph.distances((self.menu,), self.model.barriers)
        entries = search.entries if entries is None else entries
        self.roots = {ref: entries[ref] for ref in sorted(self.upstream.keys() & entries.keys()) if entries[ref]}
        self.fields = frozenset(self.flow.dependencies(search.before_stop(choice, menus)))

    def defaults(self, fields):
        if MENU_DEFAULTS.keys() & fields:
            return {**MENU_DEFAULTS, **self.flow.defaults}
        return self.flow.defaults

    def seeds(self, fields):
        keys = sorted(fields)
        defaults = self.defaults(fields)
        for ref, paths in self.roots.items():
            for state in paths.values():
                yield ref, known_facts(defaults, state, keys)

    def entry_counts(self):
        return {self.model.labels[ref]: len(paths) for ref, paths in self.roots.items()}

    def common(self):
        """同一菜单可能返回多次。只保留每次到达都成立的事实。"""
        seeds = tuple((ref, tuple(state.items())) for ref, state in self.seeds(self.fields))
        reached = self.model.advance(seeds, (self.menu,), frozenset(), revisit=True, fields=self.fields)
        if reached:
            return dict(reached[0][1])

    def related_fields(self):
        """保留回到本菜单的阶段条件，以及改写所需事实的选项条件。"""
        loop = {self.menu}
        todo = [self.menu]
        while todo:
            for dest in self.graph.arcs[todo.pop()]:
                if dest in self.upstream and dest not in loop:
                    loop.add(dest)
                    todo.append(dest)
        fields = self.fields | self.flow.dependencies(
            ref for ref in loop if self.flow.statements[ref].kind in ('if', 'elif'))
        guards = set()
        for ref in self.upstream:
            stmt = self.flow.statements[ref]
            if stmt.kind == 'assign' and stmt.payload[0] in fields:
                for before in self.flow.reverse.get(ref, ()):
                    if before in self.flow.choices:
                        guards.update(read_names(self.flow.statements[before].payload))
        return fields | guards

    def cases(self, *, fields=None, limits=None, budget=None):
        """只合并所需事实完全相同的来路。未跟踪的变量按未知展开两侧，超限时保留待核。"""
        if fields is None:
            fields = self.related_fields()
        if budget is None:
            budget = len(self.flow.arcs)
        floors = {k: v for k, v in self.flow.counter_floors.items() if k in fields}
        queue = deque(self.seeds(fields))
        seen = set()
        cases = []
        while queue:
            ref, state = queue.popleft()
            if limits and any(isinstance(state.get(k), int) and state[k] > bound for k, bound in limits.items()):
                continue
            key = ref, case_key(state, floors)
            if key in seen:
                continue
            if len(seen) >= budget:
                return None
            seen.add(key)
            if ref == self.menu:
                cases.append(state)
            following, after, _ = self.graph._advance(ref, state)
            if state is not after:
                after = {k: v for k, v in after.items() if k in fields and v is not UNKNOWN}
            for dest in following:
                if dest in self.upstream:
                    queue.append((dest, after))
        return cases

    def increasing_limits(self, guard, upstream):
        """等式是必要条件且计数只增时，一旦超过目标值，后续回到该菜单也无法满足等式。"""
        terms = guard.values if isinstance(guard, ast.BoolOp) and isinstance(guard.op, ast.And) else (guard,)
        limits = {}
        for term in terms:
            if (isinstance(term, ast.Compare) and len(term.ops) == 1 and isinstance(term.ops[0], ast.Eq)
                    and isinstance(term.left, ast.Name) and isinstance(term.comparators[0], ast.Constant)
                    and type(term.comparators[0].value) is int):
                limits[term.left.id] = term.comparators[0].value
        for ref in upstream:
            stmt = self.flow.statements[ref]
            if stmt.kind == 'assign' and stmt.payload[0] in limits:
                name, op, delta = stmt.payload
                if op != '+=' or not isinstance(delta, ast.Constant) or type(delta.value) is not int or delta.value < 0:
                    del limits[name]
        return limits

    def visibility_conflict(self):
        """只对已从网页重放到达的入口作判断。另有前史时需重新核对。"""
        guard = self.flow.statements[self.choice].payload
        fields = frozenset(read_names(guard))
        if not fields or not self.roots:
            return
        common = self.common()
        if common is None:
            return

        def hidden(state):
            return truth_of(guard, lambda key: state.get(key, UNKNOWN)) is False

        evidence = {'entries': self.entry_counts(), 'facts': {k: v for k, v in common.items() if k in fields}}
        if hidden(common):
            return evidence
        limits = self.increasing_limits(guard, self.upstream)
        cases = self.cases(fields=fields, limits=limits)
        if cases and all(hidden(state) for state in cases):
            return {**evidence, 'cases': cases, 'limits': limits}

    def script_conflict(self, start, context):
        """从开局核对可选性。忽略的变量允许任意取值，仍有可能就保留待核。"""
        guard = self.flow.statements[self.choice].payload
        if guard is None:
            return
        fields = read_names(guard).union(context)

        def excluded(state):
            return truth_of(guard, lambda k: state.get(k, UNKNOWN)) is False

        return self.prove_arrivals(start, fields, excluded, guard=guard, names=read_names(guard))

    def successor_conflict(self, start, stop, fields, *, after_choice=(), budget=None):
        """菜单前只跟踪所需前史。选择后的新赋值可以确定去向，赋值前仍按未知处理。"""
        tracked = frozenset(fields).union(after_choice)

        def excluded(state):
            return self.excluded(stop, state, fields=tracked)

        guard = self.flow.statements[self.choice].payload
        proof = self.prove_arrivals(start, fields, excluded, guard=guard, budget=budget)
        if proof and tracked.difference(fields):
            proof['afterChoiceFields'] = sorted(tracked.difference(fields))
        return proof

    def prove_arrivals(self, start, fields, accepts, *, guard=None, budget=None, names=None):
        """沿脚本从开局遍历。所有可到达的取值组合都满足条件时才给出证据。"""
        source = self.flow.labels.get(start)
        graph = self.flow.visibility_graph
        upstream = graph.distances((self.menu,), frozenset())
        if source not in upstream:
            return
        names = sorted(fields if names is None else names)
        limits = self.increasing_limits(guard, upstream) if guard is not None else {}
        floors = {k: v for k, v in self.flow.counter_floors.items() if k in fields}
        initial = known_facts(self.defaults(fields), {}, sorted(fields))
        kept = {source, self.menu}
        for ref in upstream:
            stmt = self.flow.statements[ref]
            if stmt.kind in ('assign', 'setting') and stmt.payload[0] in fields:
                kept.add(ref)
            elif stmt.kind in ('if', 'elif', 'option') and fields.intersection(read_names(stmt.payload)):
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

        pending = deque([(source, initial)])
        seen = set()
        cases = {}
        writes = {}
        if budget is None:
            budget = len(self.flow.arcs) * (len(fields) + 1)
        while pending:
            ref, state = pending.popleft()
            key = ref, case_key(state, floors)
            if key in seen:
                continue
            if len(seen) >= budget:
                return
            seen.add(key)
            if ref == self.menu:
                if not accepts(state):
                    return
                values = {k: state[k] for k in names if k in state}
                cases[state_key(values)] = values
            stmt = self.flow.statements[ref]
            if stmt.kind in ('assign', 'setting'):
                writes.setdefault(stmt.payload[0], set()).add(ref)
            # 默认值只在开局读一次。后续赋值的结果未知时不能再退回默认值。
            arcs, after, _ = graph._advance(ref, state)
            if after is not state:
                after = {k: v for k, v in after.items() if k in fields and v is not UNKNOWN}
            if any(isinstance(after.get(k), int) and after[k] > upper for k, upper in limits.items()):
                continue
            for node in arcs:
                pending.extend((dest, after) for dest in following(node))
        if cases:
            return {'start': start, 'fields': sorted(fields), 'initial': initial, 'cases': list(cases.values()),
                    'limits': limits, 'counterFloors': floors, 'states': len(seen),
                    'writes': {k: sorted(refs) for k, refs in sorted(writes.items())}}

    def decision_fields(self, stop):
        """保留选项条件和能够改变目标可达性的分支，跳过在目标前汇合的对白。"""
        barriers = (self.model.barriers - {stop}) | self.flow.choices
        upstream = self.graph.distances((stop,), barriers)
        before = self.search.before_stop(self.choice, self.menus)
        guards = [ref for ref in before if ref in upstream and self.flow.statements[ref].kind in ('if', 'elif')
                  and any(dest not in upstream for dest in self.graph.arcs[ref])]
        return self.flow.dependencies([self.choice, *guards])

    def excluded(self, stop, facts, *, fields=None):
        """选择后仅沿自动出口推演。循环的每个计数分开检查，遇到可能的目标即保留该候选。"""
        queue = deque([(self.choice, facts)])
        seen = set()
        while queue:
            ref, state = queue.popleft()
            if ref == stop:
                return False
            if not ref or ref in self.model.barriers:
                continue
            key = ref, state_key(state)
            if key in seen:
                continue
            if len(seen) >= len(self.graph.arcs):
                # 只跟踪入口事实时，其余写入均按未知展开。放宽之后仍无通路才能排除。
                return fields is None and self.excluded(stop, facts, fields=facts.keys())
            seen.add(key)
            arcs, after, _ = self.graph._advance(ref, state)
            if fields is not None and after is not state:
                after = {k: v for k, v in after.items() if k in fields and v is not UNKNOWN}
            for dest in arcs:
                if dest not in self.flow.choices:
                    queue.append((dest, after))
        return True

    def conflicts(self, stops):
        common = self.common()
        if common is None:
            return
        counts = self.entry_counts()
        cases = None
        for stop in sorted(stops):
            if self.excluded(stop, common):
                yield stop, {'entries': counts, 'facts': common}
                continue
            if cases is None:
                cases = self.cases() or []
            if cases and all(self.excluded(stop, facts) for facts in cases):
                yield stop, {'entries': counts, 'facts': common, 'cases': cases}
