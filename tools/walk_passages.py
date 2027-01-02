"""从游戏脚本及同版双向核对结果编译分步攻略需要的补选菜单与首个停点约束。"""

import argparse
import csv
import json
import os
from collections import Counter, defaultdict
from pathlib import Path

from route_scripts import ScriptFlow
from route_transitions import DATA, TransitionGraph, condition, transition_stops
from verify_routes import EXAMPLES as RUN_EXAMPLES, OUTPUT as EVENT_OUTPUT, data, read, script_sources
from walk_replay import WalkReplay
from walk_grants import WalkGrants, deferred_evidence

ROOT = DATA.parents[1]
REPORT = ROOT / 'artifacts' / '路线图验收' / '分岔' / '双向核对.json'
OUTPUT = DATA / 'walk-passages.json'
EXAMPLES = DATA / 'walk-examples.json'
WALK_REPORT = ROOT / 'artifacts' / '分步攻略验收' / '操作核对.json'
WALK_TABLE = ROOT / 'docs' / 'superpowers' / 'specs' / '2027-01-02-当前处境调研' / '分步去向核对表.csv'


def location(stop):
    kind = 'stage' if stop['kind'] in ('return', 'restart') else stop['kind']
    return kind + '/' + (stop.get('label') or stop['ref'])


def first_stops(row):
    # 只有从开局证明不可达的去向才能排除。局部未覆盖、循环截点和缺少样本均保留。
    excluded, possible = set(), set()
    for stop in row['stops']:
        proven = stop['basis'] == 'condition' and stop.get('scriptEvidence', {}).get('start') == 'start'
        (excluded if proven else possible).add(location(stop))
    return sorted(excluded - possible)


def meetings():
    routes = read(ROOT / 'tools/route-runs.json')['meetings']
    actions = {row['step']: row['picks'] for row in data('choices')['routes']}
    look = actions['ztlq-look-in-mirror']
    first = actions['ztlq-deliver-vessel']
    stages = []
    for route in routes:
        cut = route.index(look[-1]) + 1
        stages.append({'mirror': route[:cut], 'after': route[cut:]})
    if stages[0]['after'][-len(first):] != first:
        raise ValueError('初次交付的对话与重放样本不符')
    return {'look': look, 'dialogue': first, 'stages': stages}


def passages(flow, links, report):
    indexed = {row['choice']: row for row in report['reverse']}
    options = {ref for ref, stmt in flow.statements.items() if stmt.kind == 'option'}
    if options != indexed.keys() or report['summary']['阻断项']:
        raise ValueError('请用当前游戏脚本完成路线双向核对')
    bound = defaultdict(set)
    for actions in links['operations'].values():
        for action in actions:
            for ref in action['options']:
                bound[ref].add(action['id'])
    graph = TransitionGraph(flow, transition_stops(links, data('conditional-menus')['emptyReturn']['sites']))
    program = data('route-stops')
    menus = defaultdict(list)
    boundaries = {}
    for ref, row in sorted(indexed.items()):
        menu = row['menu']
        if set(row['operationIds']) != bound[ref] or ref not in flow.arcs[menu]:
            raise ValueError(f'请重新核对 {menu} 中的 {ref}')
        blocked = first_stops(row)
        if blocked:
            boundaries[ref] = blocked
        if bound[ref] or all(item['kind'] == 'unresolved' for item in row['stops']):
            continue
        menus[menu].append({'option': ref, 'when': condition(flow.statements[ref].payload),
                            'next': graph.compile(ref)})
    nodes = {}
    for ref, node in sorted(graph.nodes.items()):
        if ref not in program['nodes']:
            nodes[ref] = node
        elif program['nodes'][ref] != node:
            raise ValueError(f'请同步路线转移 {ref}')
    return {'boundaries': boundaries, 'menus': menus, 'nodes': nodes, 'meetings': meetings()}


def check_walks(report, walkthrough, table, rules):
    indexed = {row['choice']: row for row in report['reverse']}
    checked = set()
    routes = defaultdict(set)
    proofs = Counter()
    issues = []

    def inspect(owner, items):
        for operation in items:
            if 'scriptMenu' not in operation:
                continue
            ref = operation['option']
            row = indexed.get(ref)
            if (not row or row['menu'] != operation['scriptMenu']
                    or operation['operation'] not in row['operationIds']):
                issues.append((owner, ref, '脚本菜单或地图操作不符'))
                continue
            checked.add((row['menu'], ref))
            stop = operation.get('stop')
            if not stop:
                proofs['保留多个去向'] += 1
                continue
            target = location(stop)
            proof = {location(entry): entry for entry in row['stops'] if entry['basis'] == 'replay'}
            if target in proof:
                proofs['对应开局重放'] += 1
            elif target in rules['boundaries'].get(ref, ()):
                issues.append((owner, ref, '命中开局已排除去向', target))
            elif any(location(entry) == target for entry in row['stops']):
                proofs['仅有局部依据'] += 1
            else:
                issues.append((owner, ref, '脚本缺少此去向', target))

    for route in walkthrough['routes']:
        if route['category'] != 'ordinary':
            continue
        identity = (route['id'], route['origin'], route.get('action'))
        if route['issues'] or not route['terminals'] or not route['follow']['terminals']:
            issues.append((identity, '缺少完成走法'))
        inspect(identity, route['operations'])
        inspect(identity, route['follow']['operations'])
        for entry in route['operations']:
            if 'scriptMenu' in entry:
                routes[entry['option']].add(identity)
    for chapter in walkthrough['chapters']:
        for which in ('full', 'resumed'):
            identity = (chapter['key'], chapter['origin'], which)
            case = chapter[which]
            if case['issues'] or not case['terminals']:
                issues.append((identity, '缺少完成走法'))
            inspect(identity, case['operations'])

    for meeting in walkthrough['meetings']:
        inspect((meeting['key'], meeting['deliveries']), meeting['full']['operations'])

    with table.open(encoding='utf-8-sig', newline='') as handle:
        rows = list(csv.DictReader(handle))
    examples = 0
    exclusions = set()
    if not rows:
        raise ValueError(f'缺少分步去向核对用例 {table}')
    for case in rows:
        option = case['脚本选项']
        if (case['游戏菜单'], option) not in checked:
            issues.append((option, '核对表中的选项未覆盖'))
        expected = {target for column in ('普通攻略已排除去向', '分步中已排除去向')
                    for target in case[column].split('、') if target}
        actual = {dest.split('/', 1)[1] for dest in rules['boundaries'].get(option, ())}
        if expected - actual:
            issues.append((option, '核对表与当前排除范围不同', sorted(expected - actual)))
        exclusions.update((option, target) for target in expected)
        targets = set(filter(None, case['涉及示例目标'].split('、')))
        matches = [record for record in routes[option] if record[0] in targets]
        if targets - {record[0] for record in matches} or len(matches) < int(case['命中排除去向的示例数']):
            issues.append((option, '需要复查的目标入口缺少走法', sorted(targets)))
        examples += len(matches)
    if issues:
        raise ValueError(issues)
    return {'核对表选项': len(rows), '复查去向': len(exclusions), '涉及目标走法': examples,
            '实际选项': len(checked), '操作核对': dict(proofs)}


def intermediate_examples(walkthrough, replay, catalog):
    # 只有相邻两句之间能连续重放、来路相同、原文齐全的例子用于帮助。
    # 交付历史各异的终局留给玩家本轮实际走法。
    segments = defaultdict(set)
    guides = [row['follow'] for row in walkthrough['routes'] if row.get('follow')]
    guides.extend(row[scope] for row in walkthrough.get('chapters', ()) for scope in ('full', 'resumed'))
    matches = (row for row in replay['routes'] if row['scope'] in ('target', 'full', 'resumed'))
    for follow, result in zip(guides, matches, strict=True):
        if result['status'] != 'matched' or result['prefix']:
            continue
        options = [op['option'] for op in follow['example'] if op.get('scriptMenu')]
        extras = defaultdict(list)
        for index, option in result['supplement']:
            extras[index].append(option)
        for index, (previous, current) in enumerate(zip(options, options[1:]), start=1):
            segments[previous, current].add(tuple(extras[index]))
    examples = []
    for (previous, current), paths in sorted(segments.items()):
        if len(paths) != 1:
            continue
        path = next(iter(paths))
        if path and all(option in catalog for option in path):
            examples.append({'previous': previous, 'current': current, 'options': list(path)})
    return examples


def sync(path, content, write):
    if write:
        path.write_text(json.dumps(content, ensure_ascii=False, separators=(',', ':')) + '\n',
                        encoding='utf-8', newline='\n')
    elif read(path) != content:
        raise ValueError(f'请同步 {path.name}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--report', type=Path, default=REPORT)
    parser.add_argument('--write', action='store_true', help='写入分步衔接规则')
    parser.add_argument('--walk-report', type=Path, nargs='?', const=WALK_REPORT, help='对照分步攻略的操作记录')
    parser.add_argument('--events', type=Path, default=EVENT_OUTPUT / '脚本对照.json', help='游戏授予与回顾顺位报告')
    parser.add_argument('--table', type=Path, default=WALK_TABLE, help='选择分步去向核对表')
    args = parser.parse_args()
    report = read(args.report)
    flow = ScriptFlow(script_sources(Path(os.environ['STP_GAME'])))
    rules = passages(flow, read(ROOT / 'tools/route-links.json'), report)
    sync(OUTPUT, rules, args.write)
    if args.walk_report:
        walkthrough = read(args.walk_report)
        checks = check_walks(report, walkthrough, args.table, rules)
        verifier = WalkReplay(flow, report)
        replay = verifier.audit(walkthrough)
        meetings = [row for row in replay['routes'] if row['scope'] == 'meeting']
        records = [row for row in walkthrough['routes'] if row.get('follow')]
        deferred = deferred_evidence(records, read(args.events), data('map-actions'),
                                     RUN_EXAMPLES['slots'], data('map-events')['replay']['skipIfFirst'])
        grants = WalkGrants(verifier, report, meetings, read(ROOT / 'tools/route-runs.json')['meetings'][0],
                            deferred)
        replay['summary']['goals'] = grants.audit(
            records, [row for row in replay['routes'] if row['scope'] == 'target'])
        replay['summary']['issues'] += replay['summary']['goals'].get('unverified', 0)
        replay['checks'] = checks
        output = args.walk_report.with_name('分步脚本重放.json')
        output.write_text(json.dumps(replay, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        print(checks, replay['summary'], output)
        if replay['summary']['issues']:
            raise ValueError('部分分步示例未能从开局连续重放，详见分步脚本重放报告')
        examples = intermediate_examples(walkthrough, replay, data('choices')['options'])
        sync(EXAMPLES, examples, args.write)
        print({'接续示例': len(examples)})
    print({'停点约束': len(rules['boundaries']), '补选菜单': len(rules['menus']),
           '补选项': sum(map(len, rules['menus'].values())), '补选节点': len(rules['nodes'])})


if __name__ == '__main__':
    main()
