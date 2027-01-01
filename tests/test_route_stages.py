import json
import os
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))

from route_scripts import ScriptFlow, UNKNOWN, expression
from route_finales import INTERMISSION, VICTORY, finale_facts
from route_stages import ROUND_ADVANCE, StageMismatch, StagePending, StageReplay, stage_paths, verify_route_stages
from audit_routes import link_stage_trails


class StageReplayTests(unittest.TestCase):
    def setUp(self):
        self.flow = ScriptFlow({'stages': [
            'default entered = 0',
            'label first:',
            '    $ entered += 1',
            '    menu:',
            '        "Continue" if entered == 1:',
            '            $ entered += 1',
            '            jump second',
            '        "Stay":',
            '            jump first',
            'label second:',
            '    $ achievement.grant("ACH_COMPLETE")',
            '    jump end',
            'label end:',
            '    return',
        ]})

    def test_keeps_menu_boundary_and_actual_transition(self):
        replay = StageReplay(self.flow, 'first', {}, ('entered',))
        with self.assertRaisesRegex(StageMismatch, '先遇到菜单 stages:4'):
            replay.run('second')
        replay.choose('stages:5')
        replay.run('end')
        replay.ordered('stages:4', 'stages:5', 'second', 'stages:11', 'end')
        replay.expect(entered=2)
        replay.awards('ACH_COMPLETE')
        proof = replay.report()
        self.assertEqual(proof['before'], {'entered': 0})
        self.assertEqual(proof['after'], {'entered': 2})
        self.assertEqual(proof['choices'], ['stages:5'])

    def test_fight_replies_are_counted_before_the_basement_and_ending(self):
        round_event = {'ref': ROUND_ADVANCE, 'at': ROUND_ADVANCE}
        basement = {'ref': 'cabin:10', 'at': 'felina_cabin_strange_basement',
                    'facts': {'blade_held': False, 'stranger_felina_blade_thrown': True, 'final_offer': False}}
        credits = {'ref': 'credits:1', 'at': 'credits', 'facts': {'blade_held': True}}
        for total in (4, 5):
            for event in (INTERMISSION, VICTORY):
                advances = [round_event] * (total + int(event == INTERMISSION))
                events = [*advances, {'at': event, 'ref': 'fight:1'}, basement, credits]
                facts = finale_facts(events)
                self.assertEqual(facts['fightRound'], total)
                self.assertEqual(facts['fightWon'], event == VICTORY)
                self.assertFalse(facts['blade'])
                self.assertTrue(facts['cabinBladeThrown'])
        self.assertEqual(finale_facts([credits]), {})

    def test_same_menu_can_return_with_changed_visibility(self):
        replay = StageReplay(self.flow, 'first', {}, ('entered',))
        replay.choose('stages:8')
        replay.run('stages:4')
        replay.expect(entered=2)
        replay.visible('stages:5', False)
        replay.unreachable('stages:5', barriers=('first',))
        with self.assertRaisesRegex(StageMismatch, '可见性'):
            replay.choose('stages:5')

    def test_stage_evidence_requires_the_same_entrance_complete_map_path_and_script_event(self):
        replay = StageReplay(self.flow, 'first', {})
        replay.choose('stages:5')
        replay.run('end')
        paths = {'delivery': {'entry': 'first', 'event': 'second', 'positions': ['arrival', 'meet', 'restart']}}
        groups = {'delivery': ['visit']}
        proofs = stage_paths(self.flow, paths, groups, {'visit': replay.report()})
        route = {'entry': ['first', 'other'], 'positions': ['arrival', 'meet', 'restart'], 'stop': ['second']}
        linked = dict(route)
        self.assertEqual(link_stage_trails([linked], proofs), [])
        self.assertEqual(linked['stage'], 'delivery')
        self.assertEqual(linked['cases'], ['visit'])
        for replacement in [{}, {'positions': ['arrival', 'restart']}, {'entry': ['other']}, {'stop': ['end']}]:
            candidates = [{**route, **replacement}] if replacement else []
            failure, = link_stage_trails(candidates, proofs)
            self.assertEqual(failure['case'], 'delivery')
        for change in [{'entry': 'second'}, {'event': 'missing'}]:
            with self.assertRaises(StageMismatch):
                stage_paths(self.flow, {'delivery': {**paths['delivery'], **change}}, groups,
                            {'visit': replay.report()})
        with self.assertRaises(StageMismatch):
            stage_paths(self.flow, {}, groups, {'visit': replay.report()})

    def test_unknown_menu_condition_is_pending(self):
        replay = StageReplay(self.flow, 'first', {'entered': UNKNOWN})
        with self.assertRaisesRegex(StagePending, '可见条件尚无确值'):
            replay.choose('stages:5')


GAME = Path(os.environ.get('STP_GAME', ''))


@unittest.skipUnless((GAME / 'game' / 'archive.rpa').is_file(), '未设置可读取的 STP_GAME')
class GameStageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from verify_routes import script_sources
        cls.flow = ScriptFlow(script_sources(GAME))

    def test_script_stages_cycles_and_adjacent_positions(self):
        report = verify_route_stages(self.flow)
        self.assertEqual(report['blocked'], [])
        self.assertEqual(report['pending'], [])
        self.assertEqual(set(report['stages']), {'E1', 'E2', 'E3', 'E4', 'E5', 'E6'})
        self.assertEqual(report['stages']['E4'], report['stages']['E6'])
        self.assertEqual(report['mapPaths'].keys(), report['stages'].keys())
        self.assertNotEqual(report['mapPaths']['E4']['positions'], report['mapPaths']['E6']['positions'])
        self.assertEqual(len(report['adjacent']), 8)
        self.assertEqual(len(report['cycles']), 3)
        self.assertEqual(len(report['adjacent']['665→652']), 8)
        references = [name for group in ('stages', 'adjacent', 'cycles', 'finaleMenus')
                      for names in report[group].values() for name in names]
        self.assertEqual(set(references), set(report['cases']))
        self.assertIn('stranger-later', report['runs'])
        stranger = report['runs']['cruel-stranger']['outcomes']['cruel-stranger-slay']
        self.assertEqual(stranger['after']['first_mound'], 'stranger')
        self.assertEqual(stranger['after']['mirror_n_cruel_count'], 2)
        self.assertEqual(stranger['after']['final_ending'], 'slay_whoops')
        self.assertIn('ACH_END_SLAY_ALT', stranger['grants'])
        self.assertIn('ACH_MIRRORQUEST', report['runs']['mirror-questions']['visits'][-1]['grants'])
        for plan, ending, first in [('hostile-cabin', 'hostile-cabin', 'harsh'),
                                    ('ordinary', 'gentle-talk', 'gentle')]:
            outcome = report['runs'][plan]['outcomes'][ending]
            self.assertEqual(outcome['after']['first_princess'], first)
            self.assertEqual(outcome['after']['final_ending'], 'leave')
            self.assertIn('ACH_END_CABIN', outcome['grants'])
        self.assertEqual(len(report['runs']['ordinary']['visits']), 5)
        self.assertEqual(len(report['runs']['empty-1']['visits']), 7)
        self.assertEqual(report['runs']['empty-1']['visits'][-1]['after']['loops_destroyed'], 6)
        grants = report['runs']['ordinary']['outcomes']['ordinary-draw']['grants']
        self.assertIn('tower_13', grants)
        self.assertIn('witch_20', grants)
        self.assertNotIn('witch_19', grants)
        json.dumps(report, ensure_ascii=False)

    def test_history_requires_each_previous_visit_and_the_actual_grants(self):
        from route_stages import read_runs, verify_run
        suite = read_runs()
        suite['outcomes']['ordinary-draw']['grants'].remove('tower_13')
        with self.assertRaisesRegex(StageMismatch, 'ordinary-draw.*授予'):
            verify_run(self.flow, suite, 'ordinary')
        suite['deliveries']['beast-after-witch'] = suite['deliveries']['beast']
        with self.assertRaisesRegex(StageMismatch, 'basement_1_empty:605'):
            verify_run(self.flow, suite, 'ordinary')

    def test_mirror_question_enables_the_matching_intermission_reply(self):
        from route_stages import read_runs, verify_run
        suite = read_runs()
        result = verify_run(self.flow, suite, 'mirror-fates')
        reply = result['outcomes']['fates-reply']
        self.assertEqual(reply['choices'][-1], 'felina_fight_0_staging:391')
        self.assertTrue(reply['after']['mirror_fates_worse_than_death'])
        suite['deliveries']['tower-fates']['meeting'].remove('mirror:276')
        with self.assertRaisesRegex(StageMismatch, 'disabled.*felina_fight_0_staging:391'):
            verify_run(self.flow, suite, 'mirror-fates')

    def test_counter_and_cut_condition_regressions_are_blocked(self):
        violence = self.flow.statements['felina_fight_1:117']
        cage_cut = self.flow.statements['cage:1023']
        original_violence = violence.payload
        original_cage_cut = cage_cut.payload
        try:
            violence.payload = expression('felina_violence_counter == 4')
            cage_cut.payload = expression('blade_held')
            failures = {row['case']: row['reason'] for row in verify_route_stages(self.flow)['blocked']}
        finally:
            violence.payload = original_violence
            cage_cut.payload = original_cage_cut
        self.assertIn('violent-ordinary-offer', failures)
        self.assertIn('violent-four-fallback', failures)
        self.assertIn('cage-silence', failures)


if __name__ == '__main__':
    unittest.main()
