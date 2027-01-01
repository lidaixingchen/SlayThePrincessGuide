"""离开菜单在各次交付后的实际来路和去向。"""

from pathlib import Path
import sys
from textwrap import dedent
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))

from audit_routes import ChapterFlow
from route_coverage import ReachableMenus
from route_history import START
from route_leaves import expand_leaves
from route_scripts import ScriptFlow
from route_stages import MOUND_SLOTS


STORY = dedent("""
    default loops_finished = 0
    default mound_can_attempt_flee = True
    label start:
        menu:
            "交付":
                $ loops_finished += 1
                jump start
            "走到林间":
                jump clearing
    label clearing:
        menu:
            "离开" if loops_finished >= 1 and mound_can_attempt_flee:
                if loops_finished >= 2:
                    $ mound_can_attempt_flee = False
                    jump clearing
                jump left
            "继续":
                return
    label left:
        return
""").strip()


def setup(story=STORY):
    flow = ScriptFlow({'story': story.splitlines()})
    mapping = {'chapters': {}, 'stages': {'steps': [START, 'left']}, 'entrances': {}}
    search = ReachableMenus(ChapterFlow(flow, mapping), flow.choices)
    give, enter, leave, _ = sorted(flow.choices, key=lambda ref: int(ref.split(':')[1]))
    search.explore([(give,) * number + (enter, leave) for number in range(len(MOUND_SLOTS))])
    site = {'menu': flow.reverse[leave][0], 'success': 'left', 'leave': [leave], 'minimumVessels': 1}
    return search, {'sites': [site], 'vesselLimit': 2}


class LeaveHistoryTests(unittest.TestCase):
    def test_every_script_departure_has_one_site(self):
        for copies in (0, 2):
            search, rule = setup()
            site, = rule['sites']
            choice, = site['leave']
            rule['sites'] *= copies
            issue, = expand_leaves(search, rule)['issues']
            self.assertEqual((issue['case'], issue['references']), (choice, copies))

    def test_delivery_count_composes_a_real_prefix_for_each_exit(self):
        search, rule = setup()
        report = expand_leaves(search, rule)
        self.assertEqual(report['issues'], [])
        self.assertEqual(len(report['cases']), len(MOUND_SLOTS))
        for index, case in enumerate(report['cases']):
            with self.subTest(index=index):
                self.assertEqual(case['deliveries'], index)
                self.assertEqual(len(case['prefix']), index + 1)
                self.assertEqual(case['status'], 'matched' if index else 'disabled')
                self.assertEqual(case['stop'], 'left' if index == 1 else case['menu'])
                if index >= rule['vesselLimit']:
                    self.assertIs(case['values']['mound_can_attempt_flee'], False)

    def test_web_replay_supplies_the_return_menu_and_the_successful_departure(self):
        search, rule = setup()
        site, = rule['sites']
        choice, = site['leave']
        search.results[choice].pop(site['menu'])
        report = expand_leaves(search, rule)
        self.assertEqual(report['issues'], [])
        self.assertEqual(set(search.results[choice]), {search.flow.labels[site['success']], site['menu']})
        for record in search.results[choice].values():
            self.assertEqual(record['coverage'], 'operation')

    def test_departure_requires_a_web_prefix(self):
        search, rule = setup()
        site, = rule['sites']
        choice, = site['leave']
        search.results[choice][search.flow.labels[site['success']]]['coverage'] = 'prefix'
        report = expand_leaves(search, rule)
        self.assertFalse(report['cases'])
        self.assertEqual([issue['case'] for issue in report['issues']], [choice])

    def test_delivery_count_is_checked_from_the_opening(self):
        search, rule = setup()
        entries = search.entries[search.flow.labels[START]]
        prefix = max(entries, key=len)
        entries[prefix[:-1]] = entries.pop(prefix)
        result = expand_leaves(search, rule)
        self.assertTrue(result['issues'])
        self.assertNotIn(len(MOUND_SLOTS) - 1, [row['deliveries'] for row in result['cases']])

    def test_each_failure_is_reported_with_the_affected_choice_and_count(self):
        for story in (
            STORY.replace('mound_can_attempt_flee = False', 'mound_can_attempt_flee = True'),
            STORY.replace('loops_finished >= 2', 'loops_finished > 2'),
            STORY.replace('loops_finished >= 1', 'loops_finished >= 0'),
        ):
            with self.subTest(story=story):
                search, rule = setup(story)
                report = expand_leaves(search, rule)
                self.assertTrue(report['issues'])
                for issue in report['issues']:
                    self.assertIn(issue['case'], rule['sites'][0]['leave'])
                    self.assertIn(issue['deliveries'], range(len(MOUND_SLOTS)))


if __name__ == '__main__':
    unittest.main()
