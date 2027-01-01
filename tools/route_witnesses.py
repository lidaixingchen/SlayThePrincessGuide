"""基于真实开局与交付顺序，核对地图分岔的菜单、状态和授予。"""

from collections import defaultdict
from functools import cache

from route_history import exact_replay, known_facts
from route_scripts import UNKNOWN


START = 'start'
VOICING = 'preferences.self_voicing'


class ReachablePaths:
    def __init__(self, model, entries, histories=()):
        self.flow = model.flow
        self.barriers = model.barriers
        self.observed = model.observed
        self.prefixes = defaultdict(list)
        self.prefixes[START].append(([], [], {VOICING: False}))
        self.arrivals = defaultdict(dict)
        for choices in entries:
            self.register(choices)
        for prior, origin in histories:
            settled = exact_replay(self.flow, prior, self.barriers, end=START, observe=self.observed)
            if settled.status != 'matched':
                continue
            for prefix, previous, _ in list(self.prefixes[origin]):
                if not previous:
                    self.register(prefix, prior, settled.state)

    def register(self, choices, prior=(), state=None):
        replay = exact_replay(self.flow, choices, self.barriers, state={**(state or {}), VOICING: False},
                              observe=self.observed)
        if replay.status == 'matched' and self.flow.labels.get(replay.stop) in self.barriers:
            self.prefixes[replay.stop].append((list(choices), list(prior), replay.state))

    @cache
    def witness(self, entry, steps, excluded):
        """限制在指定入口、图元顺序和本次选择后的第一个停点。搜索路径再逐次原样执行。"""
        for prefix, prior, state in self.prefixes.get(entry, ()):
            targets = frozenset(steps[-1])
            blocked = (self.barriers - targets) | excluded
            scope = dict(facts=state, excluded=blocked, stop_on=targets,
                         prefer_known=True, observe=self.observed)
            path = self.flow.follow(entry, steps, allow_extra=False, **scope)
            if path.status != 'matched':
                path = self.flow.follow(entry, steps, **scope)
            if path.status != 'matched':
                continue
            replay = exact_replay(self.flow, path.choices, self.barriers, start=entry,
                                  state=state, observe=self.observed)
            if replay.status != 'matched' or self.flow.labels.get(replay.stop, replay.stop) != path.stop:
                continue
            if tuple(g['ref'] for g in replay.grants) != path.grants:
                continue
            values = known_facts(self.flow.defaults, replay.state, self.observed)
            if values != dict(path.values):
                continue
            evidence = self.record(replay, entry, prefix, prior, state)
            return path, evidence

    def explore(self, choice, contexts, available):
        """按可能入口和相反来源的周目事实逐次执行，实际走到哪一种停点就记录哪一种。"""
        distances = self.flow.distances((choice,), self.barriers)
        missing = self.flow.choices - available
        for entry, arrivals in self.prefixes.items():
            if self.flow.labels[entry] not in distances:
                continue
            anchors = {prefix for origin, _, prefix, _, _ in contexts if origin == entry and prefix}
            candidates = sorted(anchors, key=lambda group: (len(group), group))[:1] + [()]
            for prefix, prior, state in arrivals:
                for steps in candidates:
                    path = self.flow.follow(entry, (*steps, (choice,)), facts=state, excluded=self.barriers,
                                            prefer_known=True, observe=self.observed, forbidden_extra=missing)
                    if path.status != 'matched':
                        continue
                    replay = exact_replay(self.flow, path.choices, self.barriers, start=entry,
                                          state=state, observe=self.observed)
                    if replay.status == 'matched':
                        self.record(replay, entry, prefix, prior, state)
                        break

    def record(self, replay, entry, prefix, prior, state):
        last = replay.menus[len(replay.choices) - 1]
        ref = last['choice']
        stop = self.flow.labels.get(replay.stop, replay.stop)
        events = [g for g in replay.grants if g['index'] == len(replay.choices)]
        values = known_facts(self.flow.defaults, replay.state, self.observed)
        values.update({key: val for key, val in replay.state.items()
                       if val is not UNKNOWN and key in self.flow.read})
        facts = {k: v for k, v in state.items() if v is not UNKNOWN}
        record = {'entry': entry, 'start': START, 'prefix': prefix, 'previousRun': prior, 'menu': last['ref'],
                  'facts': facts, 'choices': tuple(replay.choices), 'stop': stop, 'status': 'matched',
                  'values': values, 'grants': [g['item'] for g in events], 'grantRefs': [g['ref'] for g in events],
                  'unknown': [], 'extra': [], 'extraAt': []}
        skipped = [row['ref'] for row in replay.skipped_menus if row['index'] == len(replay.choices)]
        if skipped:
            record['skippedMenus'] = skipped
        arrival = self.arrivals[ref]
        if stop not in arrival or len(arrival[stop]['choices']) > len(replay.choices):
            arrival[stop] = record
        return record
