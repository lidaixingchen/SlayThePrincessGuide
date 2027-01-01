"""游戏菜单的显示、片尾与跨启动存档分支。"""

from pathlib import Path
import sys
from textwrap import dedent
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))

from route_boundaries import BoundaryReplay, check_boundaries, isolated_entry, source_gaps
from audit_routes import ChapterFlow
from route_coverage import ChoiceTargets, ReachableMenus
from route_scripts import ScriptFlow
from verify_routes import check_results, verify_wait_routes


def story(text):
    return {'story': dedent(text).strip().splitlines()}


def position(scripts, fragment):
    return next(f'story:{n}' for n, line in enumerate(scripts['story'], 1) if fragment in line)


WAIT = dedent("""
    default persistent.waiting = False
    default persistent.resume = False
    default persistent.quick = False
    default visit = 0
    label start:
        menu:
            "等待":
                $ visit += 1
                $ persistent.waiting = True
                $ persistent.resume = False
                label wait_checkpoint:
                    if persistent.resume:
                        $ visit += 1
                $ renpy.save("wait")
                if persistent.resume:
                    jump back
                if persistent.waiting:
                    $ renpy.quit()
    label back:
        $ renpy.unlink_save("wait")
        $ achievement.grant("WAIT")
        $ persistent.waiting = False
        $ persistent.resume = False
        if visit == 2:
            jump next_menu
        return
    label next_menu:
        menu:
            "接着走":
                return
    label splashscreen:
        if persistent.waiting and renpy.variant("pc"):
            if renpy.list_saved_games("wait"):
                $ persistent.resume = True
                $ renpy.load("wait")
            elif renpy.list_saved_games("quick$"):
                $ persistent.quick = True
                $ persistent.resume = True
                $ renpy.load("quick")
            else:
                $ persistent.waiting = False
        $ renpy.unlink_save("wait")
        return
""")
WAIT_CASE = {
    'save': 'wait', 'fallback': 'quick', 'flag': 'persistent.waiting',
    'resume': 'persistent.resume', 'grant': 'WAIT', 'checkpoint': 'wait_checkpoint',
}


class BoundaryTests(unittest.TestCase):
    def wait_target(self, text=WAIT):
        scripts = story(text.replace('label start:', '''label start:
    menu:
        "初见":
            jump encounter
        "再次相遇":
            jump encounter
label encounter:'''))
        choice = position(scripts, '"等待"')
        grant = position(scripts, 'grant("WAIT")')
        guard = position(scripts, 'if persistent.resume:')
        record = {'id': 'WAIT', 'site': 'waiting', 'origin': '', 'start': 'encounter',
                  'choices': [choice], 'status': 'conditional', 'unknown': [guard], 'stop': grant, 'grants': [grant]}
        runs = {label: {'visits': [{'choices': [position(scripts, label), choice], 'after': {'first_mound': label}}]}
                for label in ('初见', '再次相遇')}
        return scripts, record, runs, {**WAIT_CASE, 'returns': {choice: 'next_menu'}}

    def test_achievement_replays_each_distinct_first_visit_across_restart(self):
        scripts, row, runs, case = self.wait_target()
        runs['同一来路'] = runs['初见']
        runs['空返'] = {'visits': [{'choices': [], 'after': {'first_mound': ''}}]}
        verify_wait_routes(scripts, [row], runs, case)
        self.assertEqual(row['status'], 'resumed')
        self.assertEqual(row['unknown'], [])
        paths = row['continuations']
        self.assertEqual(len(paths), 2)
        self.assertEqual({p['grant'] for p in paths}, {row['stop']})
        self.assertEqual({tuple(p['prefix']) for p in paths},
                         {(position(scripts, label),) for label in ('初见', '再次相遇')})
        self.assertTrue(all(position(scripts, 'if persistent.resume:') in p['resumedAt'] for p in paths))
        check_results([row], [])

    def test_wait_achievement_requires_the_recorded_gate_and_grant_on_every_approach(self):
        for change in ('gate', 'unknown', 'grant', 'menu', 'earlier', 'absent', 'slot', 'trigger', 'entry', 'empty'):
            with self.subTest(change=change):
                scripts, row, runs, case = self.wait_target()
                rows = [row]
                if change == 'gate':
                    row['unknown'].append(position(scripts, 'if visit == 2:'))
                elif change == 'unknown':
                    row['unknown'].clear()
                elif change == 'grant':
                    row['stop'] = position(scripts, 'renpy.quit()')
                    row['grants'] = [row['stop']]
                elif change == 'menu':
                    case['returns'][row['choices'][-1]] = 'start'
                elif change == 'earlier':
                    runs['再次相遇']['visits'][0]['choices'] = row['choices']
                elif change == 'absent':
                    rows.clear()
                elif change == 'slot':
                    case['fallback'] = 'other'
                elif change == 'trigger':
                    row['grants'] = []
                elif change == 'entry':
                    row['start'] = 'back'
                elif change == 'empty':
                    runs.clear()
                with self.assertRaisesRegex(ValueError, 'WAIT'):
                    verify_wait_routes(scripts, rows, runs, case)

    def test_proof_is_required_for_every_condition_exclusion(self):
        scripts = story("""
            default available = False
            label start:
                menu:
                    "隐藏" if available:
                        return
                    "可选":
                        return
                    "需要环境" if setting:
                        return
        """)
        flow = ScriptFlow(scripts)
        mapping = {'chapters': {}, 'stages': {'opening': ['start']}, 'entrances': {}}
        search = ReachableMenus(ChapterFlow(flow, mapping), flow.choices)
        hidden, visible, unknown = [position(scripts, name) for name in ('隐藏', '可选', '需要环境')]
        search.results[visible] = {}
        menu = position(scripts, 'menu:')
        case = {'ending': 'credits', 'isolated': [], 'wait': {**WAIT_CASE, 'returns': {}}}
        for extra in [[], ['$ available = True'], ['$ available, other = True, False'], ['call unlock']]:
            with self.subTest(extra=extra):
                gaps = ChoiceTargets(search).gaps(include_inputs=True)
                self.assertEqual(gaps[hidden]['scriptEvidence']['cases'], [{'available': False}])
                result = {
                    'summary': {'开局可复现选项': 1}, 'externalChoices': {}, 'unprovenChoices': gaps,
                    'settlements': [], 'finales': [],
                    'reverse': [{'menu': menu, 'choice': visible, 'stops': [
                        {'status': 'matched', 'previousRun': [], 'prefix': []}]}],
                }
                raw = {'scripts/story.rpy': scripts['story'], 'screens.rpy': extra}
                issues = check_boundaries(flow, scripts, raw, result, case)
                pending = {unknown, hidden} if extra else {unknown}
                self.assertEqual(set(result['unprovenChoices']), pending)
                self.assertEqual({item['case'] for item in issues}, pending)
                self.assertEqual(result['summary']['开局来路待核'], len(pending))
                if not extra:
                    self.assertEqual(result['boundaryChoices'][hidden]['classification'], 'hidden')

    def test_choice_coverage_matches_references_even_when_the_total_is_correct(self):
        scripts = story("""
            label start:
                menu:
                    "等候":
                        return
                    "离开":
                        return
        """)
        flow = ScriptFlow(scripts)
        waiting, leave = [position(scripts, name) for name in ('等候', '离开')]
        result = {
            'summary': {'开局可复现选项': 1}, 'externalChoices': {waiting: {}}, 'unprovenChoices': {},
            'settlements': [], 'finales': [],
            'reverse': [{'menu': position(scripts, 'menu:'), 'choice': waiting, 'stops': [
                {'status': 'matched', 'previousRun': [], 'prefix': []}]}],
        }
        case = {'ending': 'credits', 'isolated': [], 'wait': {**WAIT_CASE, 'returns': {}}}
        issues = check_boundaries(flow, scripts, {'scripts/story.rpy': scripts['story']}, result, case)
        self.assertEqual({item['case'] for item in issues if item['kind'] == '菜单边界'}, {waiting, leave})

    def test_wait_checks_quit_primary_load_quick_load_and_missing_slot(self):
        scripts = story(WAIT)
        choice = position(scripts, '"等待"')
        replay = BoundaryReplay(scripts)
        proof = replay.wait([choice], 'next_menu', WAIT_CASE)
        self.assertEqual(proof['save'], position(scripts, 'renpy.save('))
        self.assertEqual(proof['quit'], position(scripts, 'renpy.quit('))
        self.assertEqual(proof['checkpoint'], 'wait_checkpoint')
        self.assertEqual(proof['load'], position(scripts, 'load("wait")'))
        self.assertEqual(proof['fallback'], position(scripts, 'load("quick")'))
        self.assertEqual(proof['grant'], position(scripts, 'grant('))
        self.assertIn(position(scripts, '"接着走"'), replay.flow.arcs[proof['menu']])
        self.assertIsNone(replay.wait([choice], 'start', WAIT_CASE))

    def test_wait_keeps_incomplete_chains_pending(self):
        for old, new in [
            ('renpy.save("wait")', 'renpy.save("other")'),
            ('$ renpy.quit()', '$ renpy.unlink_save("wait")\n                $ renpy.quit()'),
            ('renpy.quit()', 'renpy.pause()'),
            ('if persistent.resume:\n                    $ visit += 1', 'if persistent.resume:\n                    return'),
            ('persistent.resume = True', 'persistent.resume = False'),
            ('renpy.load("quick")', 'renpy.load("wait")'),
            ('renpy.list_saved_games("quick$")', 'renpy.list_saved_games("other")'),
            ('persistent.waiting = False', 'persistent.waiting = True'),
            ('renpy.unlink_save("wait")', 'renpy.unlink_save("other")'),
            ('grant("WAIT")', 'grant("OTHER")'),
            ('visit == 2', 'visit == 0'),
            ('"接着走":', '"接着走" if False:'),
            ('"接着走":', '"接着走" if unknown:'),
            ('if persistent.waiting and', 'if visit == 1 and'),
        ]:
            with self.subTest(change=new):
                self.assertIn(old, WAIT)
                scripts = story(WAIT.replace(old, new))
                replay = BoundaryReplay(scripts)
                self.assertIsNone(replay.wait([position(scripts, '"等待"')], 'next_menu', WAIT_CASE))

    def test_missing_slot_checks_final_startup_state(self):
        changed = WAIT.rstrip().removesuffix('return') + '$ persistent.waiting = True\n    return'
        scripts = story(changed)
        replay = BoundaryReplay(scripts)
        self.assertIsNone(replay.wait([position(scripts, '"等待"')], 'next_menu', WAIT_CASE))

    def test_menu_presentation_uses_the_setting_on_the_replayed_path(self):
        scripts = story("""
            default allowed = False
            label start:
                menu:
                    "显示":
                        $ config.menu_include_disabled = True
                        jump door
                    "隐藏":
                        $ config.menu_include_disabled = False
                        jump door
            label door:
                menu:
                    "门" if allowed:
                        return
                    "路":
                        return
                    "等待" if unknown:
                        return
        """)
        replay = BoundaryReplay(scripts)
        choice = position(scripts, '"门"')
        for name, mode in [('显示', 'disabled'), ('隐藏', 'hidden')]:
            prefix = [position(scripts, name)]
            self.assertEqual(replay.presentation(prefix, choice), mode)
            self.assertIsNone(replay.presentation(prefix, position(scripts, '"路"')))
            self.assertIsNone(replay.presentation(prefix, position(scripts, '"等待"')))
        self.assertIsNone(replay.presentation([], choice))

    def test_sources_include_screen_writes_and_support_scripts(self):
        scripts = story("""
            default item = False
            label start:
                menu:
                    "使用" if item:
                        return
        """)
        raw = {'scripts/story.rpy': scripts['story'], 'screens.rpy': ['if item == True:']}
        self.assertFalse(source_gaps(ScriptFlow(scripts), raw, {'item'}))
        for change in ['action SetVariable("item", True)', '$ item = True', '    item = True',
                       '$ store.item = True', 'default item = True', '$ item, unused = True, False',
                       '$ (first, (item, last)) = values']:
            with self.subTest(change=change):
                raw['screens.rpy'] = [change]
                self.assertIn('item', source_gaps(ScriptFlow(scripts), raw, {'item'}))

    def test_independent_entry_requires_an_isolated_label_and_an_explicit_scope(self):
        scripts = story("""
            label start:
                return
            label sandbox:
                menu:
                    "测试":
                        return
        """)
        raw = {'scripts/story.rpy': scripts['story']}
        menu = position(scripts, 'menu:')
        flow = ScriptFlow(scripts)
        self.assertEqual(isolated_entry(flow, raw, menu, ['sandbox']), 'sandbox')
        self.assertIsNone(isolated_entry(flow, raw, menu, ['other']))
        for jump in ['Jump("sandbox")', 'Jump("sand" + "box")', 'Jump(target)']:
            raw['screens.rpy'] = ['action ' + jump]
            self.assertIsNone(isolated_entry(flow, raw, menu, ['sandbox']))
        raw['screens.rpy'] = ['action Jump("oth" + "er")']
        self.assertEqual(isolated_entry(flow, raw, menu, ['sandbox']), 'sandbox')
        scripts['story'][1] = '    jump sandbox'
        self.assertIsNone(isolated_entry(ScriptFlow(scripts), {'scripts/story.rpy': scripts['story']},
                                         menu, ['sandbox']))

    def test_credits_follow_the_ending_through_restarts_and_record_the_first_stop(self):
        scripts = story("""
            default ready = False
            label start:
                menu:
                    "重开":
                        $ ready = True
                        jump start
                    "结束" if ready:
                        jump credits
            label credits:
                if renpy.variant("pc"):
                    label again:
                        menu:
                            "链接" if renpy.variant("pc"):
                                $ renpy.run(OpenURL("https://example.org"))
                                jump again
                            "主页":
                                return
                            "手柄" if renpy.variant("console"):
                                return
        """)
        replay = BoundaryReplay(scripts)
        prefix = [position(scripts, s) for s in ('重开', '结束')]
        menu = position(scripts, '"链接"')
        self.assertEqual(replay.credits(prefix, menu, 'credits')['action'], 'link')
        self.assertEqual(replay.credits(prefix, position(scripts, '主页'), 'credits')['action'], 'return')
        self.assertIsNone(replay.credits(prefix, position(scripts, '手柄'), 'credits'))
        self.assertIsNone(replay.credits(prefix[1:], menu, 'credits'))
        self.assertIsNone(replay.credits(prefix, menu, 'missing'))


if __name__ == '__main__':
    unittest.main()
