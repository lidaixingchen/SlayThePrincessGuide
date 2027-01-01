"""按章节共用开局遍历，同时核对状态合并和显示条件。"""

from pathlib import Path
import sys
from textwrap import dedent
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))

from route_projection import arrival_proofs
from route_scripts import MENU_DEFAULTS, ScriptFlow


def script(source):
    return ScriptFlow({'story': dedent(source).strip().splitlines()})


def menu(flow, label):
    ref, = flow.arcs[flow.labels[label]]
    return ref


class ProjectionTests(unittest.TestCase):
    def test_shared_walk_keeps_each_menu_and_later_visits_separate(self):
        flow = script("""
            default answered = False
            label start:
                menu:
                    "进入":
                        jump room
            label room:
                menu:
                    "回应":
                        $ answered = True
                        jump end
            label end:
                menu:
                    "回去":
                        jump room
        """)
        initial, room, end = (menu(flow, label) for label in ('start', 'room', 'end'))
        targets = {initial, room, end}
        proofs = arrival_proofs(flow, 'start', {'answered'}, targets)
        self.assertEqual(set(proofs), targets)
        self.assertEqual(proofs[initial]['cases'], [{'answered': False}])
        self.assertEqual(proofs[end]['cases'], [{'answered': True}])
        self.assertEqual(proofs[room]['cases'], [{'answered': False}, {'answered': True}])
        self.assertEqual(arrival_proofs(flow, 'start', {'answered'}, targets,
                                       budget=proofs[end]['states'] - 1), {})

    def test_menu_on_the_way_obeys_the_current_disabled_option_setting(self):
        for disabled in (True, False):
            with self.subTest(disabled=disabled):
                flow = script(f"""
                    default chosen = False
                    default ready = False
                    label start:
                        $ config.menu_include_disabled = {disabled}
                        menu:
                            "继续" if ready:
                                return
                        $ chosen = True
                        jump again
                    label again:
                        menu:
                            "下一步":
                                return
                """)
                target = menu(flow, 'again')
                fields = {*MENU_DEFAULTS, 'ready', 'chosen'}
                proofs = arrival_proofs(flow, 'start', fields, {target})
                self.assertEqual(target in proofs, not disabled)

    def test_slot_comparisons_distinguish_repeated_and_distinct_deliveries(self):
        for second in ('wolf', 'bird'):
            with self.subTest(second=second):
                flow = script(f"""
                    default first = ""
                    default second = ""
                    label start:
                        menu:
                            "第一种":
                                $ first = "wolf"
                                $ second = "{second}"
                                jump ending
                            "第二种":
                                $ first = "bird"
                                $ second = "wolf"
                                jump ending
                    label ending:
                        if first == "wolf":
                            if second == "wolf":
                                jump answer
                        return
                    label answer:
                        menu:
                            "回应":
                                return
                """)
                target = menu(flow, 'answer')
                matches = {'first': 'wolf', 'second': 'wolf'}
                proofs = arrival_proofs(flow, 'start', set(matches), {target}, matches=matches)
                self.assertEqual(target in proofs, second == 'wolf')
                if proofs:
                    self.assertEqual(proofs[target]['cases'], [matches])

    def test_merged_values_allow_every_other_guard_and_expand_at_the_target(self):
        flow = script("""
            default slot = ""
            label start:
                menu:
                    "第一次":
                        $ slot = "bird"
                        jump gate
                    "第二次":
                        $ slot = "fox"
                        jump gate
            label gate:
                if slot == "fox":
                    jump room
                return
            label room:
                menu:
                    "回应":
                        return
        """)
        target = menu(flow, 'room')
        proof = arrival_proofs(flow, 'start', {'slot'}, {target}, matches={'slot': 'wolf'})[target]
        self.assertEqual({s['slot'] for s in proof['cases']}, {'', 'bird', 'fox'})
        self.assertEqual(proof['matches'], {'slot': 'wolf'})

    def test_slot_family_keeps_individual_outcomes_and_combined_guards(self):
        flow = script("""
            default slot = ""
            label start:
                menu:
                    "离开":
                        $ slot = "free"
                        jump gate
                    "留下":
                        $ slot = "stay"
                        jump gate
                    "其他":
                        $ slot = "other"
                        jump gate
            label gate:
                if slot == "free" or slot == "stay":
                    jump family
                jump rest
            label family:
                menu:
                    "回应":
                        return
            label rest:
                menu:
                    "等待":
                        return
        """)
        family, rest = menu(flow, 'family'), menu(flow, 'rest')
        matches = {'slot': ['free', 'stay']}
        proofs = arrival_proofs(flow, 'start', {'slot'}, {family, rest}, matches=matches)
        self.assertEqual({s['slot'] for s in proofs[family]['cases']}, {'free', 'stay'})
        self.assertEqual({s['slot'] for s in proofs[rest]['cases']}, {'', 'other'})
        self.assertEqual(proofs[family]['matches'], matches)

    def test_grouping_requires_known_string_assignments_and_independent_updates(self):
        for change in ('slot = other', 'slot += "a"', 'slot = True', 'copied = slot'):
            with self.subTest(change=change):
                flow = script(f"""
                    default slot = ""
                    label start:
                        $ {change}
                        jump room
                    label room:
                        menu:
                            "回应":
                                return
                """)
                proofs = arrival_proofs(flow, 'start', {'slot', 'copied'}, {menu(flow, 'room')},
                                        matches={'slot': 'wolf'})
                self.assertEqual(proofs, {})


if __name__ == '__main__':
    unittest.main()
