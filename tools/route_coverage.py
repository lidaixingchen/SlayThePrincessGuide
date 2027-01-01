"""从已到达的真实菜单扩展同屏选项，保留可由开局复现的最短反查证据。"""

import ast
from collections import defaultdict, deque

from route_history import DELIVERIES, MIRROR, MIRROR_SORT, exact_replay, fact, known_facts
from route_inputs import MenuInputs
from route_scripts import UNKNOWN, read_names, truth_of
from route_witnesses import START, VOICING


def external_operations(records):
    """只有前缀及当前选项都已绑定，才能在网页上核对外部条件预览。"""
    return {ref: row for ref, row in records.items() if row['coverage'] == 'operation'}


def web_stop(record):
    return record.get('status') == 'matched' and record.get('coverage') == 'operation' and 'prefix' in record


def approach_choices(record):
    """按实际顺序保留目标选择之前的全部操作，包括同一组内的前几步。"""
    return (*record['previousRun'], *record['prefix'], *record['choices'][:-1])


def partial_stops(stops):
    kinds = {kind for _, kind in stops}
    return 'chapter' in kinds and len(kinds) > 1


def choice_tree(sequences):
    root = {}
    for sequence in sequences:
        node = root
        for ref in sequence:
            node = node.setdefault(ref, {})
    return root


def witness_sequences(paths, bindings, entry_menus, runs):
    """共用前缀的样例只需进入队列一次。独立结局从完整交付顺序继续。"""
    for sequence in entry_menus:
        yield tuple(sequence)
    for binding in bindings:
        if binding['status'] == 'matched':
            yield (*binding['previousRun'], *binding['prefix'], *binding['choices'])
    shortest = {}
    for path in paths:
        record = path['witness']
        if record['status'] not in ('exact', 'expanded'):
            continue
        full = (*record['previousRun'], *record['prefix'], *record['choices'])
        for ref in record['choices']:
            key = (ref, record['stop'], path['history'])
            if key not in shortest or len(full) < len(shortest[key]):
                shortest[key] = full
    yield from sorted(set(shortest.values()))
    for run in runs.values():
        prefix = tuple(ref for visit in run['visits'] for ref in visit['choices'])
        yield prefix
        for ending in run['outcomes'].values():
            yield (*prefix, *ending['choices'])


class ReachableMenus:
    def __init__(self, model, catalog):
        self.model = model
        self.flow = model.flow
        self.menu_refs = frozenset(ref for ref, stmt in self.flow.statements.items() if stmt.kind == 'menu')
        self.catalog = frozenset(catalog)
        self.results = defaultdict(dict)
        self.pending = defaultdict(set)
        self.pending_stops = defaultdict(set)
        self.external = {}
        self.visited = set()
        self.entries = defaultdict(dict)
        self.first_deliveries = {}

    def explore(self, sequences):
        """每个新停点分别保留游戏可达和网页可达的前缀。未展开的状态不据此判为受阻。"""
        root = choice_tree(sequences)
        queue = deque([(START, START, {VOICING: False}, (), True, root)])
        while queue:
            entry, start, state, prefix, covered, required = queue.popleft()
            menu = self.next_menu(entry, start, state, prefix, covered)
            if not menu:
                continue
            entry, start, state = menu
            for ref in self.flow.arcs[start]:
                successors, _, uncertain = self.flow._advance(ref, state, self.model.observed)
                if uncertain:
                    self.pending[ref].add('conditional')
                    continue
                if not successors:
                    continue
                replay = exact_replay(self.flow, (ref,), self.model.barriers, state=state, start=start,
                                      observe=self.model.observed, selected_only=True)
                web = covered and ref in self.catalog
                if replay.status != 'matched':
                    self.pending[ref].add(replay.status)
                    if replay.status == 'conditional' and replay.choices:
                        self.record_external(entry, state, prefix, ref, replay, web)
                    continue
                stop = self.flow.labels.get(replay.stop, replay.stop)
                if replay.stop in (MIRROR, MIRROR_SORT) and fact(self.flow.defaults, replay.state, DELIVERIES) == 0:
                    self.first_deliveries[(*prefix, ref)] = replay.stop, replay.state
                key = (ref, stop, web)
                previous = self.results[ref].get(stop)
                # 当前选择即便只在游戏中出现，网页仍可完整重放到它所在的菜单。
                if not previous or (covered and not self.catalog.issuperset(previous['prefix'])):
                    self.results[ref][stop] = self.record(entry, state, prefix, ref, replay, stop, web)
                if key in self.visited and not required.get(ref):
                    continue
                self.visited.add(key)
                queue.append((entry, stop, replay.state, (*prefix, ref), web, required.get(ref, {})))

    def record_external(self, entry, state, prefix, ref, replay, web):
        condition = replay.detail['condition']
        expr = self.flow.statements[condition['ref']].payload
        if not isinstance(expr, ast.Attribute) or not isinstance(expr.value, ast.Name) or expr.value.id != 'persistent':
            return
        previous = self.external.get(ref)
        if previous and (previous['coverage'] != 'operation', len(previous['prefix'])) <= (not web, len(prefix)):
            return
        self.external[ref] = {
            'start': START, 'entry': entry, 'menu': replay.menus[0]['ref'], 'choice': ref,
            'previousRun': (), 'prefix': prefix, 'choices': (ref,), 'condition': condition,
            'coverage': 'operation' if web else 'prefix' if ref in self.catalog else 'unbound',
            'facts': {k: v for k, v in state.items() if v is not UNKNOWN},
            'status': 'conditional', 'stop': condition['ref'],
        }

    def next_menu(self, entry, start, state, prefix, covered, *, arrivals=None):
        seen = set()
        ref = self.flow.labels.get(start, start)
        if covered and not prefix:
            self.entries[ref][prefix] = state
        while ref in self.model.barriers:
            if self.model.stop_kind(ref) == 'ending' or ref in seen:
                return None
            seen.add(ref)
            if covered:
                self.entries[ref][prefix] = state
            if arrivals is not None:
                arrivals[ref][prefix] = state
            entry = self.model.labels[ref]
            step = exact_replay(self.flow, (), self.model.barriers, state=state, start=entry,
                                observe=self.model.observed, selected_only=True)
            if step.status != 'matched':
                return None
            state = step.state
            ref = self.flow.labels.get(step.stop, step.stop)
        if ref in self.flow.arcs and self.flow.statements[ref].kind == 'menu':
            return entry, ref, state

    def complete(self):
        """从确实进入过的章节和阶段搜索尚未覆盖的操作，再从开局重新执行找到的前缀。"""
        missing = self.flow.choices - self.catalog
        targets = self.catalog & self.flow.choices
        attempted = defaultdict(set)
        while True:
            pending = targets - external_operations(self.external).keys() - {
                ref for ref, stops in self.results.items()
                if any(row['coverage'] == 'operation' for row in stops.values())}
            paths = []
            for ref in sorted(pending):
                path = self.find(ref, missing, attempted[ref])
                if path:
                    paths.append(path)
            if not paths:
                return
            self.explore(paths)
            if not any(row['coverage'] == 'operation' for ref in pending for row in self.results.get(ref, {}).values()):
                return

    def before_stop(self, choice, menus):
        nodes = set()
        todo = [choice]
        while todo:
            ref = todo.pop()
            if ref is None or ref in nodes or ref in menus or ref in self.model.barriers:
                continue
            nodes.add(ref)
            todo.extend(self.flow.arcs[ref])
        return nodes

    def entry_conflicts(self, candidates):
        """从当前已验证的入口重新判断每个候选，不沿用前一次搜索的入口集合。"""
        return {(choice, stop): evidence for choice, stops in candidates.items() if stops
                for stop, evidence in MenuInputs(self, choice, self.menu_refs).conflicts(stops)}

    def find(self, choice, missing, attempted):
        distances = self.flow.distances((choice,), self.model.barriers)
        # 只用于复用找到该选项的搜索，最终仍对完整原始状态重放。
        inputs = self.flow.dependencies(distances)
        for start in sorted(self.entries.keys() & distances.keys(), key=lambda r: (distances[r], r)):
            for prefix, state in sorted(self.entries[start].items(), key=lambda item: len(item[0])):
                signature = start, frozenset((name, state[name]) for name in inputs & state.keys())
                if signature in attempted:
                    continue
                attempted.add(signature)
                path = self.flow.follow(start, [(choice,)], facts=state, forbidden_extra=missing,
                                        excluded=self.model.barriers, prefer_known=True,
                                        budget=len(self.flow.arcs) + len(distances),
                                        observe=self.model.observed)
                if path.status == 'matched':
                    return (*prefix, *path.choices)
                if path.status in ('limit', 'conditional'):
                    self.pending[choice].add(path.status)

    def record(self, entry, state, prefix, choice, replay, stop, web):
        values = known_facts(self.flow.defaults, replay.state, self.model.observed)
        values.update({key: value for key, value in replay.state.items()
                       if key in self.flow.read and value is not UNKNOWN})
        facts = {name: value for name, value in state.items() if value is not UNKNOWN}
        coverage = 'operation' if web else 'prefix' if choice in self.catalog else 'unbound'
        record = {'start': START, 'entry': entry, 'previousRun': (), 'prefix': prefix,
                  'facts': facts, 'menu': replay.menus[0]['ref'], 'choices': (choice,),
                  'stop': stop, 'values': values, 'grants': [g['item'] for g in replay.grants],
                  'grantRefs': [g['ref'] for g in replay.grants], 'coverage': coverage,
                  'status': 'matched', 'extra': (), 'extraAt': (), 'unknown': ()}
        if replay.skipped_menus:
            record['skippedMenus'] = [row['ref'] for row in replay.skipped_menus]
        return record


class ChoiceTargets:
    """按选项的可见条件反查赋值，只将补全后能从开局执行的走法交给报告。"""

    def __init__(self, search):
        self.search = search
        self.model = search.model
        self.flow = search.flow
        self.writes = defaultdict(set)
        for ref, stmt in self.flow.statements.items():
            if stmt.kind == 'assign':
                self.writes[stmt.payload[0]].add(ref)
        self.menus = defaultdict(dict)
        for records in search.results.values():
            for row in records.values():
                self.menus[row['menu']][row['prefix']] = row['facts']
        for entry, prefixes in search.entries.items():
            self.menus[entry].update(prefixes)

    def static_guard(self, choice):
        expr = self.flow.statements[choice].payload
        return truth_of(expr, lambda name: UNKNOWN if self.writes.get(name) or '.' in name
                        else self.flow.defaults.get(name, UNKNOWN))

    def expand(self, excluded):
        paths = []
        for choice in sorted(self.flow.choices - self.search.results.keys() - self.search.external.keys() - excluded):
            if self.static_guard(choice) is False:
                continue
            if path := self.candidate(choice):
                paths.append(path)
        if paths:
            self.search.explore(paths)

    def revisit(self, gaps):
        """把已执行过的提问插回同一菜单，再按原来的次序走到后续会面。"""
        pending = {ref: row for ref, row in gaps.items() if row['reason'] in ('history', 'limit')
                   and row['menu'] in self.menus and read_names(self.flow.statements[ref].payload)}
        if not pending:
            return
        parents = {choice: menu for menu, stmt in self.flow.statements.items() if stmt.kind == 'menu'
                   for choice in self.flow.arcs[menu]}
        # 反查记录只保留每个停点的一条证据。返回原菜单后的状态也可用于解锁后续问题。
        arrivals = defaultdict(dict)
        for ref, rows in self.search.results.items():
            for stop, row in rows.items():
                if stop in self.menus:
                    arrivals[stop][(*row['prefix'], ref)] = row['values']
        for menu, paths in self.menus.items():
            arrivals[menu].update(paths)
        opening = self.search.next_menu(START, START, {VOICING: False}, (), False)
        if not opening:
            return
        _, first, _ = opening
        arrivals[first].update(self.search.entries.get(self.flow.labels[START], {}))

        def variations(choice, gap):
            menu = gap['menu']
            entries = {self.flow.labels[name] for name in gap['entries']}
            transfers = {ref for ref, rows in self.search.results.items() if entries.intersection(rows)}
            condition = self.flow.statements[choice].payload
            names = read_names(condition)
            for base, facts in sorted(arrivals[menu].items(), key=lambda item: (len(item[0]), item[0])):
                for index in reversed(range(len(base))):
                    start = parents[base[index]]
                    for prefix, state in arrivals[start].items():
                        if prefix == base[:index]:
                            continue
                        # 进章操作可能先按前章经历设置来源，再由来源决定同行者。
                        if base[index] not in transfers:
                            changed = {name for name in names if fact(self.flow.defaults, state, name)
                                       != fact(self.flow.defaults, facts, name)}
                            if not any(truth_of(condition, lambda key: fact(self.flow.defaults, state, key)
                                                if key == name else UNKNOWN) is not False for name in changed):
                                continue
                        yield (*prefix, *base[index:], choice)
                        for pos in reversed(range(len(prefix))):
                            if parents[prefix[pos]] == start:
                                yield (*base[:index], *prefix[pos:], *base[index:], choice)
                                break

        paths = self.replay_variations(path for choice, row in pending.items() for path in variations(choice, row))
        if paths:
            self.search.explore(paths.values())

    def replay_variations(self, sequences):
        """共用选择前缀，每个菜单只展开候选要求的选项，按长度保留首条完整来路。"""
        paths = {}
        queue = deque([(START, START, {VOICING: False}, (), choice_tree(sequences))])
        while queue:
            entry, start, state, prefix, branches = queue.popleft()
            upcoming = self.search.next_menu(entry, start, state, prefix, False)
            if not upcoming:
                continue
            entry, menu, state = upcoming
            for choice in self.flow.arcs[menu]:
                if choice not in branches:
                    continue
                children = branches[choice]
                if not children and choice in paths:
                    continue
                replay = exact_replay(self.flow, (choice,), self.model.barriers, state=state, start=menu,
                                      observe=self.model.observed, selected_only=True)
                if replay.status != 'matched':
                    continue
                path = (*prefix, choice)
                if children:
                    queue.append((entry, replay.stop, replay.state, path, children))
                else:
                    paths[choice] = path
        return paths

    def candidate(self, choice):
        condition = self.flow.statements[choice].payload
        names = sorted(read_names(condition))
        last = (choice,)
        local = self.flow.distances(last, self.model.barriers)
        menu = next(ref for ref in self.flow.reverse[choice] if self.flow.statements[ref].kind == 'menu')
        # 候选从就近的已达菜单起步。按当前菜单的选项和条件规模分配搜索，超限单列。
        capacity = len(names) + len(self.flow.arcs[menu])

        def seek(required, barriers):
            upcoming = self.flow.distances(required, self.model.barriers) if required else local
            distance = self.flow.distances(last, barriers)
            budget = len(upcoming) + len(local) + max((distance.get(ref, 0) for ref in required), default=0)
            used = set()
            steps = (required, last) if required else (last,)
            for start in sorted(upcoming.keys() & self.menus.keys(), key=lambda r: (upcoming[r], r)):
                for prefix, state in sorted(self.menus[start].items(), key=lambda item: len(item[0])):
                    def lookup(name):
                        return fact(self.flow.defaults, state, name)

                    if not required and truth_of(condition, lookup) is False:
                        continue
                    key = (start, tuple(lookup(n) for n in names) if required else ())
                    if key in used:
                        continue
                    if len(used) >= capacity + len(required):
                        self.search.pending[choice].add('limit')
                        return
                    used.add(key)
                    path = self.flow.follow(start, steps, facts=state, excluded=barriers, prefer_known=True,
                                            budget=budget, observe=self.model.observed)
                    if path.status == 'matched':
                        return (*prefix, *path.choices)
                    if path.status in ('limit', 'conditional'):
                        self.search.pending[choice].add(path.status)

        for name in names:
            writes = tuple(sorted(self.writes[name] & local.keys()))
            if writes and (path := seek(writes, self.model.barriers)):
                return path
        if path := seek((), self.model.barriers):
            return path
        # 部分提问读取前一章的动作，允许从该动作之前接上，但不直接改写事实。
        for name in names:
            writes = tuple(sorted(self.writes[name]))
            if writes and (path := seek(writes, frozenset())):
                return path

    def alternate_stops(self):
        """先找网页可复现的前缀。另用全部游戏选项检查能否到达尚未绑定的结果。"""
        candidates = {}
        for choice in sorted(self.search.catalog & self.flow.choices):
            stops = self.model.option_stops(choice)
            if partial_stops(stops):
                found = self.search.results.get(choice, {})
                candidates[choice] = [stop for stop, kind in stops if kind not in ('loop', 'unresolved')
                                      and not web_stop(found.get(stop, {}))]
        conflicts = self.search.entry_conflicts(candidates)
        menus = self.search.menu_refs
        for forbidden in (self.flow.choices - self.search.catalog, frozenset()):
            paths = []
            for choice, stops in candidates.items():
                found = self.search.results.get(choice, {})
                pending = [stop for stop in stops if (choice, stop) not in conflicts
                           and (not web_stop(found.get(stop, {})) if forbidden else stop not in found)]
                if pending:
                    paths.extend(self.stop_paths(choice, pending, menus, forbidden))
            if paths:
                self.search.explore(paths)
            if not forbidden:
                break

    def stop_paths(self, choice, pending, menus, forbidden):
        barriers = self.model.barriers
        distances = self.flow.distances((choice,), barriers)
        # 同一前缀必须既能显示选项，又能在选择后满足通往该停点的分支条件。
        nodes = self.search.before_stop(choice, menus)
        inputs = self.flow.dependencies(nodes | distances.keys())
        starts = sorted(self.menus.keys() & distances.keys(), key=lambda r: (distances[r], r))
        seen = set()
        prefixes = []
        for start in starts:
            for prefix, facts in sorted(self.menus[start].items(), key=lambda item: len(item[0])):
                if forbidden.intersection(prefix):
                    continue
                signature = start, frozenset((key, facts[key]) for key in facts.keys() & inputs)
                if signature in seen:
                    continue
                seen.add(signature)
                prefixes.append((start, prefix, facts))
        for stop in pending:
            for start, prefix, facts in prefixes:
                path = self.flow.follow(start, [(choice,), (stop,)], facts=facts,
                                        excluded=barriers - {stop}, stop_on=menus, stop_after=1,
                                        budget=len(distances) + len(nodes) + distances[start], prefer_known=True,
                                        observe=self.model.observed, forbidden_extra=forbidden)
                if path.status == 'matched':
                    yield (*prefix, *path.choices)
                    break
                if path.status == 'limit':
                    self.search.pending_stops[choice].add(stop)

    def gaps(self, *, include_inputs=False, scopes=()):
        open_refs = self.flow.choices - self.search.results.keys() - self.search.external.keys()
        gaps = {}
        for ref in sorted(open_refs):
            condition = self.flow.statements[ref].payload
            menu = next(key for key in self.flow.reverse[ref] if self.flow.statements[key].kind == 'menu')
            sources = self.flow.distances((ref,), self.model.barriers).keys() & self.model.barriers
            reasons = self.search.pending.get(ref, set())
            if self.static_guard(ref) is False:
                reason = 'constant'
            elif sources and all(self.model.stop_kind(source) == 'ending' for source in sources):
                reason = 'credits'
            elif not sources:
                reason = 'entry'
            elif 'conditional' in reasons:
                reason = 'conditional'
            elif 'limit' in reasons:
                reason = 'limit'
            else:
                reason = 'history'
            gaps[ref] = {'menu': menu, 'reason': reason, 'attempts': sorted(reasons),
                         'entries': sorted(self.model.labels[source] for source in sources),
                         'guard': ast.unparse(condition) if condition else None}
            if include_inputs and reason in ('constant', 'history', 'limit', 'conditional'):
                inputs = MenuInputs(self.search, ref, self.search.menu_refs)
                if reason != 'constant' and (evidence := inputs.visibility_conflict()):
                    gaps[ref]['webEntryEvidence'] = evidence
                context = {name for scope in scopes if set(scope['entries']).intersection(gaps[ref]['entries'])
                           for name in scope['fields']}
                if evidence := inputs.script_conflict(START, context):
                    gaps[ref]['scriptEvidence'] = evidence
        return gaps
