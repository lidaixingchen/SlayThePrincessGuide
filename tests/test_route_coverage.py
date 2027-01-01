"""跨菜单重放从开局可见的选择。"""

from pathlib import Path
import sys
from textwrap import dedent
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))

from audit_routes import ChapterFlow, reverse_choices, runtime_issues, runtime_sources
from route_boundaries import check_stop_paths
from route_coverage import ChoiceTargets, ReachableMenus, external_operations
from route_rounds import StageChoices, expand_chapters
from route_scripts import ScriptFlow


class CoverageTests(unittest.TestCase):
    def test_condition_proof_distinguishes_an_integer_from_a_boolean(self):
        flow = ScriptFlow({'story': dedent("""
            default flag = False
            label start:
                menu:
                    "布尔值":
                        jump door
                    "整数":
                        $ flag = 0
                        jump door
            label door:
                menu:
                    "出示" if flag is not False:
                        return
                    "离开":
                        return
        """).strip().splitlines()})
        _, integer, present, _ = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        model = ChapterFlow(flow, {'chapters': {'inside': 'door'}, 'stages': {}, 'entrances': {}})
        search = ReachableMenus(model, flow.choices)
        evidence = ChoiceTargets(search).gaps(include_inputs=True)[present]
        self.assertNotIn('scriptEvidence', evidence)
        search.explore([(integer, present)])
        value = next(iter(search.results[integer].values()))['values']['flag']
        self.assertIs(type(value), int)
        self.assertEqual(value, 0)

    def test_same_response_can_open_a_menu_or_continue_to_the_next_round(self):
        flow = ScriptFlow({'story': dedent("""
            default ready = False
            label start:
                menu:
                    "早":
                        jump talk
                    "晚":
                        $ ready = True
                        jump talk
            label talk:
                menu:
                    "回应":
                        menu:
                            "选择" if ready:
                                return
                        jump next_round
            label next_round:
                menu:
                    "继续":
                        return
        """).strip().splitlines()})
        early, late, reply, pick, more = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        mapping = {'chapters': {}, 'stages': {'phase': ['next_round']}, 'entrances': {},
                   'operations': {}, 'scenes': {}}
        model = ChapterFlow(flow, mapping)
        search = ReachableMenus(model, ())
        search.explore([(early, reply), (late, reply)])
        rows, _ = reverse_choices(model, mapping, [], [], [], [], search)
        response = next(row for row in rows if row['choice'] == reply)
        stops = {row['ref']: row for row in response['stops'] if row['status'] == 'matched'}
        hidden, = flow.reverse[pick]
        shown, = flow.reverse[more]
        stage = flow.labels['next_round']
        self.assertEqual(stops[stage]['skippedMenus'], [hidden])
        self.assertEqual(stops[hidden]['prefix'], (late,))
        proof = check_stop_paths(flow, model.barriers, rows)
        self.assertFalse(proof['issues'])
        self.assertEqual(proof['continuations'], [
            {'choice': reply, 'skipped': [hidden], 'stop': 'next_round', 'next': shown}])
        stops[stage]['ref'] = hidden
        issue, = check_stop_paths(flow, model.barriers, rows)['issues']
        self.assertEqual(issue['case'], reply)

    def test_visibility_includes_the_continuation_of_an_empty_menu(self):
        for condition in ('permission', 'True'):
            with self.subTest(condition=condition):
                flow = ScriptFlow({'story': dedent(f"""
                    default entered = False
                    label start:
                        menu:
                            "直接前往":
                                jump door
                            "查验证件":
                                jump gate
                    label gate:
                        menu:
                            "结束" if {condition}:
                                return
                        $ entered = True
                        jump door
                    label door:
                        menu:
                            "登记" if entered:
                                return
                            "离开":
                                return
                """).strip().splitlines()})
                model = ChapterFlow(flow, {'chapters': {'inside': 'door'}, 'stages': {'root': ['start']},
                                           'entrances': {}})
                search = ReachableMenus(model, flow.choices)
                gaps = ChoiceTargets(search).gaps(include_inputs=True)
                option = next(row for row in gaps.values() if row['guard'] == 'entered')
                self.assertEqual('scriptEvidence' in option, condition == 'True')

    def test_script_visibility_tracks_assignments_across_entrances(self):
        flow = ScriptFlow({'story': dedent("""
            default item = False
            default route = ""
            label start:
                menu:
                    "拿取":
                        $ item = True
                        $ route = "out"
                        jump door
                    "空手":
                        $ route = "in"
                        jump door
            label door:
                if route == "out":
                    return
                menu:
                    "出示物品" if item:
                        return
                    "询问" if not item:
                        return
                    "未定" if external:
                        return
        """).strip().splitlines()})
        _, _, show, ask, external = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        model = ChapterFlow(flow, {'chapters': {'inside': 'door'}, 'stages': {'root': ['start']}, 'entrances': {}})
        search = ReachableMenus(model, flow.choices)
        targets = ChoiceTargets(search)
        self.assertNotIn('scriptEvidence', targets.gaps(include_inputs=True)[show])
        scopes = [{'entries': ['door'], 'fields': ['route']}]
        gaps = targets.gaps(include_inputs=True, scopes=scopes)
        evidence = gaps[show]['scriptEvidence']
        self.assertEqual(evidence['start'], 'start')
        self.assertEqual(evidence['cases'], [{'item': False}])
        self.assertEqual(evidence['initial'], {'item': False, 'route': ''})
        self.assertIn('story:6', evidence['writes']['item'])
        for option in (ask, external):
            self.assertNotIn('scriptEvidence', gaps[option])
        self.assertNotIn('webEntryEvidence', gaps[show])
        self.assertEqual(gaps[show]['reason'], 'history')

    def test_script_visibility_preserves_game_only_paths_and_unknown_writes(self):
        for value in ('True', 'external'):
            with self.subTest(value=value):
                flow = ScriptFlow({'story': dedent(f"""
                    default ready = False
                    label start:
                        menu:
                            "进入":
                                jump door
                            "绕行":
                                $ ready = {value}
                                jump door
                    label door:
                        menu:
                            "继续" if ready:
                                return
                """).strip().splitlines()})
                direct, _, leave = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
                model = ChapterFlow(flow, {'chapters': {'inside': 'door'}, 'stages': {}, 'entrances': {}})
                search = ReachableMenus(model, {direct, leave})
                search.entries[flow.labels['door']][(direct,)] = {}
                gap = ChoiceTargets(search).gaps(include_inputs=True)[leave]
                self.assertIn('webEntryEvidence', gap)
                self.assertNotIn('scriptEvidence', gap)

    def visit_gap(self, guard):
        flow = ScriptFlow({'story': dedent(f"""
            default visits = 0
            default threshold = 0
            label start:
                menu:
                    "重试":
                        $ visits += 1
                        jump start
                    "继续" if {guard}:
                        return
        """).strip().splitlines()})
        _, leave = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        model = ChapterFlow(flow, {'chapters': {}, 'stages': {'root': ['start']}, 'entrances': {}})
        search = ReachableMenus(model, flow.choices)
        search.pending[leave].add('limit')
        gap = ChoiceTargets(search).gaps(include_inputs=True)[leave]
        self.assertEqual(gap['reason'], 'limit')
        return gap

    def test_script_visibility_groups_counts_above_the_last_constant(self):
        proof = self.visit_gap('visits < 0')['scriptEvidence']
        self.assertEqual(proof['counterFloors'], {'visits': 1})
        self.assertEqual(proof['cases'], [{'visits': 0}, {'visits': 1}])
        self.assertNotIn('scriptEvidence', self.visit_gap('visits >= 2'))

    def test_script_visibility_keeps_variable_count_bounds_pending(self):
        self.assertNotIn('scriptEvidence', self.visit_gap('visits < threshold'))

    def test_script_visibility_preserves_correlated_values_across_rounds(self):
        flow = ScriptFlow({'story': dedent("""
            default left = False
            default right = False
            label start:
                if direction:
                    $ left = True
                else:
                    $ right = True
                jump door
            label door:
                menu:
                    "汇合" if left and right:
                        return
                    "重选":
                        $ left = False
                        $ right = False
                        jump start
                    "左边" if left:
                        return
        """).strip().splitlines()})
        both, _, left = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        model = ChapterFlow(flow, {'chapters': {'inside': 'door'}, 'stages': {'root': ['start']}, 'entrances': {}})
        gaps = ChoiceTargets(ReachableMenus(model, flow.choices)).gaps(include_inputs=True)
        self.assertCountEqual(gaps[both]['scriptEvidence']['cases'], [
            {'left': True, 'right': False}, {'left': False, 'right': True},
        ])
        self.assertNotIn('scriptEvidence', gaps[left])

    def test_visibility_evidence_tracks_each_return_and_keeps_the_search_reason(self):
        flow = ScriptFlow({'story': dedent("""
            default asked = False
            default count = 0
            label start:
                jump door
            label door:
                menu:
                    "再问":
                        $ asked = True
                        $ count += 1
                        jump door
                    "等待" if count == 0 and asked:
                        return
                    "改口" if count == 0 or asked:
                        return
                    "待确认" if unknown:
                        return
        """).strip().splitlines()})
        ask, wait, change, unknown = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        model = ChapterFlow(flow, {'chapters': {}, 'stages': {}, 'entrances': {}})
        search = ReachableMenus(model, flow.choices)
        search.pending[wait].add('limit')
        targets = ChoiceTargets(search)
        self.assertNotIn('webEntryEvidence', targets.gaps(include_inputs=True)[wait])
        search.entries[flow.labels['start']][()] = {}
        gaps = targets.gaps(include_inputs=True)
        evidence = gaps[wait]['webEntryEvidence']
        self.assertEqual(gaps[wait]['scriptEvidence']['limits'], {'count': 0})
        self.assertEqual(gaps[wait]['scriptEvidence']['cases'], [{'asked': False, 'count': 0}])
        self.assertEqual(gaps[wait]['reason'], 'limit')
        self.assertEqual(evidence['entries'], {'start': 1})
        self.assertEqual(evidence['limits'], {'count': 0})
        self.assertEqual(evidence['cases'], [{'count': 0, 'asked': False}])
        for option in (ask, change, unknown):
            self.assertNotIn('webEntryEvidence', gaps[option])
        search.entries[flow.labels['start']][(ask,)] = {'asked': True, 'count': 0}
        self.assertNotIn('webEntryEvidence', targets.gaps(include_inputs=True)[wait])

    def test_counter_updates_can_reopen_the_guard_on_a_later_visit(self):
        for write in ('count -= 1', 'count = 0', 'count += delta'):
            with self.subTest(write=write):
                flow = ScriptFlow({'story': dedent(f"""
                    default count = 1
                    label start:
                        jump door
                    label door:
                        menu:
                            "修改次数":
                                $ {write}
                                jump door
                            "离开" if count == 0:
                                return
                """).strip().splitlines()})
                leave = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))[-1]
                model = ChapterFlow(flow, {'chapters': {}, 'stages': {}, 'entrances': {}})
                search = ReachableMenus(model, flow.choices)
                search.entries[flow.labels['start']][()] = {}
                gaps = ChoiceTargets(search).gaps(include_inputs=True)
                self.assertNotIn('webEntryEvidence', gaps[leave])
                self.assertNotIn('scriptEvidence', gaps[leave])

    def test_repeated_stage_preserves_counters_and_joint_requirements(self):
        flow = ScriptFlow({'story': dedent("""
            default rounds = 0
            default left = False
            default right = False
            label start:
                jump turn
            label turn:
                menu:
                    "向左" if rounds < 2:
                        $ left = True
                        $ rounds += 1
                        jump turn
                    "向右" if rounds < 2:
                        $ right = True
                        $ rounds += 1
                        jump turn
                    "重复":
                        jump turn
                    "汇合":
                        jump check
            label check:
                menu:
                    "出门" if left and right and rounds == 2:
                        jump house
                    "继续" if rounds < 2:
                        jump turn
            label house:
                return
        """).strip().splitlines()})
        left, right, repeat, check, leave, again = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        model = ChapterFlow(flow, {'chapters': {'gate': 'house'}, 'stages': {'loop': ['turn']}, 'entrances': {}})
        search = ReachableMenus(model, flow.choices)
        search.explore([])
        self.assertNotIn(leave, search.results)
        expand_chapters(search, ChoiceTargets(search).gaps())
        row = search.results[leave][flow.labels['house']]
        self.assertEqual(row['prefix'], (left, right, check))
        self.assertEqual(row['facts']['rounds'], 2)
        self.assertNotIn(repeat, row['prefix'])

    def test_earlier_menu_questions_are_replayed_before_later_choices(self):
        flow = ScriptFlow({'story': dedent("""
            default asked = False
            default ready = False
            default banned = False
            label start:
                jump visit
            label visit:
                menu:
                    "出发":
                        jump gate
                    "询问" if not asked:
                        $ asked = True
                        jump answer
            label answer:
                menu:
                    "继续":
                        jump visit
            label gate:
                menu:
                    "通行":
                        jump next_visit
                    "岔路" if not asked:
                        $ banned = True
                        jump next_visit
            label next_visit:
                menu:
                    "准备" if not ready:
                        $ ready = True
                        jump next_visit
                    "离开" if ready:
                        jump credits
                    "继续交谈" if asked and ready:
                        jump credits
                    "另一种结局" if asked and banned:
                        jump credits
            label credits:
                return
        """).strip().splitlines()})
        go, ask, answer, enter, detour, prepare, leave, talk, other = sorted(
            flow.choices, key=lambda r: int(r.split(':')[1]))
        model = ChapterFlow(flow, {'chapters': {'next': 'next_visit'}, 'stages': {}, 'entrances': {}})
        search = ReachableMenus(model, flow.choices - {go})
        search.explore([])
        self.assertNotIn(talk, search.results)
        targets = ChoiceTargets(search)
        targets.revisit(targets.gaps())
        proof = search.results[talk][flow.labels['credits']]
        self.assertEqual(proof['prefix'], (ask, answer, go, enter, prepare))
        self.assertEqual(proof['coverage'], 'prefix')
        self.assertNotIn(other, search.results)

    def test_stage_candidates_need_a_real_opening_and_stop_at_the_next_stage(self):
        flow = ScriptFlow({'story': dedent("""
            default first_mound = "day"
            label start:
                jump turn
            label turn:
                menu:
                    "继续":
                        jump other
                    "不同交付" if first_mound == "night":
                        jump house
            label other:
                menu:
                    "进门":
                        jump house
            label house:
                return
        """).strip().splitlines()})
        onward, night, leave = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        model = ChapterFlow(flow, {'chapters': {'gate': 'house'}, 'stages': {'loop': ['turn', 'other']},
                                   'entrances': {}})
        search = ReachableMenus(model, flow.choices)
        search.explore([])
        stage = StageChoices(search, 'turn')
        self.assertIn(onward, stage.region)
        self.assertNotIn(leave, stage.region)
        stage.expand([((), {'first_mound': 'night'})])
        self.assertNotIn(night, search.results)

    def test_chapter_entry_derives_a_voice_from_the_previous_menu(self):
        flow = ScriptFlow({'story': dedent("""
            default waited = False
            default source = ""
            default companion = False
            label start:
                menu:
                    "立即离开":
                        jump gate
                    "等待":
                        $ waited = True
                        jump gate
            label gate:
                menu:
                    "同行":
                        if waited:
                            $ source = "late"
                        else:
                            $ source = "early"
                        jump forest
            label forest:
                if source == "late":
                    $ companion = True
                menu:
                    "独自前进" if not companion:
                        jump credits
                    "询问同行者" if companion:
                        jump credits
            label credits:
                return
        """).strip().splitlines()})
        early, wait, walk, alone, ask = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        model = ChapterFlow(flow, {'chapters': {'forest': 'forest'}, 'stages': {}, 'entrances': {}})
        search = ReachableMenus(model, flow.choices)
        search.explore([])
        self.assertNotIn(ask, search.results)
        targets = ChoiceTargets(search)
        targets.revisit(targets.gaps())
        self.assertEqual(search.results[alone][flow.labels['credits']]['prefix'], (early, walk))
        self.assertEqual(search.results[ask][flow.labels['credits']]['prefix'], (wait, walk))
        self.assertTrue(search.results[ask][flow.labels['credits']]['facts']['companion'])

    def test_follow_a_guard_assignment_across_chapters_and_classify_remaining_entries(self):
        flow = ScriptFlow({'story': dedent("""
            default blocked = False
            default asked = False
            label start:
                menu:
                    "直接进门":
                        jump door
                    "先询问":
                        $ asked = True
                        jump door
            label door:
                menu:
                    "进门":
                        jump hall
            label hall:
                menu:
                    "先前的回答" if asked:
                        jump credits
                    "保留台词" if blocked:
                        jump credits
                    "外部条件" if persistent.unlocked:
                        jump credits
            label credits:
                menu:
                    "片尾选项":
                        return
            label backstage:
                menu:
                    "测试选项":
                        return
        """).strip().splitlines()})
        direct, ask, enter, replay, disabled, external, credit, test = sorted(
            flow.choices, key=lambda r: int(r.split(':')[1]))
        model = ChapterFlow(flow, {'chapters': {'gate': 'hall'}, 'stages': {}, 'entrances': {}})
        search = ReachableMenus(model, {direct, ask, enter})
        search.explore([])
        self.assertNotIn(replay, search.results)
        targets = ChoiceTargets(search)
        targets.expand(set())
        self.assertEqual(search.results[replay][flow.labels['credits']]['prefix'], (ask, enter))
        self.assertEqual({k: row['reason'] for k, row in targets.gaps().items()},
                         {disabled: 'constant', external: 'conditional', credit: 'credits', test: 'entry'})

    def test_find_a_second_immediate_stop_without_consuming_the_next_menu(self):
        flow = ScriptFlow({'story': dedent("""
            default picked = False
            default other = False
            label start:
                menu:
                    "直接走":
                        jump doorway
                    "拿刀":
                        $ picked = True
                        jump doorway
            label doorway:
                menu:
                    "下楼":
                        jump hall
            label hall:
                menu:
                    "离开":
                        if picked:
                            jump forest
                        elif other:
                            jump house
                        jump pause
            label pause:
                menu:
                    "再走一步":
                        jump house
            label forest:
                return
            label house:
                return
        """).strip().splitlines()})
        direct, take, descend, exit_hall, another = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        chapters = {'gate': 'forest', 'cabin': 'house'}
        model = ChapterFlow(flow, {'chapters': chapters, 'stages': {}, 'entrances': {}})
        search = ReachableMenus(model, flow.choices)
        search.explore([])
        self.assertNotIn(flow.labels['forest'], search.results[exit_hall])
        ChoiceTargets(search).alternate_stops()
        stops = search.results[exit_hall]
        self.assertEqual(stops[flow.labels['forest']]['prefix'], (take, descend))
        pause_menu, = flow.reverse[another]
        self.assertEqual(stops[pause_menu]['prefix'], (direct, descend))
        self.assertNotIn(flow.labels['house'], stops)
        self.assertIn(flow.labels['house'], search.results[another])

    def test_an_optional_question_at_an_earlier_menu_can_unlock_an_immediate_chapter(self):
        flow = ScriptFlow({'story': dedent("""
            default called = False
            default asleep = False
            label start:
                jump stairs
            label stairs:
                menu:
                    "向下张望":
                        jump stairs
                    "喊话" if not called:
                        $ called = True
                        jump stairs
                    "下楼":
                        jump room
            label room:
                menu:
                    "关门":
                        jump hall
            label hall:
                menu:
                    "查看手臂":
                        if called:
                            jump forest
                        elif asleep:
                            jump house
                        jump reply
            label reply:
                menu:
                    "放弃":
                        jump forest
            label forest:
                return
            label house:
                return
        """).strip().splitlines()})
        look, call, down, close, check, give_up = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        for bound in (False, True):
            with self.subTest(bound=bound):
                catalog = {ref: [] for ref in flow.choices if ref != look and (bound or ref != call)}
                mapping = {'chapters': {'gate': 'forest', 'cabin': 'house'}, 'stages': {}, 'entrances': {},
                           'catalog': catalog, 'operations': {}, 'scenes': {}}
                model = ChapterFlow(flow, mapping)
                search = ReachableMenus(model, catalog)
                search.explore([])
                ChoiceTargets(search).alternate_stops()
                reverse, _ = reverse_choices(model, mapping, [], [], [], [], search)
                row = next(row for row in reverse if row['choice'] == check)
                branches = {stop['ref']: stop for stop in row['stops']}
                reply, = flow.reverse[give_up]
                self.assertEqual(branches[reply]['prefix'], (down, close))
                chapter = branches[flow.labels['forest']]
                self.assertEqual(chapter['prefix'], (call, down, close))
                self.assertEqual(chapter['coverage'], 'operation' if bound else 'prefix')
                self.assertNotIn('entryEvidence', chapter)
                excluded = branches[flow.labels['house']]
                self.assertEqual(excluded['prefixSearch'], 'entry')
                self.assertFalse(excluded['entryEvidence']['facts']['asleep'])
                issues = []
                report = {'reverse': reverse, 'summary': {}, 'pendingChoices': {}, 'externalChoices': {}}
                actual, previews = runtime_sources(report, issues)
                self.assertFalse(previews)
                self.assertTrue(any(stop['choice'] == check and stop['ref'] == reply for stop in actual))
                self.assertEqual(report['summary']['部分后继实际停点'], 2 if bound else 1)
                self.assertEqual([item['case'] for item in issues], [] if bound else [check])
                if not bound:
                    self.assertIn(flow.labels['forest'], issues[0]['reason'])

    def test_unresolved_outcomes_are_reported_without_claiming_a_missing_operation(self):
        reached = {'ref': 'choice', 'kind': 'menu', 'status': 'matched', 'coverage': 'operation', 'prefix': ()}
        stops = [reached, {'ref': 'house', 'kind': 'chapter', 'status': 'conditional', 'prefixSearch': 'limit'}]
        rows = [{'choice': 'enter', 'partialChapter': True, 'locations': ['gate'], 'stops': stops}]
        report = {'reverse': rows, 'summary': {}, 'pendingChoices': {}, 'externalChoices': {}}
        issues = []
        actual, _ = runtime_sources(report, issues)
        self.assertEqual(actual, [reached])
        self.assertEqual(issues, [])
        self.assertEqual(report['summary']['进章和菜单均实证的选项'], 0)

    def test_external_state_is_checked_after_the_visible_choice(self):
        flow = ScriptFlow({'story': dedent("""
            label start:
                menu:
                    "等候":
                        if persistent.returned:
                            $ achievement.grant("ACH_WAIT")
                        jump house
            label house:
                return
        """).strip().splitlines()})
        model = ChapterFlow(flow, {'chapters': {'gate': 'house'}, 'stages': {}, 'entrances': {}})
        search = ReachableMenus(model, flow.choices)
        search.explore([])
        wait, = flow.choices
        self.assertNotIn(wait, search.results)
        self.assertEqual(search.external[wait]['condition']['expression'], 'persistent.returned')
        self.assertEqual(search.external[wait]['menu'], 'story:2')
        self.assertEqual(search.external[wait]['choices'], (wait,))
        self.assertEqual(search.external[wait]['prefix'], ())
        self.assertEqual(search.external[wait]['coverage'], 'operation')
        self.assertEqual(list(external_operations(search.external)), [wait])
        script = ReachableMenus(model, ())
        script.explore([])
        self.assertEqual(script.external[wait]['coverage'], 'unbound')
        self.assertFalse(external_operations(script.external))
        self.assertEqual(ChoiceTargets(script).gaps(), {})

    def test_stop_evidence_distinguishes_an_intervening_menu_and_a_real_return(self):
        for target in ('end', 'hall'):
            with self.subTest(target=target):
                flow = ScriptFlow({'story': dedent(f"""
                    default asked = False
                    label start:
                        jump hall
                    label hall:
                        menu:
                            "同行":
                                if asked:
                                    jump house
                                jump question
                    label question:
                        menu:
                            "先问一句":
                                $ asked = True
                                jump {target}
                    label end:
                        return
                    label house:
                        return
                """).strip().splitlines()})
                walk, ask = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
                model = ChapterFlow(flow, {'chapters': {'door': 'house'}, 'stages': {}, 'entrances': {}})
                search = ReachableMenus(model, flow.choices)
                search.explore([])
                door = flow.labels['house']
                question, = flow.reverse[ask]
                evidence = search.entry_conflicts({walk: [door, question]})
                self.assertNotIn((walk, question), evidence)
                if target == 'hall':
                    self.assertNotIn((walk, door), evidence)
                    self.assertEqual(search.results[walk][door]['prefix'], (walk, ask))
                else:
                    self.assertEqual(evidence[walk, door]['facts'], {'asked': False})
                    self.assertEqual(evidence[walk, door]['entries'], {'start': 1})

    def test_entry_proof_preserves_unknown_and_divergent_incoming_facts(self):
        flow = ScriptFlow({'story': dedent("""
            default unlocked = False
            label start:
                menu:
                    "立即出发":
                        jump hall
                    "问路":
                        $ unlocked = True
                        jump hall
            label hall:
                menu:
                    "同行":
                        if unlocked or mystery:
                            jump house
                        jump hall
            label house:
                return
        """).strip().splitlines()})
        _, _, walk = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        model = ChapterFlow(flow, {'chapters': {'door': 'house', 'gate': 'hall'}, 'stages': {}, 'entrances': {}})
        search = ReachableMenus(model, flow.choices)
        search.explore([])
        self.assertFalse(search.entry_conflicts({walk: [flow.labels['house']]}))

    def test_entry_proof_keeps_mutually_exclusive_pairs_across_a_shared_menu(self):
        flow = ScriptFlow({'story': dedent("""
            default morning = False
            default night = False
            label start:
                menu:
                    "清晨":
                        $ morning = True
                        jump hall
                    "深夜":
                        $ night = True
                        jump hall
            label hall:
                menu:
                    "查看":
                        if morning and night:
                            jump forest
                        elif morning:
                            jump house
                        jump harbor
            label forest:
                return
            label house:
                return
            label harbor:
                return
        """).strip().splitlines()})
        _, _, view = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        doors = {k: k for k in ('forest', 'house', 'harbor')}
        model = ChapterFlow(flow, {'chapters': doors, 'stages': {}, 'entrances': {}})
        search = ReachableMenus(model, flow.choices)
        search.explore([])
        conflicts = search.entry_conflicts({view: [flow.labels[name] for name in doors]})
        self.assertEqual(set(conflicts), {(view, flow.labels['forest'])})
        details = conflicts[view, flow.labels['forest']]
        self.assertEqual({(s['morning'], s['night']) for s in details['cases']},
                         {(True, False), (False, True)})

    def test_story_choice_prefers_the_complete_web_prefix_to_its_menu(self):
        flow = ScriptFlow({'story': dedent("""
            label start:
                menu:
                    "直接交谈":
                        jump gate
                    "经小屋":
                        menu:
                            "进门":
                                jump gate
            label gate:
                menu:
                    "询问":
                        jump gate
        """).strip().splitlines()})
        shortcut, go, enter, reply = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        model = ChapterFlow(flow, {'chapters': {}, 'stages': {}, 'entrances': {}})
        search = ReachableMenus(model, {go, enter})
        search.explore([(shortcut, reply), (go, enter, reply)])
        record, = search.results[reply].values()
        self.assertEqual(record['coverage'], 'unbound')
        self.assertEqual(record['prefix'], (go, enter))

    def test_external_choice_keeps_the_playable_prefix_when_an_unbound_shortcut_exists(self):
        flow = ScriptFlow({'story': dedent("""
            label start:
                menu:
                    "抄近路":
                        jump gate
                    "前往大门":
                        menu:
                            "进门":
                                jump gate
            label gate:
                menu:
                    "等待":
                        if persistent.returned:
                            jump house
                        jump gate
            label house:
                return
        """).strip().splitlines()})
        shortcut, go, enter, wait = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        model = ChapterFlow(flow, {'chapters': {'gate': 'house'}, 'stages': {}, 'entrances': {}})
        search = ReachableMenus(model, {go, enter, wait})
        search.explore([])
        self.assertEqual(external_operations(search.external)[wait]['prefix'], (go, enter))
        self.assertNotIn(shortcut, search.external[wait]['prefix'])

    def test_group_runtime_divergences_with_shortest_prefix_and_all_paths(self):
        step = dict(menu='menu', option='left', reason='选项在同一来路不可用')
        row = dict(previousRun=(), prefix=(), choice='end', stop='last')
        failures = [
            (dict(row, case=1, choices=['ask', 'ask', 'left', 'end']), dict(step, step=3)),
            (dict(row, case=2, choices=['left', 'end']), dict(step, step=1)),
            (dict(row, case=3, choices=['right', 'end']), dict(step, option='right', step=1)),
            (dict(row, case=4, choices=['end']), dict(id='site', operationId='pick')),
        ]
        left, right = runtime_issues(failures)
        self.assertEqual(left['example'], ('left',))
        self.assertEqual([case['case'] for case in left['cases']], [1, 2])
        self.assertEqual(right['example'], ('right',))

    def test_distinct_expectations_at_the_same_menu_keep_their_own_witness(self):
        row = dict(previousRun=(), prefix=(), choice='stay', choices=('stay',), stop='last')
        outcome = dict(reason='授予顺序不符', menu='menu', option='stay', actual=[])
        issues = runtime_issues([(row, dict(outcome, expected=['one'])), (row, dict(outcome, expected=['two']))])
        self.assertEqual([item['expected'] for item in issues], [['one'], ['two']])

    def test_follow_an_extra_lap_to_unlock_an_operation(self):
        script = dedent("""
            default turns = 0
            label start:
                jump turn
            label turn:
                menu:
                    "再试一轮" if turns < 2:
                        $ turns += 1
                        jump turn
                    "出门" if turns == 2:
                        jump house
            label house:
                return
        """).strip()
        flow = ScriptFlow({'story': script.splitlines()})
        turn, leave = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        model = ChapterFlow(flow, {'chapters': {'gate': 'house'}, 'stages': {}, 'entrances': {}})
        search = ReachableMenus(model, flow.choices)
        search.explore([])
        search.complete()
        result = search.results[leave][flow.labels['house']]
        self.assertEqual(result['prefix'], (turn, turn))
        self.assertEqual(result['facts']['turns'], 2)
        self.assertEqual(result['coverage'], 'operation')

    def test_follow_like_a_player_and_keep_game_only_siblings_separate(self):
        script = dedent("""
            default blade_held = False
            default final_ending = ""
            label start:
                menu:
                    "继续":
                        jump hall
                    "拿刀":
                        $ blade_held = True
                        jump hall
                    "未开放" if mystery:
                        jump credits
            label hall:
                menu:
                    "再等等":
                        jump hall
                    "进门":
                        if blade_held:
                            jump house
                        else:
                            $ final_ending = "leave"
                            jump credits
                    "放下刀" if blade_held:
                        $ blade_held = False
                        jump hall
            label house:
                menu:
                    "回家":
                        $ achievement.grant("ACH_HOME")
                        $ final_ending = "home"
                        jump credits
            label credits:
                return
        """).strip()
        flow = ScriptFlow({'story': script.splitlines()})
        leave, take, mystery, wait, enter, drop, home = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        model = ChapterFlow(flow, {'chapters': {'gate': 'house'}, 'stages': {}, 'entrances': {}})
        search = ReachableMenus(model, flow.choices - {take})
        search.explore([(), (take, enter, home)])
        self.assertNotIn(mystery, search.results)
        self.assertTrue(search.pending[mystery])
        hall, = search.results[wait].values()
        self.assertEqual(hall['menu'], hall['stop'])
        self.assertEqual(hall['coverage'], 'operation')
        self.assertEqual(hall['prefix'], (leave,))
        self.assertEqual(set(search.results[enter]), {flow.labels['house'], flow.labels['credits']})
        self.assertEqual(search.results[enter][flow.labels['credits']]['values']['final_ending'], 'leave')
        house = search.results[enter][flow.labels['house']]
        self.assertEqual(house['prefix'], (take,))
        self.assertEqual(house['coverage'], 'prefix')
        self.assertEqual(next(iter(search.results[take].values()))['coverage'], 'unbound')
        self.assertTrue(next(iter(search.results[drop].values()))['facts']['blade_held'])
        result = search.results[home][flow.labels['credits']]
        self.assertEqual(result['entry'], 'house')
        self.assertEqual(result['grants'], ['ACH_HOME'])
        self.assertEqual(result['values']['final_ending'], 'home')
        self.assertEqual(result['prefix'], (take, enter))
        self.assertEqual(result['coverage'], 'prefix')
