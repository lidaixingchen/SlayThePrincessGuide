"""按地图来路核对菜单顺序和停点，从游戏菜单反查地图覆盖。"""

import argparse
import ast
from collections import Counter, defaultdict, deque
from copy import copy
from functools import cache
from pathlib import Path
import json
import os
import subprocess

from route_scripts import ScriptFlow, UNKNOWN, same_value
from route_approaches import expand_approaches, verify_approaches, web_deliveries
from route_bindings import binding_issues, project_bindings
from route_boundaries import check_boundaries, check_stop_paths
from route_compiled import check_compiled
from route_coverage import (ChoiceTargets, ReachableMenus, external_operations, partial_stops,
                            web_stop, witness_sequences)
from route_rounds import FIGHT_STAGE, StageChoices, expand_chapters
from route_finales import FINALE, FinalePaths
from route_menu_audit import bound_options, menu_differences, web_prefixes
from route_options import discover_voicing_groups
from route_regression import regression_counts, regressions
from route_transitions import STAGES, check_transitions, fact_name, transition_stops
from route_witnesses import ReachablePaths
from route_history import WITNESSES
from route_display import check_display
from route_encounters import encounter_histories
from route_leaves import expand_leaves
from route_paths import (MapPaths, append_operation, check_trail_replays, exclusions, explicit_steps, history_seeds,
                         operation_source, settlement_targets)
from route_stages import read_runs
from route_successors import SuccessorSearch, verify_successors
from verify_forks import RUN_BOUNDARIES, chapter_labels, menu_refs
from verify_routes import EXAMPLES, OPENING, ROOT, archive_sources, arrival, data, read, scenario_sources


REPORT = ROOT / 'artifacts' / '路线图验收' / '分岔'
GAP_STATUS = {
    'constant': '按脚本默认值与已解析赋值，可选条件恒假',
    'credits': '结局后的片尾菜单',
    'entry': '未发现可接入的章节或阶段',
    'history': '需补充可从开局执行的来路',
    'conditional': '依赖尚未确定的条件',
    'limit': '搜索达到上限',
}
START = 'start'
RESTART = 'restart_start'
ENDING = 'final_ending'
BINDING_STATUS = {
    'orphan': '操作图元未经过', 'scene': '只有场景引用', 'destination': '待核地图出口',
    'matched': '找到操作序列', 'blocked': '操作序列受阻', 'conditional': '条件待核',
    'limit': '搜索超限', 'unmapped': '待定位',
}
PROOF_STATUS = {
    'exact': '原序列可达', 'optional': '补选可省', 'required': '需要补选',
    'different': '停点、状态或授予有差异', 'conditional': '条件待核',
    'limit': '搜索超限', 'blocked': '序列受阻', 'unmapped': '待定位',
}
PATH_STATUS = {
    'exact': '原序列', 'expanded': '展开已绑定菜单', 'required': '缺少必选菜单',
    'conditional': '条件待核', 'limit': '搜索超限', 'history': '前史待核',
    'blocked': '受阻', 'unmapped': '待定位', 'different': '实际状态、声音或结算与图示不同',
}


def merge_facts(left, right):
    """汇合时只保留各条来路一致的赋值。缺失的变量可取任意值。"""
    return {key: value for key, value in left.items() if same_value(right.get(key, UNKNOWN), value)}


class ChapterFlow:
    def __init__(self, flow, mapping, entry_menus=(), observe=(), histories=(), stages=()):
        self.flow = flow
        self.local = copy(flow)
        # 进章时前文可能改变任意默认值，只有本段脚本的赋值可以排除路径。
        self.local.defaults = {}
        entry_menus = tuple(entry_menus)
        self.hints = {ref for menu in entry_menus for ref in menu}
        self.chapters = {flow.labels[name]: name for name in chapter_labels(mapping) if name in flow.labels}
        self.labels = {ref: name for name, ref in flow.labels.items()}
        stage_labels = {name for names in mapping['stages'].values() for name in names}
        other_stops = RUN_BOUNDARIES | {'mirror_sort', 'begin_quiet'} | set(stages) | stage_labels
        self.barriers = frozenset(self.chapters) | {flow.labels[name] for name in other_stops & flow.labels.keys()}
        names = flow.read | flow.defaults.keys() | {
            stmt.payload[0] for stmt in flow.statements.values() if stmt.kind == 'assign'
        }
        self.voices = tuple(sorted(name for name in names if name.startswith('trait_')))
        self.observed = tuple(sorted(set(observe) | set(self.voices) | ({ENDING, 'blade_held'} & names)))
        self.routes = ReachablePaths(self, entry_menus, histories)
        self.paths = None

    def stop_kind(self, ref):
        name = self.labels.get(ref)
        statement = self.flow.statements[ref]
        if ref in self.chapters:
            return 'chapter'
        if name in (START, RESTART) or statement.kind == 'restart':
            return 'restart'
        if name == 'credits':
            return 'ending'
        if ref in self.barriers:
            return 'stage'
        if statement.kind == 'menu':
            return 'menu'
        if statement.kind == 'return':
            return 'return'
        if not any(self.flow.arcs[ref]):
            return 'unresolved'
        return None

    @cache
    def option_stops(self, choice):
        """枚举选中后不再操作能遇到的脚本停点，条件可行性由重放核对。"""
        active = set()
        complete = set()
        stops = set()
        pending = [(choice, False)]
        while pending:
            ref, leave = pending.pop()
            if leave:
                active.remove(ref)
                complete.add(ref)
                continue
            if ref in active:
                stops.add((ref, 'loop'))
                continue
            if ref in complete:
                continue
            if kind := self.stop_kind(ref):
                stops.add((ref, kind))
                complete.add(ref)
                continue
            active.add(ref)
            pending.append((ref, True))
            following = self.flow.arcs[ref]
            if None in following:
                stops.add((ref, 'unresolved'))
            pending.extend((dest, False) for dest in following if dest is not None)
        return tuple(sorted(stops))

    @cache
    def advance(self, inputs, targets, excluded, *, revisit=False, fields=None):
        """合并到达锚点的共同事实。顺序核对止于首次到达，入口条件核对还需计入再次到达。"""
        barriers = self.barriers | excluded
        graph = self.flow.visibility_graph if revisit else self.local
        allowed = graph.distances(targets, barriers.difference(targets))
        states = {}
        pending = deque()
        reached = {}

        def add(ref, facts):
            if ref not in allowed or ref in excluded:
                return
            if fields is not None:
                facts = {key: value for key, value in facts.items() if key in fields and value is not UNKNOWN}
            if ref in states:
                facts = merge_facts(states[ref], facts)
                if facts == states[ref]:
                    return
            states[ref] = facts
            pending.append(ref)

        for prior, facts in inputs:
            for ref in graph.arcs[prior]:
                add(ref, dict(facts))
        while pending:
            ref = pending.popleft()
            following, state, _ = graph._advance(ref, states[ref])
            if not following and ref in self.flow.choices:
                continue
            if ref in targets:
                reached[ref] = tuple(sorted((k, v) for k, v in state.items() if v is not UNKNOWN))
            if ref not in barriers and (revisit or ref not in targets):
                for dest in following:
                    add(dest, state)
        return tuple(sorted(reached.items()))

    @cache
    def direct_chapters(self, choice):
        """所有后续分支都在下次菜单、其他阶段、循环或结束之前进入某章，才算直接进章。"""
        stops = self.option_stops(choice)
        return tuple(ref for ref, kind in stops) if all(kind == 'chapter' for _, kind in stops) else ()

    def milestones(self, trail, branches):
        groups = []
        for source, point in trail['forks']:
            item = branches[source, point]
            refs = menu_refs(self.flow, item)
            if not refs:
                continue
            append_operation(self, groups, (point, refs))
        targets = tuple(self.flow.labels[n] for n in trail.get('stop', []) if n in self.flow.labels)
        if targets and set(targets) <= self.chapters.keys():
            groups.append((trail['end'], targets))
        return groups

    @cache
    def check_sequence(self, entry, steps, excluded):
        """逐状态重放整段，避免在汇合后拼接不同来路的赋值。"""
        ends = self.barriers.intersection(steps[-1])
        # 按脚本位置和已通过的锚点数分配搜索预算，变量取值仍可能使搜索超限。
        budget = len(self.flow.arcs) * (len(steps) + 1)
        scope = {'excluded': (self.barriers - ends) | excluded, 'stop_on': ends, 'budget': budget,
                 'observe': self.observed}
        exact = self.local.follow(entry, steps, allow_extra=False, **scope)
        if exact.status == 'matched':
            return exact
        return self.local.follow(entry, steps, **scope)

    @cache
    def prove_sequence(self, entry, steps, excluded):
        ends = frozenset(steps[-1])
        script = self.flow if entry == START else self.local
        blocked = (self.barriers - ends) | excluded
        incoming = script.distances(steps[-1], blocked)
        budget = min(len(script.arcs), len(incoming) * (len(steps) + 1))
        return script.prove_sequence(entry, steps, excluded=blocked,
                                     stop_on=ends, observe=self.observed, budget=budget,
                                     prefer_known_supplement=entry == START)

    def screen(self, entries, steps, excluded):
        states = tuple((self.flow.labels[n], ()) for n in entries)
        for index, options in enumerate(steps):
            after = self.advance(states, options, excluded)
            if not after:
                return index, states
            states = after
        return len(steps), states

    def replay(self, entry, steps, excluded=(), facts=None, *, exact=False, stops=(), stop_awards=False):
        """从第一章寻找一个具体例子。补入的对话完整保留，搜索超限只记为待核。"""
        initial = self.flow.labels[entry]
        groups = [(initial,), *steps] if entry != START else steps
        allowed = {initial, *groups[-1]}
        blocked = (self.barriers - allowed) | set(excluded)
        scope = {'excluded': blocked, 'facts': facts, 'observe': self.observed,
                 'allow_extra': not exact, 'extra_after': int(entry != START),
                 'stop_on': stops, 'stop_after': len(groups) - 1, 'prefer_known': exact,
                 'grant_after': len(groups) - 1 if stop_awards else 0}
        result = self.flow.follow(START, groups, **scope)
        if result.status == 'limit' and self.hints:
            result = self.flow.follow(START, groups, preferred=self.hints, **scope)
        path = {**self.evidence(result), 'facts': facts or {}, 'entry': entry, 'start': START}
        if result.status == 'matched' and result.stop in self.chapters:
            path['arrival'] = self.chapters[result.stop]
            path['voices'] = [k for k, v in result.values if k in self.voices and v is True]
        return path

    def evidence(self, check):
        return {'status': check.status, 'reached': check.reached, 'choices': check.choices,
                'extra': check.extra, 'extraAt': check.extra_at, 'unknown': check.unknown,
                'stop': check.stop, 'values': dict(check.values),
                'grants': list(self.flow.reward_order(check.grants)), 'grantRefs': check.grants}

    def trace_menu(self, ref, ends, bound):
        """整组菜单没有图元时，从脚本逆推最近入口，正向复核候选路线。"""
        distances = self.flow.distances((ref,), self.barriers)
        entries = {**self.chapters, self.flow.labels[START]: START}
        nearest = [r for r in entries if r in distances]
        if not nearest:
            return {'status': 'unmapped', 'choices': (), 'unknown': (), 'facts': {}}
        entry = START if ref.split(':')[0] in OPENING else entries[min(nearest, key=distances.get)]
        path = self.replay(entry, [(ref,), ends], stop_awards=True)
        history = EXAMPLES['counter']
        if path['status'] == 'matched' or entry != arrival(history['key']):
            return path
        facts = {history['previous']: True}
        anchors = sorted(bound & self.flow.choices & distances.keys(), key=lambda x: (distances[x], x))
        for option in anchors:
            attempt = self.replay(entry, [(option,), (ref,), ends], facts=facts, stop_awards=True)
            if attempt['status'] == 'matched':
                return attempt
        return path


def binding_sites(mapping, kind):
    sites = defaultdict(set)
    for position, refs in mapping[kind].items():
        for ref in [refs] if isinstance(refs, str) else refs:
            sites[ref].add(position)
    return sites


def proof_evidence(model, trail, groups, excluded):
    steps = tuple(refs for _, _, refs in groups)
    for entry in trail['entry']:
        proof = model.prove_sequence(entry, steps, excluded)
        item = {'entry': entry, 'status': proof.status, 'exact': model.evidence(proof.exact),
                'path': model.evidence(proof.path)}
        if proof.restricted is not None:
            item['restricted'] = model.evidence(proof.restricted)
        if proof.status != 'required':
            yield item
            continue
        index, _ = proof.path.extra_at[0]
        position, next_point, _ = groups[index]
        previous = groups[index - 1][0] if index else -1
        point = groups[index - 1][1] if index else trail['start']
        item.update({'point': point, 'nextPoint': next_point,
                     'menu': proof.missing_menu, 'options': proof.options,
                     'mapGap': trail['path'][previous + 1:position]})
        if proof.missing_menu is None or not index or item['mapGap'] or trail['unknown']:
            item['pending'] = 'map-coverage' if not index or item['mapGap'] else 'context'
            yield item
            continue
        witness_steps = [(ref,) for ref in (*proof.path.choices, proof.path.stop)]
        item['witness'] = model.replay(entry, witness_steps, excluded, exact=True)
        if item['witness']['status'] != 'matched':
            item['pending'] = 'history'
        yield item


def check_binding(model, ref, ends, trails, branches, mapping, vertices):
    """直接进章操作可以在单向路段上。按同一条地图来路核对最后一次选择和实际出口。"""
    if not trails:
        return {'status': 'orphan'}
    evidence = {'status': 'destination'}
    def order(pair):
        trail, _ = pair
        history = trail.get('identity', {}).get('history')
        return (history not in (None, 'opening'), history == 'empty', bool(trail['unknown']), len(trail['path']))

    for trail, position in sorted(trails, key=order):
        if any(name not in model.flow.labels for name in trail['entry']):
            evidence = {'status': 'unmapped', 'path': trail['path']}
            continue
        targets = tuple(model.flow.labels[n] for n in trail.get('stop', []) if model.flow.labels.get(n) in ends)
        if not targets:
            continue
        groups = [(index, point, step) for index, point, step in explicit_steps(model, trail, mapping, vertices)[0]
                  if set(step) - model.chapters.keys()]
        # 选中后直达章节，后面不能再插入别的菜单。单向操作也必须在原位置执行。
        point = trail['path'][position]
        site = vertices[point]['id']
        primary = mapping.get('choices', {}).get((site, ref), ref)
        source = mapping.get('departures', {}).get(site, {}).get(primary)
        if source and vertices[operation_source(trail, position)]['id'] != source:
            continue
        if groups and groups[-1][0] == position and primary in groups[-1][2]:
            groups.pop()
        elif groups and groups[-1][0] > position:
            if evidence['status'] == 'destination':
                evidence = {'status': 'blocked', 'path': trail['path'], 'following': trail['path'][groups[-1][0]]}
            continue
        groups.append((position, point, (ref,)))
        sequence = tuple(refs for _, _, refs in groups) + (targets,)
        excluded = exclusions(mapping, vertices, trail)
        if model.paths is not None and trail.get('identity', {}).get('history'):
            for before in model.paths.inputs(trail):
                required = model.paths.requirements(trail['path']) if before.entry == START else ()
                check, replay = model.paths.run(before, sequence, excluded, required)
                if check['status'] not in ('exact', 'expanded') or replay.choices[-1] != ref:
                    continue
                record = model.routes.record(replay, before.entry, before.prefix, before.previous, before.state)
                return {**record, 'path': trail['path'], 'arrival': replay.stop, 'prefixTrace': before.trace,
                        'trace': model.paths.located_trace(groups, check),
                        'mapPrefix': trail['prefix'], 'history': trail['identity']['history'],
                        'extraAt': check['extraAt'], 'extra': [option for _, option in check['extraAt']],
                        'optionGrants': record['grants'], 'grants': [g['item'] for g in replay.grants]}
        else:
            for entry in trail['entry']:
                witness = model.routes.witness(entry, sequence, excluded)
                if witness:
                    check, record = witness
                    return {**model.evidence(check), 'entry': entry, 'path': trail['path'],
                            'prefix': record['prefix'], 'previousRun': record['previousRun'],
                            'facts': record['facts'], 'menu': record['menu'], 'arrival': model.chapters[check.stop],
                            'optionGrants': record['grants']}
        reached, _ = model.screen(trail['entry'], sequence, excluded)
        if reached < len(sequence):
            if evidence['status'] == 'destination':
                evidence = {'status': 'blocked', 'path': trail['path'], 'reached': reached}
            continue
        for entry in trail['entry']:
            check = model.check_sequence(entry, sequence, excluded)
            if check.status == 'blocked' and evidence['status'] not in ('destination', 'blocked'):
                continue
            evidence = {**model.evidence(check), 'entry': entry, 'path': trail['path']}
            if check.status == 'matched':
                evidence['status'] = 'conditional'
    return evidence


def reverse_choices(model, mapping, trails, vertices, bindings, candidates, search=None):
    """逐个停点保留可见性、条件、授予和地图操作位置。"""
    flow = model.flow
    operations = binding_sites(mapping, 'operations')
    scenes = binding_sites(mapping, 'scenes')
    sites = defaultdict(list)
    related = defaultdict(list)

    def parent_menu(choice):
        return next(ref for ref in flow.reverse[choice] if flow.statements[ref].kind == 'menu')

    root = flow.labels[START]
    root_menus = {ref for following in flow.arcs[root] if following is not None
                  for ref, kind in model.option_stops(following) if kind == 'menu'}
    for trail in trails:
        if any(name not in model.flow.labels for name in trail['entry']):
            continue
        groups, _ = explicit_steps(model, trail, mapping, vertices)
        for index, (_, point, refs) in enumerate(groups):
            prefix = tuple(options for _, _, options in groups[:index])
            next_refs = groups[index + 1][2] if index + 1 < len(groups) else ()
            expected = tuple(sorted({parent_menu(ref) if ref in flow.choices else ref for ref in next_refs}))
            for choice in refs:
                if choice in flow.choices:
                    contexts = [(entry, point, prefix, expected, trail) for entry in trail['entry']]
                    sites[choice].extend(contexts)
                    related[parent_menu(choice)].extend(contexts)

    direct_witnesses = {(item['choice'], item['stop']): item for item in candidates
                        if item['status'] == 'matched' and item['stop']}
    direct_witnesses.update({(ref, stop): record for ref, stops in model.routes.arrivals.items()
                             for stop, record in stops.items()})
    direct_bindings = {(item['choice'], item['id']): item for item in bindings}
    results = []
    outcomes = defaultdict(list)
    for choice in sorted(flow.choices):
        menu = parent_menu(choice)
        stops = model.option_stops(choice)
        # 全部选项隐藏时可以直接越过菜单。具体重放保留当次实际遇到的首个停点。
        arrivals = dict(model.routes.arrivals.get(choice, {}))
        if search:
            arrivals.update(search.results.get(choice, {}))
        skipped = {(ref, model.stop_kind(ref)) for ref, record in arrivals.items() if record.get('skippedMenus')}
        if skipped:
            stops = tuple(sorted(set(stops) | skipped))
        entries = sites.get(choice, ())
        contexts = entries or related.get(menu, ())
        anchor = min(contexts, key=lambda item: (item[0] != START, len(item[2])), default=None)
        stop_refs = frozenset(ref for ref, kind in stops if kind not in ('loop', 'unresolved'))
        partial = partial_stops(stops)
        catalog = mapping.get('catalog', {})
        locations = catalog.get(choice, [])
        if partial and locations:
            model.routes.explore(choice, entries, catalog.keys())
        group = {'menu': menu, 'choice': choice, 'locations': locations,
                 'operationIds': sorted(action['operationId'] for action in locations),
                 'positionIds': sorted(operations[choice] | {item['position'] for item in locations}),
                 'sceneIds': sorted(scenes[choice]), 'partialChapter': partial, 'stops': []}
        for stop, kind in stops:
            item = {'ref': stop, 'kind': kind, 'label': model.labels.get(stop),
                    'status': 'unresolved', 'entry': None, 'start': menu, 'facts': {},
                    'coverage': 'unbound' if not scenes[choice] else 'scene'}
            if kind in ('loop', 'unresolved'):
                group['stops'].append(item)
                continue
            check = model.local.follow(menu, [(choice,), (stop,)], allow_extra=False, observe=model.observed)
            item.update(model.evidence(check), status='history' if check.status == 'matched' else check.status)
            reached = search.results.get(choice, {}).get(stop) if search else None
            concrete = model.routes.arrivals.get(choice, {}).get(stop) or direct_witnesses.get((choice, stop))
            if reached and (reached['coverage'] == 'operation' or concrete is None):
                concrete = reached
            if anchor is not None and concrete is None:
                entry, point, prefix, expected, trail = anchor
                coverage = 'review' if entries else item['coverage']
                item.update(entry=entry, id=vertices[point]['id'], coverage=coverage, expected=expected)
                script = flow if entry == START else model.local
                context = script.follow(entry, (*prefix, (choice,), (stop,)),
                                        excluded=(model.barriers - {stop}) | exclusions(mapping, vertices, trail),
                                        observe=model.observed, allow_extra=False, stop_on=stop_refs,
                                        stop_after=len(prefix) + 1, grant_after=len(prefix) + 1)
                if context.status == 'matched':
                    item.update(model.evidence(context), status='history' if entry != START else 'matched')
                    if entry == START and concrete is None:
                        concrete = {**item, 'start': START}
                        if entries and expected:
                            concrete['coverage'] = 'anchored' if stop in expected else 'different'
                elif entry == START:
                    item.update(model.evidence(context))
            if concrete is None and menu in root_menus and (anchor is None or not anchor[2]):
                witness = model.replay(START, [(choice,), (stop,)], exact=True, stops=stop_refs, stop_awards=True)
                item.update(witness)
                if witness['status'] == 'matched':
                    concrete = witness
            if concrete is not None:
                if 'prefix' in concrete:
                    item.pop('id', None)
                    item.pop('expected', None)
                    item['coverage'] = 'operation'
                item.update(concrete)
                if item['values'].get(ENDING) and kind in ('return', 'ending'):
                    item['kind'] = 'ending'
                    item['ending'] = item['values'][ENDING]
                if kind == 'ending' and not item['values'].get(ENDING):
                    item['status'] = 'conditional'
                if item['status'] == 'matched':
                    effect = (menu, stop, item['kind'], item['entry'], item['coverage'], tuple(item.get('previousRun', ())),
                              (*item.get('prefix', ()), *item['choices'][:-1]),
                              tuple(sorted(item['facts'].items())), tuple(sorted(item['values'].items())),
                              tuple(item['grants']))
                    outcomes[effect].append(choice)
            for site in sorted(operations[choice]):
                binding = direct_bindings.get((choice, site), {})
                if binding.get('status') == 'matched' and binding.get('stop') == stop:
                    if 'prefix' in item:
                        item.setdefault('bindingIds', []).append(site)
                        continue
                    item['id'] = site
                    if item['coverage'] != 'anchored':
                        item['coverage'] = 'supplemented' if binding['extra'] else 'history'
                    break
            group['stops'].append(item)
        results.append(group)
    if search:
        classify_partial_stops(search, results)
    grouped = [{'menu': menu, 'stop': stop, 'kind': kind, 'entry': entry, 'coverage': coverage,
                'prefix': prefix, 'previousRun': prior,
                'facts': dict(facts), 'values': dict(values), 'grants': grants,
                'choices': refs, 'basis': ('menu', 'entry', 'coverage', 'previousRun', 'prefix', 'facts', 'stop', 'values', 'grants')}
               for (menu, stop, kind, entry, coverage, prior, prefix, facts, values, grants), refs in outcomes.items()]
    return results, grouped


def classify_partial_stops(search, rows):
    """单条来路受阻不能排除整个停点。按选项检查所有进章、菜单和阶段候选。"""
    unresolved = defaultdict(dict)
    for row in rows:
        if not row['partialChapter']:
            continue
        for stop in row['stops']:
            if web_stop(stop) or stop['kind'] in ('loop', 'unresolved'):
                continue
            if stop['status'] == 'matched' and 'prefix' in stop:
                stop['prefixSearch'] = 'script'
            else:
                unresolved[row['choice']][stop['ref']] = stop
    conflicts = search.entry_conflicts(unresolved)
    for choice, stops in unresolved.items():
        for ref, stop in stops.items():
            if (choice, ref) in conflicts:
                stop['prefixSearch'] = 'entry'
                stop['entryEvidence'] = conflicts[choice, ref]
            else:
                stop['prefixSearch'] = 'limit' if ref in search.pending_stops.get(choice, ()) else 'pending'


def transfer_choices(model, mapping, branches, trails, vertices):
    operations = binding_sites(mapping, 'operations')
    scenes = binding_sites(mapping, 'scenes')
    bound = operations.keys() | scenes.keys()
    prefixes = defaultdict(set)
    paths = defaultdict(list)
    for trail in trails:
        for position, point in enumerate(trail['path']):
            site = vertices[point]['id']
            paths[site].append((trail, position))
        if any(name not in model.flow.labels for name in trail['entry']):
            continue
        groups = model.milestones(trail, branches)
        for i, (_, refs) in enumerate(groups):
            for ref in refs:
                for parent in model.flow.reverse[ref]:
                    if model.flow.statements[parent].kind == 'menu':
                        prefixes[parent].add((trail['entry'][0], tuple(options for _, options in groups[:i])))
    siblings = []
    independent = []
    bindings = []
    direct = {r: ends for r in sorted(model.flow.choices) if (ends := model.direct_chapters(r))}
    for ref, ends in direct.items():
        if ref in operations:
            for site in sorted(operations[ref]):
                evidence = check_binding(model, ref, ends, paths[site], branches, mapping, vertices)
                bindings.append({'choice': ref, 'id': site, **evidence})
            continue
        if ref in scenes:
            for site in sorted(scenes[ref]):
                bindings.append({'choice': ref, 'id': site, 'status': 'scene'})
            continue
        for menu in model.flow.reverse[ref]:
            if model.flow.statements[menu].kind != 'menu':
                continue
            if menu in prefixes:
                candidates = siblings
                attempts = sorted(prefixes[menu], key=lambda pair: (len(pair[1]), pair))
                for entry, prefix in attempts:
                    path = model.replay(entry, [*prefix, (ref,), ends], stop_awards=True)
                    if path['status'] == 'matched':
                        break
            else:
                candidates = independent
                path = model.trace_menu(ref, ends, bound)
            possible = model.advance(((ref, ()),), ends, frozenset())
            guards = [ast.unparse(model.flow.statements[x].payload) for x in path['unknown']
                      if model.flow.statements[x].payload is not None]
            candidates.append({'menu': menu, 'choice': ref, 'targets': [model.chapters[x] for x, _ in possible],
                               'guards': guards, **path})
    return direct, siblings, independent, bindings


def inspect(flow, mapping, report, vertices, entry_menus=(), *, observe=(), histories=(), seeds=None, rules=None,
            runs=None, stages=(), suite=None, settlements=None, archive=None, empty_return=None):
    entry_menus = tuple(entry_menus)
    model = ChapterFlow(flow, mapping, entry_menus, observe, histories)
    trails = report['trails']
    if 'catalog' in mapping:
        model.paths = MapPaths(model, mapping, vertices, trails, seeds, rules)
    finales = FinalePaths(model.paths, runs, suite['finales']) if suite and 'finales' in suite else None
    branches = {(row['point'], opt['point']): opt for row in report['rows'] for opt in row['options']}
    covered = {tuple(pair) for t in trails for pair in t['forks']}
    if covered != branches.keys():
        raise ValueError(f'章内遍历与实际分岔不符 {covered ^ branches.keys()}')

    # 从同一入口其他来路已记录的声音，确定该入口需要比对的脚本变量。
    voices = defaultdict(lambda: defaultdict(set))
    for trail in trails:
        if trail.get('stop'):
            for name, value in trail['conditions'].items():
                if name.endswith('Voice') and value != 'none':
                    voices[trail['end']][name].add(value)

    direct, siblings, independent, bindings = transfer_choices(model, mapping, branches, trails, vertices)
    findings = defaultdict(list)
    witnesses = {}
    sequences = []
    stage_trails = []
    proofs = []
    actual = []
    settled = []
    endings = []
    counts = Counter()
    for trail in trails:
        if any(name not in flow.labels for name in (*trail['entry'], *trail.get('stop', ()))):
            counts['待定位入口或停点'] += 1
            continue
        groups = model.milestones(trail, branches)
        if model.paths is not None and (history := trail.get('identity', {}).get('history')):
            case = {'start': vertices[trail['start']]['id'], 'mapPrefix': trail['prefix'],
                    'path': [vertices[p]['id'] for p in trail['path']], 'history': history}
            if trail.get('stop'):
                actual.append({**case, 'expected': trail['stop'], 'witness': model.paths.check(trail)})
            elif settlements is not None:
                end = vertices[trail['end']]['id']
                target = settlements.get(end)
                settled.append({**case, 'end': end, 'expected': target, 'witness': model.paths.settle(trail, target)})
        elif finales is not None and FINALE in trail['entry']:
            end = vertices[trail['end']]['id']
            row = finales.check(trail)
            endings.append({'start': vertices[trail['start']]['id'], 'end': end, 'history': row.get('run'),
                            'path': [vertices[p]['id'] for p in trail['path']], 'expected': finales.targets.get(end),
                            'witness': row})
        elif settlements is not None and groups:
            counts['待定位前史'] += 1
        if not groups:
            stage_trails.append({'entry': trail['entry'], 'stop': trail.get('stop', []),
                                 'positions': [vertices[p]['id'] for p in [trail['start'], *trail['path']]]})
            continue
        excluded = exclusions(mapping, vertices, trail)
        steps = tuple(refs for _, refs in groups)
        reached, states = model.screen(trail['entry'], steps, excluded)
        if reached < len(groups):
            point, options = groups[reached]
            findings['顺序冲突', point, tuple(r for r, _ in states), options].append(trail)
            counts['顺序冲突'] += 1
        else:
            checks = [model.check_sequence(entry, steps, excluded) for entry in trail['entry']]
            if all(check.status == 'blocked' for check in checks):
                index = max(check.reached for check in checks)
                point, options = groups[index]
                prior = steps[index - 1] if index else tuple(flow.labels[n] for n in trail['entry'])
                findings['顺序冲突', point, prior, options].append(trail)
                counts['顺序冲突'] += 1
                continue
            sequences.append({'start': trail['start'], 'path': trail['path'],
                              'checks': [{'entry': entry, **model.evidence(check)}
                                         for entry, check in zip(trail['entry'], checks, strict=True)]})
            counts['保留可能'] += 1
            explicit, has_end = explicit_steps(model, trail, mapping, vertices)
            if len(explicit) > 1 and has_end:
                evidence = list(proof_evidence(model, trail, explicit, excluded))
                proofs.append({'start': vertices[trail['start']]['id'], 'path': trail['path'],
                               'anchors': [{'id': vertices[point]['id'], 'refs': refs}
                                           for _, point, refs in explicit], 'checks': evidence})
                if evidence and all(item['status'] == 'required' and not item.get('pending')
                                    for item in evidence):
                    first = min(evidence, key=lambda item: trail['path'].index(item['point']))
                    if first.get('witness', {}).get('status') == 'matched':
                        key = ('必选缺步', first['point'], (first['menu'],), first['options'])
                        findings[key].append(trail)
                        witnesses[key, id(trail)] = first['witness']
                        continue
            if not trail.get('stop') and not trail['cycle'] and all(r in direct for r, _ in states):
                exits = tuple(sorted({dest for r, _ in states for dest in direct[r]}))
                findings['进章断点', trail['end'], tuple(r for r, _ in states), exits].append(trail)
            for name, values in voices.get(trail['end'], {}).items():
                for value in sorted(values):
                    if trail['conditions'].get(name) == value:
                        continue
                    if len(groups) > 1 and all(dict(facts).get('trait_' + value) is True for _, facts in states):
                        findings['声音传递', trail['end'], groups[-2][1], (name, value)].append(trail)

    issues = []
    for (kind, point, source, target), cases in findings.items():
        key = kind, point, source, target
        example = min(cases, key=lambda t: (bool(t['unknown']), len(t['path'])))
        issue = {'kind': kind, 'point': point, 'id': vertices[point]['id'], 'source': source,
                 'target': target, 'count': len(cases), 'example': example, 'cases': cases}
        if kind == '必选缺步':
            issue['witness'] = witnesses[key, id(example)]
        elif kind != '顺序冲突':
            for trail in sorted(cases, key=lambda t: (bool(t['unknown']), len(t['path']))):
                steps = [refs for _, refs in model.milestones(trail, branches)]
                if kind == '进章断点':
                    steps.append(target)
                excluded = exclusions(mapping, vertices, trail)
                for entry in trail['entry']:
                    witness = model.replay(entry, steps, excluded)
                    issue.setdefault('witness', witness)
                    if (witness['status'] == 'matched'
                            and (kind != '声音传递' or 'trait_' + target[1] in witness.get('voices', ()))):
                        issue.update(witness=witness, example=trail)
                        break
                else:
                    continue
                break
            else:
                if issue['witness']['status'] == 'matched':
                    issue['witness']['status'] = 'review'
        issue['blocking'] = kind == '顺序冲突' or issue.get('witness', {}).get('status') == 'matched'
        issues.append(issue)
    for binding in bindings:
        binding['blocking'] = binding['status'] == 'orphan'
    replay_counts = Counter(check['status'] for path in sequences for check in path['checks'])
    binding_counts = Counter(item['status'] for item in bindings)
    candidates = siblings + independent
    search = None
    encounters = {'fields': [], 'cases': [], 'issues': []}
    leaves = {'cases': [], 'issues': []}
    gaps = {}
    reverse_model = model
    approaches = {}
    if 'catalog' in mapping:
        # 图上的连续步骤允许经过交锋轮次和空返的中转标签。选项反查要精确停在第一个事件。
        reverse_model = ChapterFlow(flow, mapping, entry_menus, observe, histories, STAGES | set(stages))
        search = ReachableMenus(reverse_model, mapping['catalog'])
        search.explore(witness_sequences([*actual, *settled, *endings], bindings, entry_menus, runs or {}))
        search.complete()
        targets = ChoiceTargets(search)
        targets.alternate_stops()
        fight = StageChoices(search, FIGHT_STAGE) if suite and FIGHT_STAGE in flow.labels else None
        if fight:
            targets.expand(fight.region)
            fight.expand(fight.deliveries(suite))
        expand_chapters(search, targets.gaps())
        targets = ChoiceTargets(search)
        targets.revisit(targets.gaps())
        successors = SuccessorSearch(search)
        prior_runs = {tuple(choices) for choices, _ in histories}
        if suite and suite.get('meetings'):
            prior_runs.update((*route['choices'], *route.get('meeting', suite['meetings'][0]))
                              for route in suite['deliveries'].values())
        paths = ((*row['previousRun'], *row['prefix'], *row['choices'])
                 for path in (*actual, *settled, *endings) if (row := path['witness'])['status'] in ('exact', 'expanded'))
        successors.expand(paths, prior_runs)
        if fight and suite.get('meetings'):
            successors.expand_rounds(fight, suite)
        if suite and suite.get('leaves'):
            encounters, arrivals = encounter_histories(flow, suite, EXAMPLES['menuChecks']['encounterStage'],
                                                       reverse_model.barriers)
            successors.entries[flow.labels[START]].update(arrivals)
        if empty_return:
            leaves = expand_leaves(search, empty_return)
        if archive:
            menu_checks = EXAMPLES['menuChecks']
            deliveries = web_deliveries(fight, suite, menu_checks['webDeliveries']) if fight else ()
            scopes = [*menu_checks['webScopes'], *menu_checks['openingScopes']]
            approaches = expand_approaches(search, archive, scopes, deliveries)
        gaps = targets.gaps(include_inputs=True, scopes=EXAMPLES['visibilityScopes'])
    reverse, outcome_groups = reverse_choices(reverse_model, mapping, trails, vertices, bindings, candidates, search)
    for row in reverse:
        for stop in row['stops']:
            if proof := approaches.get((row['choice'], stop['ref'])):
                stop['webApproach'] = proof
    menu_replay = check_stop_paths(flow, reverse_model.barriers, reverse) if search else {}
    if search:
        menu_replay['barriers'] = sorted(reverse_model.barriers)
        menu_replay['encounters'] = encounters
        menu_replay['issues'].extend(encounters['issues'])
        menu_replay['leaves'] = leaves
        menu_replay['issues'].extend(leaves['issues'])
    proof_counts = Counter(item['status'] for proof in proofs for item in proof['checks'])
    anchors = [{'id': site, 'ref': ref, 'kind': kind}
               for kind in ('operations', 'scenes', 'terminals')
               for site, refs in mapping.get(kind, {}).items()
               for ref in ((refs,) if isinstance(refs, str) else refs) if ref not in flow.arcs]
    for kind in ('entrances', 'chapters', 'stages'):
        for site, names in mapping[kind].items():
            for name in ((names,) if isinstance(names, str) else names):
                label = arrival(name) if kind == 'entrances' else name
                if label not in flow.labels:
                    anchors.append({'id': site, 'ref': label, 'kind': kind})
    summary = {'分岔': len(report['rows']), '分支': len(covered), '章内路径': len(trails),
               '循环截点': sum(t['cycle'] for t in trails), '含待定条件': sum(bool(t['unknown']) for t in trails),
               **counts, '游戏选项': len(flow.choices), '直接进章选项': len(direct),
               '已绑定直接进章选项': len(direct) - len(candidates),
               '操作与场景位置': len(bindings),
               '阻断项': sum(item['blocking'] for item in issues + bindings),
               '同菜单待核选项': len(siblings), '其他菜单待核选项': len(independent),
               '新游戏可达': sum(c['status'] == 'matched' and not c['facts'] for c in candidates),
               '指定周目可达': sum(c['status'] == 'matched' and bool(c['facts']) for c in candidates),
               '条件待核': sum(c['status'] == 'conditional' for c in candidates),
               '部分后继进章选项': sum(item['partialChapter'] for item in reverse),
               '反查停点': sum(len(item['stops']) for item in reverse), '待定位锚点': len(anchors),
               '阶段图线候选': len(stage_trails)}
    path_counts = Counter(item['witness']['status'] for item in actual)
    settlement_counts = Counter(item['witness']['status'] for item in settled)
    summary['终局图线'] = len(endings)
    summary['终局实证'] = sum(item['witness']['status'] in ('exact', 'expanded') for item in endings)
    kinds = Counter(item['expected']['kind'] for item in settled if item['expected'])
    summary.update({'结算来路': len(settled), '交付来路': kinds['delivery'], '空返来路': kinds['empty'],
                    '第一章结局来路': kinds['ending'], '原序列结算': settlement_counts['exact'],
                    '展开菜单结算': settlement_counts['expanded']})
    first_menus = [item['witness']['firstSupplement'] for item in actual
                   if item['witness']['status'] == 'expanded']
    required_menus = Counter(menu['method'] for menu in first_menus if menu['restricted'] == 'blocked')
    alternatives = sum(menu['restricted'] == 'matched' for menu in first_menus)
    summary.update({'实证来路': len(actual), '原序列进章': path_counts['exact'],
                    '展开菜单进章': path_counts['expanded'], '首个补选菜单必经': sum(required_menus.values()),
                    '其他补选可达': alternatives,
                    '首个补选菜单待核': len(first_menus) - alternatives - sum(required_menus.values())})
    pending = {ref: sorted(reasons) for ref, reasons in search.pending.items()
               if ref not in search.results or 'conditional' in reasons} if search else {}
    if search:
        summary.update(successors.assess(reverse, archive, EXAMPLES['menuChecks']))
        display_scopes = {menu: scope for scope in EXAMPLES['menuChecks']['displayScopes']
                          for menu in scope['menus']}
        display = check_display(search, successors.entries, reverse, menu_replay['continuations'],
                                display_scopes, archive or {})
        menu_replay['display'] = display['menus']
        menu_replay['issues'].extend(display['issues'])
        modes = Counter(proof['mode'] for proof in display['menus'].values())
        departures = Counter(row.get('kind', row['status']) for row in leaves['cases'])
        summary.update({'相遇标记': len(encounters['fields']), '相遇组合': len(encounters['cases']),
                        '相遇组合待核': len(encounters['issues']),
                        '离开前史': len(leaves['cases']), '离开前史待核': len(leaves['issues']),
                        '离开转入阶段': departures['stage'], '离开返回菜单': departures['menu'],
                        '离开条件受限': departures['disabled'],
                        '全条件菜单': len(display['menus']), '入口确认显示': modes['visible'],
                        '开局确认显示': sum('scriptEvidence' in proof for proof in display['menus'].values()),
                        '可变显示菜单': modes['variable'], '显示条件待核': modes['pending']})
        summary['开局可复现选项'] = len(search.results)
        summary['反查停点复验'] = menu_replay['count']
        summary['空菜单续行'] = len(menu_replay['continuations'])
        if menu_replay['choices'] != len(search.results):
            menu_replay['issues'].append({'kind': '反查停点', 'case': START, 'reason': '已复验选项和开局选项总数不符'})
        summary['开局来路待核'] = len(gaps)
        summary['已核网页入口下隐藏'] = sum('webEntryEvidence' in row for row in gaps.values())
        summary['操作库选项'] = len(search.catalog)
        summary['操作库开局可复现'] = sum(any(row['coverage'] == 'operation' for row in records.values())
                                      for records in search.results.values())
        status = Counter(stop.get('prefixSearch') for row in reverse if row['partialChapter'] for stop in row['stops'])
        summary['部分后继候选停点'] = sum(status.values())
        summary['入口条件排除候选'] = status['entry']
        summary['仅脚本复现停点'] = status['script']
        summary['候选停点搜索超限'] = status['limit']
        summary['候选停点待核'] = status['pending'] + status['limit']
    return {'summary': summary, 'replayCounts': replay_counts, 'bindingCounts': binding_counts,
            'settlements': settled, 'settlementCounts': settlement_counts, 'finales': endings,
            'paths': actual, 'pathCounts': path_counts, 'requiredMenus': required_menus, 'stageTrails': stage_trails,
            'issues': issues, 'siblings': siblings, 'independent': independent,
            'direct': direct, 'sequences': sequences, 'bindings': bindings,
            'proofs': proofs, 'proofCounts': proof_counts, 'reverse': reverse,
            'outcomeGroups': outcome_groups, 'anchorIssues': anchors, 'pendingChoices': pending, 'menuReplay': menu_replay,
            'externalChoices': search.external if search else {}, 'unprovenChoices': gaps}


def link_stage_trails(trails, paths):
    """阶段图线须从实际可读的入口，按相同的图元次序抵达事件。"""
    issues = []
    for stage, path in paths.items():
        matched = [row for row in trails if 'stage' not in row and row['positions'] == path['positions']
                   and path['entry'] in row['entry'] and (not row['stop'] or path['event'] in row['stop'])]
        if not matched:
            issues.append({'kind': '阶段图线', 'case': stage,
                           'reason': f"{path['entry']} → {path['event']} 缺少对应的完整地图来路"})
        for row in matched:
            row.update(stage=stage, start=path['entry'], event=path['event'], cases=path['cases'])
    return issues


def report_summary(result):
    counts = result['summary']
    table = [
        f"**阻断项 {counts['阻断项']}**。按首个分歧定位。每行的计数单位不同，不能相加。", '',
        '| 检查范围 | 结果 | 证据位置 |', '| --- | --- | --- |',
        f"| 地图 | {counts['分岔']} 处分岔，{counts['分支']} 条分支，{counts['章内路径']:,} 条章内路径。"
        f"{counts['含待定条件']:,} 条在初筛时需要补充前史，{counts['循环截点']} 个循环截点 | 全图排查.json |",
        f"| 顺序筛查 | 保留 {counts.get('保留可能', 0):,} 条，冲突 {counts.get('顺序冲突', 0)} 条。"
        f"另有 {len(result['stageTrails'])} 条按阶段事件核对 | sequences、issues、stageTrails |",
        f"| 进章实证 | {counts['实证来路']:,} 条来路中，原序列 {counts['原序列进章']:,} 条，"
        f"展开已绑定菜单后到达 {counts['展开菜单进章']:,} 条 | paths |",
        f"| 结算实证 | {counts['结算来路']:,} 条来路中，交付 {counts['交付来路']:,} 条、"
        f"空返 {counts['空返来路']:,} 条、第一章结局 {counts['第一章结局来路']} 条。"
        f"原序列到达 {counts['原序列结算']:,} 条，展开菜单后到达 {counts['展开菜单结算']:,} 条 | settlements |",
        f"| 终局实证 | {counts['终局图线']} 条图线，{counts['终局实证']} 条从完整交付历史走到片尾。"
        "核对交锋回应数、间歇或胜利、小屋持刀与扔刀、结局及授予 | finales |",
        f"| 首个补选菜单 | 固定进章状态后，{counts['首个补选菜单必经']:,} 条必须在该菜单补选，"
        f"{counts['其他补选可达']} 条可改走其他菜单，{counts['首个补选菜单待核']} 条待核 | "
        "paths 中的 firstSupplement |",
        f"| 直达进章 | {counts['直接进章选项']} 个选项，已绑定 {counts['已绑定直接进章选项']} 个，"
        f"共 {counts['操作与场景位置']} 处操作或场景引用 | bindings |",
    ]
    if 'trailReplay' in result:
        replay = result['trailReplay']
        screened = replay['screened']
        table.append(f"| 完整走法复核 | {replay['replayed']:,} 条从开局复验操作与终点变量，"
                     f"{replay['stages']} 条按阶段事件验证。其中初筛需要前史的走法分别为 "
                     f"{screened['replayed']:,} 条和 {screened['stages']} 条 | trailReplay、initialConditions |")
    if '开局可复现选项' in counts:
        table.extend([
            f"| 编译脚本 | {counts['编译脚本']} 份脚本，{counts['编译菜单']} 个菜单，"
            f"{counts['编译选项']:,} 个选项（{counts['编译带条件选项']:,} 个带条件），"
            f"剧情标签 {counts['编译剧情标签']} 个、跳转 {counts['编译跳转']:,} 处、分支条件"
            f" {counts['编译分支条件']:,} 个，差异 {counts['编译脚本差异']} 处 | 条件差分.json 的阻断 |",
            f"| 游戏菜单 | {counts['游戏选项']:,} 个选项，已核可选 {counts['已核可选合计']:,} 个"
            f"（常规重放 {counts['开局可复现选项']:,}、PC 片尾 {counts['片尾可选']}、"
            f"等待重启 {counts['等待重启已核']}） | reverse、boundaryChoices、externalChoices |",
            f"| 菜单条件 | 禁用显示 {counts['禁用显示']} 个，条件隐藏 {counts['条件隐藏']} 个，"
            f"独立测试入口 {counts['独立测试入口选项']} 个，来路待核 {counts['开局来路待核']} 个，"
            f"外部后续待核 {counts['外部后续待核']} 个 | boundaryChoices、unprovenChoices、externalChoices |",
            f"| 反查停点复验 | 从开局重放 {counts['反查停点复验']:,} 条记录，其中 "
            f"{counts['空菜单续行']} 条越过空菜单 | menuReplay |",
            f"| 重回第一章 | {counts['相遇标记']} 个相遇标记，复现 {counts['相遇组合']:,} 种组合，"
            f"待核 {counts['相遇组合待核']} 种 | menuReplay 中的 encounters |",
            f"| 离开前史 | 按交付数从开局复现 {counts['离开前史']} 种情况，转入阶段 "
            f"{counts['离开转入阶段']} 种，返回菜单 {counts['离开返回菜单']} 种，"
            f"不可选 {counts['离开条件受限']} 种，待核 {counts['离开前史待核']} 种 | menuReplay 中的 leaves |",
            f"| 全条件菜单 | {counts['全条件菜单']} 个菜单，已核入口确认显示 {counts['入口确认显示']} 个，"
            f"其中 {counts['开局确认显示']} 个经开局条件复核。可显示也可自动越过 {counts['可变显示菜单']} 个，"
            f"待核 {counts['显示条件待核']} 个 "
            "| menuReplay 中的 display |",
            f"| 其他后继 | 补查 {counts['补查后继候选']} 个候选，网页复现 {counts['补查网页实证']} 个，"
            f"游戏脚本另复现 {counts['补查脚本实证']} 个，已核入口排除 {counts['补查入口排除']} 个，"
            f"开局条件排除 {counts['补查脚本条件排除']} 个，待核 {counts['补查后继待核']} 个 "
            "| reverse 中的 stops[].alternative |",
            f"| 部分后继进章 | {counts['部分后继进章选项']} 个选项，{counts['部分后继候选停点']} 个候选停点。"
            f"网页实证 {counts['部分后继实际停点']} 个，已核入口排除 {counts['入口条件排除候选']} 个，"
            f"仅脚本复现 {counts['仅脚本复现停点']} 个，来路待核 {counts['候选停点待核']} 个 "
            "| reverse 中的 partialChapter、stops |",
            f"| 网页操作 | {counts['操作库选项']:,} 个选项，从开局复现 {counts['操作库开局可复现']:,} 个，"
            f"外部条件预览 {counts['外部条件网页样例']} 个，前史待核 {counts['操作前史待核']} 个 "
            "| reverse 中的 runtime、unverifiedOperations |",
        ])
    if 'regression' in result:
        runtime = result['regression']['网页重放']
        table.append(f"| 网页重放 | 共 {runtime['count']:,} 次，含 {runtime['transfers']} 处绑定、"
                     f"{runtime['paths']:,} 条进章来路、{runtime['settlements']:,} 条结算来路、"
                     f"{runtime['finales']} 条终局图线、"
                     f"{runtime['reverse']:,} 个反查停点、{runtime['prefixes']} 条对白前缀、"
                     f"{runtime['leaves']} 条离开前史和 "
                     f"{runtime['external']} 个外部条件预览 | 条件差分.json 的网页重放 |")
        prefixes = result['menuReplay']['webPrefixes']
        table.append(f"| 游戏专属对白 | {prefixes['covered']:,} 条来路核对到首个游戏专属选项所在的菜单，"
                     f"其中 {prefixes['reached']} 条可到达目标选项所在菜单。"
                     f"按前缀和菜单合并，逐组比较 {prefixes['fields']:,} 个路线变量中的已知值 "
                     "| menuReplay.webPrefixes、反查停点的 webPrefix |")
        approaches = result['menuReplay']['webApproaches']
        table.append(f"| 网页来路范围 | {approaches['operation']:,} 条可执行目标操作，"
                     f"{approaches['menu']:,} 条可走到目标选择前。需提前在游戏中选择的来路中，"
                     f"{approaches['structure']} 条受菜单连线限制，{approaches['condition']} 条受剧情条件限制，"
                     f"待核 {approaches['pending']} 条 | menuReplay.webApproaches、反查停点的 webApproach |")
        off, default, on = (runtime['menus'][mode] for mode in ('off', 'default', 'on'))
        table.append(f"| 已绑定菜单 | {off['bound']:,} 个绑定引用。关闭朗读比较 "
                     f"{off['counts'].get('standard', 0):,} 条标准前缀"
                     f"（{off['counts'].get('samples', 0):,} 个网页菜单样本）、"
                     f"{off['counts'].get('expanded', 0):,} 条单步扩展菜单。"
                     f"从网页默认的朗读待核状态比较 {default['counts'].get('standard', 0):,} 条，"
                     f"开启朗读比较 {on['counts'].get('standard', 0):,} 条 | 条件差分.json 的 menus |")
    return table


def boundary_report(result):
    summary = result['summary']
    checked = result['boundaryChoices']
    modes = {'disabled': '禁用显示', 'hidden': '条件隐藏', 'isolated': '独立测试入口'}
    groups = defaultdict(list)
    for ref, row in checked.items():
        mode = row['classification']
        if mode == 'credits':
            action = '外链后回到菜单' if row['paths'][0]['action'] == 'link' else '返回'
            title = f'PC 片尾 · {action}'
        else:
            title = modes[mode]
        groups[title].append(ref)
    lines = ['## 菜单边界核对', '',
             f"从 {summary['片尾重放来路']} 条结局来路继续重放 PC 片尾，外链只记录调用。"
             '测试入口同时核对从开局到菜单的连通性和游戏包内的标签引用。', '',
             '| 结果 | 选项数 | 脚本位置 |', '| --- | ---: | --- |']
    for title, refs in groups.items():
        lines.append(f"| {title} | {len(refs)} | " + '、'.join(f'`{ref}`' for ref in refs) + ' |')
    lines.extend(['', '### 同一选项的其他后继', '',
                  '选项可选只要求一条完整来路。另按选项和停点成对补查不同前史、提问次数和交付顺序。'
                  '脚本图中的循环标记只表示存在回边。部分后继进章单列。'
                  '入口排除只适用于已有入口样例，待核表示还缺少来路或排除证据。', ''])
    pending = defaultdict(list)
    for row in result['reverse']:
        for stop in row['stops']:
            if stop.get('alternative') == 'pending':
                pending[stop['ref']].append(row['choice'])
    if pending:
        lines.extend(['| 待核停点 | 相关选项 |', '| --- | --- |'])
        for ref, choices in sorted(pending.items()):
            lines.append(f"| `{ref}` | " + '、'.join(f'`{choice}`' for choice in choices) + ' |')
    evidence = result['stopEvidence']
    totals = Counter(evidence['counts'])
    lines.extend(['', '### 反查停点证据', '',
                  f"共 {sum(totals.values()):,} 条选项与候选停点记录。"
                  f"从开局复现 {totals['replay']:,} 条，局部脚本条件排除 {totals['local']} 条，"
                  f"仅在已核入口下排除 {totals['entry']} 条，从开局遍历条件排除 {totals['condition']} 条。"
                  f"另有 {totals['loop']} 条循环标记和 {totals['boundary']} 条片尾、等待、"
                  f"禁用、隐藏或测试入口记录，待核 {totals['pending']} 条。", '',
                  '入口排除的样例数见 `entryEvidence.entries`。从开局排除的记录中，'
                  '`scriptEvidence.fields` 列出菜单前跟踪的变量，`afterChoiceFields` 列出选择后额外跟踪的变量。'
                  '这些额外变量在赋值前保留未知。', '',
                  '循环标记按脚本位置合并。每次回到起点都要经过计数更新和继续条件，'
                  '条件不再成立时离开该循环。', '',
                  '| 回边目标 | 计数更新 | 继续条件 | 退出位置 |', '| --- | --- | --- | --- |'])
    for ref, proof in evidence['loops'].items():
        lines.append(f"| `{ref}` | `{proof['update']}` · `{proof['counter']}` {proof['delta']:+} | "
                     f"`{proof['guard']}` · `{proof['condition']}` | `{proof['exit']}` |")
    if result['menuReplay']['continuations']:
        lines.extend(['', '### 空菜单续行', '',
                      '在指定来路上，所有选项均隐藏时继续执行。换一轮交锋后，同一菜单可再次出现。', '',
                      '| 选择 | 越过的菜单 | 首个停点 | 继续后的菜单或终点 |', '| --- | --- | --- | --- |'])
        for row in result['menuReplay']['continuations']:
            menus = '、'.join(f'`{ref}`' for ref in row['skipped'])
            lines.append(f"| `{row['choice']}` | {menus} | `{row['stop']}` | `{row['next']}` |")
    lines.extend(['', '### 选择条件', '',
                  f"从开局遍历所有通往目标菜单的脚本分支，对照 {summary['核对源文件']} 份游戏脚本中的"
                  f" {summary['核对条件字段']} 个条件字段。未跟踪的条件沿全部出口展开。"
                  '表中组合是保留的可能取值，单调计数超过目标值时停止。'
                  '禁用或隐藏取自重放到该菜单时的设置。完整前缀与赋值位置见 `boundaryChoices`。', '',
                  '| 选项 | 可选条件 | 保留的取值组合 | 已核网页入口 |', '| --- | --- | --- | --- |'])
    guards = defaultdict(list)
    for ref, row in checked.items():
        if 'scriptEvidence' in row:
            guards[row['menu'], row['guard']].append(ref)
    for (_, guard), refs in guards.items():
        row = checked[refs[0]]
        options = '、'.join(f'`{ref}`' for ref in refs)
        values = ['、'.join(f'`{k}={v!r}`' for k, v in case.items()) or '条件恒假'
                  for case in row['scriptEvidence']['cases']]
        entries = row.get('webEntryEvidence', {}).get('entries', {})
        sources = '、'.join(f'`{label}` × {count}' for label, count in entries.items())
        lines.append(f"| {options} | `{guard}` | {' 或 '.join(values)} | {sources or '—'} |")
    wait = EXAMPLES['menuChecks']['wait']
    lines.extend(['', '### 等待与重启', '',
                  '按首次画廊同步已完成的 PC 环境，在内存中模拟存档和重启。'
                  f"专用存档 `{wait['save']}` 优先，从回滚标签 `{wait['checkpoint']}` 重新执行，"
                  f"核对存档清理、`{wait['grant']}` 授予和返回菜单。"
                  f"只有快速存档时核对选中 `{wait['fallback']}`，实际落点取决于存档内容。"
                  '两者都缺失时核对启动脚本正常返回且两个等待标记均已清除。'
                  '网页只预览已绑定的选择。本检查不启动游戏或访问个人存档。', '',
                  '| 选项 | 存档与退出 | 专用与快速读档 | 缺档返回 | 清理与授予 | 返回菜单 |',
                  '| --- | --- | --- | --- | --- | --- |'])
    for ref, row in sorted(result['externalChoices'].items()):
        if proof := row.get('continuation'):
            lines.append(f"| `{ref}` | `{proof['save']}` → `{proof['quit']}` | `{proof['load']}`、"
                         f"`{proof['fallback']}` | `{proof['empty']}` | `{proof['unlink']}`、"
                         f"`{proof['grant']}` | `{proof['menu']}` |")
        else:
            lines.append(f"| `{ref}` | 待核 | — | — | — | — |")
    return lines


def write_report(result, vertices, captions):
    def name(point):
        title = ''.join(captions[vertices[point]['n']][0].split())
        return f'{point} {title}'

    lines = ['# 路线图与游戏脚本双向核对', '', *report_summary(result),
             '', '从各入口的可达条件出发，走到下一章、阶段、终点或本条来路的重复状态。'
             '同一路径的后续分支分别计数，多条记录可以源于同一个问题。', '',
             '章内筛查把章前变量视为未知，先检查锚点顺序，再逐个入口按独立状态重放整段。'
             '真实来路另从新游戏执行，区分交付、空返和重开。', '',
             '逐入口重放　' + ' · '.join(f'{k} {v}' for k, v in result['replayCounts'].items()), '',
             '章内原序列与补选　' + ' · '.join(f'{PROOF_STATUS[k]} {v}' for k, v in result['proofCounts'].items()), '',
             '进章来路　' + ' · '.join(f'{PATH_STATUS[k]} {v}' for k, v in result['pathCounts'].items()), '',
             '结算来路　' + ' · '.join(f'{PATH_STATUS[k]} {v}' for k, v in result['settlementCounts'].items()), '',
             '按稳定图元核对交付时的容器及分支标记、空返选项与成功事件、第一章片尾的结局值。'
             '空返记录停在获准离开的事件，继续后的计数与重开另由阶段用例核对。', '',
             '固定实际前史和图示操作，限制在首个补选菜单增加选择。'
             f"按脚本连线证明必经 {result['requiredMenus'].get('graph', 0):,} 条，"
             f"结合赋值与顺序证明 {result['requiredMenus'].get('facts', 0):,} 条，"
             f"逐状态搜索证明 {result['requiredMenus'].get('search', 0):,} 条。"
             '必经只说明至少要在该菜单补选一次。具体台词能否替换、其他走法的授予和状态是否相同须分别核对。'
             'JSON 的 paths 记录前缀、图元、菜单、授予和停点。', '',
             '严格验收阻断已排除的菜单顺序、可复现的进章断点和声音缺失，以及未经过的操作图元。'
             '编译脚本差异、反查停点不符、证实的必选缺步、选项缺少来路或排除证据、跨启动回归失败也会阻断。'
             '章内搜索的条件待核和超限另列。', '',
             '## 条件与阶段回归', '']
    if 'regression' in result:
        checks = result['regression']
        lines.extend([' · '.join(f'{k} {v}' for k, v in regression_counts(checks).items() if k != '网页重放'), '',
                      '完整前史从开局执行每次选择，连续核对交付、空返、重开和终局。阶段样例另从指定停点检查边界。'
                      '同菜单的其他可见选项、两种朗读设置和每次授予见《条件差分.json》。', ''])
        for item in checks['阻断']:
            position = item.get('web', {}).get('position')
            location = f' · 图元 `{position}`' if position else ''
            lines.append(f"- {item['kind']} · {item['case']} · {item['reason']}{location}")
        lines.append('')
    if result['stageTrails']:
        positions = {vertex['id']: i for i, vertex in enumerate(vertices)}
        lines.extend(['## 阶段图线', '',
                      '这些路径以交付、会面、空返等事件分流。按实际图元顺序关联脚本样例。'
                      '同一脚本事件可出现在多条图线上。完整记录见 `stageTrails` 和《条件差分.json》。', '',
                      '| 阶段 | 地图来路 | 脚本入口与事件 | 样例数 |', '| --- | --- | --- | ---: |'])
        for item in result['stageTrails']:
            route = ' → '.join(name(positions[p]) for p in item['positions'])
            event = f"`{item['start']}` → `{item['event']}`" if 'stage' in item else '待核'
            lines.append(f"| {item.get('stage', '待核')} | {route} | {event} | {len(item.get('cases', []))} |")
        lines.append('')
    lines.extend(['## 地图来路', ''])
    if not result['issues']:
        lines.extend(['地图顺序、必选步骤、章节衔接和声音检查均未发现冲突。', ''])
    for item in result['issues']:
        trail = item['example']
        verdict = '阻断' if item['blocking'] else '待核'
        lines.extend([f"### {verdict} · {item['kind']} · {name(item['point'])} · {item['count']} 条", '',
                      ' → '.join(map(name, [trail['start'], *trail['path']])), '',
                      f"`{', '.join(item['source'])}` → `{', '.join(item['target'])}`", ''])
        if witness := item.get('witness'):
            arrival = witness.get('arrival', '待核')
            lines.extend([f"新游戏推演 `{witness['status']}`，抵达 `{arrival}`。菜单序列见同名 JSON。", ''])
    lines.extend(['## 直接进章的绑定证据', '',
                  '按选项与图元的组合计数。同一选项可在不同位置出现。'
                  '只在场景中引用或仍依赖未知条件的走法须另行核对。'
                  '找到操作序列仅表示菜单和进章位置能接续，补选项与条件见 JSON。', '',
                  ' · '.join(f'{BINDING_STATUS[k]} {v}' for k, v in result['bindingCounts'].items()), '',
                  '| 脚本选项 | 图元 | 核对结果 |', '| --- | --- | --- |'])
    for item in result['bindings']:
        verdict = '阻断 · ' if item['blocking'] else ''
        lines.append(f"| {item['choice']} | `{item['id']}` | {verdict}{BINDING_STATUS[item['status']]} |")
    if result['siblings'] or result['independent']:
        lines.extend(['', '## 游戏侧直接进章的选项', '',
                      '下列选项在下一次菜单前直达章节，地图尚未绑定对应操作或场景。'
                      '多种说法可能被一个图元概括。matched 表示已沿具体菜单抵达章节，周目条件单列。'
                      'limit 表示达到搜索上限，review 表示还需确认出口。待核条件另行归组。', ''])
    conditional = Counter()
    for group, heading in [('siblings', '同一菜单已有分岔绑定'), ('independent', '其他菜单')]:
        conditional.update(tuple(item['guards']) for item in result[group] if item['status'] == 'conditional')
        if not any(item['status'] != 'conditional' for item in result[group]):
            continue
        lines.extend([f'### {heading}', '', '| 游戏菜单 | 选项 | 章节 | 推演 | 前置状态 |',
                      '| --- | --- | --- | --- | --- |'])
        for item in result[group]:
            if item['status'] == 'conditional':
                continue
            target = item.get('arrival', ', '.join(item['targets']))
            facts = ', '.join(f'{k}={v}' for k, v in item['facts'].items()) or '新游戏'
            lines.append(f"| {item['menu']} | {item['choice']} | {target} | {item['status']} | {facts} |")
        lines.append('')
    if conditional:
        lines.extend(['', '## 待核条件', '', '以下选项的走法依赖未确定的脚本条件，逐项行号见 JSON。', ''])
        for guards, count in conditional.items():
            lines.append(f"- {count} 项 `{', '.join(guards)}`")
    lines.extend(['', '## 反查停点', '',
                  '同名 JSON 的 `reverse` 逐个选项列出可能停点、地图位置、来路和授予。'
                  '有实际前缀的记录中，operation 表示各步均已绑定，runtime 给出网页重放的图元和操作。'
                  'prefix 表示前序还有未绑定选项，unbound 表示本次选择未绑定。'
                  'webPrefix.choice 是首个游戏专属选项，index 对应 menuReplay.webPrefixes.cases 的序号。'
                  'webApproach 用 structure 标明网页操作到不了目标菜单，用 condition 标明前史无法满足目标选择或去向。'
                  '未展开的来路不推断为可达或受阻。', '',
                  '出现 `prefixSearch: entry` 时，已核入口的条件排除了该候选。'
                  '`entryEvidence` 列出入口样例数和选择前的共同事实。需要区分不同组合时，'
                  '`cases` 列出逐一排除的各组条件。结论只适用于这些入口。'
                  '`prefixSearch: script` 表示脚本已能到达，仍缺可重放的网页操作。'
                  '`pending` 与 `limit` 分别表示来路待核和搜索超限。', '',
                  '`outcomeGroups` 按相同覆盖范围、菜单、来路和事实归并停点、观察状态和授予一致的具体重放。'
                  '`externalChoices` 区分网页预览与游戏脚本的跨启动验证。', ''])
    lines.extend(boundary_report(result))
    gaps = result['unprovenChoices']
    if gaps:
        lines.extend(['', '## 开局来路待核', '',
                      '下表按选项计数，范围包括游戏中的对白和片尾。搜索保留实际选择前缀，'
                      '跨章尝试先经过相关赋值，终局交锋区分交付顺序、容器结局和回应次数。'
                      '未找到来路不等于选项不可达。详见 JSON 的 `unprovenChoices`。', '',
                      '| 类型 | 选项数 | 脚本位置 |', '| --- | ---: | --- |'])
        for status, description in GAP_STATUS.items():
            refs = [ref for ref, row in gaps.items() if row['reason'] == status]
            if refs:
                lines.append(f"| {description} | {len(refs)} | " + '、'.join(f'`{ref}`' for ref in refs) + ' |')
    if result['anchorIssues']:
        lines.extend(['', '## 待定位的脚本锚点', ''])
        lines.extend(f"- `{item['id']}` · {item['kind']} · `{item['ref']}`" for item in result['anchorIssues'])
    REPORT.mkdir(parents=True, exist_ok=True)
    if 'regression' in result:
        (REPORT / '条件差分.json').write_text(
            json.dumps(result['regression'], ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (REPORT / '双向核对.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
    (REPORT / '双向核对.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def runtime_issues(observations):
    """按首次分歧聚合，样例保留到出错选项，所有受影响的原始记录仍可定位。"""
    groups = {}
    for row, outcome in observations:
        if 'reason' not in outcome:
            continue
        key = json.dumps({name: value for name, value in outcome.items() if name != 'step'}, sort_keys=True)
        sequence = (*row['previousRun'], *row['prefix'], *row['choices'])
        first = sequence[:outcome.get('step', len(sequence))]
        case = row.get('case', row['choice'])
        group = groups.setdefault(key, {'cases': []})
        group['cases'].append({'case': case, 'id': row.get('id'), 'stop': row['stop']})
        if 'example' not in group or len(first) < len(group['example']):
            group.update(outcome, case=case, example=first, id=row.get('id'))
    return list(groups.values())


def path_request(row, case):
    request = {field: row[field] for field in ('choices', 'prefix', 'previousRun', 'trace', 'kind', 'stop')}
    if 'prefixTrace' in row:
        request['prefixTrace'] = row['prefixTrace']
    request.update(row['trace'][-1], case=case, choice=row['choices'][-1],
                   values={fact_name(k): v for k, v in row['values'].items()})
    if 'arrival' in row:
        arrival = row['arrival']
        request['arrival'] = {**arrival, 'values': {fact_name(k): v for k, v in arrival['values'].items()}}
    return request


def runtime_comparison(records, links, paths=(), reverse=(), external=(), *, settlements=(), finales=(), leaves=(),
                       prefixes=(), flow, scripts, stops):
    """将相同前缀交给发布页的转移函数，核对每次菜单、授予、首个停点和后置状态。"""
    operations = {(position, ref): item['id'] for position, group in links['operations'].items()
                  for item in group for ref in item['options']}
    cases = []
    for row in leaves:
        if row['status'] == 'disabled':
            request = {key: row[key] for key in ('choice', 'menu', 'choices', 'prefix', 'previousRun', 'stop')}
            cases.append(({**request, 'disabled': True}, row))
    for row in [*records, *reverse, *leaves]:
        if row['status'] != 'matched':
            continue
        args = {field: row[field] for field in ('choice', 'menu', 'choices', 'prefix', 'previousRun')}
        for field in ('trace', 'prefixTrace'):
            if field in row:
                args[field] = row[field]
        if 'id' in row:
            args['id'] = row['id']
            args['operationId'] = operations.get((row['id'], row['choice']))
        kind = row.get('kind', 'chapter')
        request = {**args, 'kind': 'stage' if kind == 'restart' else kind,
                   'stop': row.get('arrival') or row.get('label') or row['stop'],
                   'grants': row.get('optionGrants', row['grants']),
                   'values': {fact_name(k): v for k, v in row['values'].items()}}
        cases.append((request, row))
    count = len(cases)
    for row in external:
        request = {key: row[key] for key in ('choice', 'menu', 'choices', 'prefix', 'previousRun', 'stop')}
        cases.append(({**request, 'external': True}, row))
    checked = {}
    for group, rows in (('paths', paths), ('settlements', settlements), ('finales', finales)):
        start = len(cases)
        for index, path in enumerate(rows):
            row = path['witness']
            if row['status'] in ('exact', 'expanded'):
                cases.append((path_request(row, f'{group}[{index}]'), row))
        checked[group] = len(cases) - start
    cases.extend(prefixes)
    cases.sort(key=lambda pair: (*pair[0]['previousRun'], *pair[0]['prefix'], *pair[0]['choices']))
    inputs = [request for request, _ in cases]
    bound = {ref for _, ref in operations}
    # 默认和开启状态沿同文主项重放，菜单仍各自报告具体变体的可见性。
    aliases = {variant.ref: group.primary.ref for group in discover_voicing_groups(flow, scripts).values()
               for variant in group.variants if variant.ref in bound and group.primary.ref in bound}
    raw = subprocess.check_output(['node', 'tools/route-runtime.mjs'], cwd=ROOT,
                                  input=json.dumps({'rows': inputs, 'aliases': aliases}).encode('utf-8'))
    sampled = json.loads(raw)
    outcomes = sampled['baseline']['outcomes']
    for (_, target), outcome in zip(cases, outcomes, strict=True):
        target['runtime'] = outcome
    issues = runtime_issues(zip(inputs, outcomes, strict=True))
    menus = {}
    for mode, observations in {'off': sampled['baseline'], **sampled['modes']}.items():
        menus[mode] = menu_differences(flow, links, stops, inputs, observations['menus'], mode=mode,
                                       aliases={} if mode == 'off' else aliases)
        issues.extend({**issue, 'voicing': mode} for issue in menus[mode]['issues'])
        if mode != 'off':
            issues.extend({**issue, 'voicing': mode} for issue in
                          runtime_issues(zip(inputs, observations['outcomes'], strict=True)))
    return {'count': len(inputs), 'transfers': count - len(reverse) - len(leaves), 'reverse': len(reverse),
            'leaves': len(leaves), 'prefixes': len(prefixes),
            'external': len(external), **checked, 'menus': menus, 'issues': issues}


def runtime_sources(result, issues):
    """完整的网页前缀才能用作执行样例。另列只在游戏脚本中证实的进章分支。"""
    actual = []
    previews = external_operations(result['externalChoices'])
    partial = 0
    both = 0
    pending = []
    for row in result['reverse']:
        choice = row['choice']
        tested = [stop for stop in row['stops'] if web_stop(stop)]
        if row['partialChapter']:
            partial += len(tested)
            both += {'chapter', 'menu'} <= {stop['kind'] for stop in tested}
            for stop in row['stops']:
                if stop.get('prefixSearch') == 'script':
                    issues.append({'kind': '部分后继进章', 'case': choice,
                                   'reason': f"已从开局到达 {stop['ref']}，缺少可重放的网页来路"})
        if row['locations'] and not tested and choice not in previews:
            pending.append(choice)
        elif row['partialChapter'] and not tested and not any(
                item.get('prefixSearch') == 'script' for item in row['stops']):
            issues.append({'kind': '部分后继进章', 'case': choice, 'reason': '缺少可重放的操作来路'})
        for stop in tested:
            stop['choice'] = choice
            actual.append(stop)

    result['unverifiedOperations'] = pending
    result['summary'].update({
        '部分后继实际停点': partial, '进章和菜单均实证的选项': both,
        '反查网页样例': len(actual), '操作前史待核': len(pending),
        '外部条件选项': len(result['externalChoices']), '外部条件网页样例': len(previews),
    })
    for ref in pending:
        reasons = result['pendingChoices'].get(ref, ())
        issues.append({'kind': '操作前史', 'case': ref, 'reason': '、'.join(reasons) or '未能从开局以已绑定操作重放'})
    return actual, list(previews.values())


def path_issues(result, settlements, finales):
    for key, kind in (('paths', '进章实证'), ('settlements', '结算实证'), ('finales', '终局实证')):
        for index, path in enumerate(result[key]):
            row = path['witness']
            if row['status'] not in ('exact', 'expanded'):
                yield {'kind': kind, 'case': index, 'id': path.get('end', path['start']),
                       'reason': PATH_STATUS[row['status']], 'difference': row.get('difference')}
    for key, targets, kind in (('settlements', settlements, '结算图元'), ('finales', finales, '终局图元')):
        used = {row['end'] for row in result[key]}
        for position in sorted(targets.keys() - used):
            yield {'kind': kind, 'case': position, 'reason': '缺少从开局到达的地图来路'}


def exit_status(result, *, strict):
    return int(strict and result['summary']['阻断项'] > 0)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--strict', action='store_true', help='写完报告后，存在阻断项时返回失败')
    args = parser.parse_args()
    game = os.environ.get('STP_GAME')
    if not game:
        raise SystemExit('请设置 STP_GAME 指向游戏安装目录。')
    report = json.loads(subprocess.check_output(['node', 'tools/map-forks.mjs'], cwd=ROOT))
    archive = archive_sources(Path(game), include_support=True)
    scripts = scenario_sources(archive)
    flow = ScriptFlow(scripts)
    chart = data('chart')
    vertices = chart['vertices']
    links = read(ROOT / 'tools' / 'route-links.json')
    histories = [(record['choices'], arrival(other))
                 for deliveries in read(WITNESSES)['deliveries'].values()
                 for origin, record in deliveries.items() for other in deliveries if other != origin]
    table = data('conditional-menus')
    checks = regressions(flow, scripts, links, chart, table)
    suite = read_runs()
    settlements = settlement_targets(links['settlements'], data('outcomes'), table['emptyReturn']['sites'])
    result = inspect(flow, project_bindings(links), report, vertices,
                     data('map-entry-menus').values(), histories=histories,
                     stages={site['success'] for site in table['emptyReturn']['sites']},
                     runs=checks['阶段核对']['runs'], suite=suite, settlements=settlements,
                     empty_return=table['emptyReturn'],
                     seeds=history_seeds(histories, suite), rules=data('map-path-rules')['points'], archive=archive)
    result['anchorIssues'].extend(binding_issues(flow, links, {v['id'] for v in vertices}))
    result['summary']['待定位锚点'] = len(result['anchorIssues'])
    checks['阻断'].extend(link_stage_trails(result['stageTrails'], checks['阶段核对']['mapPaths']))
    result['trailReplay'] = check_trail_replays(flow, report['trails'], vertices, result)
    checks['阻断'].extend(result['trailReplay']['issues'])
    for category in ('待定位入口或停点', '待定位前史'):
        if result['summary'].get(category):
            checks['阻断'].append({'kind': '章内来路', 'case': category,
                                  'reason': f"{result['summary'][category]} 条图线缺少实证入口"})
    result['summary']['阶段图线待核'] = sum(not row.get('cases') for row in result['stageTrails'])
    for row in result['bindings']:
        if row['status'] not in ('matched', 'orphan'):
            checks['阻断'].append({'kind': '进章来路', 'case': row['choice'], 'id': row['id'],
                                  'reason': row['status']})
    for row in result['siblings'] + result['independent']:
        if row['status'] == 'matched':
            checks['阻断'].append({'kind': '直达进章', 'case': row['choice'], 'reason': '缺少操作绑定'})
    checks['阻断'].extend(result['menuReplay']['issues'])
    checks['阻断'].extend(check_compiled(Path(game), flow, scripts, result['summary']))
    checks['阻断'].extend(check_boundaries(flow, scripts, archive, result, EXAMPLES['menuChecks']))
    checks['阻断'].extend(verify_successors(flow, archive, result, EXAMPLES['menuChecks']['successors'],
                                         bound_options(links)))
    approaches = verify_approaches(result['reverse'], bound_options(links), EXAMPLES['menuChecks']['webConditions'])
    result['menuReplay']['webApproaches'] = approaches
    checks['阻断'].extend(approaches['issues'])
    actual, previews = runtime_sources(result, checks['阻断'])
    prefix_report, prefixes = web_prefixes(flow, links, result['reverse'], data('route-stops')['defaults'])
    result['menuReplay']['webPrefixes'] = prefix_report
    checks['阻断'].extend(prefix_report['issues'])
    checks['阻断'].extend(path_issues(result, settlements, suite['finales']))
    checks['网页重放'] = runtime_comparison(result['bindings'], links, result['paths'], actual, previews,
                                        settlements=result['settlements'], finales=result['finales'],
                                        leaves=result['menuReplay']['leaves']['cases'],
                                        prefixes=prefixes, flow=flow, scripts=scripts,
                                        stops=transition_stops(links, table['emptyReturn']['sites']))
    checks['阻断'].extend({'kind': '网页重放', **issue} for issue in checks['网页重放']['issues'])
    try:
        check_transitions(flow, links)
    except ValueError as error:
        checks['阻断'].append({'kind': '操作转移', 'case': '脚本生成结果', 'reason': str(error)})
    result['regression'] = checks
    result['summary'].update(regression_counts(checks))
    result['summary']['阻断项'] += len(checks['阻断'])
    write_report(result, vertices, data('captions'))
    print(json.dumps(result['summary'], ensure_ascii=False))
    print(REPORT / '双向核对.md')
    return exit_status(result, strict=args.strict)


if __name__ == '__main__':
    raise SystemExit(main())
