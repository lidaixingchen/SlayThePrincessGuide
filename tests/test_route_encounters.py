"""从真实空返和交付走法组合第一章的相遇前史。"""

from pathlib import Path
import sys
from textwrap import dedent
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))

from route_encounters import encounter_histories
from route_scripts import ScriptFlow


STORY = dedent("""
    default a_encountered = False
    default b_encountered = False
    default loops_destroyed = 0
    default loops_finished = 0
    label start:
        menu:
            "甲" if not a_encountered:
                $ current_princess = "a"
                jump dispatch
            "乙" if not b_encountered:
                $ current_princess = "b"
                jump dispatch
    label dispatch:
        if current_princess == "a":
            $ a_encountered = True
            jump lost
        else:
            $ b_encountered = True
            jump meeting
    label lost:
        menu:
            "离开":
                $ loops_destroyed += 1
                jump start
    label meeting:
        menu:
            "交付":
                $ loops_finished += 1
                $ first_mound = current_princess
                jump start
""").strip()


def check(text):
    flow = ScriptFlow({'story': text.splitlines()})
    first, second, leave, deliver = sorted(flow.choices, key=lambda ref: int(ref.split(':')[1]))
    suite = {
        'leaves': [{'chapter': 'a', 'choices': [first]}],
        'firstFlee': [leave],
        'deliveries': {'b': {'vessel': 'b', 'choices': [second]}},
        'meetings': [[deliver]],
    }
    return encounter_histories(flow, suite, 'dispatch', {flow.labels['dispatch']})


class EncounterHistoryTests(unittest.TestCase):
    def test_opening_guards_and_dispatch_assignments_cover_the_same_encounters(self):
        report, _ = check(STORY.replace('$ b_encountered = True', '$ other_encountered = True'))
        issue = report['issues'][0]
        self.assertEqual(issue['missingAssignments'], ['b_encountered'])
        self.assertEqual(issue['missingGuards'], ['other_encountered'])

    def test_dispatch_must_write_encounter_flags_before_jumping(self):
        flow = ScriptFlow({'story': STORY.splitlines()})
        for stage in ('lost', 'missing'):
            with self.subTest(stage=stage):
                suite = {'leaves': [], 'deliveries': {}, 'meetings': []}
                report, _ = encounter_histories(flow, suite, stage, {flow.labels['dispatch']})
                self.assertEqual(report['fields'], [])
                self.assertEqual([issue['case'] for issue in report['issues']], [stage])

    def test_combines_distinct_encounters_across_restarts(self):
        report, entries = check(STORY)
        self.assertEqual(report['issues'], [])
        self.assertEqual(report['fields'], ['a_encountered', 'b_encountered'])
        self.assertEqual(len(entries), 4)
        self.assertEqual({tuple(row['met']) for row in report['cases']},
                         {(), ('a_encountered',), ('b_encountered',), ('a_encountered', 'b_encountered')})
        both, = (row for row in report['cases'] if len(row['met']) == 2)
        state = entries[tuple(both['choices'])]
        self.assertEqual((state['loops_finished'], state['loops_destroyed'], state['first_mound']), (1, 1, 'b'))

    def test_each_replay_must_reach_the_requested_delivery_and_return_to_the_opening(self):
        for variant in (
            STORY.replace('first_mound = current_princess', 'first_mound = "a"'),
            STORY.replace('loops_destroyed += 1', 'loops_destroyed += 0'),
            STORY.replace('jump start', 'return'),
            STORY.replace('if not b_encountered:', 'if not b_encountered and not a_encountered:'),
        ):
            with self.subTest(variant=variant):
                report, _ = check(variant)
                self.assertTrue(report['issues'])
                self.assertNotIn(['a_encountered', 'b_encountered'], [case['met'] for case in report['cases']])


if __name__ == '__main__':
    unittest.main()
