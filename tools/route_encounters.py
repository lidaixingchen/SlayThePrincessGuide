"""枚举第一章可带入的相遇组合，每组保留一条从开局走到重开的来路。"""

from collections import defaultdict
from itertools import combinations

from route_history import DELIVERIES, RETURNS, START, exact_replay, fact
from route_scripts import UNKNOWN
from route_stages import LAST_EMPTY_RETURN, MOUND_SLOTS
from route_witnesses import VOICING


ENCOUNTER_SUFFIX = '_encountered'


def opening_fields(flow, barriers):
    """从第一章的实际菜单读取条件，在进章和阶段入口停下。"""
    start = flow.labels[START]
    pending = [start]
    seen = set()
    graph = flow.visibility_graph
    while pending:
        ref = pending.pop()
        if not ref or ref in seen or (ref != start and ref in barriers):
            continue
        seen.add(ref)
        pending.extend(graph.arcs[ref])
    return {name for name in flow.dependencies(seen & flow.choices) if name.endswith(ENCOUNTER_SUFFIX)}


def encounter_fields(flow, stage):
    """在第二章的分派标签内收集相遇标记，遇到各章跳转即止。"""
    pending = [flow.labels.get(stage)]
    seen = set()
    fields = set()
    while pending:
        ref = pending.pop()
        if not ref or ref in seen:
            continue
        seen.add(ref)
        stmt = flow.statements[ref]
        if stmt.kind == 'assign' and stmt.payload[0].endswith(ENCOUNTER_SUFFIX):
            fields.add(stmt.payload[0])
        if stmt.kind not in ('jump', 'menu'):
            pending.extend(flow.arcs[ref])
    return sorted(fields)


def encounter_histories(flow, suite, stage, barriers):
    fields = encounter_fields(flow, stage)
    guards = opening_fields(flow, barriers)
    observe = (*fields, DELIVERIES, RETURNS, *MOUND_SLOTS)
    opening = {VOICING: False}
    issues = []
    if not fields:
        issues.append({'kind': '相遇组合', 'case': stage, 'reason': '第二章分派入口缺少相遇标记'})
    elif set(fields) != guards:
        issues.append({'kind': '相遇组合', 'case': stage, 'reason': '第一章选项与第二章分派的相遇标记不一致',
                       'missingAssignments': sorted(guards.difference(fields)),
                       'missingGuards': sorted(set(fields) - guards)})

    def flags(state):
        known = {key: fact(flow.defaults, state, key) for key in fields}
        if UNKNOWN not in known.values():
            return tuple(key for key, value in known.items() if value is True)

    def replay(choices, state, end=START):
        return exact_replay(flow, choices, (), start=START, end=end, state=state,
                            selected_only=True, observe=observe)

    # 同一相遇组合优先用空返取得，保留尽量多的后续交付机会。
    histories = {(): ((), opening)} if flags(opening) == () else {}
    current = histories.copy()
    for attempt in range(LAST_EMPTY_RETURN - 1):
        upcoming = {}
        for met, (prefix, state) in current.items():
            for route in suite['leaves']:
                flag = route['chapter'] + ENCOUNTER_SUFFIX
                target = tuple(sorted((*met, flag)))
                if flag not in fields or flag in met or target in upcoming:
                    continue
                choices = (*route['choices'], *(suite['firstFlee'] if not attempt else ()))
                step = replay(choices, state)
                if (step.status == 'matched' and fact(flow.defaults, step.state, RETURNS) == attempt + 1
                        and flags(step.state) == target):
                    upcoming[target] = ((*prefix, *choices), step.state)
        histories.update(upcoming)
        current = upcoming

    routes = defaultdict(list)
    for route in suite['deliveries'].values():
        # 抵达会面前的脚本赋值决定相遇形态。同一形态可以对应不同交付结局。
        outcome = replay(route['choices'], opening, end=None)
        met = flags(outcome.state)
        if met and len(met) == 1:
            routes[met[0]].append(route)
    current = histories.copy()
    for index, (slot, meeting) in enumerate(zip(MOUND_SLOTS[:-1], suite['meetings'])):
        upcoming = {}
        for met, (prefix, state) in current.items():
            for flag, candidates in routes.items():
                target = tuple(sorted((*met, flag)))
                if flag in met or target in histories or target in upcoming:
                    continue
                for route in candidates:
                    for reply in dict.fromkeys((tuple(meeting), tuple(route.get('meeting', ())))):
                        if not reply:
                            continue
                        choices = (*route['choices'], *reply)
                        step = replay(choices, state)
                        if (step.status == 'matched' and step.state.get(slot) == route['vessel']
                                and fact(flow.defaults, step.state, DELIVERIES) == index + 1
                                and flags(step.state) == target):
                            upcoming[target] = ((*prefix, *choices), step.state)
                            break
                    if target in upcoming:
                        break
        histories.update(upcoming)
        current = upcoming

    # 最后一次交付和最后一次空返均直接进入终局。
    maximum = (len(MOUND_SLOTS) - 1) + (LAST_EMPTY_RETURN - 1)
    cases = []
    entries = {}
    for size in range(min(len(fields), maximum) + 1):
        for met in combinations(fields, size):
            if met not in histories:
                issues.append({'kind': '相遇组合', 'case': stage, 'reason': '缺少重开来路', 'met': met})
                continue
            choices, state = histories[met]
            entries[choices] = state
            cases.append({'met': list(met), 'choices': choices, 'deliveries': fact(flow.defaults, state, DELIVERIES),
                          'returns': fact(flow.defaults, state, RETURNS)})
    return {'fields': fields, 'cases': cases, 'issues': issues}, entries
