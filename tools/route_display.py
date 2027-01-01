"""核对所有选项都带条件的菜单，区分可见、禁用显示和自动续行。"""

from collections import defaultdict
from itertools import combinations

from route_boundaries import source_gaps
from route_history import START
from route_inputs import MenuInputs
from route_scripts import INCLUDE_DISABLED, MENU_ACTIONS, UNKNOWN, read_names, truth_of


def display_fields(flow, menu, scopes):
    """只需证明每次到达至少能显示一项，先试较小的条件组合。"""
    yield frozenset((INCLUDE_DISABLED, MENU_ACTIONS))
    if menu in scopes:
        yield frozenset(scopes[menu])
    fields = {frozenset(read_names(item.payload)) for item in flow.statements[menu].children}
    guards = sorted(fields, key=lambda group: (len(group), sorted(group)))
    yield from guards
    for first, second in combinations(guards, 2):
        yield first | second
    yield frozenset().union(*guards)


def shown(flow, menu, state):
    if state.get(MENU_ACTIONS) is True and state.get(INCLUDE_DISABLED) is True:
        return True
    return any(truth_of(child.payload, lambda key: state.get(key, UNKNOWN)) is True
               for child in flow.statements[menu].children)


def visible_proof(inputs, scopes):
    flow = inputs.flow
    menu = inputs.menu
    configured = frozenset(scopes.get(menu, ()))
    for group in dict.fromkeys(display_fields(flow, menu, scopes)):
        budget = len(flow.arcs) * (len(group) + 1) if group == configured else None
        cases = inputs.cases(fields=group, budget=budget)
        if cases and all(shown(flow, menu, state) for state in cases):
            return {'mode': 'visible', 'entries': inputs.entry_counts(), 'fields': sorted(group), 'cases': cases,
                    'counterFloors': {k: v for k, v in flow.counter_floors.items() if k in group}}


def check_display(search, entries, rows, continuations, scopes, archive):
    """按脚本菜单清点，防止只检查已发现的自动续行而漏掉整组前史。"""
    flow = search.flow
    incoming = defaultdict(set)
    displayed = defaultdict(set)
    skipped = defaultdict(set)
    for row in rows:
        for item in row['stops']:
            if item['kind'] == 'menu' and item['ref'] in flow.menu_exits:
                incoming[item['ref']].add(row['choice'])
                if item['status'] == 'matched' and 'prefix' in item:
                    displayed[item['ref']].add(row['choice'])
    for step in continuations:
        for menu in step['skipped']:
            skipped[menu].add(step['choice'])

    menus = {}
    issues = []
    for menu in sorted(flow.menu_exits):
        if not flow.arcs[menu]:
            reason = '菜单缺少可解析的选项'
        elif skipped[menu]:
            if incoming[menu] == displayed[menu] == skipped[menu]:
                menus[menu] = {'mode': 'variable', 'choices': sorted(skipped[menu])}
                continue
            missing = sorted((skipped[menu] | incoming[menu]) - (skipped[menu] & displayed[menu]))
            reason = '需分别复现显示和自动续行的来路 ' + '、'.join(missing)
        else:
            inputs = MenuInputs(search, flow.arcs[menu][0], search.menu_refs, entries=entries)
            if proof := visible_proof(inputs, scopes):
                menus[menu] = proof
                continue
            reason = '需补查全隐藏时的自动出口或证明菜单始终显示'
        menus[menu] = {'mode': 'pending'}
        issues.append({'kind': '全条件菜单', 'case': menu, 'reason': reason})

    missing = source_gaps(flow, archive, {name for proof in menus.values() for name in proof.get('fields', ())})
    for menu, proof in menus.items():
        if proof['mode'] != 'visible':
            continue
        gaps = {name: missing[name] for name in proof.get('fields', ()) if name in missing}
        if gaps:
            proof.update(mode='pending', untrackedWrites=gaps)
            issues.append({'kind': '全条件菜单', 'case': menu, 'reason': '存在未纳入脚本图的赋值'})
        elif archive:
            inputs = MenuInputs(search, flow.arcs[menu][0], search.menu_refs, entries=entries)
            evidence = inputs.prove_arrivals(START, set(proof['fields']), lambda state: shown(flow, menu, state),
                                             budget=len(flow.arcs))
            if evidence:
                proof['scriptEvidence'] = evidence
    return {'menus': menus, 'issues': issues}
