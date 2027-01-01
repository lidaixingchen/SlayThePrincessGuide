"""从开局核对目标选项之前的网页操作，目标选项及其后继仍按完整游戏脚本判断。"""

from collections import Counter, defaultdict, deque
from copy import copy

from route_boundaries import source_gaps
from route_coverage import approach_choices
from route_history import CURRENT_CHAPTER, START, exact_replay
from route_inputs import MenuInputs
from route_projection import arrival_proofs
from route_rounds import FIGHT_STAGE
from route_scripts import state_key
from route_stages import MOUND_SLOTS
from route_witnesses import VOICING


def web_flow(search):
    """只截断游戏专属选项的出口。菜单仍按全部选项判定显示、禁用和自动续行。"""
    flow = copy(search.flow)
    graph = copy(search.flow.visibility_graph)
    excluded = flow.choices - search.catalog
    graph.arcs = {ref: () if ref in excluded else ends for ref, ends in graph.arcs.items()}
    graph.reverse = {dest: [ref for ref in refs if ref not in excluded] for dest, refs in graph.reverse.items()}
    flow.visibility_graph = graph
    return flow


def early_choices(search):
    for choice, records in search.results.items():
        for stop, record in records.items():
            if not search.catalog.issuperset(approach_choices(record)):
                yield (choice, stop), record


def approach_proofs(search, archive, scopes):
    """先检查连线，再逐组放宽前史。后继有任何一种可能就保留为搜索目标。"""
    web = web_flow(search)
    reached = set()
    todo = [web.labels[START]]
    while todo:
        ref = todo.pop()
        if ref and ref not in reached:
            reached.add(ref)
            todo.extend(web.visibility_graph.arcs[ref])

    proofs = {}
    targets = {}
    fields = set()
    for pair, record in early_choices(search):
        choice, stop = pair
        if record['menu'] not in reached:
            proofs[pair] = {'kind': 'structure', 'start': START, 'menu': record['menu']}
            continue
        inputs = MenuInputs(search, choice, search.menu_refs)
        decisions = frozenset(inputs.decision_fields(stop))
        targets[pair] = inputs, decisions, record['entry']
        fields.update(inputs.fields | decisions)
    plans = []
    for scope in scopes:
        matches = scope.get('matches', {})
        if 'vessels' in scope:
            matches = dict.fromkeys((CURRENT_CHAPTER, *MOUND_SLOTS), scope['vessels'])
        group = frozenset(scope['fields']).union(matches)
        plans.append((set(scope['entries']), group, matches))
        fields.update(group)
    gaps = source_gaps(search.flow, archive, fields)

    def check(pairs, group, matches):
        if not group or not pairs or not group.isdisjoint(gaps):
            return
        menus = {targets[pair][0].menu for pair in pairs}
        names = group
        if matches:
            names = group.intersection(set().union(*(targets[pair][1] for pair in pairs)))
        evidence = arrival_proofs(web, START, group, menus, names=names, matches=matches)
        for pair in pairs:
            inputs = targets[pair][0]
            proof = evidence.get(inputs.menu)
            tracked = (inputs.fields | group) - gaps.keys()
            if proof and all(inputs.excluded(pair[1], case, fields=tracked) for case in proof['cases']):
                proofs[pair] = dict(proof, kind='condition', afterChoiceFields=sorted(tracked - group))

    direct = defaultdict(list)
    for pair, (_, decisions, _) in targets.items():
        direct[decisions.difference(gaps)].append(pair)
    for group, pairs in direct.items():
        check(pairs, group, {})
    for entries, group, matches in plans:
        pairs = [pair for pair, (_, _, entry) in targets.items() if entry in entries and pair not in proofs]
        check(pairs, group, matches)
    return proofs


def web_paths(search, entry, targets, deliveries):
    """用能进入本章的网页前缀寻找更多走法。仅返回需从开局再次重放的完整选择序列。"""
    flow = search.flow
    barriers = search.model.barriers
    menus = defaultdict(set)
    for choice, stop in targets:
        menus[search.results[choice][stop]['menu']].add(choice)
    # 同一阶段可能在多个轮次反复进入。
    region = flow.visibility_graph.distances(tuple(sorted(menus)), barriers - {flow.labels[entry]})
    prefixes = {prefix for records in search.results.values() for row in records.values()
                if row['menu'] in region and search.catalog.issuperset(prefix := approach_choices(row))}
    for path in deliveries:
        index = next((i for i, ref in enumerate(path) if ref in region), len(path))
        if index < len(path) or entry == FIGHT_STAGE:
            prefixes.add(path[:index])
    observed = search.model.observed
    opening = exact_replay(flow, (), (), state={VOICING: False}, selected_only=True, observe=observed)
    if opening.status != 'matched':
        return
    queue = deque()
    seen = set()
    fields = flow.dependencies(region)
    for choice, _ in targets:
        fields.update(MenuInputs(search, choice, search.menu_refs).fields)

    def offer(prefix, menu, state):
        if menu not in region:
            return
        signature = menu, state_key({key: value for key, value in state.items() if key in fields})
        if signature not in seen:
            seen.add(signature)
            queue.append((prefix, menu, state))

    for prefix in sorted(prefixes, key=lambda path: (len(path), path)):
        trial = exact_replay(flow, prefix, (), state=opening.state, start=opening.stop,
                             selected_only=True, observe=observed)
        if trial.status == 'matched':
            offer(prefix, trial.stop, trial.state)
    pending = set(targets)
    while queue and pending and len(seen) <= len(flow.arcs):
        prefix, menu, state = queue.popleft()
        for choice in flow.arcs[menu]:
            forward = choice in search.catalog and choice in region
            if not forward and choice not in menus.get(menu, ()):
                continue
            step = exact_replay(flow, (choice,), barriers, state=state, start=menu,
                                selected_only=True, observe=observed)
            if step.status != 'matched' or not step.choices:
                continue
            stop = flow.labels.get(step.stop, step.stop)
            path = (*prefix, choice)
            if (choice, stop) in pending:
                pending.remove((choice, stop))
                yield path
            if forward:
                upcoming = search.next_menu(entry, stop, step.state, path, False)
                if upcoming:
                    offer(path, upcoming[1], upcoming[2])


def web_deliveries(fight, suite, plan):
    """在交锋样例的候选次序中轮换后续容器，首个容器仍由实际开局决定。"""
    order = suite['runs'][plan['run']]['deliveries']
    orders = [order] + [[alternate, *order] for alternate in plan['alternates']]
    for candidates in orders:
        for path, _ in fight.deliveries(suite, order=candidates):
            yield path


def expand_approaches(search, archive, scopes, deliveries):
    proofs = approach_proofs(search, archive, scopes)
    pending = defaultdict(set)
    for pair, record in early_choices(search):
        if pair not in proofs:
            pending[record['entry']].add(pair)
    if pending:
        paths = [path for path in deliveries if search.catalog.issuperset(path)]
        trials = [path for entry, pairs in pending.items() for path in web_paths(search, entry, pairs, paths)]
        if trials:
            search.explore(trials)
    return proofs


def verify_approaches(rows, bound, expected):
    """每条游戏实证都要有完整网页来路，或有从开局排除该来路的依据。"""
    counts = Counter()
    issues = []
    conditions = set()
    for row in rows:
        choice = row['choice']
        for stop in row['stops']:
            if stop['basis'] != 'replay':
                continue
            proof = stop.get('webApproach') or {}
            kind = proof.get('kind')
            if bound.issuperset(approach_choices(stop)):
                if proof:
                    issues.append({'kind': '网页来路', 'case': choice,
                                   'reason': f"通往 {stop['ref']} 的来路与排除证据冲突"})
                counts['operation' if choice in bound else 'menu'] += 1
            elif kind == 'structure' and proof.get('start') == START and proof.get('menu') == row['menu']:
                counts[kind] += 1
            elif kind == 'condition' and proof.get('start') == START and proof.get('cases'):
                counts[kind] += 1
                conditions.add((choice, stop['ref']))
            else:
                counts['pending'] += 1
                issues.append({'kind': '网页来路', 'case': choice,
                               'reason': f"到达 {stop['ref']} 前有游戏专属选择，需核对其他来路"})
    for choice, stops in expected.items():
        for stop in stops:
            if (choice, stop) not in conditions:
                issues.append({'kind': '网页来路', 'case': choice,
                               'reason': f'缺少通往 {stop} 的网页前史条件证据'})
    return {**{key: counts[key] for key in ('operation', 'menu', 'structure', 'condition', 'pending')},
            'issues': issues}
