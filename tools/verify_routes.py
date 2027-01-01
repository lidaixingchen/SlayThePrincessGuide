"""将网页导出的稳定位置序列投影到本机游戏控制流，逐条复现到授予处。"""

import json
import re
import sys
from collections import Counter
from dataclasses import asdict, replace
from itertools import combinations, groupby, product
from pathlib import Path

from choices_verify import verify_conditional_coverage, verify_conditional_menus
from extract_game import GameArchive
from route_bindings import binding_issues, project_bindings
from route_boundaries import BoundaryReplay
from route_regression import regression_counts, regressions
from route_stages import MOUND_SLOTS
from route_transitions import check_transitions
from verify_forks import verify_forks
from route_scripts import UNKNOWN, ScriptFlow, PathCheck, compare_grants

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'src' / 'data'
OUTPUT = ROOT / 'artifacts' / '路线图验收' / '事件'
OPENING = {'script', 'basement_1_empty', 'basement_1_knife'}
STAGING = ('staging/variable_staging.rpy', 'staging/voice_rendering.rpy')
REPLAY_START = 'felina_fight_staging'
EXAMPLES = json.loads((ROOT / 'tools' / 'route-scenarios.json').read_text(encoding='utf-8'))


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def data(name):
    return read(DATA / (name + '.json'))


def archive_sources(game, *, include_support=False):
    archive = GameArchive(game / 'game' / 'archive.rpa')
    with archive.archive:
        return {
            file: archive.load(file).decode('utf-8-sig').splitlines()
            for file in archive.index
            if file.endswith('.rpy') and not file.startswith('tl/')
            and (include_support or file.startswith('scripts/') or file in STAGING)
        }


def scenario_sources(archive):
    sources = {Path(file).stem: lines for file, lines in archive.items() if file.startswith('scripts/')}
    for file in STAGING:
        sources[Path(file).stem] = [s if s.strip().startswith('default ') else '' for s in archive[file]]
    return sources


def script_sources(game):
    return scenario_sources(archive_sources(game))


def options(value):
    return (value,) if isinstance(value, str) else tuple(value)


def arrival(key):
    return key + '_1_start'


def verify_bindings(flow, mapping, positions):
    for category, rows in mapping.items():
        for point, link in rows.items():
            if point not in positions:
                raise ValueError(f'位置不存在 {category} / {point}')
            if category in ('entrances', 'chapters', 'stages'):
                for name in options(link):
                    label = arrival(name) if category == 'entrances' else name
                    if label not in flow.labels:
                        raise ValueError(f'{point} 缺少章节入口 {label}')
            else:
                for ref in options(link):
                    if ref not in flow.arcs:
                        raise ValueError(f'{point} 缺少脚本位置 {ref}')


def entry_menus(mapping, choices):
    result = {}
    for key in mapping['entrances'].values():
        result[key] = [
            ref for row in choices['routes']
            if row['chapter'] == key and row['step'].startswith(key + '-')
            for ref in row['picks'] if ref.split(':')[0] in OPENING
        ]
    return result


def menu_choices(menu):
    picks = [ref for ref in menu['options'] if ref not in menu.get('optional', ())]
    if menu['kind'] == 'choose':
        return [tuple(picks)] if picks else []
    if menu['kind'] in ('single', 'sequence'):
        return [(ref,) for ref in picks]
    if menu['kind'] == 'reference':
        return []
    raise ValueError(f"未识别的菜单 {menu['kind']}")


def mapped_choices(route, operations):
    return {ref for point in route['operations'] for ref in options(operations.get(point, ()))}


def required_menu(route, operations=None):
    """目标步骤的单选与顺序是必经操作，持刀分支按图上的走法选择。"""
    menus = [row for row in route['menus'] if row['step'] == 'goal-' + route['id']]
    if any(menu.get('blade') for menu in menus):
        mapped = mapped_choices(route, operations)
        allowed = {m['blade'] for m in menus if m.get('blade') and mapped.intersection(m['options'])}
        if len(allowed) != 1:
            raise ValueError(f"{route['id']} 的持刀分支未能从地图操作中确定")
        menus = [m for m in menus if not m.get('blade') or m['blade'] in allowed]
    result = [group for menu in menus for group in menu_choices(menu)]
    action = route.get('checkpoint')
    if action and action['mode'] == 'replay':
        return [(ref,) for ref in action['deliverySteps'][route['origin'] or route['key']]]
    if action:
        steps = [tuple(group) for group in action['steps']]
        if len(result) != len(steps) or any(not set(shown).issubset(group) for shown, group in zip(result, steps)):
            raise ValueError(f"{action['id']} 攻略菜单与图上操作不一致")
        return steps
    return result


def guide_paths(route, operations):
    """同一步骤内的整组替代路线择一。共用的下楼等选项不能单独确定持刀状态。"""
    mapped = mapped_choices(route, operations)
    parts = []
    for step, rows in groupby(route['menus'], key=lambda row: row['step']):
        if step.startswith('goal-'):
            continue
        menus = list(rows)
        branches = [m for m in menus if m.get('alternative') or m.get('blade')]
        if len(branches) < 2:
            parts.append([[group for menu in menus for group in menu_choices(menu)]])
            continue
        common = set.intersection(*(set(m['options']) for m in branches))
        matched = [m for m in branches if mapped.intersection(m['options']) - common]
        for menu in menus:
            if menu is branches[0]:
                parts.append([menu_choices(branch) for branch in matched or branches])
            elif menu not in branches:
                parts.append([menu_choices(menu)])
    for path in product(*parts):
        yield [group for steps in path for group in steps]


def follows_menu(choices, groups):
    remaining = iter(choices)
    return all(any(choice in group for choice in remaining) for group in groups)


def menu_variants(menus):
    """每个可选操作需要一条证据。不同菜单间的条件相关，不能要求任意组合都可达。"""
    parts = []
    for step, rows in groupby(menus, key=lambda row: row['step']):
        rows = list(rows)
        branches = [m for m in rows if m.get('alternative') or m.get('blade')]
        for index, menu in enumerate(rows):
            tag = f'{step}/{index}'
            if len(branches) > 1 and menu in branches:
                if menu is not branches[0]:
                    continue
                # 空手与持刀可能共用下楼选项，禁止用先拿刀的路径证明空手走法。
                arms = {ref for b in branches if b.get('blade') for ref in b['options']}
                parts.append([
                    (menu_choices(b), arms.difference(b['options']), tag + '/' + ','.join(b['options']))
                    for b in branches
                ])
            elif menu['kind'] == 'choose':
                variants = [([(ref,)], set(), tag + '/' + ref) for ref in menu['options']]
                if not menu_choices(menu):
                    variants.append(([], set(menu['options']), None))
                parts.append(variants)
            elif menu['kind'] != 'reference':
                for ref in menu['options']:
                    if ref in menu.get('optional', ()):
                        parts.append([([], {ref}, None), ([(ref,)], set(), tag + '/' + ref)])
                    else:
                        parts.append([([(ref,)], set(), None)])
    if not any(len(part) > 1 for part in parts):
        return
    # 每次进入小屋都能独立取刀，跨场景是否可行由脚本按顺序判定。
    for path in product(*parts):
        yield ([g for groups, _, _ in path for g in groups],
               set().union(*(excluded for _, excluded, _ in path)),
               {key for _, _, key in path if key})


def alternative_checkpoints(flow, route, mapping, primary):
    if route['key'] in ('zch1', 'ztlq', 'zfinale'):
        return primary['checkpoints']
    entry = route['origin'] or route['key']
    groups = [(flow.labels[arrival(entry)],)]
    chapters = mapping['chapters']
    groups.extend((flow.labels[chapters[p]],) for p in route['operations'] if p in chapters)
    if route['kind'] == 'replay':
        groups.extend([mirror_gates(flow), (flow.labels['mirror_sort'],), (flow.labels['restart_start'],)])
    else:
        groups.append(tuple(route['triggers']))
    return groups


def ends_with_actions(choices, groups):
    """操作面板内的连续菜单以授予位置为终点，同一项可以在不同回合重复。"""
    if len(choices) < len(groups):
        return False
    return all(ref in group for ref, group in zip(reversed(choices), reversed(groups)))


def delivery_boundary(choices):
    return next((i for i, ref in enumerate(choices) if ref.startswith(('mirror', 'begin_quiet', 'quiet'))), None)


def follows_entry(choices, entry, steps, replay):
    """进章示例接上本章菜单，覆盖从第一章到记忆授予或交付过渡的所有选择。"""
    end = delivery_boundary(choices) if replay else len(choices)
    start = len(entry)
    return (end == start + len(steps) and list(choices[:start]) == entry
            and ends_with_actions(choices[:end], steps))


def follows_delivery(choices, route):
    """交付示例按游戏菜单逐项列出，直至进入镜前或寂静。"""
    action = route.get('checkpoint')
    if not action or action['mode'] != 'replay':
        return True
    sequence = action['deliverySteps'][route['origin'] or route['key']]
    finish = delivery_boundary(choices)
    return bool(sequence) and finish is not None and ends_with_actions(choices[:finish], [(ref,) for ref in sequence])


def check_replay(flow, route, values, budget=None):
    """用实际交付的容器和结局触发它在终局的回合。"""
    context = dict(values)
    if 'current_princess' not in context:
        raise ValueError(f"{route['id']} 的交付缺少容器记录")
    context[EXAMPLES['slots'][-1]] = context['current_princess']
    action = route.get('checkpoint')
    groups = [route['triggers']]
    if action:
        if action['delivery'] != context['current_princess']:
            return PathCheck('blocked'), context
        groups.insert(0, (flow.labels[action['cue']],))
    check = flow.follow(REPLAY_START, groups, facts=context,
                        barriers={REPLAY_START, 'start'}, budget=budget)
    return check, context


def check_replay_orders(flow, actions, outcomes, replay):
    """从终局开场走到目标回合。各结局单独代入每一交付位，沿途只用攻略列出的菜单。"""
    slots = EXAMPLES['slots']
    assignments = {}
    for action in actions:
        if action['mode'] != 'replay':
            continue
        for outcome in action['outcomes']:
            if outcome in assignments:
                raise ValueError(f'{outcome} 有多条回放记录')
            assignments[outcome] = action
    if assignments.keys() != {o['id'] for o in outcomes}:
        raise ValueError('终局回放与周目交付结果未一一对应')
    opening = [(ref,) for ref in replay['opening']]
    advance = tuple(replay['advance'])
    skipped = replay['skipIfFirst']
    records = []
    for outcome in outcomes:
        action = assignments[outcome['id']]
        grants = tuple(action['grants'])
        cue = flow.labels[action['cue']]
        others = [value for value in EXAMPLES['ordinary']
                  if value not in (outcome['key'], outcome['origins'][0])]
        for position in range(len(slots)):
            vessels = others[:len(slots) - 1]
            vessels.insert(position, outcome['state'])
            facts = dict(zip(slots, vessels, strict=True))
            facts['first_princess'] = skipped if vessels[0] == skipped else 'gentle'
            if outcome['flag']:
                facts[outcome['flag']] = outcome['value']
            number = len(slots) - position
            blocked = position == 0 and outcome['state'] == skipped
            groups = [(flow.labels[REPLAY_START],)] * number
            if blocked:
                groups.append((flow.labels['felina_fight_intermission'],))
            else:
                groups.extend([(cue,), grants])
            menu = opening + [advance] * (number - 1)
            result = flow.follow('felina_start', groups, facts=facts, required=menu,
                                 preferred=(*replay['opening'], *advance), barriers={'start'},
                                 stop_on=(*grants, cue) if blocked else grants)
            if result.status != 'matched' or len(result.choices) != len(menu):
                raise ValueError(f"{outcome['id']} 第 {position + 1} 位的回放选项或出场顺序不符")
            records.append({'outcome': outcome['id'], 'action': action['id'], 'order': position + 1,
                            'round': None if blocked else number, 'facts': facts, 'choices': result.choices,
                            'grants': result.grants})
    return records


def check_alternatives(flow, route, row, mapping, others):
    """主路线遵循地图。备选路线可走不同的中间动作，仍须经过同一个入口并获得同一目标。"""
    if row['status'] != 'matched':
        return None
    paths = list(menu_variants(route['menus']))
    if not paths:
        return None
    primary = row.get('deliveryPath', row)
    replay = route['kind'] == 'replay'
    goals = set(route['triggers'])
    samples = [(route['id'], primary['choices'])]
    if replay:
        samples.extend((item['site'],item['deliveryPath']['choices'])
                       for item in row.get('variants', ()) if item['status'] == 'matched')
    identical = {ref: tuple(group) for group in route.get('aliases', ()) for ref in group}
    paths = [([identical.get(group[0], group) if len(group) == 1 else group for group in required],
              excluded, keys) for required, excluded, keys in paths]
    for other in others:
        if other['start'] != primary['start'] or other['facts'] != primary['facts']:
            continue
        if replay:
            if other['kind'] != 'delivery':
                continue
            final, _ = check_replay(flow, route, other['values'])
            if final.status != 'matched':
                continue
        elif not goals.intersection(other['grants']):
            continue
        samples.append((other['id'], other['choices']))
    groups = alternative_checkpoints(flow, route, mapping, primary)
    barriers = {'start', 'restart_start', 'mirror_start', 'caught_start'}
    if replay or route['kind'] == 'delivery':
        barriers.difference_update({'mirror_start', 'restart_start'})
    pending = set().union(*(keys for _, _, keys in paths))
    covered = {}
    # 先复用相同入口的完整脚本记录，余下的操作才需要另行搜索。
    for required, excluded, keys in paths:
        for name, choices in samples:
            if not excluded.intersection(choices) and follows_menu(choices, required):
                covered.update({key: name for key in pending.intersection(keys)})
                pending.difference_update(keys)
                break
    witnesses = []
    for required, excluded, keys in paths:
        if not pending.intersection(keys):
            continue
        result = flow.follow(primary['start'], groups, facts=primary['facts'], barriers=barriers,
                             required=required, excluded=excluded, preferred=primary['choices'],
                             observe=tuple(k for k, _ in primary.get('values', ())))
        if result.status != 'matched':
            continue
        witness = {'choices': result.choices, 'grants': result.grants}
        if replay:
            final, context = check_replay(flow, route, result.values)
            if final.status != 'matched':
                continue
            witness['replay'] = {'facts': context, 'choices': final.choices, 'grants': final.grants}
        covered.update({key: len(witnesses) for key in pending.intersection(keys)})
        pending.difference_update(keys)
        witnesses.append(witness)
    return {'covered': dict(sorted(covered.items())), 'missing': sorted(pending), 'paths': witnesses}


def check_action_binding(route, mapping):
    if not route.get('actionBinding'):
        return
    if not any(route['point'] in mapping[key] for key in ('operations', 'terminals')):
        raise ValueError(f"{route['id']} 缺少动作绑定 {route['point']}")


def check_mirror_boundary(flow, start, facts):
    """从同一新世界片段出发，分别验证可获得和互斥的成就。"""
    threshold = EXAMPLES['cruelReplies']
    results = []
    for count in (*range(threshold + 1), None):
        outcomes = {}
        for goal in ('ACH_END_SLAY', 'ACH_END_SLAY_ALT'):
            inputs = {**facts, 'mirror_n_cruel_count': count if count is not None else UNKNOWN}
            check = flow.follow(start, [flow.grants[goal]], facts=inputs, barriers={'credits'})
            if count is None:
                expected = 'conditional'
            else:
                alternate = goal == 'ACH_END_SLAY_ALT'
                expected = 'matched' if alternate == (count >= threshold) else 'blocked'
            if check.status != expected:
                raise ValueError(f'镜前残酷回应 {count} 次 / {goal} 应为 {expected}，得到 {check.status}')
            outcomes[goal] = {'conditional': 'unknown', 'matched': 'satisfied', 'blocked': 'conflict'}[expected]
        results.append({'count': count, 'outcomes': outcomes})
    return results


def action_outcomes(flow, sample):
    """从同一受伤状态出发，记录授予和改道两个出口中先到达的一个。"""
    grants = set(flow.grants[sample['award']])
    targets = (flow.labels[sample['detour']], *sorted(grants))
    results = []
    for seen in (True, False, None):
        facts = {**sample['facts'], sample['previous']: UNKNOWN if seen is None else seen}
        check = flow.follow(sample['start'], [targets], facts=facts)
        if check.status == 'matched':
            awarded = bool(grants.intersection(check.grants))
            outcomes = {sample['granted']: 'complete' if awarded else 'conflict',
                        sample['captured']: 'conflict' if awarded else 'complete'}
        elif check.status == 'conditional':
            outcomes = {sample['granted']: 'unknown', sample['captured']: 'unknown'}
        else:
            raise ValueError(f"受伤反击路径未到达任一出口 {seen} / {check.status}")
        results.append({'seen': seen, 'outcomes': outcomes})
    return results


def align_opening(groups, opening):
    """按地图顺序对齐第一章的菜单，在相邻的已知操作之间补入攻略列出的步骤。"""
    merged = []
    cursor = 0
    for group in groups:
        match = next((i for i in range(cursor, len(opening)) if opening[i] in group), None)
        if match is None:
            merged.append(group)
            continue
        merged.extend((ref,) for ref in opening[cursor:match + 1])
        cursor = match + 1
    merged.extend((ref,) for ref in opening[cursor:])
    return merged


def project_route(flow, route, mapping, entries):
    """每个位置只需绑定一次，跨目标复用。重复经过同一操作必须重复执行。"""
    groups = []
    excluded = set()
    visited = []
    for point in route['operations']:
        if point in mapping['exclude']:
            excluded.update(options(mapping['exclude'][point]))
        if point in mapping['operations']:
            groups.append(options(mapping['operations'][point]))
        if point in mapping['entrances']:
            key = mapping['entrances'][point]
            visited.append(key)
            groups = align_opening(groups, entries[key])
            groups.append((flow.labels[arrival(key)],))
        if point in mapping['chapters']:
            groups.append((flow.labels[mapping['chapters'][point]],))
    if route['key'] not in ('zch1', 'ztlq', 'zfinale'):
        expected = route['origin'] or route['key']
        if visited != [expected]:
            raise ValueError(f"{route['id']} 地图入口 {visited} 与所选入口 {expected} 不符")
    return groups, excluded


def verify_rewards(flow, blocks, pairs):
    proven = set()
    count = 0
    for group in blocks:
        for a, b in combinations(group, 2):
            if a[0].startswith('ACH_') == b[0].startswith('ACH_'):
                continue
            first, second = (f'{file}:{line}' for _, file, line in (a, b))
            if compare_grants(flow, first, second) != 'together':
                raise ValueError(f'两次授予之间有未决分支 {first} / {second}')
            proven.add(frozenset((a[0], b[0])))
            count += 1
    results = []
    for pair in pairs:
        memory, award = pair['memory'], pair['achievement']
        same_block = frozenset((memory, award)) in proven
        linked = [(a, b) for a in flow.grants[memory] for b in flow.grants[award]
                  if compare_grants(flow, a, b) == 'together']
        results.append({**pair, 'sameBlock': same_block, 'linked': linked})
    return count, results


def insert_reward(flow, groups, targets, barriers):
    """地图终点可能是转场后的章标题。只有反向可达时，才将授予放在转场之前。"""
    boundaries = frozenset(flow.labels[name] for name in barriers)
    before = flow.distances(targets, boundaries)
    index = len(groups)
    while index:
        group = groups[index - 1]
        if any(ref in before for ref in group):
            break
        following = flow.distances(group, boundaries)
        if not any(ref in following for ref in targets):
            break
        index -= 1
    groups.insert(index, targets)


def mirror_gates(flow):
    file = flow.labels['mirror_sort'].split(':')[0] + ':'
    return tuple(s.ref for s in flow.statements.values() if s.kind == 'jump'
                 and not s.ref.startswith(file) and flow.labels.get(s.payload, '').startswith(file))


def finale(flow, route, conditions):
    slots = EXAMPLES['slots']
    count = len(slots)
    source = route['triggers'][0].split(':')[0]
    vessels = list(EXAMPLES['ordinary'])
    stranger = 'strangerFirstVessel' in conditions or source == 'felina_cabin_strange'
    facts = {'first_princess': 'stranger' if stranger else 'gentle'}
    if stranger:
        vessels[0] = 'stranger'
    if 'cruelAtLeastLimit' in conditions:
        facts['mirror_n_cruel_count'] = EXAMPLES['cruelReplies']
    groups = []
    if source == 'felina_violence':
        vessels = []
        facts['first_princess'] = 'harsh'
        for key, ref in EXAMPLES['resistance']:
            vessels.append(key)
            name, _, value = flow.statements[ref].payload
            facts[name] = value.value
        groups.extend([(flow.labels['felina_violence_join'],)] * count)
    elif source != 'felina_start':
        groups.extend([(flow.labels['felina_fight_staging'],)] * count)
        if source not in ('felina_fight_0_staging', 'felina_fight_1'):
            groups.append((flow.labels['felina_fight_intermission'],))
            cabin = 'felina_cabin_strange_start' if stranger else 'felina_cabin_start'
            groups.append((flow.labels[cabin],))
    facts.update(zip(slots, vessels, strict=True))
    return facts, groups


def interlude(flow, route, site):
    script = route['triggers'][0].split(':')[0]
    if script == 'mirror':
        stage = site.get('deliveryStage', len(EXAMPLES['slots']))
        visits = []
        if route['site'] in ('mirror-final-end', 'mirror-questions'):
            visits = [(flow.labels['mirror_final_menu'],)] * (flow.defaults['mirror_countdown'] - 1)
        return 'mirror_n_wipe', {'loops_finished': stage - 1}, visits
    if script == 'caught':
        return 'caught_start', {'loops_destroyed': site['count'] - 1}, []
    if script == 'script':
        return 'start', {'loops_finished': 1}, []
    return {'begin_quiet': 'begin_quiet', 'quiet_1': 'quiet_1_start'}[script], {}, []


def check_route(flow, route, mapping, entries, sites, *, budget=None, delivery=None, proof=None):
    goal = route['id']
    targets = tuple(route['triggers'])
    if not targets or not set(targets).issubset(flow.grants[goal]):
        raise ValueError(f'{goal} 授予位置与脚本不符 {targets}')
    check_action_binding(route, mapping)
    groups, excluded = project_route(flow, route, mapping, entries)
    key = route['key']
    kind = route['kind']
    if kind == 'global':
        return PathCheck('global'), [targets], None, {}
    site = sites.get(route['site'], {})
    action = route.get('checkpoint')
    conditions = (action or site).get('conditions', [])
    start = 'start'
    later = 'afterFirstDelivery' in conditions or (kind == 'replay' and 'ordinaryFirstVessel' in conditions)
    facts = {'loops_finished': 1} if later else {}
    counter = EXAMPLES['counter']
    if route.get('point') == counter['granted']:
        facts[counter['previous']] = True
    barriers = {'start', 'restart_start', 'mirror_start', 'caught_start'}
    observe = ()
    if key == 'ztlq':
        start, facts, phases = interlude(flow, route, site)
        groups = phases + groups
    elif key == 'zfinale':
        start = 'mirror_n_wipe'
        facts, phases = finale(flow, route, conditions)
        slots = EXAMPLES['slots']
        facts.update(loops_finished=len(slots) - 1, current_princess=facts[slots[-1]])
        groups = [(flow.labels['felina_start'],)] + phases + groups
    elif kind in ('delivery', 'replay'):
        barriers.difference_update({'restart_start', 'mirror_start'})
        observe = tuple(sorted(k for k in flow.read if k.endswith('_end'))) + ('current_princess',)
        groups.extend([mirror_gates(flow), (flow.labels['mirror_sort'],), (flow.labels['restart_start'],)])
    for sequence in EXAMPLES['steps'].get(route['site'], []):
        if isinstance(sequence, str):
            groups.append((sequence,))
        else:
            groups.extend([(sequence['repeat'],)] * sequence['count'])
    if route.get('actionBinding') and route['point'] in mapping['terminals']:
        groups.append(options(mapping['terminals'][route['point']]))
    preferred = {ref for menu in route['menus'] for ref in menu['options']}
    required = required_menu(route, mapping['operations'])
    if action and kind != 'replay':
        groups.append(targets)
    elif kind != 'replay':
        insert_reward(flow, groups, targets, barriers)
    paths = guide_paths(route, mapping['operations'])
    entry = route.get('entry')
    if proof is None:
        proof = {}
    result = PathCheck('blocked')
    for guide in paths:
        if entry and not follows_menu(entry, guide):
            continue
        menus = ([(ref,) for ref in entry] if entry else guide) + required
        proof['guide'] = guide
        if (delivery and not later and follows_menu(delivery[1].choices, menus)
                and (not entry or follows_entry(delivery[1].choices, entry, required, True))
                and follows_delivery(delivery[1].choices, route)
                and (not action or dict(delivery[1].values).get('current_princess') == action['delivery'])):
            proof['delivery'] = delivery[0]['id']
            result = delivery[1]
            break
        result = flow.follow(start, groups, facts=facts, barriers=barriers, excluded=excluded,
                             stop_on=targets if action else (),
                             required=menus, preferred=preferred, observe=observe, budget=budget)
        if result.status == 'matched':
            break
    if entry and result.status == 'matched':
        if not follows_entry(result.choices, entry, required, kind == 'replay'):
            raise ValueError(f"{action['id']} 的进章示例与实际菜单顺序不符")
        proof['entry'] = entry
    if (action and kind != 'replay' and result.status == 'matched'
            and not ends_with_actions(result.choices, required)):
        raise ValueError(f"{action['id']} 的菜单未连续抵达授予位置")
    if kind != 'replay' or result.status not in ('matched', 'conditional'):
        return result, groups, start, facts
    if not follows_delivery(result.choices, route):
        raise ValueError(f"{action['id']} 的交付示例与实际菜单顺序不符")
    proof['deliveryPath'] = {
        'start': start, 'facts': facts, 'checkpoints': groups, **asdict(result),
    }
    check, context = check_replay(flow, route, result.values, budget)
    if result.unknown and check.status == 'matched':
        check = replace(check, status='conditional', unknown=result.unknown)
    return check, ([(flow.labels[action['cue']],)] if action else []) + [targets], REPLAY_START, context


def check_global(flow, gallery, groups, endings):
    """检查全局成就的清单范围与片尾实际条件。"""
    seen = {}
    active = {}
    for line in gallery:
        if match := re.match(r'\s*gallery_(\w+)\s*=\s*GalleryParent\(\s*(\d+)', line):
            seen[match[1]] = int(match[2])
        if match := re.match(r'\s*(\w+)\.append\(gallery_(\w+)\)', line):
            active[match[2]] = match[1]
    expected = {group['key']: len(group['cells']) for group in groups}
    if expected != seen or set(active) != set(expected):
        raise ValueError('画廊条目与游戏注册的章节或容量不符')
    before = int(flow.grants['ACH_GALLERY_FIXED'][0].split(':')[-1])
    source = '\n'.join(gallery[:before - 1])
    for name in set(active.values()):
        for test in (name + '[routeIndex]', name + '[routeIndex].items[itemIndex]'):
            pattern = r'if\s+not\s+' + re.escape(test) + r'\.get_flag\(\):\s+return'
            if not re.search(pattern, source):
                raise ValueError(f'{name} 缺少画廊完成条件')
    for ending in endings:
        tested = flow.follow('credits', [flow.grants['ACH_CREDITS']], facts={'final_ending': ending['result']})
        if tested.status != 'matched':
            raise ValueError(f"{ending['result']} 未通过正常片尾条件")
    return {'画廊组数': len(seen), '画廊格位': sum(seen.values()), '正常片尾': len(endings)}


def verify_wait_routes(scripts, rows, runs, case):
    """把地图目标的章节内选择接到各条首次交付来路，核对退出、重启和授予位置。"""
    grant = case['grant']
    targets = [row for row in rows if row['id'] == grant]
    if not targets:
        raise ValueError(f'{grant} 缺少等待成就的地图目标')
    replay = BoundaryReplay(scripts, case.get('profile'))
    for row in targets:
        choices = row['choices']
        destination = case['returns'].get(choices[-1]) if choices else None
        if (row['status'] not in ('matched', 'conditional') or not destination
                or (row['status'] == 'conditional' and not row['unknown'])
                or row['stop'] not in row['grants']):
            raise ValueError(f'{grant} 需要核对等待选项与地图授予位置')
        paths = {}
        for name, run in runs.items():
            visit = run['visits'][0]
            if not visit['after'][MOUND_SLOTS[0]]:
                continue
            # 从实际首轮选择走到章节入口，后面的会面对话由成就走法接续。
            entry = replay.follow(visit['choices'], end=row['start'])
            if entry.status not in ('matched', 'boundary') or entry.stop != row['start']:
                raise ValueError(f"{grant} 在 {name} 没有抵达 {row['start']}")
            prefix = tuple(entry.choices)
            if prefix in paths:
                continue
            proof = replay.wait((*prefix, *choices), destination, case)
            if (not proof or proof['grant'] != row['stop']
                    or not set(row['unknown']).issubset(proof['resumedAt'])):
                raise ValueError(f'{grant} 在 {name} 的重启条件、成就或返回菜单与目标不符')
            paths[prefix] = {'run': name, 'prefix': prefix, **proof}
        if not paths:
            raise ValueError(f'{grant} 缺少从开局到首次交付的来路')
        row.update(status='resumed', unknown=[], continuations=list(paths.values()))


def check_results(rows, pairs):
    failed = [f"{r['id']}/{r['origin']} {r['status']}" for r in rows
              if r['status'] not in ('matched', 'global')
              and not (r['status'] == 'resumed' and r.get('continuations') and not r['unknown']
                       and all(p['grant'] == r['stop'] and p['resumedAt'] for p in r['continuations']))]
    failed.extend(f"{r['id']}/{r['origin']} 场景操作 {action['site']} / {action['status']}"
                  for r in rows for action in r.get('variants', ()) if action['status'] != 'matched')
    failed.extend(f"{r['id']}/{r['origin']} 备选动作 {action['point']} / {action['status']}"
                  for r in rows for action in r.get('alternateActions', ()) if action['status'] != 'matched')
    failed.extend(f"{r['id']}/{r['origin']} 缺少备选走法的证据 {option}"
                  for r in rows if r.get('alternatives') for option in r['alternatives']['missing'])
    failed.extend(f"{p['memory']} / {p['achievement']} 缺少同次授予依据"
                  for p in pairs if p['simultaneous'] and not (p['linked'] or p['witnessed']))
    failed.extend(f"{p['memory']} / {p['achievement']} 标为互斥但存在同次获得的路径"
                  for p in pairs if p['relation'] == 'exclusive' and (p['linked'] or p['witnessed']))
    if failed:
        raise ValueError('请核对以下脚本路径\n' + '\n'.join(failed))


def render_report(folder, summary, rows, pairs):
    counts = summary['对照结果']
    details = [
        '# 路线图与本机游戏脚本对照', '',
        f"从 {summary['剧情脚本']} 个剧情脚本读取 {summary['标签']} 个标签和 "
        f"{summary['菜单选项']:,} 个菜单选项，按地图上的 {summary['绑定位置']} 个稳定位置对照。"
        f"共检验 {len(rows)} 个目标与入口组合。", '',
        '| 检查结果 | 组合数 | 依据 |', '| --- | ---: | --- |',
        f"| 脚本中找到路径 | {counts['matched']} | 指定入口和图上已绑定的操作按顺序可达，抵达对应授予语句 |",
        f"| 跨启动授予 | {counts['resumed']} | 从开局重放首次交付和等待，核对读档后授予、清理和返回菜单 |",
        f"| 依赖运行时状态 | {counts['conditional']} | 需要确认持久化记录或平台条件 |",
        f"| 全局清单 | {counts['global']} | {summary['画廊格位']} 格记忆和 {summary['正常片尾']} 种正常片尾 |",
        f"| 尚待定位或搜索 | {sum(counts[k] for k in ('blocked','unmapped','limit'))} | 见下方差异 |", '',
        '## 如何理解结果', '',
        f"脚本检查要求地图与攻略各自的操作按顺序出现，覆盖 {summary['前置菜单组合']} 个带前置菜单的组合、"
        f"{summary['目标菜单组合']} 个带目标菜单的组合和 {summary['动作终点组合']} 个具体动作终点。三类可以重叠。"
        '整组分支择一，重复选择按次数核对。只允许补充沿途对话和未指定的选择。', '',
        f"检查 {summary['备选菜单组合']} 个有备选菜单的组合，"
        f"为 {summary['有据备选']} 个备选操作或整组走法找到证据，另有 {summary['待核备选']} 个待核对。"
        '每个备选都要能经过所选入口并达成目标，不要求不同菜单的选项能够任意组合。', '',
        f"另按地图逐条验证 {summary['备选动作路径']} 条备选动作路径。"
        f"受伤后反击检查本轮到过荒野、尚未到过、记录不全共 {summary['反击状态']} 种状态。"
        f"镜前回应检查 {summary['镜前状态']} 种状态。终局使用样例周目，"
        f"{summary['跨阶段组合']} 条回放路线按交付时的容器与结局核对后续回合。"
        '静态路径无法证明个人存档或平台已解锁。', '',
        f"场景内操作覆盖 {summary['场景目标']} 个目标，共 {summary['场景操作走法']} 种入口与操作组合。"
        f"其中 {summary['进章示例']} 种组合从本轮第一章开始逐个选择核对。"
        '交付示例核对进入镜前或寂静之前的连续菜单，终局回放核对实际交付形态、对应回合与授予行。'
        '图中位置、操作和来源见[事件核对](事件核对.json)。', '',
        f"将 {summary['交付结局']} 种交付结局分别放入每个顺位，共核对 {summary['回放顺位']} 个终局样例。"
        f"其中 {summary['跳过回放']} 个样例在首位交付陌生人，直接进入回合间场景。"
        '每个样例都从终局对话开始，沿途只使用界面列出的选项。', '',
        '## 跨启动条件与核对结果', '',
    ]
    for row in rows:
        if row['alternatives']:
            details.extend(f"- {row['id']} {row['origin']} · 待核备选 · {option}"
                           for option in row['alternatives']['missing'])
        if row['status'] in ('global', 'matched'):
            continue
        if row['status'] == 'resumed':
            details.append(f"- {row['id']} · 已从 {len(row['continuations'])} 条首次交付来路复验。"
                           f"按 PC 启动逻辑在内存中选档，读回专用存档后抵达授予行 `{row['stop']}`。"
                           "仅有快速存档时核对到选档，后续由存档内容决定。")
            continue
        pending = row['checkpoints'][row['reached']:row['reached']+1]
        reason = ', '.join(row['unknown']) or str(pending)
        details.append(f"- {row['id']} {row['origin']} · {row['status']} · {reason}")
    simultaneous = [p for p in pairs if p['simultaneous']]
    guarded = [p for p in simultaneous if not p['linked']]
    relations = Counter(p['relation'] for p in pairs)
    delivered = sum(p['relation'] == 'delivery' for p in simultaneous)
    details.extend([
        '', '## 收集联动', '',
        f"共对照 {len(pairs)} 对记忆与成就。其中同一操作 {relations['together']} 对、互斥 {relations['exclusive']} 对、"
        f"同路线 {relations['route']} 对、交付时核对 {relations['delivery']} 对。", '',
        f"同次可得的 {len(simultaneous)} 对包含交付时一并触发的 {delivered} 对。"
        f"其中 {len(simultaneous) - len(guarded)} 对可直接从控制流证明，下表另列 {len(guarded)} 对的具体分支。", '',
        '| 记忆 | 成就 | 同一次执行记录 |', '| --- | --- | --- |',
    ])
    for pair in guarded:
        example = next(iter(pair['witnessed']), '待核对')
        details.append(f"| {pair['memory']} | {pair['achievement']} | {example} |")
    details.extend([
        '', '## 核对明细', '',
        '[脚本对照数据](脚本对照.json)按目标与入口记录原图动作的脚本位置、通过的菜单、补充选项、'
        '实际触发的奖励、未知条件与交付上下文。行号均从 1 开始。', '',
    ])
    (folder / '脚本对照.md').write_text('\n'.join(details), encoding='utf-8')


def check_blocked_grants(flow, cases):
    """从所有入口沿条件的布尔取值验证静态授予行，避免把抵达前已改变的状态当作可选条件。"""
    for goal, case in cases.items():
        source, start = case['source'], case['start']
        if source not in flow.grants[goal]:
            raise ValueError(f'{goal} 缺少脚本位置 {source}')
        pending = [source]
        seen = {start}
        while pending:
            point = pending.pop()
            if point in seen:
                continue
            seen.add(point)
            if not flow.reverse[point]:
                raise ValueError(f'{goal} 还有通向 {source} 的入口 {point}')
            pending.extend(flow.reverse[point])
        names = case['alternatives']
        outcomes = set()
        for flags in product((False, True), repeat=len(names)):
            facts = dict(zip(names, flags, strict=True))
            check = flow.follow(start, [(source, *case['outcomes'])], facts=facts)
            if check.status != 'matched' or source in check.grants:
                raise ValueError(f'{goal} 核对 {source} 的条件 {facts}')
            outcomes.update(check.grants)
        if not outcomes.issuperset(case['outcomes']):
            raise ValueError(f'{goal} 缺少对应分支的授予记录')


def den_recommendations(routes, choices):
    """只取从野兽进入巢穴后的章节推荐步骤。"""
    den = next(variant for variant in routes['den'] if variant['origin'] == 'beast')
    den_picks = {row['step']: row['picks'] for row in choices['routes']
                 if row['chapter'] == 'den' and row['origin'] == den['origin']}
    return [den_picks[step['id']] for step in den['steps'] if step['scene'] == 'den']


def verify_conditional_catalog(flow, table, routes, choices, actions):
    recommended = [ref for picks in den_recommendations(routes, choices) for ref in picks]
    recommended.extend(ref for action in actions if action.get('delivery') == 'den'
                       for ref in action['deliverySteps']['beast'])
    verify_conditional_coverage(flow, table, recommended)


def verify_conditional_paths(flow, table, routes, choices):
    menus = table['menus']
    option_menus = {ref: menu for menu, refs in menus.items() for ref in refs}
    boundaries = {'start', 'restart_start', 'mirror_start'}

    def witness(start, choices, goals, facts, status='matched', *, stop_at=()):
        result = flow.follow(start, goals, facts=facts, required=[(ref,) for ref in choices],
                             barriers=boundaries.union(stop_at))
        if result.status != status or status == 'matched' and result.choices != tuple(choices):
            raise ValueError(f'{start} 的条件走法 {choices} 在 {facts} 下应为 {status}，'
                             f'脚本结果为 {result.status} {result.choices}')
        return result

    woods, cabin, table_choices, stairs, encounter = den_recommendations(routes, choices)
    take_blade, approach, wipe = table_choices
    fight, lure = encounter
    arrival = [flow.grants[goal] for goal in ('den_1', 'den_2')]
    for path, armed, stubborn, decision in product(woods, (False, True), (False, True), encounter):
        facts = {'trait_stubborn': stubborn, 'trait_skeptic': not stubborn, 'blade_held': True}
        target = 'den_16' if stubborn and armed and decision == fight else (
            'ACH_BEAST_FLIGHT' if not stubborn and decision == lure else 'den_3'
        )
        actions = [path, *cabin, *([take_blade] if armed else []), approach, wipe, *stairs, decision]
        witness('beast_2_start', actions, [*arrival, flow.grants[target]], facts)
    print('已核对巢穴的林间入口、桌边持刀与空手、固执与怀疑的地下走法。')

    night = table['gameNight']
    happy_voice = {'trait_skeptic': False, 'trait_opportunist': True, 'trait_paranoid': False}
    after_torch = {'happy_torch_comment_immediate': True, 'happy_torches': 3,
                   'happy_torch_shadow_known': True}
    night_goals = [flow.grants[goal] for goal in night['goals']]
    if night['origin'] not in {row['origin'] for row in routes[night['chapter']]}:
        raise ValueError('棋局的来路与攻略目录不一致')
    common_torch, shadow_torch = night['torches']
    for meal, question in zip(menus[night['hospitality']], reversed(night['afterDinner']), strict=True):
        for trigger in night['dinner']:
            witness('happy_encounter', [trigger, meal, question], night_goals, happy_voice)
            witness('happy_encounter', [trigger, meal, common_torch], night_goals, happy_voice)
        witness('happy_encounter', [*night['shadowPreparation'], night['dinner'][-1], meal, shadow_torch],
                night_goals, happy_voice)
    for trigger in night['torches']:
        witness(trigger, [trigger], night_goals, happy_voice, 'blocked')
    for trigger, ate in product(night['torches'], (False, True)):
        facts = {**happy_voice, **after_torch, 'happy_eaten': ate, 'happy_refused_food': not ate}
        witness(night['parlor'], [trigger], night_goals, facts)
        afterward = witness(night['parlor'], [trigger], [(flow.labels['happy_torches'],)],
                            {**facts, 'happy_played': True})
        if any(set(refs).intersection(afterward.grants) for refs in night_goals):
            raise ValueError(f'{trigger} 在已经玩过棋局后重复授予结果')
    for question, ate in zip(night['afterDinner'], (True, False), strict=True):
        facts = {**happy_voice, 'happy_eaten': ate, 'happy_refused_food': not ate}
        witness(night['parlor'], [question], night_goals, facts)
        for flag in ('happy_post_eat_explore', 'happy_played'):
            witness(question, [question], night_goals, {**facts, flag: True}, 'blocked')
        skeptic = {**facts, 'trait_opportunist': False, 'trait_skeptic': True}
        for goal in night_goals:
            witness(question, [question], [goal], skeptic, 'blocked', stop_at=('happy_torches',))

    empty = table['emptyReturn']
    for site in empty['sites']:
        if set(site['origins']) != {row['origin'] for row in routes[site['chapter']]}:
            raise ValueError(f"{site['chapter']} 的离开菜单来路与攻略目录不一致")
        if any(option_menus.get(ref) != site['menu'] for ref in site['leave']):
            raise ValueError(f"{site['chapter']} 的离开菜单与选项不一致")
        for ref in site['leave']:
            choices = [*site.get('prepare', ()), ref]
            goal = [(flow.labels[site['success']],)]
            if site['success'] == 'turn_and_leave_join':
                choices.extend(empty['secondChapter'])
                goal.append((flow.labels['caught_start'],))
            known_explore = 'wraith_woods_leave_explore' in table['conditions'][ref].split(' and ')
            minimum = site.get('minimumVessels', 0)
            facts = {'current_loop': 2, 'trait_cold': False, 'mound_can_attempt_flee': True,
                     'loops_finished': minimum, 'wraith_woods_leave_explore': known_explore}
            start = option_menus[choices[0]]
            witness(start, choices, goal, facts)
            witness(start, choices, goal, {**facts, 'loops_finished': empty['vesselLimit']}, 'blocked')
            witness(start, choices, goal, {**facts, 'mound_can_attempt_flee': False}, 'blocked')
            if minimum:
                witness(start, choices, goal, {**facts, 'loops_finished': minimum - 1}, 'blocked')
            if explore := site.get('explore'):
                if option_menus[explore] != site['menu']:
                    raise ValueError(f"{site['chapter']} 的探究与离开不在同一个菜单")
                if known_explore:
                    witness(start, [explore, *choices], goal, {**facts, 'wraith_woods_leave_explore': False})

    first_grant = [flow.grants['ACH_VOID1']]
    first_facts = {'loops_destroyed': 0, 'loops_finished': 0, 'trait_contrarian': False}
    for ref in menus[empty['first']]:
        witness('caught_start', [ref], first_grant, first_facts)
    witness('caught_start', [], first_grant, {**first_facts, 'loops_finished': 1})
    sixth_goals = [flow.grants['ztlq_9'], flow.grants['ACH_END_VOID']]
    sixth_facts = {**first_facts, 'loops_destroyed': 5}
    exist, end = menus[empty['sixth']]
    repeated = witness('caught_start', [exist], [(exist,), (empty['sixth'],)], sixth_facts)
    if any(set(refs).intersection(repeated.grants) for refs in sixth_goals):
        raise ValueError(f'{exist} 回到菜单前提前授予第六次空手返回的结果')
    witness('caught_start', [end], sixth_goals, sixth_facts)
    witness('caught_start', [exist, end], sixth_goals, sixth_facts)
    print(f"已核对棋局分流、{sum(len(site['leave']) for site in empty['sites'])} 处离开及空手返回菜单。")


def verify(game):
    scripts = script_sources(game)
    flow = ScriptFlow(scripts)
    conditional = data('conditional-menus')
    choices = data('choices')
    routes = data('routes')
    actions = data('map-actions')
    verify_conditional_catalog(flow, conditional, routes, choices, actions)
    verify_conditional_menus(flow, scripts, choices, conditional)
    verify_conditional_paths(flow, conditional, routes, choices)
    links = read(ROOT / 'tools' / 'route-links.json')
    mapping = project_bindings(links, collection=True)
    report = read(OUTPUT / '事件核对.json')
    events = data('map-events')
    sites = {item['id']: item for item in events['sites']}
    positions = {v['id'] for v in data('chart')['vertices']}
    issues = list(binding_issues(flow, links, positions))
    if issues:
        raise ValueError(f'脚本操作与菜单绑定有误 {issues}')
    verify_bindings(flow, mapping, positions)
    print('脚本转移', check_transitions(flow, links))
    checks = regressions(flow, scripts, links, data('chart'), conditional)
    print('条件回归', regression_counts(checks))
    if checks['阻断']:
        raise ValueError(f"路线操作回放与预期不符 {checks['阻断']}")
    check_blocked_grants(flow, events['blockedGrants'])
    outcomes = data('outcomes')
    orders = check_replay_orders(flow, actions, outcomes, events['replay'])
    boundary = check_mirror_boundary(flow, flow.grants['zfinale_15'][0], {})
    if boundary != report['mirrorOutcomes']:
        raise ValueError('地图与脚本的镜前回应条件不一致')
    counter = action_outcomes(flow, EXAMPLES['counter'])
    if counter != report['counterOutcomes']:
        raise ValueError('地图与脚本的受伤反击条件不一致')
    entries = entry_menus(mapping, data('choices'))
    rewards, pairs = verify_rewards(flow, data('map-events-evidence')['together'], report['pairs'])
    rows = []
    deliveries = []
    ordered = sorted(enumerate(report['routes']), key=lambda pair: pair[1]['kind'] == 'replay')
    for index, route in ordered:
        source = None
        if route['kind'] == 'replay':
            path = route['operations']
            source = next(((prior, result) for prior, result in deliveries
                           if prior['origin'] == route['origin'] and prior['key'] == route['key']
                           and prior['operations'][:len(path)] == path and result.status == 'matched'), None)
        proof = {'delivery': None, 'guide': []}
        result, groups, start, facts = check_route(
            flow, route, mapping, entries, sites, delivery=source, proof=proof,
        )
        if route['kind'] == 'delivery':
            deliveries.append((route, result))
        proof['variants'] = []
        for variant in route['variants']:
            scenario = {**route, **variant}
            evidence = {}
            path, markers, first, state = check_route(flow, scenario, mapping, entries, sites, proof=evidence)
            proof['variants'].append({
                'site': variant['site'], 'start': first, 'facts': state, 'checkpoints': markers,
                'required': required_menu(scenario, mapping['operations']), **evidence, **asdict(path),
            })
        proof['alternateActions'] = []
        for action in route['alternateActions']:
            alternative = {**route, **action}
            sample, checkpoints, origin, seed = check_route(flow, alternative, mapping, entries, sites)
            proof['alternateActions'].append({
                'point': action['point'], 'start': origin, 'facts': seed,
                'checkpoints': checkpoints, **asdict(sample),
            })
        rows.append((index, {
            'id': route['id'], 'origin': route['origin'], 'site': route['site'],
            'map': route['status'], 'kind': route['kind'], 'start': start,
            **proof,
            'facts': facts, 'checkpoints': groups,
            'required': required_menu(route, mapping['operations']), **asdict(result),
        }))
    rows = [row for _, row in sorted(rows)]
    verify_wait_routes(scripts, rows, checks['阶段核对']['runs'], EXAMPLES['menuChecks']['wait'])
    forks = verify_forks(OUTPUT.parent / '分岔', flow, scripts, data('map-path-rules')['points'],
                         mapping, EXAMPLES, data('chart'), data('captions'), report['routes'], rows)
    samples = {}
    for route, row in zip(report['routes'], rows, strict=True):
        if row['status'] == 'matched' and row['kind'] != 'replay':
            samples.setdefault((route['key'], route['origin']), []).append(row)
    for route, row in zip(report['routes'], rows, strict=True):
        others = samples.get((route['key'], route['origin']), [])
        row['alternatives'] = check_alternatives(flow, route, row, mapping, others)
    alternatives = [row['alternatives'] for row in rows if row['alternatives']]
    for pair in pairs:
        first = set(flow.grants[pair['memory']])
        second = set(flow.grants[pair['achievement']])
        pair['witnessed'] = [row['id'] + ('/' + row['origin'] if row['origin'] else '')
                             for row in rows if row['status'] == 'matched'
                             and first.intersection(row['grants']) and second.intersection(row['grants'])]
    global_checks = check_global(flow, scripts['gallery_staging'], data('gallery'), events['creditEndings'])
    counts = Counter(r['status'] for r in rows)
    summary = {
        '剧情脚本': len(scripts) - len(STAGING), '标签': len(flow.labels), '菜单选项': len(flow.choices),
        '绑定位置': len(set().union(*(set(group) for group in mapping.values()))),
        **forks,
        '授予位置对': rewards, '目标与入口组合': len(rows), '对照结果': counts,
        '跨阶段组合': sum('deliveryPath' in r for r in rows),
        '交付结局': len(outcomes), '回放顺位': len(orders), '跳过回放': sum(r['round'] is None for r in orders),
        '备选菜单组合': len(alternatives),
        '有据备选': sum(len(a['covered']) for a in alternatives),
        '待核备选': sum(len(a['missing']) for a in alternatives),
        '前置菜单组合': sum(bool(r['guide']) for r in rows),
        '目标菜单组合': sum(bool(r['required']) for r in rows),
        '动作终点组合': sum(r['actionBinding'] for r in report['routes']),
        '场景目标': len({r['id'] for r in report['routes'] if r.get('checkpoint') or r['variants']}),
        '场景操作走法': sum(bool(r.get('checkpoint')) + len(r['variants']) for r in report['routes']),
        '进章示例': sum('entry' in path for r in rows for path in [r, *r['variants']]),
        '备选动作路径': sum(len(r['alternateActions']) for r in rows),
        '反击状态': len(counter), '镜前状态': len(boundary), **global_checks,
    }
    (OUTPUT / '脚本对照.json').write_text(
        json.dumps({'summary': summary, 'routes': rows, 'pairs': pairs, 'replayOrders': orders,
                    'mirrorOutcomes': boundary, 'counterOutcomes': counter},
                   ensure_ascii=False, indent=2) + '\n',
        encoding='utf-8',
    )
    render_report(OUTPUT, summary, rows, pairs)
    print(json.dumps(summary, ensure_ascii=False))
    check_results(rows, pairs)


if __name__ == '__main__':
    verify(Path(sys.argv[1]))
