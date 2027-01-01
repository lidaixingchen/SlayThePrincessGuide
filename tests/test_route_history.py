"""使用独立脚本验证精确选择和交付前史证据。"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from route_history import analyze_shared_histories, exact_replay, first_difference
from route_scripts import ScriptFlow


STORY = '''default shared_encountered = False
default left_encountered = False
default right_encountered = False
default loops_finished = 0
default loops_destroyed = 0
default first_mound = ""
default questions = 0
label start:
    menu:
        "Left" if not left_encountered:
            jump left_1_start
        "Right" if not right_encountered:
            jump right_1_start
label left_1_start:
    $ left_encountered = True
    menu:
        "Probe":
            if shared_encountered:
                jump left_again
            jump shared_start
label right_1_start:
    $ right_encountered = True
    menu:
        "Enter":
            jump shared_start
label left_again:
    menu:
        "Ask" if questions < 2:
            $ questions += 1
            jump left_again
        "Leave":
            jump credits
label shared_start:
    $ shared_encountered = True
    jump mirror_start
label mirror_start:
    menu:
        "Deliver":
            jump restart_start
label restart_start:
    $ first_mound = "shared"
    $ loops_finished += 1
    jump start
label credits:
    return'''


def setup(story):
    lines = story.splitlines()

    def option(text):
        line, = (i for i, s in enumerate(lines, 1) if s.strip().startswith(f'"{text}"'))
        return f'story:{line}'

    flow = ScriptFlow({'story': lines})
    mapping = {'entrances': {'left': 'left', 'right': 'right'}, 'chapters': {'shared': 'shared_start'},
               'stages': {'mirror': ['mirror_start']}, 'operations': {'probe': option('Probe')}}
    chart = {'vertices': [{'id': 'probe', 'key': 'left'}]}
    declarations = {
        'deliveries': {'shared': {
            'left': {'choices': [option('Left'), option('Probe'), option('Deliver')], 'vessel': 'shared'},
            'right': {'choices': [option('Right'), option('Enter'), option('Deliver')], 'vessel': 'shared'},
        }},
        'samples': [{
            'position': 'probe', 'chapter': 'shared', 'origin': 'left',
            'choices': [option('Left'), option('Probe')],
            'freshStop': 'shared_start', 'changedStop': next(iter(flow.reverse[option('Ask')])),
        }],
    }
    return flow, mapping, chart, declarations, option


class SharedHistoryTests(unittest.TestCase):
    def test_empty_menu_runs_its_continuation_before_waiting_for_input(self):
        source = '''label start:
    menu:
        "回应":
            menu:
                "离开" if round_number >= 2:
                    return
                "留下" if round_number >= 2:
                    return
            jump next_round
label next_round:
    menu:
        "继续":
            return'''
        flow = ScriptFlow({'story': source.splitlines()})
        for selected_only in (True, False):
            with self.subTest(selected_only=selected_only):
                first = exact_replay(flow, ['story:3'], (), state={'round_number': 1}, selected_only=selected_only)
                self.assertEqual(first.stop, 'story:11')
                self.assertEqual(first.skipped_menus, [{'ref': 'story:4', 'index': 1}])
                self.assertEqual([m['ref'] for m in first.menus], ['story:2', 'story:11'])
                later = exact_replay(flow, ['story:3'], (), state={'round_number': 2}, selected_only=selected_only)
                self.assertEqual(later.stop, 'story:4')
                self.assertFalse(later.skipped_menus)
                unknown = exact_replay(flow, ['story:3'], (), selected_only=selected_only)
                self.assertEqual(unknown.stop, 'story:4')
        stage = flow.labels['next_round']
        reached = exact_replay(flow, ['story:3'], {stage}, state={'round_number': 1})
        self.assertEqual(reached.stop, 'next_round')
        through = exact_replay(flow, ['story:3', 'story:12'], (), state={'round_number': 1})
        self.assertEqual(through.choices, ['story:3', 'story:12'])
        self.assertEqual(through.status, 'terminal')
        self.assertEqual(flow.follow('start', [('story:12',)], facts={'round_number': 1}).status, 'matched')
        self.assertEqual(flow.follow('start', [('story:4',)], facts={'round_number': 1}).status, 'blocked')

    def test_automatic_return_to_a_menu_can_enable_the_requested_choice(self):
        source = '''default ready = False
label start:
    jump gate
label gate:
    menu:
        "出发" if ready:
            return
    $ ready = True
    jump gate'''
        flow = ScriptFlow({'story': source.splitlines()})
        replay = exact_replay(flow, ['story:6'], ())
        self.assertEqual(replay.status, 'terminal')
        self.assertEqual(replay.choices, ['story:6'])
        self.assertEqual(replay.skipped_menus, [{'ref': 'story:5', 'index': 0}])
        self.assertEqual([m['visible'] for m in replay.menus], [['story:6']])

    def test_disabled_items_still_present_a_menu(self):
        source = '''label start:
    $ config.menu_include_disabled = True
    menu:
        "命令" if False:
            return
    menu:
        "继续":
            return'''
        flow = ScriptFlow({'story': source.splitlines()})
        self.assertEqual(exact_replay(flow, (), ()).stop, 'story:3')
        self.assertEqual(exact_replay(flow, (), (), state={'config.menu_actions': False}).stop, 'story:6')

    def test_other_source_delivers_and_reopens_the_original_source(self):
        flow, mapping, chart, declarations, option = setup(STORY)
        report = analyze_shared_histories(flow, mapping, chart, declarations)
        self.assertTrue(all(w['legal'] for w in report['deliveries']))
        sample, = report['samples']
        self.assertEqual((sample['differenceStatus'], sample['historyStatus']), ('matched', 'matched'))
        self.assertEqual(sample['historyOrigin'], 'right')
        self.assertTrue(sample['originalEntryOpen'])
        self.assertEqual(sample['withHistory']['choices'], [option('Left'), option('Probe')])
        self.assertTrue(sample['withHistory']['facts']['shared_encountered'])
        self.assertEqual(sample['withHistory']['facts']['loops_finished'], 1)
        self.assertEqual(sample['firstDifference']['index'], 2)
        condition, = sample['changedConditions']
        self.assertFalse(condition['fresh']['value'])
        self.assertTrue(condition['changed']['value'])

    def test_setting_history_without_delivery_does_not_prove_prior_run(self):
        story = STORY.replace('$ loops_finished += 1', '$ loops_finished += 0')
        flow, mapping, chart, declarations, _ = setup(story)
        report = analyze_shared_histories(flow, mapping, chart, declarations)
        self.assertTrue(all(not w['legal'] for w in report['deliveries']))
        sample, = report['samples']
        self.assertEqual(sample['differenceStatus'], 'matched')
        self.assertEqual(sample['historyStatus'], 'unproved')
        self.assertIsNone(sample['withHistory'])

    def test_stop_at_first_disabled_choice_after_actual_history(self):
        story = STORY.replace('"Probe":', '"Probe" if loops_finished == 0:')
        flow, mapping, chart, declarations, option = setup(story)
        report = analyze_shared_histories(flow, mapping, chart, declarations)
        sample, = report['samples']
        self.assertTrue(sample['historyLegal'])
        self.assertTrue(sample['originalEntryOpen'])
        self.assertEqual(sample['historyStatus'], 'earlier-divergence')
        self.assertEqual(sample['withHistory']['choices'], [option('Left')])
        divergence = sample['historyDifference']
        self.assertEqual(divergence['kind'], 'disabled')
        self.assertEqual(divergence['expectedChoice'], option('Probe'))
        self.assertEqual(divergence['condition']['facts'], {'loops_finished': 1})

    def test_point_mapping_and_game_reference_are_both_required(self):
        flow, mapping, chart, declarations, option = setup(STORY)
        chart['vertices'].clear()
        sample, = analyze_shared_histories(flow, mapping, chart, declarations)['samples']
        self.assertEqual(sample['differenceStatus'], 'unmapped')
        chart['vertices'].append({'id': 'probe', 'key': 'left'})
        mapping['operations']['probe'] = option('Ask')
        sample, = analyze_shared_histories(flow, mapping, chart, declarations)['samples']
        self.assertEqual(sample['differenceStatus'], 'unmapped')

    def test_repeat_choice_and_report_unknown_guard_without_choosing(self):
        flow, _, _, _, option = setup(STORY.replace('"Leave":', '"Leave" if missing:'))
        choices = [option('Left'), option('Probe'), option('Ask'), option('Ask')]
        replay = exact_replay(flow, choices, frozenset(), state={'shared_encountered': True})
        self.assertEqual(replay.status, 'matched')
        self.assertEqual(replay.choices, choices)
        self.assertNotIn(option('Ask'), replay.menus[-1]['visible'])
        self.assertIn(option('Leave'), replay.menus[-1]['unknown'])
        unknown = exact_replay(flow, [*choices, option('Leave')], frozenset(),
                               state={'shared_encountered': True})
        self.assertEqual(unknown.status, 'conditional')
        self.assertEqual(unknown.choices, choices)
        self.assertEqual(unknown.detail['expectedChoice'], option('Leave'))

    def test_different_menu_cannot_supply_missing_selection(self):
        flow, _, _, _, option = setup(STORY)
        actions = [option('Left'), option('Probe')]
        fresh = exact_replay(flow, actions, frozenset({flow.labels['shared_start']}))
        mismatch = exact_replay(flow, [option('Right'), option('Probe')], frozenset())
        self.assertEqual(mismatch.status, 'menu')
        self.assertEqual(mismatch.choices, [option('Right')])
        self.assertEqual(first_difference(fresh, mismatch)['index'], 1)


if __name__ == '__main__':
    unittest.main()
