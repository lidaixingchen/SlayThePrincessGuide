"""用不补选的脚本重放核对共享章节的条件差分与实际前史。"""

import ast
from copy import copy
from dataclasses import dataclass, field
import json
from pathlib import Path

from route_scripts import UNKNOWN, state_key, truth_of
from verify_forks import chapter_boundaries


START = 'start'
MIRROR = 'mirror_start'
MIRROR_SORT = 'mirror_sort'
SETTLEMENT = 'restart_start'
DELIVERIES = 'loops_finished'
RETURNS = 'loops_destroyed'
CURRENT_CHAPTER = 'current_princess'
WITNESSES = Path(__file__).with_name('route-histories.json')
LIMITATIONS = (
    '静态执行 ScriptFlow 支持的赋值、条件、跳转、菜单和授予。',
    '前史从脚本默认状态出发，仅执行已声明的真实选择，按脚本运行结算和重开。',
    '选定路径上未解的控制条件、循环及无法定位的引用保留待核。',
)


@dataclass
class ExactReplay:
    status: str
    stop: str | None
    state: dict
    choices: list = field(default_factory=list)
    menus: list = field(default_factory=list)
    skipped_menus: list = field(default_factory=list)
    boundaries: list = field(default_factory=list)
    conditions: list = field(default_factory=list)
    grants: list = field(default_factory=list)
    detail: dict = field(default_factory=dict)

    def report(self, defaults, observe):
        return {
            'status': self.status, 'stop': self.stop, 'choices': self.choices,
            'menus': self.menus, 'skippedMenus': self.skipped_menus, 'boundaries': self.boundaries,
            'conditions': [c for c in self.conditions if any(k in c['facts'] for k in observe)],
            'grants': self.grants, 'detail': self.detail,
            'facts': known_facts(defaults, self.state, observe),
        }


def fact(defaults, state, name):
    return state.get(name, defaults.get(name, UNKNOWN))


def known_facts(defaults, state, names):
    return {key: value for key in names if (value := fact(defaults, state, key)) is not UNKNOWN}


def label_of(flow, ref):
    stmt = flow.statements.get(ref)
    return stmt.payload if stmt and stmt.kind == 'label' else ref


def condition_record(flow, ref, state, index):
    expr = flow.statements[ref].payload
    names = sorted({node.id for node in ast.walk(expr) if isinstance(node, ast.Name)}) if expr else []
    value = truth_of(expr, lambda key: fact(flow.defaults, state, key))
    return {
        'ref': ref, 'index': index, 'expression': ast.unparse(expr) if expr else None,
        'value': None if value is UNKNOWN else bool(value),
        'facts': known_facts(flow.defaults, state, names),
    }


def exact_replay(flow, choices, boundaries, *, state=None, start=START, end=None, observe=(), budget=None,
                 selected_only=False, trace=()):
    """执行明确指定的选择。耗尽后停在下一菜单或边界，也可指定一条结算路线的返回点。"""
    current = flow.labels.get(start, start)
    initial = current
    state = dict(state or {})
    result = ExactReplay('unmapped', start, state)
    for ref in choices:
        if ref not in flow.choices:
            result.detail = {'expectedChoice': ref}
            return result
    end = flow.labels.get(end, end)
    budget = budget if budget is not None else len(flow.arcs) * (len(choices) + 1)
    seen = set()
    previous_state = None
    skipped_request = None
    for _ in range(budget):
        index = len(result.choices)
        requested = choices[index] if index < len(choices) else None
        result.stop = label_of(flow, current)
        if current not in flow.arcs:
            result.status = 'unmapped'
            break
        empty = flow.empty_menu(current, result.state)
        if not empty and (current in boundaries or current in trace):
            result.boundaries.append({
                'at': result.stop, 'ref': current, 'index': index,
                'facts': known_facts(flow.defaults, result.state, observe),
            })
        if not empty and seen and (current == end or current in boundaries and not requested and end is None):
            result.status = 'matched' if not requested else 'boundary'
            break
        # 赋值会生成新的状态字典，连续对白和跳转共享同一份条件值。
        if previous_state is not result.state:
            signature = state_key(result.state)
            previous_state = result.state
        key = (current, index, signature)
        if key in seen:
            result.status = 'cycle'
            break
        if seen and current == initial and flow.statements[current].kind != 'menu':
            result.status = 'boundary'
            break
        seen.add(key)
        stmt = flow.statements[current]
        if empty:
            result.skipped_menus.append({'ref': current, 'index': index})
            # 自动续行可能回到同一菜单，在下一次展示时才允许这个选择。
            if requested in flow.arcs[current]:
                skipped_request = condition_record(flow, requested, result.state, index)
            following = (flow.menu_exits[current],)
        elif stmt.kind == 'menu':
            available = [condition_record(flow, ref, result.state, index) for ref in flow.arcs[current]
                         if not selected_only or ref == requested]
            result.menus.append({
                'ref': current, 'index': index, 'choice': requested,
                'visible': [row['ref'] for row in available if row['value'] is True],
                'unknown': [row['ref'] for row in available if row['value'] is None],
            })
            if not requested:
                result.status = 'matched' if end is None else 'menu'
                break
            selected = next((row for row in available if row['ref'] == requested), None)
            if selected is None:
                result.status = 'menu'
                break
            result.conditions.append(selected)
            if selected['value'] is not True:
                result.status = 'conditional' if selected['value'] is None else 'disabled'
                result.detail = {'condition': selected}
                break
            result.choices.append(requested)
            skipped_request = None
            following = flow.arcs[requested]
        else:
            following, result.state, uncertain = flow._advance(current, result.state, observe)
            if stmt.kind in ('if', 'elif'):
                result.conditions.append(condition_record(flow, current, result.state, index))
            if uncertain:
                result.status = 'conditional'
                result.detail = {'condition': result.conditions[-1]}
                break
            if stmt.kind == 'grant':
                result.grants.append({'ref': current, 'item': stmt.payload, 'index': index})
        if not following or following[0] is None:
            result.status = 'terminal'
            break
        current = following[0]
    else:
        result.status = 'limit'
    if len(result.choices) < len(choices):
        result.detail['expectedChoice'] = choices[len(result.choices)]
        if skipped_request and result.status in ('menu', 'terminal'):
            result.status = 'disabled'
            result.detail['condition'] = skipped_request
    return result


def first_difference(left, right):
    """按已确认的选择对齐，定位第一次不能继续相同选择或停点改动。"""
    for a in left.menus:
        if (right.status == 'disabled' and a['index'] == len(right.choices)
                and a['choice'] == right.detail.get('expectedChoice')
                and any(row['ref'] == a['ref'] and row['index'] == a['index'] for row in right.skipped_menus)):
            return {'kind': right.status, 'index': a['index'], 'fresh': a, **right.detail}
        if a['index'] >= len(right.menus):
            break
        b = right.menus[a['index']]
        if a['ref'] != b['ref']:
            return {'kind': 'menu', 'index': a['index'], 'fresh': a, 'changed': b}
        if a['choice'] in a['visible'] and a['choice'] not in b['visible']:
            return {'kind': right.status, 'index': a['index'], 'fresh': a, 'changed': b,
                    **right.detail}
    if left.stop != right.stop or left.status != right.status:
        return {'kind': 'stop', 'index': min(len(left.choices), len(right.choices)),
                'fresh': left.stop, 'changed': right.stop, **right.detail}
    return None


def first_visibility_difference(left, right):
    for a, b in zip(left.menus, right.menus):
        if a['ref'] != b['ref']:
            break
        if (a['visible'], a['unknown']) != (b['visible'], b['unknown']):
            return {'index': a['index'], 'fresh': a, 'changed': b}


def changed_conditions(left, right):
    before = {(c['index'], c['ref']): c for c in left.conditions}
    return [
        {'fresh': a, 'changed': b} for b in right.conditions
        if (a := before.get((b['index'], b['ref']))) and a['value'] != b['value']
    ]


def delivery_proof(flow, boundaries, chapter, origin, delivery, observe):
    encounter = f'{chapter}_encountered'
    result = exact_replay(flow, delivery['choices'], boundaries, end=START, observe=observe)
    steps = [row['at'] for row in result.boundaries]
    required = [f'{origin}_1_start', f'{chapter}_start', MIRROR, SETTLEMENT, START]
    pending = iter(steps[1:])
    visited = all(step in pending for step in required)
    facts = known_facts(flow.defaults, result.state, observe)
    settled = (facts.get(DELIVERIES) == 1 and facts.get(RETURNS) == 0
               and facts.get('first_mound') == delivery['vessel'])
    at_entry = next((b['facts'] for b in result.boundaries if b['at'] == f'{chapter}_start'), {})
    at_mirror = next((b['facts'] for b in result.boundaries if b['at'] == MIRROR), {})
    encountered_now = at_entry.get(encounter) is False and at_mirror.get(encounter) is True
    legal = (result.status == 'matched' and visited and settled and encountered_now
             and facts.get(encounter) is True and facts.get(f'{origin}_encountered') is True)
    result.detail.update({'orderedBoundaries': visited, 'encounterAcquired': encountered_now,
                          'settledVessel': settled, 'expectedVessel': delivery['vessel']})
    return result, legal


def delivery_state(flow, chapter, origin):
    """从真实交付到重开，保留下一轮可读取的事实。"""
    delivery = json.loads(WITNESSES.read_text(encoding='utf-8'))['deliveries'][chapter][origin]
    labels = {START, SETTLEMENT, MIRROR, f'{origin}_1_start', f'{chapter}_start'}
    boundaries = {flow.labels[name] for name in labels}
    observe = (DELIVERIES, RETURNS, 'first_mound', f'{chapter}_encountered', f'{origin}_encountered')
    result, legal = delivery_proof(flow, boundaries, chapter, origin, delivery, observe)
    if not legal:
        raise ValueError(f'{origin} → {chapter} 未完成交付及重开，{result.stop} / {result.detail}')
    return result.state


def analyze_shared_histories(flow, mapping, chart, declarations=None):
    """输出按稳定图元关联的条件差分、八种实际交付前史及各自的同序列复核。"""
    if declarations is None:
        declarations = json.loads(WITNESSES.read_text(encoding='utf-8'))
    boundaries = chapter_boundaries(flow, mapping) | {
        flow.labels[name] for names in mapping['stages'].values() for name in names
    }
    positions = {entry['id']: entry for entry in chart['vertices']}
    deliveries = declarations['deliveries']
    observe = tuple(sorted({DELIVERIES, RETURNS, CURRENT_CHAPTER, 'first_mound', 'blade_held',
                            'mound_can_attempt_flee', 'beast_cant_eaten'} | {f'{k}_encountered' for k in deliveries}
                           | {f'{origin}_encountered' for paths in deliveries.values() for origin in paths}))
    flow = copy(flow)
    flow.read = flow.read.union(observe)
    histories = {}
    for chapter, sources in deliveries.items():
        for origin, delivery in sources.items():
            histories[chapter, origin] = delivery_proof(flow, boundaries, chapter, origin, delivery, observe)

    samples = []
    for sample in declarations['samples']:
        chapter = sample['chapter']
        encounter = f'{chapter}_encountered'
        position = sample['position']
        origin = sample['origin']
        other, = deliveries[chapter].keys() - {origin}
        choices = sample['choices']
        operations = mapping['operations']
        scenes = mapping.get('scenes', {})
        binding = operations.get(position, scenes.get(position, ()))
        binding_kind = 'operation' if position in operations else 'scene' if position in scenes else 'unmapped'
        refs = (binding,) if isinstance(binding, str) else binding
        fresh = exact_replay(flow, choices, boundaries, observe=observe)
        isolated = exact_replay(flow, choices, boundaries, observe=observe, state={encounter: True})
        expected = (fresh.stop, isolated.stop) == (sample['freshStop'], sample['changedStop'])
        resolved = fresh.status == isolated.status == 'matched'
        known_position = positions.get(position, {}).get('key') == origin
        if not known_position or choices[-1] not in refs or 'unmapped' in (fresh.status, isolated.status):
            difference = 'unmapped'
        elif not resolved:
            difference = 'review'
        else:
            difference = 'matched' if expected and fresh.stop != isolated.stop else 'conflict'
        prior, legal = histories[chapter, other]
        comparison = exact_replay(flow, choices, boundaries, observe=observe, state=prior.state) if legal else None
        arrival = f'{origin}_1_start'
        entered = (comparison is not None
                   and fact(flow.defaults, prior.state, f'{origin}_encountered') is False
                   and any(row['at'] == arrival for row in comparison.boundaries))
        if comparison is None:
            context = 'unproved'
        elif not entered or comparison.status in ('conditional', 'limit', 'cycle', 'unmapped'):
            context = 'review'
        elif comparison.status == 'matched':
            context = 'matched' if comparison.stop == isolated.stop else 'conflict'
        else:
            context = 'earlier-divergence'
        samples.append({
            **sample, 'choice': choices[-1], 'differenceStatus': difference,
            'bindingKind': binding_kind,
            'historyOrigin': other, 'historyStatus': context, 'historyLegal': legal, 'originalEntryOpen': entered,
            'fresh': fresh.report(flow.defaults, observe), 'isolated': isolated.report(flow.defaults, observe),
            'firstDifference': first_difference(fresh, isolated),
            'changedConditions': changed_conditions(fresh, isolated),
            'withHistory': comparison.report(flow.defaults, observe) if comparison else None,
            'historyDifference': first_difference(fresh, comparison) if comparison else None,
            'historyConditions': changed_conditions(fresh, comparison) if comparison else [],
            'historyVisibilityDifference': first_visibility_difference(fresh, comparison) if comparison else None,
        })
    return {
        'limitations': LIMITATIONS,
        'deliveries': [
            {'chapter': chapter, 'origin': origin, 'legal': legal,
             'requestedChoices': deliveries[chapter][origin]['choices'],
             **result.report(flow.defaults, observe)}
            for (chapter, origin), (result, legal) in histories.items()
        ],
        'samples': samples,
    }
