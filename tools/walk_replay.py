"""用游戏脚本连续重放分步示例，分别列出开局前史、攻略省略的选择和本段授予。"""

from collections import Counter, defaultdict
from functools import cache


# 一条操作对应脚本选项及其第一个停点。
MILESTONES_PER_CHOICE = 2


class WalkReplay:
    def __init__(self, flow, report):
        self.flow = flow
        self.reverse = {row['choice']: row for row in report['reverse']}
        self.replay = cache(self._replay)

    def witnesses(self, option, target=None):
        return [stop for stop in self.reverse[option]['stops']
                if stop['basis'] == 'replay' and stop['start'] == 'start'
                and (not target or (stop['label'] or stop['ref']) == target)]

    def milestones(self, steps):
        groups = []
        for option, target in steps:
            stops = tuple(dict.fromkeys(item['stop'] for item in self.witnesses(option, target)
                                        if item['stop'] in self.flow.arcs))
            groups.extend(((option,), stops))
        return tuple(groups)

    def prefixes(self, steps):
        first = steps[0][0]
        menu = self.reverse[first]['menu']
        witnesses = self.witnesses(first)
        if any(item['entry'] == 'start' for item in witnesses):
            yield ()
            return
        # 终局中的同一句会在多轮交付中出现。优先取能到达本段末项的完整开局前史。
        seen = set()
        for item in [*self.witnesses(*steps[-1]), *witnesses]:
            choices = item['prefix'] + [item['choice']]
            positions = [index for index, option in enumerate(choices)
                         if self.reverse[option]['menu'] == menu]
            for index in positions[::-1]:
                prefix = tuple(choices[:index])
                if prefix not in seen:
                    seen.add(prefix)
                    yield prefix

    def intervals(self, steps, hint):
        # 先用后续操作的开局样本建议中间选项，整条结果仍需从开局按脚本重放。
        groups = self.milestones(steps)
        path = []
        extras = []
        start = 0
        for index, (option, _) in enumerate(steps):
            menu = self.reverse[option]['menu']
            for pos in range(start, len(hint)):
                if self.reverse[hint[pos]]['menu'] == menu:
                    if index and steps[index - 1][1] and steps[index - 1][1] in self.flow.labels:
                        chapter = steps[index - 1][1]
                        while start < pos and all(item['entry'] != chapter for item in self.witnesses(hint[start])):
                            start += 1
                    if (index == 0 or start > 0) and (not index or steps[index - 1][1] != menu):
                        extras.extend((index, ref) for ref in hint[start:pos])
                        path.extend((ref,) for ref in hint[start:pos])
                    start = pos + 1
                    break
            at = index * MILESTONES_PER_CHOICE
            path.extend(groups[at:at + MILESTONES_PER_CHOICE])
        return tuple(path), extras

    def _replay(self, steps):
        if not steps:
            return {'status': 'instructions'}
        groups = self.milestones(steps)
        if not all(groups):
            return {'status': 'unmapped', 'at': steps[groups.index(()) // MILESTONES_PER_CHOICE][0]}
        hints = [item['prefix'] + [item['choice']] for item in self.witnesses(*steps[-1])]
        trial = {'status': 'unmapped', 'reached': 0}
        for prefix in self.prefixes(steps):
            previous = tuple((option,) for option in prefix)
            offset = len(prefix)
            # 前史最后一次选择的奖励不属于接续后的第一句。
            grant_start = offset + 1 if prefix else 0
            for hint in hints:
                suffix = hint[offset:] if hint[:offset] == list(prefix) else hint
                path, extras = self.intervals(steps, suffix)
                check = self.flow.follow('start', previous + path, allow_extra=False, grant_after=grant_start)
                if check.status == 'matched':
                    return self.evidence(check, prefix, extras)
            for hint in [*hints, ()]:
                # 在本次选择和它的第一个停点之间插入另一条选择，会得到错误的去向证据。
                check = self.flow.follow(
                    'start', previous + groups, preferred=hint, grant_after=grant_start,
                    barriers=() if prefix else ('start',),
                    accept=lambda result: all(pos >= offset and (pos - offset) % MILESTONES_PER_CHOICE == 0
                                              for pos, _ in result.extra_at))
                if check.status == 'matched':
                    return self.evidence(check, prefix, [((pos - offset) // MILESTONES_PER_CHOICE, ref)
                                                        for pos, ref in check.extra_at])
                reached = max(0, check.reached - offset)
                if reached >= trial['reached']:
                    trial = {'status': check.status, 'reached': reached,
                             'at': steps[min(reached // MILESTONES_PER_CHOICE, len(steps) - 1)][0],
                             'unknown': check.unknown}
        return trial

    @staticmethod
    def evidence(result, prefix, extra):
        return {'status': result.status, 'prefix': list(prefix), 'supplement': extra,
                'choices': list(result.choices[len(prefix):]), 'awards': list(result.grants)}

    @staticmethod
    def steps(example):
        return tuple((entry['option'], entry.get('stop', {}).get('ref'))
                     for entry in example if entry.get('scriptMenu'))

    def confirmed_path(self, example, row):
        # 更换开局前史后也必须满足原有停点，保留每段补选的先后顺序。
        groups = self.milestones(self.steps(example))
        extras = defaultdict(list)
        for index, option in row.get('supplement', ()):
            extras[index].append((option,))
        path = []
        for offset in range(0, len(groups), MILESTONES_PER_CHOICE):
            path.extend(extras[offset // MILESTONES_PER_CHOICE])
            path.extend(groups[offset:offset + MILESTONES_PER_CHOICE])
        return tuple(path)

    def example(self, record, scope):
        section = {'target': 'follow', 'meeting': 'full'}.get(scope, scope)
        result = self.replay(self.steps(record[section]['example']))
        row = {key: record[key] for key in ('key', 'origin', 'id', 'action', 'deliveries') if key in record}
        if scope == 'target':
            triggers = {f"{source['script']}:{source['line']}" for source in record['triggers']}
            row['trigger'] = sorted(triggers.intersection(result.get('awards', ())))
        return {**row, 'scope': scope, **result}

    def audit(self, walkthrough):
        targets = [self.example(row, 'target') for row in walkthrough['routes'] if row.get('follow')]
        chapters = [self.example(row, scope) for row in walkthrough['chapters'] for scope in ('full', 'resumed')]
        meetings = [self.example(row, 'meeting') for row in walkthrough['meetings']]
        rows = [*targets, *chapters, *meetings]
        summary = {scope: dict(Counter(row['status'] for row in rows if row['scope'] == scope))
                   for scope in ('target', 'full', 'resumed', 'meeting')}
        summary['instructions'] = [row['id'] for row in targets if row['status'] == 'instructions']
        summary['triggered'] = sum(bool(row['trigger']) for row in targets)
        summary['supplemented'] = sum(bool(row.get('supplement')) for row in rows)
        summary['issues'] = sum(row['status'] not in ('matched', 'instructions') for row in rows)
        return {'summary': summary, 'routes': rows}
