"""同一游戏选项在不同前史下的首个停点。"""

from pathlib import Path
import sys
from textwrap import dedent
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))

from audit_routes import ChapterFlow
from route_coverage import ReachableMenus
from route_scripts import ScriptFlow
from route_inputs import MenuInputs
from route_successors import SuccessorSearch, verify_successors


def setup(text, *, stages=(), web=()):
    flow = ScriptFlow({'story': dedent(text).strip().splitlines()})
    model = ChapterFlow(flow, {'chapters': {}, 'stages': {'steps': stages}, 'entrances': {}})
    search = ReachableMenus(model, web)
    search.explore([])
    return search


def successor_issues(rows, expected, bound=()):
    flow = ScriptFlow({'story': ['label start:', '    return']})
    result = {'reverse': rows, 'summary': {}, 'menuReplay': {'barriers': []},
              'boundaryChoices': {}, 'externalChoices': {}}
    return verify_successors(flow, {}, result, {'menu': {}, **expected}, set(bound))


class SuccessorTests(unittest.TestCase):
    def test_decision_fields_follow_the_exit_that_separates_the_target(self):
        search = setup("""
            label start:
                menu:
                    "前往" if permitted:
                        if ready:
                            if heard:
                                $ clue = True
                            jump finish
                        jump retry
            label finish:
                menu:
                    "完成":
                        return
            label retry:
                return
        """)
        inputs = MenuInputs(search, 'story:3', search.menu_refs)
        self.assertEqual(inputs.decision_fields('story:10'), {'permitted', 'ready'})

    def test_projection_retains_a_possible_exit_when_an_independent_counter_keeps_growing(self):
        search = setup("""
            label start:
                menu:
                    "前往":
                        $ steps = 0
                        label again:
                            $ steps += 1
                            if steps > 0 and repeat:
                                jump again
                            if ready:
                                jump finish
                            return
            label finish:
                menu:
                    "完成":
                        return
        """)
        inputs = MenuInputs(search, 'story:3', search.menu_refs)
        self.assertTrue(inputs.excluded('story:13', {'ready': False}))
        self.assertFalse(inputs.excluded('story:13', {}))
        self.assertFalse(inputs.excluded('story:13', {'ready': True}))

    def test_automatic_exit_requires_all_choices_to_be_possibly_hidden(self):
        for ready in (True, False, None):
            with self.subTest(ready=ready):
                search = setup("""
                    label start:
                        menu:
                            "前往":
                                menu:
                                    "进入" if ready:
                                        return
                                jump outside
                    label outside:
                        menu:
                            "继续":
                                return
                """)
                inputs = MenuInputs(search, 'story:3', search.menu_refs)
                facts = {} if ready is None else {'ready': ready}
                self.assertEqual(inputs.excluded('story:9', facts), ready is True)

    def test_increasing_counter_merges_values_only_above_all_comparison_thresholds(self):
        story = """
            default attempts = 0
            label start:
                label room:
                menu:
                    "等待":
                        $ attempts += 1
                        if attempts == 0:
                            jump outside
                        jump room
            label outside:
                menu:
                    "继续":
                        return
        """
        search = setup(story)
        inputs = MenuInputs(search, 'story:5', search.menu_refs)
        proof = SuccessorSearch(search).entry_evidence(inputs, 'story:11', {'attempts'}, ())
        self.assertEqual(proof['counterFloors'], {'attempts': 1})
        self.assertEqual(proof['cases'], [{'attempts': 0}, {'attempts': 1}])
        for action in ('attempts -= 1', 'attempts = attempts - 1', 'attempts = other', 'attempts = True',
                       'remaining = attempts'):
            with self.subTest(action=action):
                changed = story.replace('jump room', f'$ {action}\n                jump room')
                flow = ScriptFlow({'story': dedent(changed).strip().splitlines()})
                self.assertNotIn('attempts', flow.counter_floors)

    def test_counter_assignment_replaces_the_previous_value_after_merging_high_counts(self):
        story = """
            default deliveries = 0
            label start:
                menu:
                    "继续交付":
                        $ deliveries += 1
                        jump start
                    "回到开局":
                        $ deliveries = 0
                        jump start
                    "前往镜子" if deliveries < 4:
                        jump mirror
                    "直接进入终局" if deliveries > 4:
                        $ deliveries = {final}
                        jump mirror
            label mirror:
                menu:
                    "转身":
                        if deliveries == 4:
                            jump target
                        return
            label target:
                return
        """
        for final in (5, 4):
            with self.subTest(final=final):
                search = setup(story.format(final=final), stages=('target',))
                flow = search.flow
                menu, = flow.arcs[flow.labels['mirror']]
                choice, = flow.arcs[menu]
                inputs = MenuInputs(search, choice, search.menu_refs)
                proof = inputs.successor_conflict('start', flow.labels['target'], {'deliveries'})
                if final == 4:
                    self.assertIsNone(proof)
                else:
                    self.assertIsNotNone(proof)
                    self.assertEqual(proof['counterFloors'], {'deliveries': 5})
                    self.assertEqual({case['deliveries'] for case in proof['cases']}, {0, 1, 2, 3, final})

    def test_each_expected_stop_needs_its_own_replayed_prefix(self):
        rows = [{'choice': 'pick', 'stops': [
            {'ref': 'first', 'status': 'matched', 'kind': 'menu', 'prefix': (), 'previousRun': (), 'choices': ('pick',)},
            {'ref': 'later', 'status': 'matched', 'kind': 'menu', 'previousRun': (), 'choices': ('pick',),
             'entryEvidence': {'entries': {'door': 1}}},
        ]}]
        expected = {'game': {'pick': ['first', 'later']}, 'web': {}, 'condition': {}}
        self.assertEqual(len(successor_issues(rows, expected)), 1)
        rows[0]['stops'][1]['prefix'] = ('prior',)
        self.assertEqual(successor_issues(rows, expected), [])
        self.assertTrue(successor_issues([], expected))
        expected = {'web': expected['game'], 'game': {}, 'condition': {}}
        self.assertEqual(len(successor_issues(rows, expected)), 2)
        rows[0]['stops'][0]['coverage'] = 'operation'
        self.assertEqual(len(successor_issues(rows, expected)), 1)
        rows[0]['stops'][1]['coverage'] = 'operation'
        self.assertEqual(successor_issues(rows, expected), [])

    def test_menu_scenario_requires_the_entire_approach_including_earlier_runs(self):
        expected = {'menu': {'pick': ['next']}, 'game': {}, 'web': {}, 'condition': {}}
        stop = {'ref': 'next', 'status': 'matched', 'kind': 'menu', 'previousRun': ['prior'],
                'prefix': ['arrive'], 'choices': ['ask', 'pick'], 'coverage': 'unbound'}
        rows = [{'choice': 'pick', 'stops': [stop]}]
        self.assertEqual(successor_issues(rows, expected, ['prior', 'arrive', 'ask']), [])
        for bound in (['prior', 'arrive'], ['prior', 'ask'], ['arrive', 'ask']):
            with self.subTest(bound=bound):
                issue, = successor_issues(rows, expected, bound)
                self.assertEqual(issue['case'], 'pick')
                self.assertIn('next', issue['reason'])

    def test_each_entry_only_stop_requires_an_opening_check_even_outside_named_cases(self):
        item = {'ref': 'out', 'kind': 'menu', 'status': 'blocked', 'entryEvidence': {'entries': {'room': 1}}}
        rows = [{'choice': 'pick', 'stops': [item]}]
        issue, = successor_issues(rows, {'game': {}, 'web': {}, 'condition': {}})
        self.assertEqual(issue['case'], 'pick')
        self.assertIn('out', issue['reason'])
        for proof in ({'start': 'room', 'cases': [{}]}, {'start': 'start', 'cases': []}):
            item['scriptEvidence'] = proof
            self.assertEqual(len(successor_issues(rows, {'game': {}, 'web': {}, 'condition': {}})), 1)

    def test_condition_scenario_requires_a_proof_from_the_opening_for_each_stop(self):
        expected = {'game': {}, 'web': {}, 'condition': {'pick': ['mirror', 'finale']}}
        proof = {'start': 'start', 'cases': [{'deliveries': 0}]}
        stop = {'status': 'blocked', 'ref': 'mirror', 'kind': 'menu', 'scriptEvidence': proof}
        rows = [{'choice': 'pick', 'stops': [stop]}]
        self.assertEqual(len(successor_issues(rows, expected)), 1)
        other = dict(stop, ref='finale')
        rows[0]['stops'].append(other)
        self.assertEqual(successor_issues(rows, expected), [])
        for change in ({'entryEvidence': {'entries': {'chapter': 1}}}, {'scriptEvidence': dict(proof, start='chapter')},
                       {'scriptEvidence': dict(proof, cases=[])},
                       {'status': 'matched', 'prefix': (), 'previousRun': (), 'choices': ('pick',)}):
            with self.subTest(change=change):
                rows[0]['stops'][-1] = {'status': 'blocked', 'ref': 'finale', 'kind': 'menu', **change}
                issue, = successor_issues(rows, expected)
                self.assertEqual(issue['case'], 'pick')
                self.assertIn('finale', issue['reason'])

    def test_script_projection_excludes_a_stop_only_when_all_arrivals_disagree(self):
        source = """
            default asked = False
            label start:
                menu:
                    "询问":
                        $ asked = True
                        jump answer
                    "等候":
                        $ asked = True
                        jump answer
            label answer:
                menu:
                    "听回答":
                        if asked:
                            jump complete
                        jump retry
            label complete:
                menu:
                    "完成":
                        return
            label retry:
                menu:
                    "重来":
                        return
        """
        for enabled in (True, False):
            with self.subTest(enabled=enabled):
                text = source if enabled else source.replace('$ asked = True', '$ asked = False', 1)
                search = setup(text)
                inputs = MenuInputs(search, 'story:12', search.menu_refs)
                self.assertIsNone(inputs.successor_conflict('start', 'story:17', {'asked'}))
                proof = inputs.successor_conflict('start', 'story:21', {'asked'})
                if enabled:
                    self.assertEqual(proof['cases'], [{'asked': True}])
                    self.assertIsNone(inputs.successor_conflict('start', 'story:21', {'asked'}, budget=0))
                else:
                    self.assertIsNone(proof)
                row = {'choice': 'story:12', 'stops': [
                    {'ref': 'story:21', 'entryEvidence': {'facts': {'asked': True}}},
                ]}
                archive = {'story.rpy': dedent(text).strip().splitlines()}
                trial = SuccessorSearch(search)
                trial.refine([row], archive, ())
                self.assertEqual('scriptEvidence' in row['stops'][0], enabled)
                row['stops'][0].pop('scriptEvidence', None)
                archive['screen.rpy'] = ['action SetVariable("asked", False)']
                trial.refine([row], archive, ())
                self.assertNotIn('scriptEvidence', row['stops'][0])

    def test_successor_uses_the_value_written_by_the_selected_choice(self):
        story = """
            default turns = 0
            default threshold = 1
            default route = "outside"
            label start:
                menu:
                    "再来一次":
                        $ turns += 1
                        jump start
                    "决定去向" if turns >= threshold:
                        $ route = {destination}
                        if route == "inside":
                            jump inside
                        jump outside
            label inside:
                return
            label outside:
                return
        """
        for value in ('"outside"', '"inside"', 'external'):
            with self.subTest(value=value):
                text = dedent(story.format(destination=value)).strip()
                search = setup(text, stages=('inside', 'outside'))
                choice, = (ref for ref in search.flow.choices if 'turns' in search.flow.dependencies([ref]))
                item = {'ref': search.flow.labels['inside'], 'entryEvidence': {'facts': {}}}
                row = {'choice': choice, 'stops': [item]}
                archive = {'story.rpy': text.splitlines()}
                trial = SuccessorSearch(search)
                trial.refine([row], archive, ())
                if value == '"outside"':
                    self.assertIn('scriptEvidence', item)
                    proof = item.pop('scriptEvidence')
                    self.assertEqual(proof['fields'], [])
                    self.assertIn('route', proof['afterChoiceFields'])
                    archive['screen.rpy'] = ['action SetVariable("route", "inside")']
                    trial.refine([row], archive, ())
                self.assertNotIn('scriptEvidence', item)

    def test_entry_scope_tracks_correlated_assignments_from_the_opening(self):
        text = dedent("""
            default opened = False
            default ready = False
            label start:
                menu:
                    "开门":
                        $ opened = True
                        $ ready = True
                        jump gate
                    "经过":
                        jump gate
            label gate:
                if opened:
                    jump room
                return
            label room:
                menu:
                    "进入":
                        if ready:
                            return
                        jump outside
            label outside:
                return
        """).strip()
        search = setup(text, stages=('outside',))
        flow = search.flow
        menu, = flow.arcs[flow.labels['room']]
        choice, = flow.arcs[menu]
        stop = {'ref': flow.labels['outside'], 'alternative': 'entry',
                'entryEvidence': {'entries': {'room': 1}, 'facts': {'ready': True}}}
        rows = [{'choice': choice, 'stops': [stop]}]
        archive = {'story.rpy': text.splitlines()}
        scope = {'entries': ['room'], 'fields': ['opened', 'ready']}
        trial = SuccessorSearch(search)
        trial.refine(rows, archive, [dict(scope, entries=['other'])])
        self.assertNotIn('scriptEvidence', stop)
        trial.refine(rows, {**archive, 'screen.rpy': ['action SetVariable("opened", True)']}, [scope])
        self.assertNotIn('scriptEvidence', stop)
        trial.refine(rows, {**archive, 'screen.rpy': ['action SetVariable("opened", True)']}, (),
                     opening_scopes=[scope])
        self.assertNotIn('scriptEvidence', stop)
        other = dict(stop)
        trial.refine([{'choice': choice, 'stops': [other]}], archive, (), opening_scopes=[scope])
        self.assertEqual(other['alternative'], 'condition')
        self.assertEqual(other['scriptEvidence']['cases'], [{'opened': True, 'ready': True}])
        trial.refine(rows, archive, [scope])
        self.assertEqual(stop['alternative'], 'condition')
        self.assertEqual(stop['scriptEvidence']['cases'], [{'opened': True, 'ready': True}])

    def test_countdown_carries_through_repeated_visits_to_the_same_menu(self):
        search = setup("""
            default times = 0
            label start:
                label room:
                menu:
                    "继续":
                        $ times += 1
                        jump room
                    "回答":
                        if times >= 3:
                            jump finish
                        jump pause
            label pause:
                menu:
                    "停下":
                        return
            label finish:
                menu:
                    "结束":
                        return
        """, web=('story:5', 'story:8'))
        self.assertEqual(set(search.results['story:8']), {'story:13'})
        SuccessorSearch(search).expand()
        self.assertEqual(set(search.results['story:8']), {'story:13', 'story:17'})
        row = search.results['story:8']['story:17']
        self.assertEqual(row['prefix'], ('story:5',) * 3)
        self.assertEqual(row['coverage'], 'operation')

    def test_history_is_replayed_and_web_coverage_requires_every_choice(self):
        search = setup("""
            default seen = False
            label start:
                menu:
                    "回到开局":
                        $ seen = True
                        jump restart
                    "前往小屋":
                        jump cabin
            label restart:
                jump start
            label cabin:
                menu:
                    "开门":
                        if seen:
                            jump outside
                        jump inside
            label inside:
                menu:
                    "坐下":
                        return
            label outside:
                menu:
                    "离开":
                        return
        """, stages=('restart', 'cabin'), web=('story:13',))
        self.assertEqual(set(search.results['story:13']), {'story:18'})
        SuccessorSearch(search).expand(histories=[('story:4',)])
        row = search.results['story:13']['story:22']
        self.assertEqual(row['prefix'], ('story:4', 'story:7'))
        self.assertEqual(row['coverage'], 'prefix')

    def test_incomplete_history_does_not_supply_a_stop(self):
        search = setup("""
            default key = False
            label start:
                menu:
                    "取得钥匙" if unknown:
                        $ key = True
                        jump start
                    "试锁":
                        if key:
                            jump unlocked
                        jump locked
            label unlocked:
                menu:
                    "进入":
                        return
            label locked:
                menu:
                    "等待":
                        return
        """)
        SuccessorSearch(search).expand(histories=[('story:4',)])
        self.assertEqual(set(search.results['story:7']), {'story:16'})


if __name__ == '__main__':
    unittest.main()
