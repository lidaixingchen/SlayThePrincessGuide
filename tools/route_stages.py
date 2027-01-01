"""重放阶段、循环及终局菜单，保留实际脚本引用和状态变化。"""

import json
from itertools import product
from pathlib import Path

from route_history import exact_replay, known_facts
from route_scripts import UNKNOWN, state_key


MOUND_SLOTS = ('first_mound', 'second_mound', 'third_mound', 'fourth_mound', 'fifth_mound')
ORDINARY_VESSELS = ('witch', 'damsel', 'beast', 'adversary', 'tower')
DELIVERIES = len(MOUND_SLOTS)
LAST_EMPTY_RETURN = 6
VOID_MENU = 'caught:254'
ORDINARY_MENU = 'felina_fight_0_staging:356'
VIOLENCE_MENU = 'felina_violence:111'
COUNTERS = ('loops_finished', 'loops_destroyed')
FIGHT = ('felina_round', 'felina_violence_counter', 'felina_fight_effective_resistance')
ENDING = ('final_offer', 'final_ending', 'blade_held', 'stranger_felina_blade_thrown')
OPEN_FIGHT = ('felina_start:95', 'felina_start:169')
VOLUNTARY_CONTINUE = ('caught:257', 'caught:261')


class StageMismatch(ValueError):
    """指定状态下，实际菜单、顺序或结果与预期不符。"""


class StagePending(ValueError):
    """仍须查明的脚本条件。"""


class StageReplay:
    def __init__(self, flow, start, facts, watch=(), marks=()):
        self.flow = flow
        self.start = self.ref(start)
        self.current = self.start
        self.state = dict(facts)
        self.watch = tuple(dict.fromkeys((*watch, *facts)))
        self.marks = {self.ref(mark) for mark in marks}
        self.before = self.snapshot()
        self.steps = []
        self.grants = []
        self.choices = []
        self.inputs = dict(facts)

    def ref(self, name):
        ref = self.flow.labels.get(name, name)
        if ref not in self.flow.statements:
            raise StageMismatch(f'缺少脚本位置 {name}')
        return ref

    def snapshot(self):
        values = {key: self.state.get(key, self.flow.defaults.get(key, UNKNOWN)) for key in self.watch}
        return {key: value for key, value in values.items() if value is not UNKNOWN}

    def record(self, kind, ref, before):
        after = self.snapshot()
        if kind == 'menu' and self.steps and self.steps[-1]['ref'] == ref:
            return
        self.steps.append({'kind': kind, 'ref': ref, 'before': before, 'after': after})

    def run(self, stop=None):
        target = self.ref(stop) if stop else None
        seen = set()
        while self.current is not None:
            ref = self.current
            statement = self.flow.statements[ref]
            signature = (ref, state_key(self.state))
            if signature in seen:
                raise StageMismatch(f'{ref} 自动返回同一位置及状态')
            if len(seen) >= len(self.flow.arcs):
                raise StagePending(f'{ref} 自动推演达到上限')
            seen.add(signature)
            before = self.snapshot()
            if self.flow.empty_menu(ref, self.state):
                self.current = self.flow.menu_exits[ref]
                continue
            if target == ref or statement.kind == 'menu':
                self.record(statement.kind, ref, before)
                if target and target != ref:
                    raise StageMismatch(f'应到 {target}，先遇到菜单 {ref}')
                return ref
            following, updated, uncertain = self.flow._advance(ref, self.state, self.watch)
            if uncertain:
                raise StagePending(f'{ref} 条件尚无确值')
            self.state = updated
            if statement.kind == 'grant':
                self.grants.append(statement.payload)
            if statement.kind in ('grant', 'label') or ref in self.marks or before != self.snapshot():
                self.record(statement.kind, ref, before)
            if len(following) > 1:
                # ScriptFlow 已判定两边收敛到同一后继，但仍要经过本轮监测的赋值。
                if any(self.observed_before_join(branch) for branch in following):
                    raise StagePending(f'{ref} 未知分支可能改写核对状态')
                following = (self.flow._next_effect(following[0]),)
            self.current = following[0] if following else None
        raise StageMismatch(f'{self.start} 在抵达 {target or "下一菜单"} 前结束')

    def observed_before_join(self, branch):
        stop = self.flow._next_effect(branch)
        pending = [branch]
        seen = set()
        while pending:
            ref = pending.pop()
            if ref == stop or ref in seen:
                continue
            seen.add(ref)
            statement = self.flow.statements[ref]
            if ref in self.marks or statement.kind == 'assign' and statement.payload[0] in self.watch:
                return True
            pending.extend(self.flow.arcs[ref])
        return False

    def visible(self, choice, expected=True, *, in_menu=True):
        choice = self.ref(choice)
        if self.flow.statements[choice].kind != 'option':
            raise StageMismatch(f'{choice} 不是菜单选项')
        if choice not in self.flow.arcs[self.current]:
            if in_menu:
                raise StageMismatch(f'{choice} 不属于当前菜单 {self.current}')
            actual = False
        else:
            following, _, uncertain = self.flow._advance(choice, self.state, self.watch)
            if uncertain:
                raise StagePending(f'{self.current} / {choice} 可见条件尚无确值')
            actual = bool(following)
        if actual != expected:
            raise StageMismatch(f'{self.current} / {choice} 可见性应为 {expected}，实为 {actual}')
        self.steps.append({'kind': 'availability', 'ref': self.current, 'option': choice, 'visible': actual})

    def choose(self, choice):
        self.run()
        self.visible(choice)
        self.choices.append(choice)
        self.record('option', choice, self.snapshot())
        self.current = self.flow.arcs[choice][0]

    def select(self, *choices):
        for choice in choices:
            self.choose(choice)

    def expect(self, **expected):
        actual = self.snapshot()
        for key, value in expected.items():
            if key not in actual:
                raise StagePending(f'{self.current} / {key} 尚无确值')
            if actual[key] != value:
                raise StageMismatch(f'{self.current} / {key} 应为 {value!r}，实为 {actual[key]!r}')

    def ordered(self, *refs):
        resolved = [self.ref(ref) for ref in refs]
        steps = iter(step['ref'] for step in self.steps)
        for ref in resolved:
            if ref not in steps:
                raise StageMismatch(f'{self.start} 未依次经过 {" → ".join(resolved)}，首缺 {ref}')

    def exclude(self, *refs):
        found = {step['ref'] for step in self.steps}
        for ref in refs:
            if self.ref(ref) in found:
                raise StageMismatch(f'{self.start} 提前或意外经过 {ref}')

    def awards(self, *required, excluded=()):
        missing = set(required) - set(self.grants)
        unexpected = set(excluded) & set(self.grants)
        if missing or unexpected:
            raise StageMismatch(f'{self.current} 授予差异，缺少 {sorted(missing)}，意外 {sorted(unexpected)}')

    def unreachable(self, *targets, barriers=()):
        refs = tuple(self.ref(target) for target in targets)
        result = self.flow.follow(self.current, [refs], facts=self.state, barriers=barriers)
        self.steps.append({'kind': 'reachability', 'ref': self.current,
                           'targets': refs, 'barriers': barriers, 'status': result.status})
        if result.status in ('conditional', 'limit'):
            raise StagePending(f'{self.current} → {refs} 尚未证明不可达（{result.status}）')
        if result.status != 'blocked':
            raise StageMismatch(f'{self.current} → {refs} 应不可达，实为 {result.status}')

    def report(self):
        return {'start': self.start, 'stop': self.current, 'facts': self.inputs,
                'before': self.before, 'after': self.snapshot(), 'choices': self.choices,
                'grants': self.grants, 'evidence': self.steps}


def mirror_replay(flow, delivered):
    jumps = tuple(f'mirror_intro_join:{line}' for line in (493, 496, 499, 502, 505))
    facts = dict(zip(MOUND_SLOTS[:delivered], ORDINARY_VESSELS[:delivered], strict=True))
    facts.update(loops_finished=delivered, current_princess=ORDINARY_VESSELS[delivered])
    if delivered:
        facts.update(first_princess_set=True, first_princess='gentle')
    replay = StageReplay(flow, 'mirror_start', facts,
                         (*COUNTERS, *MOUND_SLOTS, 'first_princess', 'mirror_smashed'),
                         (*jumps, 'restart_staging:213', 'felina_start:3', 'mirror:1204',
                          'begin_quiet:100', 'begin_quiet:102', 'begin_quiet:104', 'begin_quiet:106'))
    if delivered == 0:
        replay.select('mirror_intro_join:206', 'mirror_intro_join:258')
    else:
        replay.choose('mirror_intro_join:411')
    replay.choose('mirror_intro_join:475')
    return replay, jumps


def check_mirror(flow, delivered, first_stop=False):
    replay, jumps = mirror_replay(flow, delivered)
    if delivered + 1 == DELIVERIES:
        replay.run('mirror:54')
        replay.ordered('mirror_sort', jumps[delivered], 'mirror_finale')
        replay.exclude(*jumps[:delivered], *(f'mirror_{n}_join' for n in range(1, DELIVERIES)))
        replay.expect(loops_finished=delivered, fifth_mound='')
        replay.select('mirror:58', 'mirror:395', 'mirror:1067', 'mirror:1098')
        replay.run('felina_start:52')
        replay.ordered('mirror:1098', 'mirror:1204', 'felina_start', 'felina_start:3')
        replay.expect(loops_finished=DELIVERIES, fifth_mound=ORDINARY_VESSELS[delivered],
                      first_princess='gentle', loops_destroyed=0)
        replay.awards('ACH_MIRROR5')
        return replay.report()
    meeting = delivered + 1
    quiet = f'quiet_{meeting}_start'
    replay.select('begin_quiet:45', 'begin_quiet:79')
    replay.run(quiet)
    approach = (100, 102, 104, 106)[delivered]
    replay.ordered('mirror_sort', jumps[delivered], f'mirror_{meeting}_join', 'begin_quiet',
                   f'begin_quiet:{approach}', quiet)
    replay.exclude(*(ref for ref in jumps if ref != jumps[delivered]), 'restart_staging:213')
    replay.expect(loops_finished=delivered, loops_destroyed=0)
    if not first_stop:
        farewells = (('quiet_1:483', 'quiet_1:693'), ('quiet_2:332',),
                     ('quiet_3:311',), ('quiet_4:325',))
        replay.select(*farewells[delivered])
        replay.run('start')
        replay.ordered(quiet, 'restart_start', 'restart_staging:213', 'start')
        replay.expect(loops_finished=meeting, loops_destroyed=0, first_princess='gentle',
                      **{MOUND_SLOTS[delivered]: ORDINARY_VESSELS[delivered]})
    return replay.report()


def check_empty_return(flow, returned, delivered):
    jump = (103, 105, 107, 109, 111, 113)[returned]
    void = 'ACH_END_VOID'
    mark = f'caught:{jump}'
    replay = StageReplay(flow, 'caught_start', dict(loops_destroyed=returned, loops_finished=delivered),
                         ('oblivion_flag', 'caught_final_loop_count', 'final_ending'),
                         (mark, 'restart_staging:213', 'restart_staging:533', 'caught:241', 'caught:264'))
    if returned + 1 != LAST_EMPTY_RETURN:
        if returned == delivered == 0:
            replay.choose('caught:154')
        replay.run('start')
        replay.ordered(mark, f'caught_{returned + 1}', 'restart_start', 'restart_staging:533', 'start')
        replay.exclude('restart_staging:213', 'caught:241')
        replay.expect(loops_destroyed=returned + 1, loops_finished=delivered, oblivion_flag=False)
        replay.awards(f'ACH_VOID{returned + 1}', excluded=(void,))
    else:
        replay.run(VOID_MENU)
        replay.ordered(mark, 'caught_6', 'caught:241', VOID_MENU)
        replay.expect(loops_destroyed=LAST_EMPTY_RETURN, loops_finished=delivered, caught_final_loop_count=3)
        replay.choose(VOLUNTARY_CONTINUE[0])
        replay.run(VOID_MENU)
        replay.expect(loops_destroyed=LAST_EMPTY_RETURN, loops_finished=delivered, caught_final_loop_count=3)
        replay.awards(excluded=(void, 'ztlq_9'))
        if sum(step['ref'] == 'caught:241' for step in replay.steps) != 1:
            raise StageMismatch('第六次空返应只结算一次')
        replay.choose(VOLUNTARY_CONTINUE[1])
        replay.run('credits')
        replay.ordered(*VOLUNTARY_CONTINUE, 'caught:262', 'caught:264', 'caught:265', 'credits')
        replay.expect(loops_destroyed=LAST_EMPTY_RETURN, loops_finished=delivered, final_ending='oblivion')
        replay.awards('ztlq_9', void)
        replay.exclude('restart_start', 'restart_staging:213', 'restart_staging:533')
    return replay.report()


TOWER_OPENING = ('script:1615', 'script:2074', 'script:2125', 'script:2139')
TOWER_FIRST_CHAPTER = {
    False: (38, 94, 187, 370, 603),
    True: (46, 105, 172, 1331, 1391, 1467, 1489, 603),
}
TOWER_APPROACH = (235, 296, 467, 480, 540)


def choices_in(file, numbers):
    return tuple(f'{file}:{number}' for number in numbers)


def check_tower(flow, shared_task, tighten, kneel):
    order = ('tower_1_start:633', 'tower_1_start:679', 'tower_1_convo:7')
    replay = StageReplay(flow, 'start', {},
                         ('basement_1_shared_task', 'blade_held', 'tower_submit_count',
                          'tower_resist_count', 'tower_self_knowledge', 'tower_1_basement_drop_tighten'),
                         order)
    replay.select(*TOWER_OPENING, *choices_in('basement_1_knife', TOWER_FIRST_CHAPTER[shared_task]))
    replay.run('tower_1_start')
    replay.expect(basement_1_shared_task=shared_task)
    replay.select(*choices_in('tower_1_start', TOWER_APPROACH))
    replay.run('tower_1_start:577')
    replay.expect(blade_held=True, tower_submit_count=0, tower_resist_count=1)
    grip = 'tower_1_start:594' if tighten else 'tower_1_start:580'
    response = 'tower_1_start:665' if kneel else 'tower_1_start:636'
    replay.choose(grip)
    replay.run(order[0])
    replay.expect(blade_held=False, tower_1_basement_drop_tighten=tighten)
    replay.exclude(order[-1])
    replay.choose(response)
    replay.run('tower_1_join_me_menu' if shared_task else 'tower_1_convo:101')
    replay.ordered(grip, order[0], response, order[1], 'tower_1_convo_start', order[2])
    replay.expect(basement_1_shared_task=shared_task, tower_self_knowledge=shared_task,
                  tower_submit_count=int(not tighten) + int(kneel),
                  tower_resist_count=1 + int(tighten) + int(not kneel))
    return replay.report()


CAGE_APPROACH = (424, 490, 594, 709)
CAGE_MENU = 'cage:772'
CAGE_NEXT = 'cage:954'
PRISONER_OPENING = (55, 147, 172, 1661, 1676, 1824, 1875, 1918, 1959, 2141, 2310)
PRISONER_APPROACH = (241, 284, 464, 494)
PRISONER_FIGHT = (113, 1428, 1013, 1139, 1542, 1583)
BEAST_OPENING = (57, 605, 653, 726, 1229, 1306, 1322)
BEAST_APPROACH = (207, 252, 416, 427)
BEAST_ESCAPE = (60, 647, 656, 755, 591, 665, 811, 674, 898)
DEN_APPROACH = (186, 281, 363, 405, 496, 543)


def check_cage(flow, path):
    paranoid = path != 'struggle'
    replay = StageReplay(flow, 'start', {},
                         ('prisoner_heart_stop', 'trait_paranoid', 'paranoid_can_free_cage',
                          'blade_held', 'cage_action', 'cage_cut_route', 'cage_cut_2', 'cage_cut_3',
                          'cage_1_silence'),
                         ('prisoner_1_encounter:1705', 'cage:804', 'cage:1025', 'cage:1138'))
    replay.select(*TOWER_OPENING, *choices_in('basement_1_knife', PRISONER_OPENING),
                  *choices_in('prisoner_1_start', PRISONER_APPROACH),
                  *choices_in('prisoner_1_encounter', PRISONER_FIGHT))
    departure = (1614, 1727) if paranoid else (1622, 1704)
    replay.select(*choices_in('prisoner_1_encounter', departure))
    replay.run('cage_start')
    replay.expect(prisoner_heart_stop=not paranoid)
    replay.select(*choices_in('cage', CAGE_APPROACH))
    replay.run(CAGE_MENU)
    replay.expect(paranoid_can_free_cage=paranoid, cage_cut_route=False)
    replay.visible('cage:796', not paranoid)
    replay.visible('cage:802', paranoid)
    replay.visible('cage:775')
    replay.visible('cage:848')
    if path == 'struggle':
        replay.choose('cage:796')
        replay.run(CAGE_NEXT)
        replay.expect(cage_action=True, cage_cut_route=False, cage_cut_2=False)
        replay.exclude('cage:804')
        if sum(step['kind'] == 'menu' and step['ref'] == CAGE_MENU for step in replay.steps) != 1:
            raise StageMismatch('挣脱之后不应回到牢笼反应菜单')
    elif path == 'silence':
        replay.choose('cage:848')
        replay.run(CAGE_NEXT)
        replay.visible('cage:1023', False)
        replay.choose('cage:1046')
        replay.run('cage:1133')
        replay.visible('cage:1136', False)
        replay.expect(cage_1_silence=True, cage_cut_route=False, cage_cut_2=False)
        replay.exclude('cage:804', 'cage:1025')
    else:
        replay.choose('cage:802')
        replay.run(CAGE_NEXT)
        replay.expect(cage_cut_route=True, cage_cut_2=False)
        replay.choose('cage:1023')
        replay.run('cage:1133')
        replay.expect(cage_cut_2=True)
        replay.choose('cage:1136')
        replay.run('cage_decap_menu_3')
        replay.expect(cage_cut_3=True)
        replay.ordered('cage:802', 'cage:804', 'cage:1023', 'cage:1025', 'cage:1136', 'cage:1138')
    return replay.report()


def check_den(flow, turn_back):
    turn = 'den_pristine:1077'
    approach = 'den_pristine:481'
    replay = StageReplay(flow, 'start', {}, ('blade_held', 'beast_2_end'))
    replay.select('script:1615', 'script:2074', 'script:2139',
                  *choices_in('basement_1_empty', BEAST_OPENING),
                  *choices_in('beast_1_start', BEAST_APPROACH),
                  *choices_in('beast_1_encounter', BEAST_ESCAPE))
    replay.run('beast_2_start')
    replay.select(*choices_in('beast_2', DEN_APPROACH))
    replay.run('den_pristine:460')
    replay.expect(blade_held=False)
    replay.visible(turn)
    replay.visible(approach)
    if turn_back:
        replay.choose(turn)
        replay.run('den_collapse_join')
        replay.exclude('den_approach_join')
    else:
        replay.choose(approach)
        replay.run('den_pristine:500')
        replay.visible(turn, False, in_menu=False)
        replay.unreachable(turn, barriers=('mirror_start', 'restart_start', 'start'))
        replay.ordered(approach, 'den_approach_join', 'den_pristine:500')
        replay.expect(blade_held=False)
    return replay.report()


ORDINARY_RESPONSES = {
    'losing': (3327, 3463, 594, 598, 1066, 1070, 1814, 3727, 3743),
    'draw': (3327, 3506, 594, 598, 1066, 1070, 1814, 3727, 3731),
    'winning': (3327, 3506, 594, 598, 1066, 1079, 1795, 3727, 3731),
    'resistance-one': (3327, 3463, 594, 598, 1066, 1070, 1795, 3727, 3731),
    'resistance-three': (3327, 3506, 594, 598, 1066, 1070, 1795, 3727, 3731),
}
ORDINARY_OUTCOMES = {
    'losing': (-1, 269, 'losing'),
    'resistance-one': (1, 269, 'losing'),
    'draw': (2, 267, 'draw'),
    'resistance-three': (3, 267, 'draw'),
    'winning': (4, 265, 'winning'),
}
ORDINARY_ROUNDS = ('felina_tower_start', 'felina_adversary_start', 'felina_beast_start',
                   'felina_damsel_start', 'felina_witch_start')
VIOLENT_VESSELS = ('razor', 'needle', 'den', 'dereal', 'cage')
VIOLENT_ROUNDS = ('felina_cage_start', 'felina_damsel_start', 'felina_beast2_start',
                  'felina_adversary2_start', 'felina_razor_start')
VIOLENT_ENDINGS = dict(razor_end='fight', adversary_2_end='fight_succeed', beast_2_end='slay',
                       damsel_end='dereal', cage_end='slay')
VIOLENT_RESPONSES = (5702, 1653, 1368, 868, 2567)
ROUND_ADVANCE = 'felina_fight_0_staging:10'
STRANGER_SKIP = 'felina_fight_0_staging:210'
FIGHT_MARKS = (
    ROUND_ADVANCE, 'felina_fight_0_staging:19', 'felina_fight_0_staging:208',
    STRANGER_SKIP, 'felina_fight_0_staging:265', 'felina_fight_0_staging:267',
    'felina_fight_0_staging:269', 'felina_fight_0_staging:600', 'felina_fight_0_staging:603',
    'felina_fight_1:7', 'felina_fight_1:8', 'felina_fight_1:119', 'felina_fight_1:121',
    'felina_fight_0_staging:13', 'felina_violence:120', 'felina_violence:190',
)


def fight_context(vessels, first, **facts):
    return {**dict(zip(MOUND_SLOTS, vessels, strict=True)), 'first_princess': first, **facts}


def check_rounds(replay, chapters, skipped=False):
    advance = [step for step in replay.steps if step['ref'] == ROUND_ADVANCE]
    rounds = [step['after']['felina_round'] for step in advance]
    total = len(chapters) + int(skipped)
    if rounds != list(range(1, total + 1)):
        raise StageMismatch(f'交锋轮次应顺次推进到 {total}，实为 {rounds}')
    replay.ordered(*OPEN_FIGHT, *(ref for chapter in chapters for ref in (ROUND_ADVANCE, chapter)))
    if sum(replay.choices.count(choice) for choice in OPEN_FIGHT) != len(OPEN_FIGHT):
        raise StageMismatch('交锋循环重复开场决定')


def ordinary_fight(flow, result, stranger=False, *, cruel=0):
    vessels = ('stranger', *ORDINARY_VESSELS[1:]) if stranger else ORDINARY_VESSELS
    first = 'stranger' if stranger else 'gentle'
    replay = StageReplay(flow, 'felina_start', fight_context(vessels, first, mirror_n_cruel_count=cruel),
                         (*FIGHT, *ENDING), FIGHT_MARKS)
    picks = ORDINARY_RESPONSES[result]
    replay.select(*OPEN_FIGHT, *choices_in('felina_fight_1', picks[:-2] if stranger else picks))
    replay.run(ORDINARY_MENU)
    chapters = ORDINARY_ROUNDS[:-1] if stranger else ORDINARY_ROUNDS
    check_rounds(replay, chapters, skipped=True)
    if stranger:
        replay.ordered(STRANGER_SKIP, 'felina_fight_intermission')
        replay.exclude('felina_stranger_start')
    else:
        replay.exclude(STRANGER_SKIP)
    resistance, intermission_jump, outcome = ORDINARY_OUTCOMES[result]
    replay.ordered('felina_fight_intermission', f'felina_fight_0_staging:{intermission_jump}',
                   'felina_fight_intermission_' + outcome, ORDINARY_MENU)
    replay.expect(felina_round=DELIVERIES + int(not stranger), felina_violence_counter=0,
                  felina_fight_effective_resistance=resistance, final_offer=False)
    replay.exclude('felina_godkiller_ending', VIOLENCE_MENU)
    return replay


def violent_fight(flow, stranger, *, break_streak=False):
    vessels = ('stranger', *VIOLENT_VESSELS[1:]) if stranger else VIOLENT_VESSELS
    chapters = VIOLENT_ROUNDS[:-1] if stranger else VIOLENT_ROUNDS
    picks = VIOLENT_RESPONSES[:-1] if stranger else VIOLENT_RESPONSES
    first = 'stranger' if stranger else 'harsh'
    facts = fight_context(vessels, first, **{key: value for key, value in VIOLENT_ENDINGS.items()
                                             if not stranger or key != 'razor_end'})
    replay = StageReplay(flow, 'felina_start', facts, (*FIGHT, *ENDING, 'felina_violence_broken'), FIGHT_MARKS)
    replay.select(*OPEN_FIGHT)
    for index, choice in enumerate(choices_in('felina_fight_1', picks), start=1):
        replay.run()
        replay.expect(felina_round=index, felina_violence_counter=index - 1,
                      felina_fight_effective_resistance=index - 1)
        if break_streak and index == DELIVERIES:
            replay.select('felina_fight_1:2573', 'felina_fight_1:2585')
            replay.run(ORDINARY_MENU)
            check_rounds(replay, chapters, skipped=True)
            replay.expect(felina_round=DELIVERIES + 1, felina_violence_counter=len(picks) - 1,
                          felina_fight_effective_resistance=len(picks), felina_violence_broken=True)
            replay.ordered('felina_fight_1:2585', 'felina_fight_0_staging:13',
                           'felina_fight_intermission_winning', ORDINARY_MENU)
            replay.exclude('felina_godkiller_ending', VIOLENCE_MENU)
            return replay
        replay.choose(choice)
    replay.run(VIOLENCE_MENU)
    check_rounds(replay, chapters)
    replay.ordered('felina_fight_1:7', 'felina_fight_1:119', 'felina_godkiller_ending', VIOLENCE_MENU)
    replay.expect(felina_round=len(picks), felina_violence_counter=len(picks),
                  felina_fight_effective_resistance=len(picks), final_offer=False)
    replay.exclude('felina_fight_intermission', ORDINARY_MENU, STRANGER_SKIP)
    return replay


HERO_CONTINUE = ('felina_fight_0_staging:462', 'felina_fight_0_staging:553')
STRANGE_CABIN = 'felina_cabin_strange:38'
ORDINARY_CABIN = 'felina_cabin_start:65'
STRANGE_TAKE = 'felina_cabin_strange:149'
STRANGE_THROW = 'felina_cabin_strange:177'
ORDINARY_TAKE = 'felina_cabin_start:148'


def check_violent_exit(flow, stranger, destroy):
    replay = violent_fight(flow, stranger)
    if destroy:
        replay.choose('felina_violence:137')
        replay.run('credits')
        replay.ordered('felina_violence:137', 'felina_violence:190', 'credits')
        replay.expect(final_offer=False, final_ending='annihilation')
        replay.awards('ACH_ALONE', 'zfinale_19', excluded=('zfinale_20',))
    else:
        replay.select('felina_violence:114', *HERO_CONTINUE)
        menu = STRANGE_CABIN if stranger else ORDINARY_CABIN
        replay.run(menu)
        branch = 'felina_fight_0_staging:603' if stranger else 'felina_fight_0_staging:600'
        replay.ordered('felina_violence:114', 'felina_violence:120', 'felina_cabin_staging', branch, menu)
        replay.expect(final_offer=True, blade_held=False)
        replay.visible(STRANGE_TAKE if stranger else ORDINARY_TAKE, False)
        replay.visible(STRANGE_THROW, False, in_menu=stranger)
        replay.awards('zfinale_20', excluded=('ACH_ALONE',))
    return replay.report()


def check_cabin(flow):
    replay = ordinary_fight(flow, 'losing', stranger=True)
    replay.select('felina_fight_0_staging:403', *HERO_CONTINUE)
    replay.run(STRANGE_CABIN)
    replay.ordered('felina_cabin_staging', 'felina_fight_0_staging:603', 'felina_cabin_strange_start')
    replay.visible(STRANGE_THROW, False)
    replay.choose(STRANGE_TAKE)
    replay.run(STRANGE_CABIN)
    replay.expect(blade_held=True, stranger_felina_blade_thrown=False)
    replay.visible(STRANGE_TAKE, False)
    replay.choose(STRANGE_THROW)
    replay.run(STRANGE_CABIN)
    replay.expect(blade_held=False, stranger_felina_blade_thrown=True)
    replay.visible(STRANGE_TAKE, False)
    replay.visible(STRANGE_THROW, False, in_menu=False)
    return replay.report()


def check_cruel_ending(flow, cruel):
    replay = ordinary_fight(flow, 'losing', cruel=cruel)
    replay.marks.add(replay.ref('felina_slain:224'))
    replay.select('felina_fight_0_staging:387', *HERO_CONTINUE)
    replay.run(ORDINARY_CABIN)
    replay.visible(STRANGE_THROW, False, in_menu=False)
    replay.select(ORDINARY_TAKE, 'felina_cabin_start:157', 'felina_cabin_start:210',
                  'felina_cabin_gentle:46', 'felina_slain:134', 'felina_slain:180', 'felina_slain:203')
    replay.run('credits')
    alternate = cruel >= 2
    grant, other = ('ACH_END_SLAY_ALT', 'ACH_END_SLAY') if alternate else ('ACH_END_SLAY', 'ACH_END_SLAY_ALT')
    replay.expect(final_ending='slay_whoops' if alternate else 'slay', mirror_n_cruel_count=cruel)
    replay.awards(grant, excluded=(other,))
    replay.ordered('felina_slain:224', 'felina_slain:260' if alternate else 'felina_slain:330', 'credits')
    return replay.report()


def check_cruel_reply(flow, prior):
    replay = StageReplay(flow, 'mirror_start',
                         {'loops_finished': prior + 1, 'mirror_n_cruel_count': prior},
                         marks=('mirror_intro_join:367',))
    replay.select('mirror_intro_join:271', 'mirror_intro_join:411', 'mirror_intro_join:475')
    replay.run('mirror_sort')
    replay.ordered('mirror_intro_join:271', 'mirror_intro_join:367', 'mirror_sort')
    replay.expect(mirror_n_cruel_count=prior + 1)
    return replay.report()


def check_ordinary(flow, result, stranger=False):
    replay = ordinary_fight(flow, result, stranger)
    for option in ('felina_violence:114', 'felina_violence:137'):
        replay.unreachable(option)
    return replay.report()


def read_runs():
    return json.loads(Path(__file__).with_name('route-runs.json').read_text(encoding='utf-8'))


def verify_run(flow, suite, name, *, empty_after=None):
    """只在开局使用脚本默认值。后续来路、同一轮的可见性和授予都取自上一步。"""
    plan = suite['runs'][name]
    empty = empty_after is not None
    length = empty_after if empty else DELIVERIES
    visits = []
    outcomes = {}
    state = {}
    slots = {}
    finale = 'felina_start:52'
    credits = 'credits'
    boundaries = {flow.labels[key] for key in (
        'start', 'restart_start', 'caught_start', 'mirror_sort', 'mirror_start', 'felina_start', credits,
    )}
    watch = (*MOUND_SLOTS, *COUNTERS, 'mirror_n_cruel_count', 'first_princess',
             'mound_can_attempt_flee', 'blade_held', 'final_ending', 'current_princess')

    def run(choices, stop, expected, *, start='start', case=name):
        observed = tuple(dict.fromkeys((*watch, *expected)))
        attempt = exact_replay(flow, choices, boundaries, state=state, start=start,
                               end=stop if stop in (credits, 'start', finale) else None, observe=observed)
        if attempt.status != 'matched' or attempt.stop != stop:
            error = StagePending if attempt.status in ('limit', 'conditional') else StageMismatch
            raise error(f'{case} 第 {len(visits) + 1} 段从 {start} 到 {stop}，'
                        f'实际在 {attempt.stop} / {attempt.status}，{attempt.detail}')
        after = known_facts(flow.defaults, attempt.state, observed)
        for key, value in expected.items():
            if key not in after:
                raise StagePending(f'{case} / {stop} 缺少 {key}')
            if after[key] != value:
                raise StageMismatch(f'{case} / {stop} 的 {key} 应为 {value!r}，实为 {after[key]!r}')
        return attempt.state, {'before': known_facts(flow.defaults, state, watch),
                               'boundaries': [b['at'] for b in attempt.boundaries],
                               'choices': choices, 'stop': stop, 'after': after,
                               'grants': [g['item'] for g in attempt.grants]}

    if len(plan['deliveries']) != DELIVERIES or len(suite['leaves']) != LAST_EMPTY_RETURN:
        raise StageMismatch(f'{name} 的交付或空返序列长度与结算上限不符')
    for index, key in enumerate(plan['deliveries'][:length]):
        delivery = suite['deliveries'][key]
        meeting = delivery.get('meeting', suite['meetings'][index])
        if 0 < index <= plan['cruel']:
            meeting = [suite['cruelReply'], *meeting]
        slots[MOUND_SLOTS[index]] = delivery['vessel']
        expected = dict(slots, loops_finished=index + 1, loops_destroyed=0,
                        mirror_n_cruel_count=min(index, plan['cruel']))
        stop = finale if index + 1 == DELIVERIES else 'start'
        state, visit = run([*delivery['choices'], *meeting], stop, expected)
        steps = visit['boundaries']
        if steps.count('mirror_sort') != 1 or steps.count('restart_start') != int(stop == 'start'):
            raise StageMismatch(f'{name} / {key} 交付结算阶段顺序异常 {steps}')
        visits.append(visit)

    if empty:
        for index, leave in enumerate(suite['leaves']):
            last = index + 1 == LAST_EMPTY_RETURN
            prompts = suite['lastFlee'] if last else suite['firstFlee'] if index == empty_after == 0 else []
            expected = dict(slots, loops_finished=length, loops_destroyed=index + 1,
                            final_ending='oblivion' if last else '')
            state, visit = run([*leave['choices'], *prompts], credits if last else 'start', expected)
            steps = visit['boundaries']
            if (steps.count('caught_start') != 1 or 'mirror_sort' in steps
                    or steps.count('restart_start') != int(not last)
                    or ('ACH_END_VOID' in visit['grants']) != last):
                raise StageMismatch(f'{leave["chapter"]} 空返阶段顺序或结局授予异常 {steps}')
            visits.append(visit)
    else:
        for case in plan['outcomes']:
            expected = suite['outcomes'][case]
            _, visit = run(expected['choices'], expected['stop'], expected['facts'], start=finale, case=case)
            if visit['grants'] != expected['grants']:
                raise StageMismatch(f'{case} 授予与交付历史不一致，实际为 {visit["grants"]}')
            outcomes[case] = visit
    return {'visits': visits, 'outcomes': outcomes}


def stage_paths(flow, paths, groups, cases):
    """同一脚本事件可以由不同图线呈现。每条图线都要有对应入口和经过该事件的证据。"""
    if paths.keys() != groups.keys():
        raise StageMismatch(f'阶段图线与脚本样例分组不符 {sorted(paths.keys() ^ groups.keys())}')
    results = {}
    for stage, path in paths.items():
        start = flow.labels.get(path['entry'])
        target = flow.labels.get(path['event'])
        for key in groups[stage]:
            if key not in cases:
                continue
            proof = cases[key]
            labels = {step['ref'] for step in proof['evidence'] if step['kind'] == 'label'}
            if proof['start'] != start or target not in labels:
                raise StageMismatch(f"{stage} 的 {key} 未从 {path['entry']} 到达 {path['event']}")
        results[stage] = {**path, 'cases': [key for key in groups[stage] if key in cases]}
    return results


def verify_route_stages(flow):
    """返回可序列化的脚本证据。调用方可用 blocked 和 pending 判定验收。"""
    cases = {}
    blocked = []
    pending = []

    def check(case, function, *args):
        try:
            cases[case] = function(flow, *args)
        except StageMismatch as error:
            blocked.append({'case': case, 'reason': str(error)})
        except StagePending as error:
            pending.append({'case': case, 'reason': str(error)})
        return case

    stages = {'E1': [check('delivery-5', check_mirror, DELIVERIES - 1)],
              'E2': [check(f'delivery-{n + 1}', check_mirror, n) for n in range(DELIVERIES - 1)],
              'E3': [check('first-meeting', check_mirror, 0, True)],
              'E5': [check(f'empty-return-{n + 1}-delivered-{delivered}', check_empty_return, n, delivered)
                     for n, delivered in product(range(LAST_EMPTY_RETURN - 1), range(2))],
              'E4': [check(f'empty-return-6-delivered-{delivered}', check_empty_return,
                           LAST_EMPTY_RETURN - 1, delivered) for delivered in range(2)]}
    stages['E6'] = stages['E4']
    tower = [check(f'tower-{int(shared)}{int(tighten)}{int(kneel)}', check_tower, shared, tighten, kneel)
             for shared, tighten, kneel in product((False, True), repeat=3)]
    cage = [check(f'cage-{path}', check_cage, path) for path in ('struggle', 'silence', 'cut')]
    den = [check(f'den-{path}', check_den, turn_back)
           for path, turn_back in (('approach', False), ('turn-back', True))]
    ordinary = [check(f'ordinary-{result}', check_ordinary, result) for result in ORDINARY_RESPONSES]
    ordinary.append(check('ordinary-stranger', check_ordinary, 'losing', True))
    violent = {exit_name: [check(f'violent-{history}-{exit_name}', check_violent_exit, stranger, destroy)
                           for history, stranger in (('ordinary', False), ('stranger', True))]
               for exit_name, destroy in (('offer', False), ('destroy', True))}
    violent_fallback = check('violent-four-fallback',
                             lambda script: violent_fight(script, False, break_streak=True).report())
    window = check('stranger-window', check_cabin)
    cruel = [check(f'cruel-reply-{n}', check_cruel_reply, n - 1) for n in (1, 2)]
    cruel.extend(check(f'cruel-ending-{n}', check_cruel_ending, n) for n in (1, 2))
    suite = read_runs()
    runs = {}
    histories = [(name, name, None) for name in suite['runs']]
    histories.extend((f'empty-{index}', 'ordinary', index) for index in range(2))
    for key, plan, empty_after in histories:
        try:
            runs[key] = verify_run(flow, suite, plan, empty_after=empty_after)
        except (StageMismatch, StagePending) as error:
            issues = pending if isinstance(error, StagePending) else blocked
            issues.append({'case': key, 'reason': str(error)})
    for key, expected in suite['outcomes'].items():
        if key in cases and cases[key]['choices'] != expected['choices']:
            blocked.append({'case': key, 'reason': '终局阶段和完整前史的选项顺序不一致'})
    try:
        paths = stage_paths(flow, suite['stagePaths'], stages, cases)
    except StageMismatch as error:
        paths = {}
        blocked.append({'case': '阶段图线', 'reason': str(error)})
    return {
        'cases': cases, 'blocked': blocked, 'pending': pending, 'stages': stages, 'mapPaths': paths,
        'cycles': {'729→976→979→729': cage,
                   '529→530→532→533→529': ordinary,
                   '529→531→532→533→529': [*violent['offer'], *violent['destroy'], violent_fallback]},
        'adjacent': {'524→527': stages['E1'], '524→551': stages['E2'], '524→559': stages['E3'],
                     '665→652': tower, '272→281': den, '976→733': cage[1:],
                     '562→567': [*ordinary, *violent['offer']],
                     '562→568': [*ordinary, *violent['destroy']]},
        'finaleMenus': {'window': [window, *violent['offer']], 'cruelReplies': cruel},
        'runs': runs,
    }
