"""核对全条件菜单的显示和自动续行。"""

from pathlib import Path
import sys
from textwrap import dedent
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))

from audit_routes import ChapterFlow, reverse_choices
from route_boundaries import check_stop_paths
from route_coverage import ReachableMenus
from route_display import check_display
from route_history import DELIVERIES
from route_inputs import MenuInputs
from route_rounds import FIGHT_STAGE, StageChoices
from route_scripts import INCLUDE_DISABLED, MENU_ACTIONS, UNKNOWN, ScriptFlow
from route_stages import MOUND_SLOTS


def setup(story, stages=()):
    archive = {'story.rpy': dedent(story).strip().splitlines()}
    flow = ScriptFlow({'story': archive['story.rpy']})
    mapping = {'chapters': {}, 'stages': {'phase': stages}, 'entrances': {}, 'operations': {}, 'scenes': {}}
    search = ReachableMenus(ChapterFlow(flow, mapping), flow.choices)
    choices = sorted(flow.choices, key=lambda ref: int(ref.split(':')[1]))
    return search, choices, mapping, archive


class DisplayTests(unittest.TestCase):
    def test_enabled_choice_is_required_for_each_arrival_when_disabled_items_are_hidden(self):
        search, choices, mapping, archive = setup("""
            default ready = False
            label start:
                menu:
                    "进入":
                        jump room
                    "准备":
                        $ ready = True
                        jump room
            label room:
                menu:
                    "拿起" if ready:
                        return
                    "等待" if not ready:
                        return
        """)
        search.explore([])
        rows, _ = reverse_choices(search.model, mapping, [], [], [], [], search)
        display = check_display(search, search.entries, rows, [], {}, archive)
        self.assertEqual(display['issues'], [])
        proof, = display['menus'].values()
        self.assertEqual(proof['mode'], 'visible')
        self.assertEqual({case['ready'] for case in proof['cases']}, {False, True})
        self.assertEqual(proof['scriptEvidence']['start'], 'start')
        archive['screen.rpy'] = ['action SetVariable("ready", False)']
        self.assertTrue(check_display(search, search.entries, rows, [], {}, archive)['issues'])

    def test_display_proof_distinguishes_known_entries_from_other_script_histories(self):
        search, choices, _, archive = setup("""
            default ready = True
            label start:
                menu:
                    "进入":
                        jump room
                    "延迟":
                        $ ready = False
                        jump room
            label room:
                menu:
                    "进入" if ready:
                        return
                return
        """, ['room'])
        search.explore([])
        room = search.flow.labels['room']
        prefix = (choices[0],)
        entries = {room: {prefix: search.entries[room][prefix]}}
        single = check_display(search, entries, [], [], {}, archive)
        proof, = single['menus'].values()
        self.assertEqual(proof['mode'], 'pending')
        self.assertEqual(single['issues'][0]['case'], next(iter(search.flow.menu_exits)))
        self.assertNotIn('scriptEvidence', proof)
        self.assertTrue(check_display(search, search.entries, [], [], {}, archive)['issues'])

    def test_opening_history_proves_visibility_only_with_all_relevant_assignments(self):
        search, _, _, archive = setup("""
            default open_gate = True
            default on_time = True
            label start:
                menu:
                    "提前到":
                        jump guard
                    "迟到":
                        $ open_gate = False
                        $ on_time = False
                        jump guard
            label guard:
                if open_gate:
                    jump room
                return
            label room:
                menu:
                    "进门" if on_time:
                        return
                return
        """, ['room'])
        search.explore([])
        menu, = search.flow.menu_exits
        scopes = {menu: {'fields': ['on_time'], 'history': ['open_gate']}}
        result = check_display(search, search.entries, [], [], scopes, archive)
        self.assertEqual(result['issues'], [])
        proof = result['menus'][menu]
        self.assertEqual(proof['mode'], 'visible')
        self.assertEqual(proof['scriptEvidence']['cases'], [{'on_time': True, 'open_gate': True}])
        archive['screen.rpy'] = ['action SetVariable("open_gate", True)']
        changed = check_display(search, search.entries, [], [], scopes, archive)
        self.assertEqual(changed['menus'][menu]['mode'], 'pending')
        self.assertIn('open_gate', changed['menus'][menu]['untrackedWrites'])

    def test_menu_with_only_narration_has_a_reported_location(self):
        search, _, _, archive = setup("""
            label start:
                menu:
                    "旁白"
                return
        """)
        menu, = search.flow.menu_exits
        issue, = check_display(search, search.entries, [], [], {}, archive)['issues']
        self.assertEqual(issue['case'], menu)

    def test_disabled_options_keep_a_menu_open_only_with_both_display_settings(self):
        for setting, shown in (('', True), ('$ config.menu_actions = False', False),
                               ('$ config.menu_actions = dynamic', False)):
            with self.subTest(setting=setting):
                search, _, _, archive = setup(f"""
                    label start:
                        $ config.menu_include_disabled = True
                        {setting}
                        menu:
                            "进入" if False:
                                return
                        return
                """)
                search.explore([])
                result = check_display(search, search.entries, [], [], {}, archive)
                self.assertEqual(bool(result['issues']), not shown)
                proof, = result['menus'].values()
                self.assertEqual(proof['mode'], 'visible' if shown else 'pending')

    def test_disabled_item_display_controls_the_automatic_exit(self):
        search, choices, _, _ = setup("""
            label start:
                menu:
                    "进入":
                        menu:
                            "受限" if False:
                                return
                        jump continued
            label continued:
                return
        """, ['continued'])
        inputs = MenuInputs(search, choices[0], search.menu_refs)
        end = search.flow.labels['continued']
        for actions in (True, False, UNKNOWN):
            for disabled in (True, False, UNKNOWN):
                with self.subTest(actions=actions, disabled=disabled):
                    facts = {MENU_ACTIONS: actions, INCLUDE_DISABLED: disabled}
                    self.assertEqual(inputs.excluded(end, facts), actions is True and disabled is True)

    def test_both_menu_and_continuation_are_verified_for_each_incoming_choice(self):
        search, choices, mapping, archive = setup("""
            default ready = False
            label start:
                menu:
                    "先到":
                        jump room
                    "后到":
                        $ ready = True
                        jump room
            label room:
                menu:
                    "询问":
                        jump answer
                    "再问":
                        jump answer
            label answer:
                menu:
                    "回应" if ready:
                        return
                jump leave
            label leave:
                menu:
                    "离开":
                        return
        """, ['leave'])
        early, late, ask, repeat, *_ = choices
        search.explore([(arrive, reply) for arrive in (early, late) for reply in (ask, repeat)])
        rows, _ = reverse_choices(search.model, mapping, [], [], [], [], search)
        replay = check_stop_paths(search.flow, search.model.barriers, rows)
        self.assertFalse(replay['issues'])
        paths = replay['continuations']
        display = check_display(search, search.entries, rows, paths, {}, archive)
        self.assertFalse(display['issues'])
        proof, = display['menus'].values()
        self.assertEqual(proof['mode'], 'variable')
        self.assertEqual(set(proof['choices']), {ask, repeat})
        self.assertTrue(check_display(search, search.entries, rows, paths[:1], {}, archive)['issues'])
        self.assertTrue(check_display(search, search.entries, rows, [], {}, archive)['issues'])

    def test_first_delivery_keeps_a_web_route_for_the_same_vessel_and_outcome(self):
        search, choices, _, _ = setup("""
            label start:
                menu:
                    "对白":
                        jump mirror_start
                    "攻略操作":
                        jump mirror_start
            label mirror_start:
                menu:
                    "回应":
                        $ first_mound = "a"
                        jump start
            label mirror_sort:
                return
            label felina_fight_staging:
                if first_mound == "a":
                    return
                return
        """, [FIGHT_STAGE, 'mirror_start'])
        dialogue, action, reply = choices
        search.catalog = {action, reply}
        search.first_deliveries = {(ref,): ('mirror_start', {}) for ref in (dialogue, action)}
        fight = StageChoices(search, FIGHT_STAGE)
        visits = fight.first_visits({'deliveries': {}, 'meetings': [[reply]]})
        self.assertIn((action, reply), [path for path, _ in visits])

    def test_successive_responses_follow_actual_meetings_and_reverse_delivery_order(self):
        search, choices, _, _ = setup("""
            default felina_round = 0
            default first_mound = ""
            label start:
                menu:
                    "第一次" if first_mound == "":
                        $ first_mound = "a"
                        jump start
                    "交谈后交付" if first_mound == "":
                        $ first_mound = "a"
                        jump start
                    "再次" if first_mound == "a":
                        menu:
                            "镜前":
                                $ second_mound = "b"
                                jump felina_fight_staging
            label felina_fight_staging:
                $ felina_round += 1
                if felina_round == 1:
                    menu:
                        "回应乙" if second_mound == "b":
                            jump answer
                else:
                    menu:
                        "回应丙" if first_mound == "c":
                            jump answer
                        "回应甲" if first_mound == "a":
                            jump answer
            label answer:
                if felina_round == 2:
                    menu:
                        "抵达":
                            return
                jump felina_fight_staging
        """, [FIGHT_STAGE])
        first, dialogue, second, meet, reply_b, _, reply_a, arrive = choices
        final, = (menu for menu in search.menu_refs if arrive in search.flow.arcs[menu])
        route = {'choices': [second], 'vessel': 'b'}
        suite = {'deliveries': {'b': route}, 'meetings': [[], [first, meet]]}
        with (patch('route_rounds.MOUND_SLOTS', MOUND_SLOTS[:2]), patch('route_rounds.OPEN_FIGHT', ()),
              patch('route_rounds.VIOLENCE_MENU', final)):
            fight = StageChoices(search, FIGHT_STAGE)
            base = fight.replay('start', (first,), {}, 'start')
            search.catalog = {first, second, meet, reply_b}
            visits = [((key,), base.state) for key in (dialogue, first)]
            with patch.object(fight, 'first_visits', return_value=visits):
                paths = list(fight.response_paths(suite, ['b']))
                self.assertIn((first, second, meet, reply_b, reply_a), paths)
            with patch.object(fight, 'first_visits', return_value=[((first,), base.state)]):
                path, = fight.response_paths(suite, ['b'])
                self.assertEqual(path, (first, second, meet, reply_b, reply_a))
                search.explore([path])
                self.assertIn(final, search.results[reply_a])
                self.assertIn(search.flow.labels[FIGHT_STAGE], search.results[reply_b])
                route['vessel'] = 'c'
                self.assertEqual(list(fight.response_paths(suite, ['b'])), [])
                route['vessel'] = 'b'
                suite['meetings'][-1] = [first]
                self.assertEqual(list(fight.response_paths(suite, ['b'])), [])

    def test_last_delivery_needs_a_matching_vessel_and_a_real_first_round(self):
        search, choices, _, _ = setup("""
            default loops_finished = 0
            default felina_round = 0
            label start:
                menu:
                    "交付":
                        $ current_princess = "a"
                        jump mirror_start
            label mirror_start:
                menu:
                    "回应":
                        $ fifth_mound = current_princess
                        jump felina_fight_staging
            label mirror_sort:
                return
            label felina_fight_staging:
                $ felina_round += 1
                if fifth_mound != "a":
                    return
                menu:
                    "提问":
                        menu:
                            "回应" if felina_round >= 2:
                                return
                        jump felina_fight_staging
        """, [FIGHT_STAGE])
        give, meet, ask, _ = choices
        fight = StageChoices(search, FIGHT_STAGE)
        labels = search.flow.labels
        suite = {'meetings': [[meet]]}
        state = {DELIVERIES: len(MOUND_SLOTS) - 1}
        entries = {labels['start']: {(): state}, labels['mirror_start']: {(give,): {'current_princess': 'a'}}}
        with patch('route_rounds.OPEN_FIGHT', ()):
            self.assertEqual(list(fight.first_round_paths(entries, suite)), [(give, meet, ask)])
            state[MOUND_SLOTS[0]] = 'a'
            self.assertFalse(list(fight.first_round_paths(entries, suite)))
            state.clear()
            self.assertFalse(list(fight.first_round_paths(entries, suite)))
            state[DELIVERIES] = len(MOUND_SLOTS) - 1
            entries[labels['mirror_start']][(give,)]['current_princess'] = 'b'
            self.assertFalse(list(fight.first_round_paths(entries, suite)))


if __name__ == '__main__':
    unittest.main()
