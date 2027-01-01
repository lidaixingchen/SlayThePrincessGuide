"""核对抵达游戏选项前能用网页操作走到的位置。"""

from pathlib import Path
import sys
from textwrap import dedent
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))

from audit_routes import ChapterFlow
from route_approaches import approach_proofs, expand_approaches, verify_approaches, web_flow
from route_coverage import ReachableMenus
from route_projection import arrival_proofs
from route_scripts import ScriptFlow


def setup(text, bound):
    flow = ScriptFlow({'story': dedent(text).strip().splitlines()})
    model = ChapterFlow(flow, {'chapters': {}, 'stages': {}, 'entrances': {}})
    search = ReachableMenus(model, bound)
    search.explore([])
    return search


SPLIT = """
    default clue = False
    label start:
        menu:
            "问线索":
                $ clue = True
                jump room
            "直接去":
                jump room
    label room:
        menu:
            "继续":
                if clue:
                    jump left
                jump right
    label left:
        menu:
            "离开":
                jump right
    label right:
        menu:
            "等待":
                return
"""


class ApproachTests(unittest.TestCase):
    def test_menu_access_and_the_outcome_of_a_bound_choice_are_separate(self):
        search = setup(SPLIT, {'story:7', 'story:11'})
        proofs = approach_proofs(search, {}, ())
        target = proofs['story:11', 'story:16']
        self.assertEqual(target['kind'], 'condition')
        self.assertEqual(target['cases'], [{'clue': False}])
        self.assertNotIn(('story:11', 'story:20'), proofs)
        self.assertEqual(search.flow.arcs['story:4'], ('story:5',))
        self.assertEqual(search.flow.visibility_graph.arcs['story:4'], ('story:5',))

    def test_removing_an_intermediate_binding_disconnects_the_later_menu(self):
        search = setup(SPLIT, {'story:7'})
        proofs = approach_proofs(search, {}, ())
        self.assertEqual(proofs['story:17', 'story:20']['kind'], 'structure')

    def test_new_binding_reopens_the_same_destination(self):
        search = setup(SPLIT, {'story:4', 'story:7', 'story:11'})
        self.assertFalse(approach_proofs(search, {}, ()))
        self.assertTrue(search.catalog.issuperset(search.results['story:11']['story:16']['prefix']))

    def test_support_script_writes_leave_the_guard_open(self):
        search = setup(SPLIT, {'story:7', 'story:11'})
        archive = {'screens.rpy': ['    $ clue = True']}
        self.assertNotIn(('story:11', 'story:16'), approach_proofs(search, archive, ()))

    def test_automatic_exit_stays_connected_when_menu_options_are_game_only(self):
        search = setup("""
            default ready = False
            label start:
                menu:
                    "对白" if ready:
                        return
                jump gate
            label gate:
                menu:
                    "下一步":
                        return
        """, set())
        restricted = web_flow(search)
        proof = arrival_proofs(restricted, 'start', {'ready'}, {'story:8'})
        self.assertEqual(proof['story:8']['cases'], [{'ready': False}])

    def test_alternate_web_prefix_reaches_the_final_game_choice(self):
        search = setup("""
            default clue = False
            label start:
                menu:
                    "打听":
                        $ clue = True
                        jump room
                    "绕道":
                        jump detour
            label detour:
                menu:
                    "发现线索":
                        $ clue = True
                        jump room
            label room:
                menu:
                    "追问" if clue:
                        jump finish
            label finish:
                menu:
                    "离开":
                        return
        """, {'story:7', 'story:11'})
        record = search.results['story:16']['story:19']
        record['prefix'] = ('story:4',)
        self.assertFalse(expand_approaches(search, {}, (), ()))
        self.assertEqual(search.results['story:16']['story:19']['prefix'], ('story:7', 'story:11'))

    def test_an_earlier_game_only_choice_requires_complete_evidence(self):
        bound = {'go', 'finish'}
        item = {'basis': 'replay', 'prefix': ('ask',), 'previousRun': (), 'ref': 'exit', 'choices': ('finish',)}
        rows = [{'choice': 'finish', 'menu': 'room', 'stops': [item]}]
        expected = {'finish': ['exit']}
        for proof in (None, {'kind': 'condition', 'start': 'start', 'cases': []},
                      {'kind': 'condition', 'start': 'room', 'cases': [{}]}):
            with self.subTest(proof=proof):
                item['webApproach'] = proof
                self.assertTrue(verify_approaches(rows, bound, expected)['issues'])
        item['webApproach'] = {'kind': 'condition', 'start': 'start', 'cases': [{'clue': False}]}
        report = verify_approaches(rows, bound, expected)
        self.assertFalse(report['issues'])
        self.assertEqual(report['condition'], 1)
        item['prefix'] = ('go',)
        self.assertTrue(verify_approaches(rows, bound, expected)['issues'])

    def test_all_previous_choices_participate_in_the_same_web_path(self):
        item = {'basis': 'replay', 'prefix': (), 'previousRun': (), 'ref': 'exit', 'choices': ('finish',)}
        rows = [{'choice': 'finish', 'menu': 'room', 'stops': [item]}]
        for field in ('previousRun', 'prefix', 'choices'):
            with self.subTest(field=field):
                item[field] = ('ask', *item[field])
                self.assertEqual(verify_approaches(rows, {'finish'}, {})['pending'], 1)
                item[field] = item[field][1:]
        self.assertEqual(verify_approaches(rows, set(), {})['menu'], 1)
        self.assertEqual(verify_approaches(rows, {'finish'}, {})['operation'], 1)


if __name__ == '__main__':
    unittest.main()
