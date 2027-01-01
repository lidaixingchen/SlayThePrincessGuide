"""把终局图线接到从开局执行的连续交付，按交锋回应次数和进地下室时的状态核对结局。"""

from route_history import exact_replay, fact
from route_paths import Arrival, settlement_targets
from route_stages import DELIVERIES, ENDING, FIGHT, ROUND_ADVANCE
from route_transitions import STAGES, fact_name


FINALE = 'felina_start'
INTERMISSION = 'felina_fight_intermission'
VICTORY = 'felina_godkiller_ending'
BASEMENTS = {'felina_cabin_gentle_start', 'felina_cabin_hostile_start', 'felina_cabin_strange_basement'}
HISTORY = {fact_name(name): name for name in ('first_princess', 'mirror_n_cruel_count')}


def finale_facts(events):
    """交锋间歇比实际回应多执行一次轮次递增。暴力胜利则直接跳出。"""
    advances = sum(event['ref'] == ROUND_ADVANCE for event in events)
    facts = {}
    for event in events:
        at = event['at']
        if at in (INTERMISSION, VICTORY):
            facts['fightRound'] = advances - int(at == INTERMISSION)
            facts['fightWon'] = at == VICTORY
        if at in BASEMENTS:
            facts.update({fact_name(name): value for name, value in event['facts'].items() if name in ENDING})
    return facts


def finale_arrivals(paths, runs):
    for name, run in runs.items():
        final = run['visits'][-1]
        if FINALE not in final['boundaries']:
            continue
        visits = tuple(tuple(visit['choices']) for visit in run['visits'])
        prior = paths.restart(visits[:-1])
        if prior is None:
            continue
        replay = exact_replay(paths.flow, visits[-1], paths.model.barriers, state=prior.state,
                              end=FINALE, observe=paths.model.observed)
        if replay.status != 'matched' or replay.stop != FINALE:
            continue
        first = fact(paths.flow.defaults, replay.state, 'first_mound')
        replies = DELIVERIES - int(first == 'stranger')
        victory = any(row['after'].get('felina_violence_counter') == replies for row in run['outcomes'].values())
        yield name, Arrival(FINALE, replay.state, prior.previous + visits[-1]), replies, victory


class FinalePaths:
    def __init__(self, paths, runs, endings):
        self.paths = paths
        self.arrivals = list(finale_arrivals(paths, runs))
        self.targets = settlement_targets({key: {'ending': value} for key, value in endings.items()}, [], [])
        labels = BASEMENTS | {INTERMISSION, VICTORY} | (STAGES & paths.flow.labels.keys())
        self.marks = {paths.flow.labels[label] for label in labels} | {ROUND_ADVANCE}

    def requirements(self, trail):
        required = []
        expected = dict(trail['conditions'])
        for point in trail['path']:
            site = self.paths.vertices[point]['id']
            for rule in self.paths.rules.get(site, {}).get('requires', ()):
                name = rule['name']
                if name in HISTORY:
                    op, = rule.keys() & {'min', 'max', 'value'}
                    required.append((HISTORY[name], (op, rule[op])))
                elif name == 'fightWon':
                    expected[name] = rule['value']
        if 'blade' in expected:
            expected.setdefault('cabinBladeThrown', False)
        return required, expected

    def check(self, trail):
        end = self.paths.vertices[trail['end']]['id']
        target = self.targets.get(end)
        if not target:
            return {'status': 'unmapped'}
        required, expected = self.requirements(trail)
        # 优先复用已打通对应交锋结果的交付顺序，仍须按当前图线从头选择。
        candidates = sorted(self.arrivals, key=lambda row: row[-1] != expected.get('fightWon', False))
        failure = {'status': 'history'}
        for name, before, replies, _ in candidates:
            if expected.get('fightRound', replies) != replies or not self.paths.satisfies(before.state, required):
                continue
            row = self.paths.settle(trail, target, candidates=(before,))
            row['run'] = name
            if row['status'] not in ('expanded', 'exact'):
                if failure['status'] == 'history':
                    failure = row
                continue
            replay = exact_replay(self.paths.flow, row['choices'], self.marks, state=before.state,
                                  start=FINALE, end=row['stop'], observe=(*FIGHT, *ENDING))
            if replay.status != 'matched':
                return {**row, 'status': 'conditional', 'reason': replay.status}
            actual = finale_facts(replay.boundaries)
            row['events'] = replay.boundaries
            row['trace'] = tuple({**step, 'stages': []} for step in row['trace'])
            for event in replay.boundaries:
                if event['at'] in STAGES and event['index']:
                    row['trace'][event['index'] - 1]['stages'].append(event['at'])
            for field in ('fightRound', 'fightWon', 'blade', 'finalOffer', 'cabinBladeThrown'):
                if expected.get(field) != actual.get(field):
                    row.update(status='different', difference={'field': field, 'expected': expected.get(field),
                                                              'actual': actual.get(field)})
                    break
            return row
        return failure
