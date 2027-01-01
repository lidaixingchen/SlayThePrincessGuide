"""独立执行游戏脚本，逐前缀比较已绑定的菜单和单步首个停点。"""

from collections import Counter
import json

from route_history import exact_replay, fact
from route_scripts import UNKNOWN, truth_of
from route_transitions import fact_name


VOICING = 'preferences.self_voicing'


def bound_options(links):
    return {ref for group in links['operations'].values() for action in group for ref in action['options']}


def web_prefixes(flow, links, rows, defaults):
    """遇到游戏专属对白时，仍复验此前的网页操作及该菜单的全部已知路线变量。"""
    bound = bound_options(links)
    menus = {row['choice']: row['menu'] for row in rows}
    fields = {key: fact_name(key) for key in flow.defaults if fact_name(key) in defaults}
    opening = exact_replay(flow, (), (), state={VOICING: False}, selected_only=True, observe=tuple(fields))
    report = {'covered': 0, 'reached': 0, 'opening': 0, 'fields': len(fields), 'cases': [], 'issues': []}
    indices = {}
    requests = []
    for row in rows:
        for stop in row['stops']:
            if stop['basis'] != 'replay':
                continue
            path = (*stop['previousRun'], *stop['prefix'], *stop['choices'])
            length = next((i for i, ref in enumerate(path) if ref not in bound), len(path))
            if length == len(path):
                continue
            prefix, choice = path[:length], path[length]
            menu = menus[choice]
            key = prefix, menu
            if key not in indices:
                replay = exact_replay(flow, prefix, (), start=opening.stop, state=opening.state,
                                      selected_only=True, observe=tuple(fields))
                if replay.status != 'matched' or replay.stop != menu or tuple(replay.choices) != prefix:
                    report['issues'].append({'kind': '网页前缀', 'case': choice,
                                             'reason': f'预期 {menu}，实际 {replay.stop} / {replay.status}'})
                    continue
                values = {name: value for field, name in fields.items()
                          if (value := fact(flow.defaults, replay.state, field)) is not UNKNOWN}
                index = len(requests)
                indices[key] = index
                case = {'prefix': prefix, 'menu': menu, 'fields': len(values)}
                report['cases'].append(case)
                # 最后一项标记应停下的菜单，网页只执行它之前的操作。
                request = {'case': f'webPrefixes[{index}]', 'beforeChoice': True, 'values': values,
                           'menu': menu, 'stop': menu, 'choice': choice, 'choices': [choice],
                           'prefix': prefix, 'previousRun': ()}
                requests.append((request, case))
            stop['webPrefix'] = {'index': indices[key], 'choice': choice}
            report['covered'] += 1
            report['reached'] += length == len(path) - 1
            report['opening'] += length == 0
    return report, requests


class ScriptMenus:
    def __init__(self, flow, links, stops, mode):
        self.flow = flow
        self.bound = bound_options(links)
        self.stops = stops
        self.barriers = frozenset(flow.labels[label] for label in stops)
        state = {} if mode == 'default' else {VOICING: mode == 'on'}
        self.opening = exact_replay(flow, (), (), state=state, selected_only=True)

    def visibility(self, replay):
        result = {}
        for ref in self.flow.arcs[replay.stop]:
            if ref not in self.bound:
                continue
            guard = self.flow.statements[ref].payload
            value = truth_of(guard, lambda name: fact(self.flow.defaults, replay.state, name))
            if value is UNKNOWN:
                result[ref] = '未知'
            elif value:
                result[ref] = '可选'
        return result

    def first(self, replay, option):
        return exact_replay(self.flow, (option,), self.barriers, start=replay.stop,
                            state=replay.state, selected_only=True)

    def stop(self, replay):
        if replay.status == 'matched':
            return {'kind': self.stops.get(replay.stop, 'menu'), 'ref': replay.stop}
        if replay.status == 'terminal' and self.flow.statements[replay.stop].kind in ('return', 'restart'):
            return {'kind': 'stage', 'ref': replay.stop}

    def following_menu(self, replay):
        stop = self.stop(replay)
        if stop is None or stop['kind'] == 'menu':
            return replay
        return exact_replay(self.flow, (), (), start=stop['ref'], state=replay.state, selected_only=True)


def menu_differences(flow, links, stops, rows, samples, *, mode, aliases):
    """菜单来自脚本控制流和网页各自执行；已声明的朗读变体以主项重放。"""
    script = ScriptMenus(flow, links, stops, mode)
    states = {(): script.opening}
    sequences = [tuple(aliases.get(ref, ref) for ref in (*row['previousRun'], *row['prefix'], *row['choices']))
                 for row in rows]
    issues = {}
    totals = Counter(standard=0, samples=0, expanded=0)
    pending_prefixes = {sequence[:index] for sequence in sequences for index in range(len(sequence))}
    checked = set()
    valid_samples = []
    visibility = {}

    def report(prefix, menu, reason, *, expected, actual, option=None, site=None):
        key = (menu, reason, option, site and site['position'],
               json.dumps(expected, sort_keys=True), json.dumps(actual, sort_keys=True))
        issue = issues.setdefault(key, {'case': option or menu, 'menu': menu, 'reason': reason,
                                       'expected': expected, 'actual': actual, 'example': prefix, 'count': 0})
        issue['count'] += 1
        if issue['count'] == 1 or len(prefix) < len(issue['example']):
            issue['example'] = prefix
            if site is not None:
                issue['web'] = site

    def compare(prefix, replay, sample, site):
        menu, shown, pending, position = sample
        site = {**site, 'position': position}
        if replay.status != 'matched' or replay.stop != menu:
            report(prefix, menu, '菜单停点不符', expected={'ref': replay.stop, 'status': replay.status}, actual=menu,
                   site=site)
            return
        if prefix not in visibility:
            visibility[prefix] = script.visibility(replay)
        expected = visibility[prefix]
        actual = dict.fromkeys(pending, '未知') | dict.fromkeys(shown, '可选')
        for ref in sorted(expected.keys() | actual.keys()):
            left, right = expected.get(ref, '隐藏'), actual.get(ref, '隐藏')
            if left != right:
                report(prefix, menu, '选项可见性不符', expected=left, actual=right, option=ref, site=site)

    for row, index, menu, shown, pending, position, *extensions in samples:
        site = {'row': row, 'index': index, 'position': position}
        if not 0 <= row < len(sequences) or not 0 <= index < len(sequences[row]) or (row, index) in checked:
            report((), menu, '菜单样本重复或越界', expected='有效的请求和操作索引', actual=index, site=site)
            continue
        checked.add((row, index))
        prefix = sequences[row][:index]
        if prefix in pending_prefixes:
            pending_prefixes.remove(prefix)
            totals['standard'] += 1
        if prefix not in states:
            previous = states.get(prefix[:-1])
            if previous is None or previous.status != 'matched':
                report(prefix, menu, '缺少可重放的脚本前缀', expected='脚本父菜单',
                       actual=None if previous is None else previous.status, site=site)
                continue
            states[prefix] = script.following_menu(script.first(previous, prefix[-1]))
        totals['samples'] += 1
        compare(prefix, states[prefix], (menu, shown, pending, position), site)
        valid_samples.append((prefix, site, menu, shown, extensions))

    for prefix in sorted(pending_prefixes, key=lambda item: (len(item), item)):
        report(prefix, '网页重放', '缺少菜单前缀', expected='选择前的菜单', actual=None)

    extended = set(states)
    for prefix, site, menu, visible, extensions in valid_samples:
        previous = states[prefix]
        if previous.status != 'matched' or previous.stop != menu:
            continue
        if not extensions:
            if mode == 'off' and visible:
                report(prefix, menu, '单步扩展范围不符', expected=visible, actual=[], site=site)
            continue
        probes = [option for option, *_ in extensions[0]]
        if sorted(probes) != sorted(visible):
            report(prefix, menu, '单步扩展范围不符', expected=visible, actual=probes, site=site)
        for option, actual, *next_menu in extensions[0]:
            choice = (*prefix, option)
            totals['extensions'] += 1
            replay = script.first(previous, option)
            expected = script.stop(replay)
            if expected is None and actual is None and replay.status == 'conditional':
                totals['conditional'] += 1
                continue
            if expected != actual or expected is None:
                report(choice, menu, '单步首个停点不符', expected=expected or replay.status, actual=actual,
                       option=option, site=site)
                continue
            if expected['kind'] != 'menu':
                totals['boundaries'] += 1
                continue
            if choice not in extended:
                totals['expanded'] += 1
                extended.add(choice)
            if next_menu:
                compare(choice, replay, next_menu[0], site)
            else:
                report(choice, menu, '单步后缺少菜单', expected=expected['ref'], actual=None, option=option,
                       site=site)

    return {'bound': len(script.bound), 'counts': dict(totals), 'issues': list(issues.values())}
