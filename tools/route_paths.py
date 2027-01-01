"""从地图保留的真实来路逐段执行脚本，生成网页可复现的菜单和授予序列。"""

from collections import defaultdict, deque
from dataclasses import dataclass
from functools import cache

from route_history import exact_replay, fact, known_facts
from route_scripts import UNKNOWN, same_value, state_key
from route_transitions import fact_name
from route_witnesses import START, VOICING


# 周目条件在出发前核对。地下室的两个判断在第一次进章时已完成赋值。
RUN_FACTS = ('loops_finished', 'wild_encountered')
OPENING_FACTS = ('basement_1_shared_task', 'basement_1_nerves_fear')
INPUT_FACTS = {fact_name(name): name for name in (*RUN_FACTS, *OPENING_FACTS)}
DELIVERY_STOPS = ('mirror_start', 'mirror_sort')


def replay_difference(flow, ready, choices, witness, observe):
    """从首个菜单或已实走的共用前缀出发，核对完整选择、停点和当时的取值。"""
    if ready.status != 'matched':
        return f'前缀在 {ready.stop} 停止，状态 {ready.status}'
    expected = witness['stop']
    target = flow.labels.get(expected, expected)
    replay = exact_replay(flow, choices, {target}, start=ready.stop, state=ready.state, selected_only=True,
                          observe=observe)
    if (replay.status != 'matched' or tuple(replay.choices) != tuple(choices)
            or flow.labels.get(replay.stop, replay.stop) != target):
        return f'预期 {expected}，实际 {replay.stop} / {replay.status}'
    for key, value in witness['values'].items():
        if not same_value(fact(flow.defaults, replay.state, key), value):
            return f'{expected} 的 {key} 与开局重放结果不一致'


def check_trail_replays(flow, trails, vertices, result):
    """按图元顺序和周目前史配对，每条走法都要有一次完整重放或已核对的阶段事件。"""
    indexed = defaultdict(deque)
    fields = set()
    for group in ('paths', 'settlements', 'finales', 'stageTrails'):
        for index, row in enumerate(result[group]):
            if group == 'stageTrails':
                key = tuple(row['positions']), (), None
            else:
                history = None if group == 'finales' else row['history']
                key = (row['start'], *row['path']), tuple(row.get('mapPrefix', ())), history
                fields.update(row['witness'].get('values', {}))
            indexed[key].append((group, index, row))
    observe = tuple(sorted(fields))
    first = exact_replay(flow, (), (), state={VOICING: False}, selected_only=True, observe=observe)

    @cache
    def before(prefix):
        if not prefix:
            return first
        return exact_replay(flow, prefix, (), start=first.stop, state=first.state, selected_only=True,
                            observe=observe)

    issues = []
    counts = {'replayed': 0, 'stages': 0}
    screened = counts.copy()
    for index, trail in enumerate(trails):
        positions = tuple(vertices[p]['id'] for p in (trail['start'], *trail['path']))
        history = trail.get('identity', {}).get('history')
        key = positions, tuple(trail['prefix']) if history else (), history
        if not indexed[key]:
            issues.append({'kind': '地图走法', 'case': index, 'reason': '缺少对应的图元顺序与周目前史'})
            continue
        group, _, row = indexed[key].popleft()
        row.update(trailIndex=index, initialConditions=trail['unknown'])
        if group == 'stageTrails':
            mode = 'stages'
            if not row.get('stage') or not row.get('event') or not row.get('cases'):
                issues.append({'kind': '地图走法', 'case': index, 'reason': '阶段图线缺少事件用例'})
                continue
        else:
            mode = 'replayed'
            witness = row['witness']
            if witness['status'] not in ('exact', 'expanded'):
                continue
            prefix = (*witness['previousRun'], *witness['prefix'])
            choices = witness['choices']
            if not choices:
                choices, prefix = prefix, ()
            if reason := replay_difference(flow, before(prefix), choices, witness, observe):
                issues.append({'kind': '地图走法', 'case': index, 'reason': reason})
                continue
        counts[mode] += 1
        if trail['unknown']:
            screened[mode] += 1
    for rows in indexed.values():
        for group, index, _ in rows:
            issues.append({'kind': '地图走法', 'case': f'{group}[{index}]', 'reason': '缺少对应的章内走法'})
    return {**counts, 'screened': screened, 'issues': issues}


def settlement_targets(declarations, outcomes, sites):
    """按图元声明展开结算条件。相同容器也可能有不同的心与结局。"""
    by_id = {row['id']: row for row in outcomes}
    leaves = {site['chapter']: site for site in sites}
    targets = {}
    for position, record in declarations.items():
        if 'leave' in record:
            site = leaves[record['leave']]
            target = {'kind': 'empty', 'stops': (site['success'],), 'choices': tuple(site['leave'])}
        elif 'ending' in record:
            target = {'kind': 'ending', 'stops': ('credits',), 'states': [{'final_ending': record['ending']}]}
        else:
            states = []
            for key in record['outcomes']:
                outcome = by_id[key]
                state = {'current_princess': outcome['state']}
                if outcome['flag']:
                    state[outcome['flag']] = outcome['value']
                if state not in states:
                    states.append(state)
            target = {'kind': 'delivery', 'stops': DELIVERY_STOPS, 'states': states}
        targets[position] = target
    return targets


def exclusions(mapping, vertices, trail):
    return frozenset(mapping['exclude'][vertices[p]['id']] for p in trail['path']
                     if vertices[p]['id'] in mapping['exclude'])


def append_operation(model, groups, item):
    """相邻图元可分别表示具体选择和概括说明。能回到菜单时仍须保留两次。"""
    point, options = item[-2:]
    if groups and groups[-1][-2] != point:
        previous = set(groups[-1][-1])
        current = set(options)
        if previous <= current or current < previous:
            reachable = model.flow.distances(options, model.barriers)
            if not any(dest in reachable for ref in previous for dest in model.flow.arcs[ref]):
                if previous < current:
                    return
                groups.pop()
    groups.append(item)


def operation_source(trail, position):
    """连续追问或挖掘在图线上展开为多个相同图元，每次仍从同一个菜单选择。"""
    path = trail['path']
    while position and path[position - 1] == path[position]:
        position -= 1
    return path[position - 1] if position else trail.get('start')


def explicit_steps(model, trail, mapping, vertices):
    """单向路段上的操作与分岔一样，按图上的每次经过纳入显式序列。"""
    groups = []
    for position, point in enumerate(trail['path']):
        site = vertices[point]['id']
        refs = mapping['operations'].get(site, ())
        refs = tuple(ref for ref in ((refs,) if isinstance(refs, str) else refs)
                     if ref in model.flow.choices)
        previous = operation_source(trail, position)
        sources = mapping.get('departures', {}).get(site)
        for step in mapping.get('steps', {}).get(site, (refs,)):
            if sources and previous is not None:
                step = tuple(ref for ref in step if ref not in sources or sources[ref] == vertices[previous]['id'])
            if not step:
                continue
            append_operation(model, groups, (position, point, step))
    ends = tuple(model.flow.labels[name] for name in trail.get('stop', ()) if name in model.flow.labels)
    if ends:
        groups.append((len(trail['path']) - 1, trail['end'], ends))
    return groups, bool(ends)


def history_seeds(histories, suite):
    """每段选项都必须由脚本实际重开。空返既可以发生在首次，也可以发生在交付后。"""
    deliveries = tuple(dict.fromkeys(tuple(prior) for prior, _ in histories))
    leaves = tuple(tuple(row['choices']) for row in suite['leaves'])
    return {
        'delivery': [(prior,) for prior in deliveries],
        'empty': [(leave + tuple(suite['firstFlee']),) for leave in leaves]
                 + [(prior, leave) for prior in deliveries for leave in leaves],
    }


@dataclass(eq=False)
class Arrival:
    entry: str
    state: dict
    previous: tuple = ()
    prefix: tuple = ()
    trace: tuple = ()


def menu_trace(replay):
    awards = defaultdict(list)
    for event in replay.grants:
        awards[event['index']].append(event['item'])
    return [{'menu': row['ref'], 'grants': awards[index]}
            for index, row in enumerate(replay.menus[:len(replay.choices)], start=1)]


class MapPaths:
    def __init__(self, model, mapping, vertices, trails, seeds=None, rules=None):
        self.model = model
        self.flow = model.flow
        self.mapping = mapping
        self.vertices = vertices
        self.points = {row['id']: i for i, row in enumerate(vertices)}
        self.starts = {t['start']: t['entry'] for t in trails}
        self.histories = {'opening': [()], **(seeds or {})}
        self.rules = rules or {}
        self.encounters = {fact_name(name): name for name in self.flow.read if name.endswith('_encountered')}
        self.variables = {fact_name(name): name for name in self.flow.read | self.flow.defaults.keys()}
        self.voices = defaultdict(set)
        for rule in self.rules.values():
            for name, value in rule.get('set', {}).items():
                if name.endswith('Voice') and value != 'none':
                    self.voices[name].add('trait_' + value)
        self.locations = {(site['position'], ref): site['operationId']
                          for ref, sites in mapping['catalog'].items() for site in sites or ()}
        self.unbound = self.flow.choices - mapping['catalog'].keys()
        self.hints = defaultdict(list)

    @cache
    def restart(self, runs):
        if not runs:
            return Arrival(START, {VOICING: False})
        before = self.restart(runs[:-1])
        if before is None:
            return None
        replay = exact_replay(self.flow, runs[-1], self.model.barriers, state=before.state,
                              end=START, observe=self.model.observed)
        if replay.status == 'matched' and replay.stop == START:
            return Arrival(START, replay.state, before.previous + runs[-1])

    def requirements(self, points):
        checks = {}
        for p in points:
            rule = self.rules.get(self.vertices[p]['id'], {})
            for name, value in rule.get('set', {}).items():
                if INPUT_FACTS.get(name) in OPENING_FACTS:
                    checks[INPUT_FACTS[name]] = ('value', value)
            for req in rule.get('requires', ()):
                if req['name'] in INPUT_FACTS:
                    key, = req.keys() & {'value', 'min', 'max'}
                    checks[INPUT_FACTS[req['name']]] = (key, req[key])
        return tuple(sorted(checks.items()))

    def satisfies(self, state, checks):
        for name, (op, expected) in checks:
            value = fact(self.flow.defaults, state, name)
            if value is UNKNOWN:
                return False
            if op == 'value' and value != expected or op == 'min' and value < expected or op == 'max' and value > expected:
                return False
        return True

    def located_trace(self, groups, result):
        """只给图上明确经过的选择分配图元。补选保留其菜单与授予次序。"""
        extras = deque(result['extraAt'])
        index = 0
        trace = []
        for ref, record in zip(result['choices'], result['trace'], strict=True):
            if extras and extras[0] == (index, ref):
                extras.popleft()
                trace.append(record)
                continue
            _, point, options = groups[index]
            if ref not in options:
                raise ValueError(f'地图操作顺序不符：{ref} @ {point}')
            site = self.vertices[point]['id']
            operation = self.locations.get((site, ref))
            if self.mapping['catalog'].get(ref) and operation is None:
                raise ValueError(f'地图操作缺少位置：{ref} @ {site}')
            trace.append({**record, 'id': site, 'operationId': operation})
            index += 1
        if extras or index != len(groups):
            raise ValueError('重放与地图操作数量不符')
        return tuple(trace)

    def segment(self, trail):
        groups, has_end = explicit_steps(self.model, trail, self.mapping, self.vertices)
        steps = tuple(group for _, _, group in groups) if has_end else ()
        return groups[:-1], steps, exclusions(self.mapping, self.vertices, trail)

    @cache
    def prefix_segment(self, points):
        split = max(i for i, p in enumerate(points[:-1]) if p in self.starts)
        last = points[-1]
        trail = {'start': points[split], 'path': points[split + 1:], 'end': last, 'stop': self.starts[last]}
        return points[:split + 1], self.segment(trail)

    @cache
    def advance(self, before, points, checks):
        groups, steps, excluded = self.prefix_segment(points)[1]
        if not steps:
            return None
        required = checks if before.entry == START else ()
        result, replay = self.run(before, steps, excluded, required)
        if replay is not None and result['status'] in ('exact', 'expanded'):
            return self.extend(before, groups, result, replay)

    def extend(self, before, groups, result, replay):
        return Arrival(replay.stop, replay.state, before.previous, before.prefix + result['choices'],
                       before.trace + self.located_trace(groups, result))

    def arrivals(self, points, seed, checks, uncertain):
        """优先重用首条成功来路。下游受阻时按进章状态继续枚举同一前缀。"""
        if len(points) == 1:
            yield seed
            return
        prior, (groups, steps, excluded) = self.prefix_segment(points)
        if not steps:
            return
        seen = set()
        for before in self.arrivals(prior, seed, checks, uncertain):
            first = self.advance(before, points, checks)
            if first is not None:
                key = first.entry, state_key(first.state)
                if key not in seen:
                    seen.add(key)
                    yield first
            required = checks if before.entry == START else ()
            ends, scope = self.search_scope(before, steps, excluded, required)
            for path in self.flow.follow_paths(before.entry, steps, forbidden_extra=self.unbound, **scope):
                if path.status != 'matched':
                    if path.status in ('conditional', 'limit'):
                        uncertain.append({'status': path.status, 'entry': before.entry, 'reached': path.reached})
                    continue
                result, replay = self.confirm(before, path, ends)
                if replay is None:
                    uncertain.append(result)
                    continue
                key = replay.stop, state_key(replay.state)
                if key not in seen:
                    seen.add(key)
                    yield self.extend(before, groups, result, replay)

    def inputs(self, trail, uncertain=None):
        prefix = tuple(self.points[p] for p in trail['prefix'])
        start = next((i for i, p in enumerate(prefix) if self.starts.get(p) == [START]), None)
        if start is None or prefix[-1] != trail['start']:
            return
        checks = self.requirements((*prefix[start:], *trail['path']))
        run = tuple(item for item in checks if item[0] in RUN_FACTS) + tuple(
            (self.encounters[field], ('value', False)) for field in trail.get('firstVisits', ()))
        chapter = tuple(item for item in checks if item[0] in OPENING_FACTS)
        others = []
        if uncertain is None:
            uncertain = []
        for runs in self.histories.get(trail['identity']['history'], ()):
            seed = self.restart(runs)
            if seed is None or not self.satisfies(seed.state, run):
                continue
            candidates = self.arrivals(prefix[start:], seed, chapter, uncertain)
            first = next(candidates, None)
            if first is not None and first.entry in trail['entry']:
                yield first
            others.append(candidates)
        for candidates in others:
            yield from (item for item in candidates if item.entry in trail['entry'])

    def check(self, trail, *, candidates=None):
        groups, steps, excluded = self.segment(trail)
        pending = {'status': 'history'}
        uncertain = []
        if len(steps) < 2:
            return {'status': 'unmapped'}
        if candidates is None:
            candidates = self.inputs(trail, uncertain)
        for before in candidates:
            required = self.requirements(trail['path']) if before.entry == START else ()
            result, replay = self.run(before, steps, excluded, required)
            if result['status'] in ('exact', 'expanded'):
                evidence = {**result, 'values': dict(result['values']), 'entry': before.entry,
                            'prefix': before.prefix, 'previousRun': before.previous,
                            'prefixTrace': before.trace, 'trace': self.located_trace(groups, result)}
                if result['extraAt']:
                    index, choice = result['extraAt'][0]
                    menu = replay.menus[index]
                    evidence['firstSupplement'] = {
                        'index': index, 'choice': choice, 'menu': menu['ref'],
                        'visible': menu['visible'], 'unknown': menu['unknown'],
                        **self.restrict_menu(before, steps, excluded, required, index, menu['ref']),
                    }
                if result['kind'] == 'chapter':
                    self.arrival_facts(trail, evidence, replay)
                return evidence
            if pending['status'] in ('history', 'blocked') or result['status'] in ('conditional', 'limit'):
                pending = {**result, 'entry': before.entry, 'prefix': before.prefix, 'previousRun': before.previous}
        return uncertain[0] if uncertain and pending['status'] in ('history', 'blocked') else pending

    def settle(self, trail, target, *, candidates=None):
        if not target:
            return {'status': 'unmapped'}
        evidence = self.check(dict(trail, stop=target['stops']), candidates=candidates)
        if evidence['status'] not in ('exact', 'expanded'):
            return evidence
        if target['kind'] == 'empty':
            choice = evidence['choices'][-1]
            if choice not in target['choices']:
                evidence.update(status='different', difference={'expected': target['choices'], 'actual': choice})
            return evidence
        # 先重放完整图线，再独立核对实际结果，不能靠指定结算值反向挑选来路。
        states = target['states']
        values = evidence['values']
        if any(state.items() <= values.items() for state in states):
            return evidence
        pending = any(all(name not in values or values[name] == value for name, value in state.items())
                      for state in states)
        actual = {name: values.get(name) for state in states for name in state}
        evidence.update(status='conditional' if pending else 'different',
                        difference={'expected': states, 'actual': actual})
        return evidence

    def arrival_facts(self, trail, evidence, replay):
        """进章操作先停在标签。章首自动赋值和同行者初始化要等到新章首个菜单再比较。"""
        initial = self.rules.get(self.vertices[trail['end']]['id'], {}).get('set', {})
        observed = (*self.model.observed, *(self.variables[name] for name in initial if name in self.variables))
        entry = exact_replay(self.flow, (), self.model.barriers, start=replay.stop, state=replay.state,
                             observe=observed)
        if entry.status == 'terminal' and not trail.get('conditions'):
            return
        if entry.status != 'matched':
            evidence.update(status='conditional', reason=entry.status, next=entry.stop)
            return
        arrived = known_facts(self.flow.defaults, entry.state, self.model.observed)
        evidence['arrival'] = {'stop': entry.stop, 'values': arrived, 'grants': [g['item'] for g in entry.grants]}
        for name, displayed in trail.get('conditions', {}).items():
            key = self.variables.get(name)
            expected = displayed
            on_entry = name in initial
            if name.endswith('Voice'):
                if displayed == 'none':
                    voices = sorted(self.voices[name])
                    values = {voice: fact(self.flow.defaults, entry.state, voice) for voice in voices}
                    key = next((voice for voice in voices if values[voice] is True), None)
                    if not key:
                        missing = next((voice for voice in voices if values[voice] is UNKNOWN), None)
                        if missing or not voices:
                            evidence.update(status='conditional', reason=missing or name, next=entry.stop)
                            return
                        arrived.update(values)
                        continue
                    expected = False
                else:
                    key = 'trait_' + displayed
                    expected = True
                on_entry = True
            if not key:
                continue
            moment = entry if on_entry else replay
            actual = fact(self.flow.defaults, moment.state, key)
            if actual is UNKNOWN:
                evidence.update(status='conditional', reason=key, next=moment.stop)
                return
            target = arrived if on_entry else evidence['values']
            target[key] = actual
            if actual != expected:
                evidence.update(status='different', difference={'field': name, 'expected': expected,
                                'actual': actual, 'stop': moment.stop, 'variable': key})
                return

    def search_scope(self, before, steps, excluded, required):
        ends = frozenset(steps[-1])
        blocked = (self.model.barriers - ends) | excluded
        observe = tuple(dict.fromkeys((*self.model.observed, *(name for name, _ in required))))
        scope = dict(facts=before.state, excluded=blocked, stop_on=ends, observe=observe, prefer_known=True)
        if required:
            scope['accept'] = lambda p: self.satisfies(dict(p.values), required)
        return ends, scope

    @cache
    def upstream_fields(self, targets, barriers):
        return frozenset(self.flow.dependencies(self.flow.distances(targets, barriers)))

    def restrict_menu(self, before, steps, excluded, required, index, menu):
        """限制的是该菜单的补选。图上已指定的操作仍可使用同一菜单。"""
        targets = steps[index]
        start = self.flow.labels[before.entry]
        previous = steps[index - 1] if index else (start,)
        options = frozenset(self.flow.arcs[menu])
        barriers = (self.model.barriers - set(steps[-1])) | excluded
        if options.isdisjoint(targets):
            upstream = self.flow.distances(targets, barriers | {menu})
            if not any(ref in upstream for ref in previous):
                return {'restricted': 'blocked', 'method': 'graph'}

        # 逐锚点保留所有来路的共同赋值。汇合会丢失关联，只能用空集证明受阻。
        fields = self.upstream_fields(targets, barriers)
        initial = known_facts(self.flow.defaults, before.state, fields)
        inputs = ((start, tuple(sorted(initial.items()))),)
        for group in steps[:index + 1]:
            denied = excluded | options.difference(group)
            inputs = self.model.advance(inputs, group, denied, fields=fields)
            if not inputs:
                return {'restricted': 'blocked', 'method': 'facts'}

        _, scope = self.search_scope(before, steps, excluded, required)
        other = self.flow.follow(before.entry, steps, forbidden_extra=options, **scope)
        return {'restricted': other.status, 'method': 'search', 'alternative': self.model.evidence(other)}

    @cache
    def run(self, before, steps, excluded, required=()):
        ends, scope = self.search_scope(before, steps, excluded, required)
        entry = before.entry
        key = entry, steps, excluded, required
        exact = self.flow.follow(entry, steps, allow_extra=False, **scope)
        if exact.status == 'matched':
            return self.confirm(before, exact, ends)
        if exact.status != 'blocked':
            return {'status': exact.status, 'reached': exact.reached}, None
        # 其他来路的选择只能用作搜索提示，必须在本次真实状态下重新逐次通过菜单。
        for candidate in self.hints[key]:
            result, replay = self.confirm(before, candidate, ends)
            if replay is not None and self.satisfies(replay.state, required):
                return result, replay
        path = self.flow.follow(entry, steps, forbidden_extra=self.unbound, **scope)
        if path.status == 'matched':
            self.hints[key].append(path)
            return self.confirm(before, path, ends)
        if path.status == 'blocked' and self.unbound:
            other = self.flow.follow(entry, steps, **scope)
            if other.status == 'matched':
                gap = next((pair for pair in other.extra_at if pair[1] in self.unbound), None)
                if gap:
                    index, missing = gap
                    menu = next(ref for ref in self.flow.reverse[missing] if self.flow.statements[ref].kind == 'menu')
                    evidence, replay = self.confirm(before, other, ends)
                    if replay is not None:
                        check = self.restrict_menu(before, steps, excluded, required, index, menu)
                        status = 'required' if check['restricted'] == 'blocked' else 'conditional'
                        return {**evidence, **check, 'status': status, 'menu': menu,
                                'options': tuple(self.flow.arcs[menu])}, replay
            path = other
        return {'status': path.status, 'reached': path.reached, 'unknown': path.unknown}, None

    def confirm(self, before, path, ends):
        # 同一中转标签可以是本段的结算点，也可以是其他来路途中的自动跳转。
        replay = exact_replay(self.flow, path.choices, self.model.barriers | ends, state=before.state,
                              start=before.entry, observe=self.model.observed)
        stop = self.flow.labels.get(replay.stop, replay.stop)
        if replay.status != 'matched' or stop not in ends or len(replay.boundaries) != 2:
            return {'status': 'conditional', 'stop': replay.stop, 'reason': replay.status}, None
        values = known_facts(self.flow.defaults, replay.state, self.model.observed)
        values.update({key: val for key, val in replay.state.items()
                       if val is not UNKNOWN and key in self.flow.read})
        return {'status': 'expanded' if path.extra else 'exact',
                'choices': path.choices, 'extraAt': path.extra_at, 'trace': menu_trace(replay),
                'stop': replay.stop, 'kind': self.model.stop_kind(stop) or 'stage', 'values': values}, replay
