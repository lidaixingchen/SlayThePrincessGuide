"""从真实前缀复现分岔，记录首个停点、授予、同行声音及历史差分。"""

import json
from pathlib import Path

from route_bindings import project_bindings
from route_history import analyze_shared_histories, delivery_state, exact_replay, known_facts
from route_options import discover_voicing_groups
from route_stages import verify_route_stages
from verify_forks import chapter_boundaries, RUN_BOUNDARIES


ROOT = Path(__file__).resolve().parents[1]
ARRIVALS = ROOT / 'tools' / 'route-arrivals.json'
VOICING = 'preferences.self_voicing'


def replay_arrivals(flow, links, samples=None):
    """固定菜单前缀，逐项比较实际可见的说法，进章前与进章后的声音分开核对。"""
    if samples is None:
        samples = json.loads(ARRIVALS.read_text(encoding='utf-8'))
    barriers = chapter_boundaries(flow, links)
    voices = {name for name in flow.defaults if name.startswith('trait_') and name != 'trait_hero'}
    rows = []
    for case in samples:
        position, menu, option = case['position'], case['menu'], case['option']
        actions = [item for item in links['operations'].get(position, ())
                   if option in item['options'] and menu == item['menu'] and item['role'] != 'guide']
        row = {**case, 'status': 'unmapped', 'operations': [a['id'] for a in actions]}
        rows.append(row)
        if len(actions) != 1 or option not in flow.arcs.get(menu, ()):
            continue
        observe = tuple(sorted(voices | case['state'].keys()))
        prior = delivery_state(flow, *case['delivery']) if case.get('delivery') else {}
        sequence = [*case['prefix'], option]
        path = exact_replay(flow, sequence, barriers, state=prior, observe=observe)
        row['stop'] = path.stop
        row['detail'] = path.detail
        row['status'] = path.status
        if path.status != 'matched':
            continue
        if path.stop != case['arrival'] or path.menus[-1]['ref'] != menu:
            row['status'] = 'destination'
            continue
        events = [grant['item'] for grant in path.grants if grant['index'] == len(sequence)]
        entered = exact_replay(flow, [], barriers, start=path.stop, state=path.state, observe=observe)
        state = known_facts(flow.defaults, path.state, case['state'])
        companions = sorted(key.removeprefix('trait_') for key, value in
                            known_facts(flow.defaults, entered.state, voices).items() if value)
        row.update(actualEvents=events, actualState=state, actualVoices=companions,
                   nextMenu=entered.stop, siblings=[])
        if entered.status != 'matched':
            row['status'] = entered.status
        elif (events, state, companions) != (case['events'], case['state'], case['voices']):
            row['status'] = 'different'
        for sibling in path.menus[-1]['visible']:
            other = exact_replay(flow, [*case['prefix'], sibling], barriers, state=prior, observe=observe)
            row['siblings'].append({'option': sibling, 'status': other.status, 'stop': other.stop,
                                    'events': [g['item'] for g in other.grants if g['index'] == len(sequence)]})
    return rows


def replay_voicing(flow, scripts, links):
    barriers = chapter_boundaries(flow, links)
    rows = []
    for ref, group in discover_voicing_groups(flow, scripts).items():
        variants = [v.ref for v in group.variants]
        actions = [a for items in links['operations'].values() for a in items if ref in a['options']]
        record = {'menu': group.menu, 'primary': ref, 'variants': variants, 'entry': group.entry,
                  'status': 'unmapped', 'settings': []}
        rows.append(record)
        if not actions or any(a['options'] != [ref, *variants] or a['menu'] != group.menu for a in actions):
            continue
        lead = flow.follow('start', [(ref,)], barriers=RUN_BOUNDARIES, prefer_known=True)
        if lead.status != 'matched':
            record['status'] = lead.status
            continue
        record['status'] = 'matched'
        record['prefix'] = list(lead.choices[:-1])
        for enabled in (True, False):
            state = {VOICING: enabled}
            original = exact_replay(flow, lead.choices, barriers, state=state)
            if original.status != 'matched':
                record['status'] = original.status
                continue
            menu = next(m for m in reversed(original.menus) if m['choice'] == ref)
            visible = [r for r in menu['visible'] if r in {ref, *variants}]
            expected = [ref] if enabled else [ref, *variants]
            item = {'selfVoicing': enabled, 'visible': visible, 'stop': original.stop, 'equivalent': []}
            record['settings'].append(item)
            if visible != expected:
                record['status'] = 'visibility'
                continue
            for choice in visible:
                path = exact_replay(flow, [*record['prefix'], choice], barriers, state=state)
                if (path.status == 'matched' and path.stop == original.stop
                        and path.state == original.state and path.grants == original.grants):
                    item['equivalent'].append(choice)
                else:
                    record['status'] = 'different'
    return rows


def replay_leaves(flow, table):
    rows = []
    limit = table['vesselLimit']
    for site in table['sites']:
        ref = flow.labels[site['success']]
        for index, option in enumerate(site['leave']):
            for deliveries in range(limit + 1):
                for enabled in (True, False):
                    state = {'mound_can_attempt_flee': enabled, 'loops_finished': deliveries,
                             'wraith_woods_leave_explore': bool(site.get('explore') and index == 0)}
                    trial = exact_replay(flow, [option], {ref}, start=site['menu'], state=state)
                    visible = enabled and deliveries >= site.get('minimumVessels', 0)
                    expected = (site['success'] if deliveries < limit else site.get('blockedMenu', site['menu']))
                    actual = 'disabled' if trial.status == 'disabled' else trial.stop
                    valid = (trial.status == 'disabled') if not visible else (
                        trial.status == 'matched' and actual == expected and
                        (deliveries < limit or trial.state.get('mound_can_attempt_flee') is False))
                    rows.append({'chapter': site['chapter'], 'origins': site['origins'], 'option': option,
                                 'before': state, 'expected': expected if visible else 'disabled',
                                 'actual': actual, 'status': 'matched' if valid else trial.status
                                 if trial.status in ('conditional', 'limit') else 'different'})
    return rows


def opening_rewards(flow):
    outcomes = []
    branch = 'basement_1_knife:1153'
    routes = {True: 'basement_1_knife:1175', False: 'basement_1_knife:1185'}
    for delivered in (0, 1):
        for returned in (0, 1):
            facts = {'loops_finished': delivered, 'loops_destroyed': returned}
            result = flow.follow(branch, [tuple(routes.values())], facts=facts, allow_extra=False)
            expected = routes[bool(delivered)]
            outcomes.append({'facts': facts, 'expected': expected, 'stop': result.stop,
                             'status': 'matched' if result.stop == expected and result.status == 'matched'
                             else 'different'})
    return outcomes


def regressions(flow, scripts, links, chart, table):
    histories = analyze_shared_histories(flow, project_bindings(links), chart)
    stages = verify_route_stages(flow)
    checks = {
        '直接进章样例': replay_arrivals(flow, links),
        '选中后同一执行入口': replay_voicing(flow, scripts, links),
        '空手返回': replay_leaves(flow, table['emptyReturn']),
        '好结局': opening_rewards(flow),
    }
    failures = [{'kind': group, 'case': item.get('option', item.get('primary', item.get('facts'))),
                 'reason': item['status']} for group, items in checks.items()
                for item in items if item['status'] != 'matched']
    failures.extend({'kind': '同菜单选项', 'case': peer['option'], 'reason': peer['status']}
                    for item in checks['直接进章样例'] for peer in item.get('siblings', ())
                    if peer['status'] != 'matched')
    for sample in histories['samples']:
        if (sample['historyStatus'] != 'matched' or sample['differenceStatus'] != 'matched'
                or sample['bindingKind'] != 'operation'):
            failures.append({'kind': '共享章节', 'case': sample['choice'], 'id': sample['position'],
                             'reason': sample['historyStatus'], 'difference': sample['differenceStatus']})
    failures.extend({'kind': '完整前史', 'case': record['origin'], 'reason': record['status']}
                    for record in histories['deliveries'] if not record['legal'])
    failures.extend({'kind': '阶段', **issue} for issue in stages['blocked'] + stages['pending'])
    return {**checks, '共享章节差分': histories['samples'], '交付前史': histories['deliveries'],
            '阶段核对': stages, '阻断': failures, '范围': histories['limitations']}


def regression_counts(checks):
    stages = checks['阶段核对']
    return {**({'网页重放': checks['网页重放']['count']} if '网页重放' in checks else {}),
            '共享图元': len({s['position'] for s in checks['共享章节差分']}),
            '完整交付前史': len(checks['交付前史']), '历史对照': len(checks['共享章节差分']),
            '进章样例': len(checks['直接进章样例']), '离开对照': len(checks['空手返回']),
            '朗读变体': sum(len(g['variants']) for g in checks['选中后同一执行入口']),
            '阶段用例': len(stages['cases']), '阶段路径': len(stages['stages']),
            '连续周目': len(stages['runs']),
            '终局前史对照': sum(len(run['outcomes']) for run in stages['runs'].values()),
            '循环用例组': len(stages['cycles']), '相邻位置对': len(stages['adjacent']),
            '条件回归阻断': len(checks['阻断'])}
