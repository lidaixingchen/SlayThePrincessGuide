"""把各周目的交付前史接到离开选项，核对可选性和首个停点。"""

from collections import Counter, defaultdict

from route_coverage import web_stop
from route_history import DELIVERIES, START, exact_replay, fact
from route_scripts import read_names
from route_stages import MOUND_SLOTS
from route_witnesses import VOICING


FLEE_AVAILABLE = 'mound_can_attempt_flee'


def expand_leaves(search, rule):
    flow = search.flow
    model = search.model
    opening = exact_replay(flow, (), (), state={VOICING: False}, selected_only=True, observe=model.observed)
    starts = search.entries.get(flow.labels[START], {})
    histories = defaultdict(list)
    for prefix, state in sorted(starts.items(), key=lambda item: (len(item[0]), item[0])):
        if set(prefix) <= search.catalog:
            histories[fact(flow.defaults, state, DELIVERIES)].append((prefix, state))

    def visit(site, choice, count, approach, entry):
        enabled = count >= site.get('minimumVessels', 0)
        returns = count >= rule['vesselLimit']
        expected = site.get('blockedMenu', site['menu']) if returns else site['success']
        for prior, state in histories[count]:
            # 先筛掉本轮已无法进入的章节，再从开局独立复验拼接后的操作和实际交付次数。
            end = exact_replay(flow, approach, (), state=state, selected_only=True, observe=model.observed)
            if end.status != 'matched' or end.stop != site['menu']:
                continue
            prefix = (*prior, *approach)
            arrived = exact_replay(flow, prefix, (), start=opening.stop, state=opening.state,
                                   selected_only=True, observe=model.observed)
            if (arrived.status != 'matched' or arrived.stop != site['menu']
                    or fact(flow.defaults, arrived.state, DELIVERIES) != count):
                continue
            step = exact_replay(flow, (choice,), model.barriers, start=arrived.stop, state=arrived.state,
                                selected_only=True, observe=model.observed)
            if not enabled:
                if step.status == 'disabled' and step.stop == arrived.stop:
                    return {'menu': arrived.stop, 'choice': choice, 'deliveries': count, 'previousRun': (),
                            'prefix': prefix, 'choices': (choice,), 'status': 'disabled',
                            'stop': arrived.stop}
                continue
            if step.status != 'matched' or step.stop != expected:
                continue
            if returns and step.state.get(FLEE_AVAILABLE) is not False:
                continue
            ref = flow.labels.get(step.stop, step.stop)
            record = search.record(entry, arrived.state, prefix, choice, step, ref, True)
            return {**record, 'choice': choice, 'deliveries': count, 'kind': model.stop_kind(ref),
                    'stop': step.stop}

    cases = []
    issues = []
    guarded = {ref for ref in flow.choices if FLEE_AVAILABLE in read_names(flow.statements[ref].payload)}
    references = Counter(choice for site in rule['sites'] for choice in site['leave'])
    for choice in sorted(guarded | references.keys()):
        if choice not in guarded or references[choice] != 1:
            issues.append({'kind': '离开前史', 'case': choice, 'references': references[choice],
                           'reason': '离开条件与菜单配置应逐项对应'})
    for site in rule['sites']:
        success = flow.labels.get(site['success'])
        for choice in site['leave']:
            if choice not in guarded or references[choice] != 1:
                continue
            sample = search.results.get(choice, {}).get(success)
            if not sample or not web_stop(sample) or () not in starts:
                issues.append({'kind': '离开前史', 'case': choice, 'reason': '缺少可实际离开的网页来路'})
                continue
            # 陌生人需要至少一次交付才能离开，仅复用该次重开之后的操作。
            path = (*sample['previousRun'], *sample['prefix'])
            index = max(i for i in range(len(path) + 1) if path[:i] in starts)
            for count in range(len(MOUND_SLOTS)):
                row = visit(site, choice, count, path[index:], sample['entry'])
                if row:
                    cases.append(row)
                else:
                    issues.append({'kind': '离开前史', 'case': choice, 'deliveries': count,
                                   'reason': '缺少能复现预期菜单条件与停点的完整来路'})
    selectable = [row for row in cases if row['status'] == 'matched']
    search.explore((*row['prefix'], *row['choices']) for row in selectable)
    for row in selectable:
        ref = flow.labels.get(row['stop'], row['stop'])
        if not web_stop(search.results.get(row['choice'], {}).get(ref, {})):
            issues.append({'kind': '离开前史', 'case': row['choice'], 'deliveries': row['deliveries'],
                           'reason': f"反查记录缺少到达 {ref} 的网页来路"})
    return {'cases': cases, 'issues': issues}
