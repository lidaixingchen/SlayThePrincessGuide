"""路线图双向核对的最小脚本用例。"""

from pathlib import Path
import sys
from textwrap import dedent
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))

from audit_routes import ChapterFlow, inspect, exit_status
from route_scripts import ScriptFlow


MAPPING = {
    'stages': {'root': ['start']}, 'entrances': {}, 'chapters': {'end': 'next_chapter'},
    'exclude': {}, 'operations': {}, 'scenes': {},
}


def script(text):
    return ScriptFlow({'story': dedent(text).strip().splitlines()})


def select(model, states, ref):
    return model.advance(states, (ref,), frozenset())


class ChapterTests(unittest.TestCase):
    def test_direct_proof_replays_the_arrival_with_its_own_choices_and_grants(self):
        flow = script('''
            default armed = False
            label start:
                menu:
                    "空手":
                        jump house
                    "拿刀":
                        $ armed = True
                        jump house
            label house:
                menu:
                    "进门" if armed:
                        $ achievement.grant("ACH_DOOR")
                        jump next_chapter
            label next_chapter:
                return
        ''')
        unarmed, armed, enter = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
        vertices = [{'id': name} for name in ('house', 'open', 'end')]
        trail = {'entry': ['house'], 'start': 0, 'path': [1, 2], 'forks': [], 'end': 2,
                 'cycle': False, 'unknown': [], 'conditions': {}, 'stop': ['next_chapter']}
        mapping = {**MAPPING, 'chapters': {'house': 'house', 'end': 'next_chapter'},
                   'operations': {'open': enter}}
        report = {'rows': [], 'trails': [trail]}
        result = inspect(flow, mapping, report, vertices, [[unarmed], [armed]], observe=('armed',))
        evidence, = result['bindings']
        self.assertEqual(evidence['status'], 'matched')
        self.assertEqual(evidence['prefix'], [armed])
        self.assertEqual(evidence['grants'], ['ACH_DOOR'])
        self.assertEqual(evidence['choices'], (enter,))
        self.assertTrue(evidence['values']['armed'])
        failed = inspect(flow, mapping, report, vertices, [[unarmed]], observe=('armed',))
        self.assertNotEqual(failed['bindings'][0]['status'], 'matched')

    def test_required_menu_groups_routes_at_first_missing_step(self):
        flow = script('''
            label start:
                menu:
                    "出门":
                        jump door
            label door:
                menu:
                    "敲门":
                        jump hall
                    "叫喊":
                        jump hall
            label hall:
                menu:
                    "左转":
                        jump next_chapter
                    "右转":
                        jump next_chapter
            label next_chapter:
                return
        ''')
        depart, knock, shout, left, right = sorted(flow.choices, key=lambda ref: int(ref.split(':')[1]))
        vertices = [{'id': name} for name in ('root', 'depart', 'hall', 'left', 'right', 'end')]
        paths = ([1, 3, 5], [1, 4, 5])
        rows = [{'point': 0, 'options': [{'point': 1, 'script': [depart]}]},
                {'point': 1, 'options': [{'point': n, 'script': [ref]}
                                         for n, ref in ((3, left), (4, right))]}]
        trails = [{'start': 0, 'entry': ['start'], 'path': path, 'end': 5, 'stop': ['next_chapter'],
                   'forks': [[0, 1], [1, path[1]]], 'cycle': False, 'unknown': [], 'conditions': {}}
                  for path in paths]
        mapping = {**MAPPING, 'operations': {'depart': depart, 'left': left, 'right': right}}
        result = inspect(flow, mapping, {'rows': rows, 'trails': trails}, vertices)
        issue, = [item for item in result['issues'] if item['kind'] == '必选缺步']
        self.assertTrue(issue['blocking'])
        self.assertEqual((issue['id'], issue['count']), ('depart', len(paths)))
        self.assertEqual(set(issue['target']), {knock, shout})

    def test_partial_transfer_preserves_menu_and_restart_stops(self):
        flow = script('''
            default ready = False
            label start:
                menu:
                    "尝试离开":
                        if ready:
                            jump next_chapter
                        elif abandon:
                            $ renpy.full_restart()
                        else:
                            jump look
            label look:
                menu:
                    "回去":
                        jump start
            label next_chapter:
                return
        ''')
        result = inspect(flow, MAPPING, {'rows': [], 'trails': []}, [])
        attempt = next(item for item in result['reverse'] if item['partialChapter'])
        self.assertEqual({stop['kind'] for stop in attempt['stops']}, {'chapter', 'menu', 'restart'})
        self.assertFalse(result['issues'])
        self.assertFalse(result['direct'])

    def test_reverse_simulates_ending_and_keeps_state_and_awards_separate(self):
        flow = script('''
            label start:
                menu:
                    "第一种说法":
                        $ final_ending = "leave"
                        jump credits
                    "第二种说法":
                        $ final_ending = "leave"
                        jump credits
                    "另拿纪念品":
                        $ final_ending = "leave"
                        $ achievement.grant("ACH_MEMORY")
                        jump credits
                    "留下":
                        $ final_ending = "stay"
                        jump credits
                    "保留旧状态":
                        jump credits
            label credits:
                return
        ''')
        result = inspect(flow, MAPPING, {'rows': [], 'trails': []}, [])
        stop, = [stop for item in result['reverse'] for stop in item['stops'] if stop['status'] == 'conditional']
        self.assertIsNone(stop['values'].get('final_ending'))
        self.assertEqual(len(result['outcomeGroups']), 3)
        shared = next(group for group in result['outcomeGroups'] if len(group['choices']) == 2)
        self.assertEqual((shared['kind'], shared['values'], shared['grants']), ('ending', {'final_ending': 'leave'}, ()))
        award = next(group for group in result['outcomeGroups'] if group['grants'])
        self.assertEqual(award['grants'], ('ACH_MEMORY',))

    def test_unresolved_script_references_are_reported_apart_from_route_conflicts(self):
        flow = script('''
            label start:
                return
            label next_chapter:
                return
        ''')
        mapping = {**MAPPING, 'operations': {'start': 'story:999'},
                   'chapters': {**MAPPING['chapters'], 'old': 'old_entry'}}
        trail = {'start': 0, 'entry': ['old_entry'], 'path': [1], 'end': 1, 'stop': ['next_chapter'],
                 'forks': [], 'cycle': False, 'unknown': [], 'conditions': {}}
        result = inspect(flow, mapping, {'rows': [], 'trails': [trail]}, [{'id': 'old'}, {'id': 'end'}])
        self.assertEqual({item['ref'] for item in result['anchorIssues']}, {'story:999', 'old_entry'})
        self.assertEqual(result['summary']['待定位入口或停点'], 1)
        self.assertEqual(exit_status(result, strict=True), 0)

    def test_correlated_facts_survive_menu_join(self):
        for guard, blocked in (('x and y', True), ('x == y', True), ('x and not y', False)):
            with self.subTest(guard=guard):
                flow = script(f"""
                    label start:
                        menu:
                            "左":
                                $ x = True
                                $ y = False
                            "右":
                                $ x = False
                                $ y = True
                        menu:
                            "到门口":
                                jump door
                    label door:
                        menu:
                            "进门" if {guard}:
                                jump next_chapter
                    label next_chapter:
                        return
                """)
                _, _, approach, enter = sorted(flow.choices, key=lambda ref: int(ref.split(':')[1]))
                rows = [{'point': 0, 'options': [{'point': 1, 'script': [approach]}]},
                        {'point': 1, 'options': [{'point': 2, 'script': [enter]}]}]
                trail = {'entry': ['start'], 'start': 0, 'path': [1, 2, 3], 'forks': [[0, 1], [1, 2]],
                         'cycle': False, 'unknown': [], 'conditions': {}, 'end': 3, 'stop': ['next_chapter']}
                mapping = {**MAPPING, 'operations': {'door': approach, 'enter': enter}}
                vertices = [{'id': name} for name in ('root', 'door', 'enter', 'end')]
                result = inspect(flow, mapping, {'rows': rows, 'trails': [trail]}, vertices)
                conflicts = [(item['kind'], item['id']) for item in result['issues']]
                self.assertEqual(conflicts, [('顺序冲突', 'enter')] if blocked else [])
                self.assertEqual(exit_status(result, strict=True), int(blocked))
                self.assertEqual(exit_status(result, strict=False), 0)

    def test_join_preserves_the_selected_branch(self):
        flow = script("""
            label start:
                menu:
                    "拿刀":
                        $ armed = True
                    "空手":
                        $ armed = False
                menu:
                    "走到门前":
                        jump door
            label door:
                menu:
                    "空手开门" if not armed:
                        jump next_chapter
            label next_chapter:
                return
        """)
        model = ChapterFlow(flow, MAPPING)
        armed, empty, door, open_door = sorted(flow.choices, key=lambda s: int(s.split(':')[1]))
        start = ((flow.labels['start'], ()),)
        for first, possible in ((armed, False), (empty, True)):
            with self.subTest(first=first):
                picked = select(model, start, first)
                reached = select(model, picked, door)
                self.assertEqual(bool(select(model, reached, open_door)), possible)
        # 未指定第一次选择时，两种状态汇合，不能据其中任意一种排除另一种。
        self.assertTrue(select(model, select(model, start, door), open_door))

    def test_entry_defaults_and_excluded_choices(self):
        flow = script("""
            default taken = True
            label start:
                menu:
                    "仍可拿刀" if not taken:
                        jump next_chapter
            label next_chapter:
                return
        """)
        model = ChapterFlow(flow, MAPPING)
        start = ((flow.labels['start'], ()),)
        option, = flow.choices
        self.assertTrue(select(model, start, option))
        self.assertFalse(model.advance(start, (flow.labels['next_chapter'],), frozenset({option})))
        self.assertTrue(flow.defaults['taken'])

    def test_menu_loop_and_chapter_boundary(self):
        flow = script("""
            label start:
                menu:
                    "继续追问":
                        jump start
                    "离开":
                        jump next_chapter
            label next_chapter:
                menu:
                    "折返":
                        jump start
        """)
        model = ChapterFlow(flow, MAPPING)
        again, leave, back = sorted(flow.choices, key=lambda s: int(s.split(':')[1]))
        self.assertFalse(model.direct_chapters(again))
        self.assertEqual(model.direct_chapters(leave), (flow.labels['next_chapter'],))
        self.assertFalse(select(model, ((leave, ()),), back))

    def test_possible_return_prevents_guaranteed_transfer(self):
        flow = script("""
            label start:
                menu:
                    "尝试离开":
                        if ready:
                            jump next_chapter
                        else:
                            return
            label next_chapter:
                return
        """)
        model = ChapterFlow(flow, MAPPING)
        option, = flow.choices
        self.assertFalse(model.direct_chapters(option))

    def test_sink_and_sibling_have_independent_witnesses(self):
        flow = script("""
            label start:
                menu:
                    "回答":
                        jump next_chapter
                    "沉默":
                        jump next_chapter
            label next_chapter:
                return
        """)
        reply, silence = sorted(flow.choices)
        mapping = {**MAPPING, 'operations': {'reply': reply}}
        report = {
            'rows': [{'point': 0, 'options': [{'point': 1, 'script': [reply]}]}],
            'trails': [{'entry': ['start'], 'start': 0, 'path': [1], 'forks': [[0, 1]],
                        'cycle': False, 'unknown': [], 'conditions': {}, 'end': 1}],
        }
        result = inspect(flow, mapping, report, [{'id': 'root'}, {'id': 'reply'}])
        issue, = result['issues']
        self.assertEqual(issue['kind'], '进章断点')
        self.assertEqual(issue['witness']['arrival'], 'next_chapter')
        self.assertEqual(issue['witness']['choices'], (reply,))
        sibling, = result['siblings']
        self.assertEqual(sibling['choices'], (silence,))
        self.assertEqual(sibling['arrival'], 'next_chapter')

    def test_direct_entry_requires_an_executable_map_action(self):
        flow = script("""
            label start:
                menu:
                    "进章":
                        jump next_chapter
            label next_chapter:
                return
        """)
        option, = flow.choices
        vertices = [{'id': name} for name in ('root', 'enter', 'end')]
        trail = {'entry': ['start'], 'start': 0, 'path': [1, 2], 'forks': [], 'end': 2,
                 'cycle': False, 'unknown': [], 'conditions': {}, 'stop': ['next_chapter']}
        for kind, paths, expected in (
            ('operations', [], 'orphan'),
            ('scenes', [trail], 'scene'),
            ('operations', [trail], 'matched'),
        ):
            with self.subTest(binding=kind, expected=expected):
                mapping = {**MAPPING, kind: {'enter': option}}
                result = inspect(flow, mapping, {'rows': [], 'trails': paths}, vertices)
                evidence, = result['bindings']
                self.assertEqual((evidence['choice'], evidence['status']), (option, expected))
                self.assertEqual(exit_status(result, strict=True), int(expected == 'orphan'))

    def test_direct_action_stays_at_its_map_position(self):
        flow = script("""
            label start:
                menu:
                    "准备":
                        jump door
            label door:
                menu:
                    "进门":
                        jump next_chapter
            label next_chapter:
                return
        """)
        prepare, enter = sorted(flow.choices)
        vertices = [{'id': name} for name in ('root', 'prepare', 'enter', 'end')]
        mapping = {**MAPPING, 'operations': {'prepare': prepare, 'enter': enter}}
        for path, expected in (([1, 2, 3], 'matched'), ([2, 1, 3], 'blocked')):
            with self.subTest(path=path):
                source = 0 if path[0] == 1 else 2
                rows = [{'point': source, 'options': [{'point': 1, 'script': [prepare]}]}]
                trail = {'entry': ['start'], 'start': 0, 'path': path, 'forks': [[source, 1]], 'end': 3,
                         'cycle': False, 'unknown': [], 'conditions': {}, 'stop': ['next_chapter']}
                result = inspect(flow, mapping, {'rows': rows, 'trails': [trail]}, vertices)
                evidence, = result['bindings']
                self.assertEqual(evidence['status'], expected)

    def test_repeated_action_can_transfer_on_its_last_visit(self):
        flow = script("""
            label start:
                menu:
                    "起身":
                        jump repeat
            label repeat:
                menu:
                    "再起身":
                        jump next_chapter
            label next_chapter:
                return
        """)
        first, final = sorted(flow.choices)
        mapping = {**MAPPING, 'operations': {'rise': [first, final]}}
        vertices = [{'id': name} for name in ('root', 'rise', 'end')]
        rows = [{'point': 0, 'options': [{'point': 1, 'script': [first, final]}]}]
        trail = {'entry': ['start'], 'start': 0, 'path': [1, 0, 1, 2], 'forks': [[0, 1], [0, 1]],
                 'cycle': False, 'unknown': [], 'conditions': {}, 'end': 2, 'stop': ['next_chapter']}
        result = inspect(flow, mapping, {'rows': rows, 'trails': [trail]}, vertices)
        evidence, = result['bindings']
        self.assertEqual(evidence['status'], 'matched')
        self.assertEqual(evidence['choices'], (first, final))

    def test_menu_without_map_bindings(self):
        flow = script("""
            label start:
                menu:
                    "同行":
                        jump next_chapter
            label next_chapter:
                return
        """)
        result = inspect(flow, MAPPING, {'rows': [], 'trails': []}, [])
        item, = result['independent']
        self.assertEqual(item['arrival'], 'next_chapter')
        self.assertEqual(set(item['choices']), flow.choices)
        self.assertFalse(result['siblings'])

    def test_voice_effect_is_checked_for_each_arrival(self):
        flow = script("""
            label start:
                menu:
                    "带路":
                        $ trait_guide = True
                        jump next_chapter
                    "跟随":
                        $ trait_guide = True
                        jump next_chapter
            label next_chapter:
                if trait_guide:
                    return
                return
        """)
        options = sorted(flow.choices)
        rows = [{'point': 0, 'options': [{'point': i, 'script': [ref]}
                                         for i, ref in enumerate(options, 1)]}]
        trails = [{'entry': ['start'], 'start': 0, 'path': [point, 3], 'forks': [[0, point]],
                   'cycle': False, 'unknown': [], 'conditions': facts, 'end': 3, 'stop': ['next_chapter']}
                  for point, facts in enumerate(({'guideVoice': 'guide'}, {}), 1)]
        vertices = [{'id': key} for key in ('root', 'first', 'second', 'end')]
        mapping = {**MAPPING, 'operations': dict(zip(('first', 'second'), options))}
        result = inspect(flow, mapping, {'rows': rows, 'trails': trails}, vertices)
        issue, = result['issues']
        self.assertEqual(issue['kind'], '声音传递')
        self.assertEqual(issue['count'], 1)
        self.assertEqual(issue['witness']['choices'], (options[-1],))
        self.assertEqual(issue['witness']['voices'], ['trait_guide'])
