"""从游戏控制流生成按操作查询的路径规则与首个停点。"""

import argparse
import ast
import json
import os
from collections import defaultdict
from graphlib import CycleError, TopologicalSorter
from pathlib import Path

from route_bindings import binding_issues
from route_scripts import ScriptFlow, UNKNOWN
from verify_forks import chapter_labels


DATA = Path(__file__).resolve().parents[1] / 'src' / 'data'
RULES = DATA / 'map-path-rules.json'
STOPS = DATA / 'route-stops.json'
NAMES = {
    'blade_held': 'blade', 'loops_finished': 'deliveries', 'loops_destroyed': 'emptyReturns',
    'mound_can_attempt_flee': 'canAttemptFlee', 'mirror_n_cruel_count': 'cruelMirrorReplies',
    'wraith_woods_leave_explore': 'wraithExplored', 'beast_encounter_stairs_guarded': 'stairsGuarded',
    'beast_player_wounded': 'beastWounded', 'damsel_1_cabin_blade_taken': 'damselCabinBladeTaken',
    'damsel_can_slay_attempt': 'damselCanSlay', 'damsel_depersonalization_count': 'damselQuestions',
    'basement_1_shared_task': 'basementSharedTask', 'tower_resist_count': 'towerResistance',
    'tower_1_cabin_blade_taken': 'towerTookBlade', 'felina_violence_counter': 'fightViolence',
    'felina_round': 'fightRound', 'felina_fight_effective_resistance': 'fightResistance',
    'stranger_felina_blade_thrown': 'cabinBladeThrown',
    'cage_cut_2': 'cageCutTwice', 'preferences.self_voicing': 'selfVoicing',
}
STAGES = {
    'start', 'restart_start', 'begin_quiet', 'mirror_sort', 'mirror_finale',
    'felina_fight_staging', 'felina_fight_intermission', 'felina_cabin_staging',
    'quiet_1_start', 'quiet_2_start', 'quiet_3_start', 'quiet_4_start',
}
# 等待会面依赖游戏运行设备、日期与存档，保留外部事实，不能静态代入当前日期。
EXTERNAL = {'quiet_date_1', 'quiet_date_2', 'quiet_date_delta', 'quiet_delta_delta_days'}


def fact_name(name):
    head, *tail = name.replace('.', '_').split('_')
    return NAMES.get(name, head + ''.join(part.capitalize() for part in tail))


def condition(expr):
    if expr is None:
        raise ValueError('缺少菜单或分支条件')
    if isinstance(expr, ast.Constant):
        return expr.value
    if isinstance(expr, ast.BoolOp):
        return {'all' if isinstance(expr.op, ast.And) else 'any': [condition(part) for part in expr.values]}
    if isinstance(expr, ast.UnaryOp) and isinstance(expr.op, ast.Not):
        return {'not': condition(expr.operand)}
    if isinstance(expr, (ast.Name, ast.Attribute)):
        return {'name': fact_name(ast.unparse(expr)), 'truthy': True}
    if isinstance(expr, ast.Call) and ast.unparse(expr.func) == 'renpy.variant':
        return {'name': 'platform', 'value': ast.literal_eval(expr.args[0])}
    if isinstance(expr, ast.Compare) and len(expr.ops) == 1:
        name = fact_name(ast.unparse(expr.left))
        op = expr.ops[0]
        if isinstance(expr.comparators[0], ast.Name) and isinstance(op, ast.Gt):
            return {'left': name, 'above': fact_name(expr.comparators[0].id)}
        value = ast.literal_eval(expr.comparators[0])
        if value is None and isinstance(op, ast.IsNot):
            return {'name': name + 'Set', 'value': True}
        if isinstance(op, (ast.Eq, ast.Is)):
            return {'name': name, 'value': value}
        if isinstance(op, (ast.NotEq, ast.IsNot)):
            return {'not': {'name': name, 'value': value}}
        if isinstance(op, (ast.GtE, ast.Gt)):
            return {'name': name, 'min': value + int(isinstance(op, ast.Gt))}
        if isinstance(op, (ast.LtE, ast.Lt)):
            return {'name': name, 'max': value - int(isinstance(op, ast.Lt))}
    raise ValueError(f'待核对的脚本条件 {ast.unparse(expr)}')


class TransitionGraph:
    """共用相同后缀，保留脚本的先赋值后判断顺序。每个判断恰有真、假两个出口。"""

    def __init__(self, flow, stops):
        self.flow = flow
        self.stops = {flow.labels[name]: {'kind': kind, 'ref': name} for name, kind in stops.items()}
        self.nodes = {}
        self.compiled = {}
        self.active = set()
        self.loops = set()
        self.observed = flow.read | {
            name for name in set(flow.defaults) | {
                stmt.payload[0] for stmt in flow.statements.values() if stmt.kind == 'assign'
            }
            if name.endswith(('_source', '_voice', '_encountered')) or name.startswith('trait_')
        } | {'final_ending', 'first_princess', 'first_mound', 'mound_can_attempt_flee', 'current_princess'}

    def compile(self, ref):
        pending = [(ref, False)]
        while pending:
            current, visited = pending.pop()
            if current in self.compiled:
                continue
            if not visited:
                if current in self.active:
                    self.loops.add(current)
                    continue
                self.active.add(current)
                pending.append((current, True))
                kind = self.flow.statements[current].kind
                if current not in self.stops and kind not in ('menu', 'return', 'restart'):
                    pending.extend((n, False) for n in self.flow.arcs[current] if n)
                continue
            node = self._node(current)
            if isinstance(node, str) and current in self.loops:
                node = {'next': node, 'loop': True}
            if isinstance(node, str):
                self.compiled[current] = node
            else:
                self.nodes[current] = node
                self.compiled[current] = current
            self.active.remove(current)
        return self.compiled[ref]

    def _node(self, ref):
        if ref in self.stops:
            return {'stop': self.stops[ref]}
        stmt = self.flow.statements[ref]
        if stmt.kind == 'menu':
            return {'stop': {'kind': 'menu', 'ref': ref}}
        if stmt.kind in ('return', 'restart'):
            return {'stop': {'kind': 'stage', 'ref': ref}}
        following = self.flow.arcs[ref]
        if not all(following):
            raise ValueError(f'未定位操作后继 {ref}')
        if stmt.kind in ('if', 'elif'):
            yes, no = (self.compiled.get(target, target) for target in following)
            if yes == no:
                return yes
            guard = condition(stmt.payload)
            # 结算时逐一记下见过的声音并清空同行标记。每个声音单独做三值“或”，
            # 这样缺少一段前史也能保留其余已知记录。
            if isinstance(guard, dict) and guard.get('truthy') is True:
                heard = self.nodes.get(yes, {})
                reset = self.nodes.get(heard.get('next'), {})
                field = guard['name']
                changes = heard.get('effects', [])
                if (len(changes) == 1 and changes[0].get('set') is True and
                        changes[0]['name'] != field and reset.get('next') == no and
                        reset.get('effects') == [{'name': field, 'set': False}]):
                    return {'effects': [{'name': changes[0]['name'], 'or': field},
                                        {'name': field, 'set': False}], 'next': no}
            return {'when': guard, 'yes': yes, 'no': no}
        target, = following
        successor = self.compiled.get(target, target)
        if stmt.kind in ('assign', 'default'):
            name, op, expr = stmt.payload
            if name not in self.observed:
                return successor
            change = {'name': fact_name(name)}
            if stmt.kind == 'default':
                value = self.flow.defaults.get(name, UNKNOWN)
                if value is UNKNOWN:
                    return successor
                change['initial'] = value
            elif name in EXTERNAL:
                change['unknown'] = True
            elif isinstance(expr, ast.Name) and op == '=':
                change['copy'] = fact_name(expr.id)
            elif op == '=':
                change['set'] = ast.literal_eval(expr)
            else:
                change['add'] = ast.literal_eval(expr) * (1 if op == '+=' else -1)
            return {'effects': [change], 'next': successor}
        if stmt.kind == 'grant':
            return {'events': [stmt.payload], 'next': successor}
        return successor


def prove_cycles(nodes, defaults):
    """每条回边都要跨过相同计数的界限，并在同一方向推进。未知起点保留初值边界。"""
    incoming = defaultdict(set)
    for source, node in nodes.items():
        for key in ('yes', 'no', 'next'):
            if key in node:
                incoming[node[key]].add(source)
    # 切开待证明的回边后，剩余图必须能拓扑排序，避免漏掉另一条独立循环。
    rest = {ref for ref, node in nodes.items() if not node.get('loop')}
    order = TopologicalSorter({ref: incoming[ref] & rest for ref in rest})
    try:
        order.prepare()
    except CycleError as error:
        raise ValueError(f'循环缺少计数与出口证明 {error.args[1]}') from error
    bounds = {}
    for start, first in nodes.items():
        if not first.get('loop'):
            continue
        ancestors = {start}
        pending = [start]
        while pending:
            for parent in incoming[pending.pop()] - ancestors:
                ancestors.add(parent)
                pending.append(parent)
        # 只走可返回该起点的边。计数、条件和增量必须在每条回路上同时成立。
        common = None
        paths = [(first['next'], (), ())]
        while paths:
            ref, trail, guards = paths.pop()
            if ref not in ancestors:
                continue
            if ref == start:
                progress = set()
                for guard in guards:
                    name = guard['name']
                    increments = [effect.get('add') for step in trail
                                  for effect in nodes[step].get('effects', ()) if effect['name'] == name]
                    if not increments or None in increments or type(defaults.get(name)) is not int:
                        continue
                    if all(v > 0 for v in increments) and ('max' in guard or 'value' in guard):
                        progress.add((name, 'min' if 'max' in guard else 'once'))
                    if all(v < 0 for v in increments) and ('min' in guard or 'value' in guard):
                        progress.add((name, 'max' if 'min' in guard else 'once'))
                common = progress if common is None else common & progress
                continue
            if ref in trail:
                raise ValueError(f'循环 {start} 中包含独立回路 {ref}')
            node = nodes[ref]
            path = (*trail, ref)
            if 'when' in node:
                guard = node['when']
                terms = (*guards, guard) if isinstance(guard, dict) and 'name' in guard else guards
                paths.extend([(node['yes'], path, terms), (node['no'], path, guards)])
            elif 'next' in node:
                paths.append((node['next'], path, guards))
        if not common:
            raise ValueError(f'循环 {start} 缺少可证明的计数推进或退出条件')
        name, bound = sorted(common)[0]
        if bound != 'once':
            bounds[start] = {'name': name, bound: defaults[name]}
    return bounds


def transition_stops(links, leave):
    stages = STAGES | {site['success'] for site in leave}
    stages.update(label for group in links['stages'].values() for label in group)
    stops = {name: 'stage' for name in stages}
    stops.update({name: 'chapter' for name in chapter_labels(links)})
    stops['credits'] = 'ending'
    return stops


def compile_rules(flow, links, leave):
    stops = transition_stops(links, leave)
    graph = TransitionGraph(flow, stops)
    destinations = defaultdict(list)
    for pos, key in links['entrances'].items():
        destinations[key + '_1_start'].append(pos)
    for pos, label in links['chapters'].items():
        destinations[label].append(pos)
    for pos, labels in links['stages'].items():
        for label in labels:
            destinations[label].append(pos)
    transitions = {}
    for position, actions in links['operations'].items():
        for action in actions:
            refs = action['options']
            start, *aliases = refs
            root = graph.compile(start)
            item = {'when': condition(flow.statements[start].payload), 'next': root, 'to': position}
            if aliases:
                item['variants'] = {}
                for ref in aliases:
                    if graph.compile(ref) != root:
                        raise ValueError(f'{action["id"]} 的 {ref} 与主项后果不同')
                    item['variants'][ref] = condition(flow.statements[ref].payload)
            transitions[action['id']] = item

    # 从入章停点按需继续。保留入章前事实，入章动作只执行一次。
    entries = {}
    for label, kind in sorted(stops.items()):
        if kind == 'ending':
            continue
        entry, = flow.arcs[flow.labels[label]]
        entries[label] = graph.compile(entry)
    defaults = {fact_name(k): v for k, v in sorted(flow.defaults.items())
                if v is not UNKNOWN and k in graph.observed}
    bounds = prove_cycles(graph.nodes, defaults)
    replay_fields = {key: fact_name(key) for key in sorted(flow.defaults)
                     if key.endswith(('_mound', '_end')) and fact_name(key) in defaults}
    return transitions, {'entries': entries, 'destinations': dict(destinations), 'replayFields': replay_fields,
                         'defaults': defaults, 'bounds': bounds, 'nodes': dict(sorted(graph.nodes.items()))}


def check_transitions(flow, links, *, write=False):
    from verify_routes import data, read
    positions = {v['id'] for v in data('chart')['vertices']}
    problems = list(binding_issues(flow, links, positions))
    if problems:
        raise ValueError(f'菜单或位置引用待定位 {problems}')
    transitions, program = compile_rules(flow, links, data('conditional-menus')['emptyReturn']['sites'])
    menus = {action['menu'] for group in links['operations'].values() for action in group}
    missing = {node['stop']['ref'] for node in program['nodes'].values()
               if node.get('stop', {}).get('kind') == 'menu'} - menus
    if missing:
        raise ValueError(f'菜单停点缺少操作 {sorted(missing)}')
    rules = read(RULES)
    if write:
        rules['transitions'] = transitions
        RULES.write_text(json.dumps(rules, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
        STOPS.write_text(json.dumps(program, ensure_ascii=False, separators=(',', ':')) + '\n',
                         encoding='utf-8', newline='\n')
    elif rules.get('transitions') != transitions or read(STOPS) != program:
        raise ValueError('操作条件或后果与游戏脚本不一致，请核对后重新生成路线转移')
    return {'操作': len(transitions), '转移节点': len(program['nodes']), '章节和阶段入口': len(program['entries'])}


if __name__ == '__main__':
    from verify_routes import read, script_sources
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true', help='写入操作条件与停点')
    args = parser.parse_args()
    scripts = script_sources(Path(os.environ['STP_GAME']))
    print(check_transitions(ScriptFlow(scripts), read(Path(__file__).with_name('route-links.json')),
                            write=args.write))
