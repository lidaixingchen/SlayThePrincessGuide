"""核对已重放入口能否满足选择至首个停点之间的条件。"""

from collections import deque

from route_history import known_facts
from route_projection import arrival_proofs, case_key, increasing_limits, initial_values
from route_scripts import UNKNOWN, read_names, state_key, truth_of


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

    def seeds(self, fields):
        keys = sorted(fields)
        defaults = initial_values(self.flow, fields)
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
        limits = increasing_limits(self.flow, guard, self.upstream)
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
        proofs = arrival_proofs(self.flow, start, fields, {self.menu}, accepts=accepts, guard=guard,
                                budget=budget, names=names)
        return proofs.get(self.menu)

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
