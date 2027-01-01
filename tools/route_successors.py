"""沿已重放的菜单来路，补查同一选择在不同前史下的首个停点。"""

import ast
from collections import Counter, defaultdict, deque

from route_boundaries import source_gaps
from route_coverage import choice_tree, web_stop
from route_history import START, exact_replay, fact
from route_inputs import MenuInputs
from route_loops import classify_stops
from route_projection import arrival_proofs
from route_scripts import read_names, same_value
from route_witnesses import VOICING


def counter_bounds(flow):
    """计数越过所有比较值后只保留一个采样区间。重放仍使用实际数值。"""
    bounds = defaultdict(lambda: (0, 0))
    for stmt in flow.statements.values():
        if stmt.kind not in ('if', 'elif', 'option') or stmt.payload is None:
            continue
        for node in ast.walk(stmt.payload):
            if not isinstance(node, ast.Compare):
                continue
            for left, right in zip([node.left, *node.comparators], node.comparators):
                if isinstance(left, ast.Name) and isinstance(right, ast.Constant) and type(right.value) is int:
                    lower, upper = bounds[left.id]
                    bounds[left.id] = min(lower, right.value), max(upper, right.value)
    return bounds


class SuccessorSearch:
    def __init__(self, search):
        self.search = search
        self.flow = search.flow
        self.model = search.model
        self.targets = defaultdict(set)
        self.conditions = {}
        self.local = set()
        self.groups = defaultdict(set)
        self.entries = defaultdict(dict)
        self.region = set()
        self.bounds = counter_bounds(self.flow)
        self.samples = defaultdict(set)
        self.queue = deque()
        for choice, records in sorted(search.results.items()):
            stops = self.model.option_stops(choice)
            candidates = [stop for stop, kind in stops if kind not in ('loop', 'unresolved') and stop not in records]
            if not candidates:
                continue
            menu = next(iter(records.values()))['menu']
            inputs = MenuInputs(search, choice, search.menu_refs)
            for stop in candidates:
                check = self.model.local.follow(menu, [(choice,), (stop,)], allow_extra=False,
                                                observe=self.model.observed)
                if check.status != 'blocked' or not inputs.excluded(stop, {}):
                    self.targets[choice].add(stop)
                    self.conditions[choice, stop] = self.flow.dependencies(check.unknown)
                else:
                    self.local.add((choice, stop))
            if choice in self.targets:
                fields = inputs.fields
                upstream = inputs.upstream
                self.region.update(upstream)
                for ref in search.menu_refs & upstream.keys():
                    self.groups[ref].add(tuple(sorted(fields)))

    def sample(self, state, key):
        value = fact(self.flow.defaults, state, key)
        if type(value) is int:
            lower, upper = self.bounds[key]
            return int, min(max(value, lower - 1), upper + 1)
        return value

    def offer(self, menu, state, prefix, web):
        if menu not in self.groups:
            return
        known = self.samples[menu, web]
        samples = {(names, tuple(self.sample(state, k) for k in names)) for names in self.groups[menu]}
        if not samples <= known:
            known.update(samples)
            self.queue.append((menu, state, prefix, web))

    def seed(self, prior, paths, state):
        """相同开局前缀只执行一次。分支上的所有选择都须实际可用。"""
        first = exact_replay(self.flow, (), (), state=state, selected_only=True, observe=self.model.observed)
        if first.status != 'matched':
            return
        self.entries[self.flow.labels[START]][prior] = state
        queue = deque([(first.stop, first.state, prior, set(prior) <= self.search.catalog, choice_tree(paths))])
        while queue:
            menu, state, prefix, covered, tree = queue.popleft()
            self.offer(menu, state, prefix, covered)
            for ref, children in tree.items():
                step = exact_replay(self.flow, (ref,), self.model.barriers, start=menu,
                                    state=state, selected_only=True, observe=self.model.observed)
                if step.status != 'matched' or not step.choices:
                    continue
                path = (*prefix, ref)
                web = covered and ref in self.search.catalog
                next_menu = self.search.next_menu(START, step.stop, step.state, path, web, arrivals=self.entries)
                if next_menu:
                    queue.append((next_menu[1], next_menu[2], path, web, children))

    def expand(self, paths=(), histories=()):
        if not self.targets:
            return
        prefixes = defaultdict(set)
        for records in self.search.results.values():
            for row in records.values():
                prefixes[row['menu']].add((*row['previousRun'], *row['prefix']))
        seeds = {p for menu in self.groups for p in prefixes[menu]}
        seeds.update(paths)
        self.seed((), sorted(seeds), {VOICING: False})
        for history in sorted(set(histories)):
            ready = exact_replay(self.flow, history, (), state={VOICING: False}, end=START,
                                 selected_only=True, observe=self.model.observed)
            if ready.status != 'matched':
                continue
            changed = {k for k, v in ready.state.items() if not same_value(v, fact(self.flow.defaults, {}, k))}
            follow = {p for menu, groups in self.groups.items() if any(changed.intersection(g) for g in groups)
                      for p in prefixes[menu]}
            if follow:
                self.seed(history, sorted(follow), ready.state)

        trials = {}
        while self.queue:
            menu, state, prefix, covered = self.queue.popleft()
            for ref in self.flow.arcs[menu]:
                if ref not in self.targets and ref not in self.region:
                    continue
                after, _, uncertain = self.flow._advance(ref, state)
                if uncertain or not after:
                    continue
                step = exact_replay(self.flow, (ref,), self.model.barriers, start=menu,
                                    state=state, selected_only=True)
                if step.status != 'matched':
                    continue
                stop = self.flow.labels.get(step.stop, step.stop)
                path = (*prefix, ref)
                web = covered and ref in self.search.catalog
                if stop in self.targets.get(ref, ()):
                    key = ref, stop, web
                    if key not in trials or len(path) < len(trials[key]):
                        trials[key] = path
                self.offer(stop, step.state, path, web)
        # 采样用于发现走法，只有从开局再次重放成功的完整序列才能进入反查表。
        if trials:
            self.search.explore(trials.values())

    def expand_rounds(self, fight, suite):
        """核对交锋首轮的菜单续行及连续回应的各轮去向。"""
        for ref, arrivals in self.search.entries.items():
            self.entries[ref].update(arrivals)
        paths = list(fight.first_round_paths(self.entries, suite))
        paths.extend(fight.response_paths(suite, suite['runs']['violent']['deliveries']))
        if paths:
            self.seed((), paths, {VOICING: False})
            self.search.explore(paths)

    def entry_evidence(self, inputs, stop, fields, scopes):
        entries = inputs.entry_counts()
        if not entries:
            return
        common = inputs.common()
        if common is not None and inputs.excluded(stop, common):
            return {'entries': entries, 'facts': common}
        decisions = inputs.decision_fields(stop)
        groups = [decisions, fields]
        for scope in scopes:
            if entries.keys() & set(scope['entries']):
                groups.extend([decisions.union(scope['fields']), fields.union(scope['fields'])])
        groups.extend([fields | inputs.fields, inputs.related_fields()])
        # 选项后的菜单若可能全部隐藏，必须同时核对自动续行所需的显示条件。
        before = self.search.before_stop(inputs.choice, inputs.menus)
        menus = {dest for ref in before for dest in self.flow.arcs[ref] if dest in self.flow.menu_exits}
        for menu in sorted(menus):
            guards = self.flow.dependencies(self.flow.arcs[menu])
            groups.extend([fields | guards, inputs.fields | guards])
        for group in dict.fromkeys(map(frozenset, groups)):
            cases = inputs.cases(fields=group)
            if cases and all(inputs.excluded(stop, case) for case in cases):
                floors = {k: v for k, v in self.flow.counter_floors.items() if k in group}
                return {'entries': entries, 'fields': sorted(group), 'cases': cases, 'counterFloors': floors}

    @staticmethod
    def record_proof(item, proof):
        item['scriptEvidence'] = proof
        if item.get('alternative') == 'entry':
            item['alternative'] = 'condition'

    def refine(self, rows, archive, scopes, *, opening_scopes=()):
        """从开局独立核对入口结论。未能遍历完成时仍只保留入口范围内的证据。"""
        plans = []
        for row in rows:
            for item in row['stops']:
                evidence = item.get('entryEvidence')
                if not evidence:
                    continue
                choice = row['choice']
                inputs = MenuInputs(self.search, choice, self.search.menu_refs)
                fields = set(evidence.get('fields', evidence.get('facts', {})))
                for case in evidence.get('cases', ()):
                    fields.update(case)
                plans.append((item, fields, inputs.decision_fields(item['ref']), inputs))
        names = {key for _, fields, decisions, _ in plans for key in fields | decisions}
        histories = [(set(scope['entries']), frozenset(scope['fields'])) for scope in scopes]
        names.update(key for _, group in histories for key in group)
        names.update(key for scope in opening_scopes for key in scope['fields'])
        gaps = source_gaps(self.flow, archive, names)
        pending = []
        for item, fields, decisions, inputs in plans:
            guard = read_names(self.flow.statements[inputs.choice].payload)
            tracked = (decisions | fields) - gaps.keys()
            # 先放宽选项条件。如果仍能走到目标，再把条件与前史一起推演。
            groups = [fields - guard, fields, fields | guard, decisions]
            # 入口只用于选择需要跟踪的变量。赋值仍从开局计算，不沿用样例里的值。
            groups.extend(group for entries, group in histories
                          if entries.intersection(item['entryEvidence']['entries']))
            for group in dict.fromkeys(map(frozenset, groups)):
                if group.isdisjoint(gaps):
                    proof = inputs.successor_conflict(START, item['ref'], group, after_choice=tracked,
                                                      budget=len(self.flow.arcs))
                    if proof:
                        self.record_proof(item, proof)
                        break
            else:
                pending.append((item, inputs, tracked))
        for scope in opening_scopes:
            fields = frozenset(scope['fields'])
            if fields.isdisjoint(gaps):
                self.check_scope(pending, fields, set(scope['entries']), scope.get('matches', {}))

    def check_scope(self, pending, fields, entries, matches):
        """同一组前史只遍历一次，每个停点单独核对所有可能的菜单输入。"""
        targets = [(item, inputs, tracked) for item, inputs, tracked in pending
                   if 'scriptEvidence' not in item and entries.intersection(item['entryEvidence']['entries'])]
        if not targets:
            return
        menus = {inputs.menu for _, inputs, _ in targets}
        # 还原交付顺位的字符串组合时，只保留选择之后会读取的变量，其余按未知处理。
        names = fields
        if matches:
            names = fields.intersection(set().union(*(inputs.fields for _, inputs, _ in targets)))
        proofs = arrival_proofs(self.flow, START, fields, menus, names=names, matches=matches)
        for item, inputs, tracked in targets:
            proof = proofs.get(inputs.menu)
            if proof and all(inputs.excluded(item['ref'], case, fields=fields | tracked) for case in proof['cases']):
                extra = tracked - fields
                self.record_proof(item, dict(proof, afterChoiceFields=sorted(extra)) if extra else proof)

    def assess(self, rows, archive, checks):
        """来路证据优先。已核入口与从开局遍历的排除证据分别标明适用范围。"""
        scopes = checks['scopes']
        pending = defaultdict(dict)
        for row in rows:
            choice = row['choice']
            for item in row['stops']:
                ref = item['ref']
                if row['partialChapter']:
                    if item.get('prefixSearch') in ('limit', 'pending'):
                        inputs = MenuInputs(self.search, choice, self.search.menu_refs)
                        fields = self.flow.dependencies((choice, *item.get('unknown', ())))
                        if evidence := self.entry_evidence(inputs, ref, fields, scopes):
                            item.update(prefixSearch='entry', entryEvidence=evidence)
                    continue
                if (choice, ref) in self.local:
                    item['alternative'] = 'local'
                    continue
                if ref not in self.targets.get(choice, ()):
                    continue
                if item['status'] == 'matched' and 'prefix' in item:
                    item['alternative'] = 'web' if web_stop(item) else 'game'
                else:
                    pending[choice][ref] = item
        for ref, arrivals in self.search.entries.items():
            self.entries[ref].update(arrivals)
        fields = set()
        for choice, stops in pending.items():
            fields.update(read_names(self.flow.statements[choice].payload))
            for ref in stops:
                fields.update(self.conditions[choice, ref])
        gaps = source_gaps(self.flow, archive, fields) if archive else {}
        for choice, stops in pending.items():
            inputs = MenuInputs(self.search, choice, self.search.menu_refs, entries=self.entries)
            for ref, item in stops.items():
                fields = self.conditions[choice, ref] | read_names(self.flow.statements[choice].payload)
                if evidence := self.entry_evidence(inputs, ref, fields, scopes):
                    item['alternative'] = 'entry'
                    item['entryEvidence'] = evidence
                elif (archive and fields.isdisjoint(gaps)
                       and (proof := inputs.successor_conflict(START, ref, fields))):
                    item['alternative'] = 'condition'
                    item['scriptEvidence'] = proof
                else:
                    item['alternative'] = 'pending'
        if archive:
            self.refine(rows, archive, scopes, opening_scopes=checks['openingScopes'])
        counts = Counter(item['alternative'] for row in rows for item in row['stops']
                         if 'alternative' in item and item['alternative'] != 'local')
        return {'补查后继候选': sum(counts.values()), '补查网页实证': counts['web'],
                '补查脚本实证': counts['game'], '补查入口排除': counts['entry'],
                '补查脚本条件排除': counts['condition'], '补查后继待核': counts['pending']}


def verify_successors(flow, archive, result, expected, bound):
    """先在片尾、等待等专门核对的基础上分类，再逐对检查来路与开局条件。"""
    issues = classify_stops(flow, frozenset(result['menuReplay']['barriers']), archive, result)
    modes = {'game': '游戏来路', 'menu': '目标菜单前的网页操作', 'web': '网页来路'}
    actual = {mode: set() for mode in (*modes, 'condition')}
    required = {(choice, stop) for choice, stops in expected['condition'].items() for stop in stops}
    for row in result['reverse']:
        for item in row['stops']:
            pair = row['choice'], item['ref']
            if item['basis'] == 'replay':
                actual['game'].add(pair)
                if bound.issuperset(item.get('previousRun', ())) and bound.issuperset(item['prefix']):
                    actual['menu'].add(pair)
                if web_stop(item):
                    actual['web'].add(pair)
            elif item['basis'] in ('entry', 'condition'):
                if not any(pair[1] in expected[mode].get(pair[0], ()) for mode in modes):
                    required.add(pair)
                proof = item.get('scriptEvidence', {})
                if proof.get('start') == START and proof.get('cases'):
                    actual['condition'].add(pair)
    issues.extend({'kind': '后继停点', 'case': choice, 'reason': f'缺少到达 {stop} 的完整{label}'}
                  for mode, label in modes.items()
                  for choice, stops in expected[mode].items() for stop in stops
                  if (choice, stop) not in actual[mode])
    issues.extend({'kind': '后继停点', 'case': choice, 'reason': f'缺少从开局排除 {stop} 的条件证据'}
                  for choice, stop in sorted(required - actual['condition']))
    return issues
