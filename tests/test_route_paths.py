"""按各自地图前缀生成可供网页独立逐步重放的证据。"""

from collections import Counter
from pathlib import Path
import sys
from textwrap import dedent
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))

from audit_routes import ChapterFlow, path_issues
from route_bindings import binding_issues, project_bindings
from route_paths import Arrival, MapPaths, check_trail_replays, explicit_steps, settlement_targets
from route_scripts import ScriptFlow
from verify_routes import ROOT, data, read


def story(script):
    flow = ScriptFlow({'story': dedent(script).strip().splitlines()})
    return flow, sorted(flow.choices, key=lambda ref: int(ref.split(':')[1]))


class PrefixTests(unittest.TestCase):
    def test_each_screened_trail_replays_its_history_choices_and_observed_values(self):
        flow, (prior, proceed, finish) = story("""
            default ready = False
            label start:
                $ hero = True
                menu:
                    "重开":
                        $ ready = True
                        jump start
                    "继续" if ready:
                        jump room
            label room:
                menu:
                    "结束":
                        jump destination
            label destination:
                return
        """)
        vertices = [{'id': 'a'}, {'id': 'b'}]
        trail = {'start': 0, 'path': [1], 'prefix': ['route'], 'identity': {'history': 'later'},
                 'unknown': ['ready']}
        witness = {'status': 'expanded', 'previousRun': [prior], 'prefix': [proceed], 'choices': [finish],
                   'stop': 'destination', 'values': {'ready': True, 'hero': True}}
        row = {'start': 'a', 'path': ['b'], 'mapPrefix': ['route'], 'history': 'later', 'witness': witness}
        result = {'paths': [row], 'settlements': [], 'finales': [], 'stageTrails': []}
        proof = check_trail_replays(flow, [trail], vertices, result)
        self.assertEqual(proof['issues'], [])
        self.assertEqual(proof['replayed'], 1)
        self.assertEqual(proof['screened']['replayed'], 1)
        self.assertEqual(row['initialConditions'], ['ready'])
        for change in ({'previousRun': []}, {'choices': []}, {'stop': 'room'},
                       {'values': {'hero': False}}, {'values': {'ready': 1}}):
            with self.subTest(change=change):
                row['witness'] = {**witness, **change}
                proof = check_trail_replays(flow, [trail], vertices, result)
                self.assertTrue(proof['issues'])
                self.assertEqual(proof['replayed'], 0)
        row['witness'] = witness
        for records in ([], [row, row], [dict(row, history='opening')], [dict(row, mapPrefix=['elsewhere'])]):
            with self.subTest(records=len(records)):
                result['paths'] = records
                self.assertTrue(check_trail_replays(flow, [trail], vertices, result)['issues'])

    def test_stage_trail_requires_a_linked_event_case_of_its_own(self):
        flow, _ = story("""
            label start:
                return
        """)
        vertices = [{'id': 'a'}, {'id': 'b'}]
        trail = {'start': 0, 'path': [1], 'unknown': ['returns']}
        stage = {'positions': ['a', 'b'], 'stage': 'leave', 'cases': ['last'], 'event': 'ending'}
        result = {'paths': [], 'settlements': [], 'finales': [], 'stageTrails': [stage]}
        proof = check_trail_replays(flow, [trail], vertices, result)
        self.assertEqual(proof['issues'], [])
        self.assertEqual(proof['screened']['stages'], 1)
        stage['cases'] = []
        self.assertTrue(check_trail_replays(flow, [trail], vertices, result)['issues'])

    def test_existing_choice_requires_its_own_script_menu(self):
        flow, (first, later) = story("""
            label start:
                menu:
                    "同样的回答":
                        jump next_scene
            label next_scene:
                menu:
                    "同样的回答":
                        return
        """)
        first_menu, = flow.reverse[first]
        later_menu, = flow.reverse[later]
        action = {'id': 'answer', 'from': 'point', 'menu': first_menu, 'options': [first]}
        links = {'operations': {'point': [action]}}
        self.assertEqual(list(binding_issues(flow, links, {'point'})), [])

        action['menu'] = later_menu
        self.assertIn(first, flow.choices)
        self.assertEqual(list(binding_issues(flow, links, {'point'})), [
            {'kind': 'option', 'id': 'point', 'ref': first, 'menu': later_menu},
        ])

    def test_all_outcomes_and_leave_sites_belong_to_a_map_destination(self):
        links = read(ROOT / 'tools' / 'route-links.json')
        declarations = links['settlements']
        vertices = {v['id']: v['key'] for v in data('chart')['vertices']}
        outcomes = {r['id']: r['key'] for r in data('outcomes')}
        sites = data('conditional-menus')['emptyReturn']['sites']
        assigned = Counter()
        leave = set()
        for position, target in declarations.items():
            chapter = vertices[position]
            if 'leave' in target:
                self.assertEqual(chapter, target['leave'])
                leave.add(chapter)
            for key in target.get('outcomes', []):
                self.assertEqual(chapter, outcomes[key])
                assigned[key] += 1
        self.assertEqual(assigned, Counter(outcomes.keys()))
        self.assertEqual(leave, {s['chapter'] for s in sites})
        self.assertNotIn('settlements', project_bindings(links, collection=True))

    def test_missing_and_unreachable_settlements_block_the_audit(self):
        record = {'start': 'entry', 'end': 'unknown', 'witness': {'status': 'unmapped'}}
        issues = list(path_issues({'paths': [], 'settlements': [record], 'finales': []}, {'heart': {}}, {}))
        self.assertEqual([(issue['kind'], issue['case']) for issue in issues],
                         [('结算实证', 0), ('结算图元', 'heart')])

    def test_delivery_checks_both_the_vessel_and_its_outcome(self):
        flow, (escape, submit) = story("""
            label start:
                menu:
                    "离开":
                        $ current_princess = "cage"
                        $ cage_end = "free"
                        jump mirror_start
                    "留下":
                        $ current_princess = "cage"
                        $ cage_end = "stuck"
                        jump mirror_sort
            label mirror_start:
                return
            label mirror_sort:
                return
        """)
        mapping = {'stages': {'root': ['start']}, 'entrances': {}, 'exclude': {}, 'chapters': {},
                   'operations': {'free': escape, 'stuck': submit}, 'catalog': dict.fromkeys(flow.choices)}
        model = ChapterFlow(flow, mapping, observe=('current_princess', 'cage_end'))
        vertices = [{'id': key} for key in ('root', 'free', 'stuck', 'heart')]
        trail = {'entry': ['start'], 'start': 0, 'path': [1, 3], 'end': 3,
                 'prefix': ['root'], 'identity': {'history': 'opening'}}
        outcomes = [{'id': 'release', 'state': 'cage', 'flag': 'cage_end', 'value': 'free'},
                    {'id': 'remain', 'state': 'cage', 'flag': 'cage_end', 'value': 'stuck'},
                    {'id': 'other', 'state': 'other', 'flag': '', 'value': 'free'}]
        declarations = {'open': {'outcomes': ['release']}, 'closed': {'outcomes': ['remain']},
                        'other': {'outcomes': ['other']}}
        targets = settlement_targets(declarations, outcomes, [])
        paths = MapPaths(model, mapping, vertices, [trail])
        self.assertEqual(paths.settle(trail, targets['open'])['status'], 'exact')
        self.assertEqual(paths.settle(trail, targets['other'])['status'], 'different')
        wrong = paths.settle(trail, targets['closed'])
        self.assertEqual(wrong['status'], 'different')
        self.assertEqual(wrong['difference']['actual']['cage_end'], 'free')
        stuck = paths.settle(dict(trail, path=[2, 3]), targets['closed'])
        self.assertEqual((stuck['status'], stuck['stop']), ('exact', 'mirror_sort'))
        self.assertEqual(paths.settle(trail, None)['status'], 'unmapped')

    def test_empty_return_stops_at_the_selected_leave_event(self):
        flow, (leave, bypass) = story("""
            label start:
                menu:
                    "离开":
                        jump flee_join
                    "绕行":
                        jump flee_join
            label flee_join:
                jump caught_start
            label caught_start:
                return
        """)
        mapping = {'stages': {'root': ['start']}, 'entrances': {}, 'exclude': {}, 'chapters': {},
                   'operations': {'leave': leave, 'bypass': bypass}, 'catalog': dict.fromkeys(flow.choices)}
        vertices = [{'id': key} for key in ('root', 'leave', 'bypass', 'empty')]
        trail = {'entry': ['start'], 'start': 0, 'path': [1, 3], 'end': 3,
                 'prefix': ['root'], 'identity': {'history': 'opening'}}
        paths = MapPaths(ChapterFlow(flow, mapping), mapping, vertices, [trail])
        site = {'chapter': 'grey', 'leave': [leave], 'success': 'flee_join'}
        target = settlement_targets({'empty': {'leave': 'grey'}}, [], [site])['empty']
        result = paths.settle(trail, target)
        self.assertEqual((result['status'], result['kind'], result['stop']), ('exact', 'stage', 'flee_join'))
        self.assertEqual(paths.settle(dict(trail, path=[2, 3]), target)['status'], 'different')

    def test_shared_description_keeps_the_specific_operation_and_preserves_repeats(self):
        flow, (first, second, repeat) = story("""
            label start:
                jump pledge
            label pledge:
                menu:
                    "效忠":
                        jump end
                    "另一种效忠":
                        jump end
                    "再次考虑":
                        jump pledge
            label end:
                return
        """)
        vertices = [{'id': key} for key in ('pledge', 'description', 'again')]
        mapping = {'stages': {}, 'entrances': {}, 'chapters': {}, 'operations': {
            'pledge': first, 'description': (first, second), 'again': repeat}}
        model = ChapterFlow(flow, mapping)

        def steps(*points):
            return explicit_steps(model, {'path': points}, mapping, vertices)[0]

        self.assertEqual(steps(0, 1), [(0, 0, (first,))])
        self.assertEqual(steps(1, 0), [(1, 0, (first,))])
        self.assertEqual(steps(0, 0), [(0, 0, (first,)), (1, 0, (first,))])
        self.assertEqual(steps(2, 2), [(0, 2, (repeat,)), (1, 2, (repeat,))])

    def test_joined_ending_consumes_the_action_only_from_its_own_menu(self):
        flow, (direct, reply) = story("""
            label start:
                menu:
                    "一起离开":
                        jump credits
                    "交锋后离开":
                        jump credits
            label credits:
                return
        """)
        vertices = [{'id': key} for key in ('start', 'fight', 'ending')]
        links = {'stages': {'start': ['start']}, 'entrances': {}, 'chapters': {}, 'checkpoints': {},
                 'scenes': {}, 'operations': {}}
        for point, origin, choice in [('ending', 'start', direct), ('fight', 'start', reply)]:
            links['operations'][point] = [{'id': point, 'from': origin, 'role': 'branch', 'options': [choice],
                                          'menu': 'story:2', 'origin': 'finale'}]
        mapping = project_bindings(links)
        model = ChapterFlow(flow, mapping)
        for path, expected in [([2], direct), ([1, 2], reply)]:
            groups, _ = explicit_steps(model, {'start': 0, 'path': path}, mapping, vertices)
            self.assertEqual([refs for _, _, refs in groups], [(expected,)])

    def test_repeated_operations_keep_the_menu_that_started_each_series(self):
        flow, (dig, ask) = story("""
            label start:
                menu:
                    "挖掘":
                        jump start
                    "追问":
                        jump start
        """)
        vertices = [{'id': key} for key in ('menu', 'action', 'other', 'bypass')]
        links = {'stages': {'menu': ['start']}, 'entrances': {}, 'chapters': {}, 'checkpoints': {},
                 'scenes': {}, 'operations': {'action': [
                     {'id': origin, 'from': origin, 'role': 'route', 'options': [choice],
                      'menu': 'story:2', 'origin': 'entry'} for origin, choice in [('menu', dig), ('other', ask)]
                 ]}}
        mapping = project_bindings(links)
        model = ChapterFlow(flow, mapping)
        trail = {'start': 0, 'path': [1, 1, 2, 1, 1, 1, 3, 1, 1]}
        groups, _ = explicit_steps(model, trail, mapping, vertices)
        self.assertEqual([(i, choices) for i, _, choices in groups], [
            (0, (dig,)), (1, (dig,)), (3, (ask,)), (4, (ask,)), (5, (ask,)),
        ])

    def test_first_visit_is_consumed_only_at_the_script_assignment(self):
        flow, (enter, _) = story("""
            default wild_encountered = False
            default cage_encountered = False
            label start:
                menu:
                    "第一次进入" if not wild_encountered:
                        jump wild_start
            label wild_start:
                $ wild_encountered = True
                $ cage_encountered = True
                menu:
                    "继续":
                        return
        """)
        mapping = {'stages': {'root': ['start']}, 'entrances': {}, 'exclude': {},
                   'chapters': {'wild': 'wild_start'}, 'operations': {'enter': enter},
                   'catalog': dict.fromkeys(flow.choices)}
        model = ChapterFlow(flow, mapping)
        vertices = [{'id': key} for key in ('root', 'enter', 'wild')]
        arrival = {'wildEncountered': True, 'cageEncountered': True}
        trail = {'entry': ['start'], 'start': 0, 'path': [1, 2], 'end': 2, 'prefix': ['root'],
                 'identity': {'history': 'opening'}, 'stop': ['wild_start'], 'conditions': arrival}
        rules = {'enter': {'requires': [{'name': 'wildEncountered', 'value': False}]},
                 'wild': {'set': arrival}}
        paths = MapPaths(model, mapping, vertices, [trail], rules=rules)
        result = paths.check(trail)
        self.assertEqual(result['status'], 'exact')
        self.assertTrue(result['arrival']['values']['wild_encountered'])
        self.assertTrue(result['arrival']['values']['cage_encountered'])
        changed = paths.check(dict(trail, conditions={'wildEncountered': False}))
        self.assertEqual(changed['status'], 'different')

    def test_map_checks_the_transfer_and_the_new_chapters_first_menu_separately(self):
        flow, (take, _) = story("""
            default blade_held = False
            default trait_skeptic = False
            default trait_broken = False
            default locked = False
            label start:
                menu:
                    "拿刀":
                        $ blade_held = True
                        $ locked = True
                        jump next_chapter
            label next_chapter:
                $ blade_held = False
                $ trait_skeptic = True
                menu:
                    "继续":
                        return
        """)
        model_map = {'stages': {'root': ['start']}, 'entrances': {}, 'exclude': {},
                     'chapters': {'end': 'next_chapter'}, 'operations': {'take': take},
                     'catalog': dict.fromkeys(flow.choices)}
        model = ChapterFlow(flow, model_map, observe=('locked',))
        vertices = [{'id': key} for key in ('root', 'take', 'end')]
        trail = {'entry': ['start'], 'start': 0, 'path': [1, 2], 'end': 2, 'prefix': ['root'],
                 'identity': {'history': 'opening'}, 'stop': ['next_chapter']}
        rules = {'end': {'set': {'blade': False}}, 'take': {'set': {'denVoice': 'skeptic'}}}
        paths = MapPaths(model, model_map, vertices, [trail], rules=rules)
        expected = {'blade': False, 'locked': True, 'denVoice': 'skeptic'}
        result = paths.check(dict(trail, conditions=expected))
        self.assertEqual(result['status'], 'exact')
        self.assertTrue(result['values']['blade_held'])
        self.assertFalse(result['arrival']['values']['blade_held'])
        for field, wrong in [('blade', True), ('locked', False), ('denVoice', 'broken'), ('denVoice', 'none')]:
            with self.subTest(field=field):
                changed = paths.check(dict(trail, conditions={**expected, field: wrong}))
                self.assertEqual(changed['status'], 'different')
                self.assertEqual(changed['difference']['field'], field)
        rules['root'] = {'set': {'thornVoice': 'smitten'}}
        unknown = MapPaths(model, model_map, vertices, [trail], rules=rules).check(
            dict(trail, conditions={'thornVoice': 'none'}))
        self.assertEqual(unknown['status'], 'conditional')
        self.assertEqual(unknown['reason'], 'trait_smitten')

    def test_same_chapter_uses_only_the_selected_arrival(self):
        flow, (empty, armed, ask, enter) = story("""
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
                    "敲门":
                        $ achievement.grant("ACH_KNOCK")
                        jump hall
            label hall:
                menu:
                    "进门" if armed:
                        jump next_chapter
            label next_chapter:
                return
        """)
        vertices = [{'id': key} for key in ('root', 'empty', 'armed', 'house', 'enter', 'end')]
        start = {'entry': ['start'], 'start': 0}
        house = {'entry': ['house'], 'start': 3, 'path': [4, 5], 'end': 5,
                 'identity': {'history': 'opening'}, 'stop': ['next_chapter']}
        handlers = {'empty': empty, 'armed': armed, 'enter': enter}
        mapping = {'stages': {'root': ['start']}, 'entrances': {}, 'exclude': {},
                   'chapters': {'house': 'house', 'end': 'next_chapter'},
                   'operations': handlers, 'catalog': dict.fromkeys(flow.choices)}
        for site, option in handlers.items():
            mapping['catalog'][option] = [dict(position=site, operationId='op-' + site)]
        model = ChapterFlow(flow, mapping, [[armed]], observe=('armed',))
        paths = MapPaths(model, mapping, vertices, [start, house])
        unarmed = dict(house, prefix=['root', 'empty', 'house'])
        valid = dict(house, prefix=['root', 'armed', 'house'])
        self.assertEqual(paths.check(unarmed)['status'], 'blocked')
        result = paths.check(valid)
        self.assertEqual(result['status'], 'expanded')
        self.assertEqual(result['prefix'], (armed,))
        self.assertEqual(result['choices'], (ask, enter))
        self.assertEqual(result['extraAt'], ((0, ask),))
        first = result['firstSupplement']
        self.assertEqual(first['menu'], result['trace'][0]['menu'])
        self.assertEqual(first['visible'], [ask])
        self.assertEqual(first['restricted'], 'blocked')
        self.assertEqual(first['method'], 'graph')
        self.assertEqual(result['trace'][0]['grants'], ['ACH_KNOCK'])
        self.assertNotIn('id', result['trace'][0])
        self.assertEqual(result['prefixTrace'][0]['operationId'], 'op-armed')
        self.assertEqual(result['trace'][-1]['id'], 'enter')
        self.assertEqual(result['trace'][-1]['operationId'], 'op-enter')
        self.assertEqual(result['trace'][-1]['grants'], [])
        self.assertTrue(result['values']['armed'])
        self.assertEqual(paths.check(dict(valid, identity={'history': 'delivery'}))['status'], 'history')
        mapping['catalog'].pop(ask)
        missing = MapPaths(model, mapping, vertices, [start, house]).check(valid)
        self.assertEqual(missing['status'], 'required')
        self.assertEqual(missing['options'], (ask,))

    def test_first_supplement_depends_on_the_actual_arrival_and_preserves_explicit_choices(self):
        flow, (walk, talk, ask, enter) = story("""
            default ready = False
            label start:
                menu:
                    "出发":
                        jump door
            label door:
                if ready:
                    jump hall
                menu:
                    "敲门":
                        jump hall
                    "叫人":
                        jump hall
            label hall:
                menu:
                    "进去":
                        jump finish
            label finish:
                return
        """)
        vertices = [{'id': key} for key in ('root', 'walk', 'enter', 'end')]
        mapping = {'stages': {'root': ['start']}, 'entrances': {}, 'exclude': {},
                   'chapters': {'end': 'finish'}, 'operations': {'walk': walk, 'enter': enter},
                   'catalog': dict.fromkeys(flow.choices)}
        trail = {'entry': ['start'], 'start': 0, 'path': [1, 2, 3], 'end': 3, 'prefix': ['root'],
                 'identity': {'history': 'opening'}, 'stop': ['finish']}
        for ready in (False, True):
            flow.defaults['ready'] = ready
            result = MapPaths(ChapterFlow(flow, mapping), mapping, vertices, [trail]).check(trail)
            if ready:
                self.assertEqual(result['status'], 'exact')
                self.assertNotIn('firstSupplement', result)
                continue
            first = result['firstSupplement']
            self.assertEqual(first['index'], 1)
            self.assertEqual(first['visible'], [talk, ask])
            self.assertIn(first['choice'], first['visible'])
            self.assertEqual(first['restricted'], 'blocked')
            self.assertEqual(first['method'], 'facts')

    def test_different_supplement_may_reach_the_same_chapter_with_another_reward(self):
        flow, (left, right, ask, look, enter) = story("""
            label start:
                menu:
                    "左":
                        jump door
                    "右":
                        jump window
            label door:
                menu:
                    "敲门":
                        $ achievement.grant("ACH_KNOCK")
                        jump hall
            label window:
                menu:
                    "看看":
                        $ achievement.grant("ACH_LOOK")
                        jump hall
            label hall:
                menu:
                    "进去":
                        jump finish
            label finish:
                return
        """)
        vertices = [{'id': key} for key in ('root', 'way', 'enter', 'end')]
        mapping = {'stages': {'root': ['start']}, 'entrances': {}, 'exclude': {},
                   'chapters': {'end': 'finish'}, 'operations': {'way': (left, right), 'enter': enter},
                   'catalog': dict.fromkeys(flow.choices)}
        trail = {'entry': ['start'], 'start': 0, 'path': [1, 2, 3], 'end': 3, 'prefix': ['root'],
                 'identity': {'history': 'opening'}, 'stop': ['finish']}
        result = MapPaths(ChapterFlow(flow, mapping), mapping, vertices, [trail]).check(trail)
        self.assertEqual(result['status'], 'expanded')
        first = result['firstSupplement']
        self.assertEqual(first['restricted'], 'matched')
        self.assertEqual(first['method'], 'search')
        self.assertEqual({first['choice'], first['alternative']['choices'][1]}, {ask, look})
        self.assertNotEqual(first['alternative']['grants'], result['trace'][1]['grants'])

    def test_repeated_menu_allows_the_explicit_choice_when_supplements_are_restricted(self):
        flow, (ask, leave) = story("""
            default ready = False
            label start:
                jump door
            label door:
                menu:
                    "先敲门" if not ready:
                        $ ready = True
                        jump door
                    "出发" if ready:
                        jump finish
            label finish:
                return
        """)
        mapping = {'stages': {'root': ['start']}, 'entrances': {}, 'exclude': {},
                   'chapters': {'end': 'finish'}, 'operations': {}, 'catalog': dict.fromkeys(flow.choices)}
        model = ChapterFlow(flow, mapping)
        paths = MapPaths(model, mapping, [], [])
        menu, = flow.reverse[ask]
        steps = ((leave,), (flow.labels['finish'],))
        for ready in (True, False):
            before = Arrival('start', {'ready': ready})
            check = paths.restrict_menu(before, steps, frozenset(), (), 0, menu)
            self.assertEqual(check['restricted'], 'matched' if ready else 'blocked')
        both = paths.restrict_menu(Arrival('start', {}), ((ask,), *steps), frozenset(), (), 1, menu)
        self.assertEqual(both['alternative']['choices'], (ask, leave))

    def test_same_map_prefix_keeps_all_reachable_chapter_inputs(self):
        flow, (empty, armed, ask, enter, stop) = story("""
            default armed = False
            label start:
                menu:
                    "空手":
                        jump house
                    "带刀":
                        $ armed = True
                        jump house
            label house:
                menu:
                    "询问":
                        jump hall
            label hall:
                menu:
                    "进门" if armed:
                        jump finish
                    "留在外面" if not armed:
                        jump finish
            label finish:
                return
        """)
        vertices = [{'id': key} for key in ('root', 'choice', 'house', 'ask', 'hall', 'enter', 'stay', 'end')]
        mapping = {'stages': {'root': ['start']}, 'entrances': {}, 'exclude': {},
                   'chapters': {'house': 'house', 'hall': 'hall', 'end': 'finish'},
                   'operations': {'choice': (empty, armed), 'ask': ask, 'enter': enter, 'stay': stop},
                   'catalog': dict.fromkeys(flow.choices)}
        model = ChapterFlow(flow, mapping)
        starts = [{'start': i, 'entry': [name]} for i, name in [(0, 'start'), (2, 'house'), (4, 'hall')]]
        paths = MapPaths(model, mapping, vertices, starts)
        for point, expected in [(6, empty), (5, armed), (6, empty)]:
            trail = {**starts[-1], 'path': [point, 7], 'end': 7, 'stop': ['finish'],
                     'prefix': [v['id'] for v in vertices[:5]], 'identity': {'history': 'opening'}}
            result = paths.check(trail)
            self.assertEqual(result['status'], 'exact')
            self.assertEqual(result['prefix'], (expected, ask))

    def test_grant_order_and_repetition_belong_to_the_effect(self):
        flow, (left, right, repeated) = story("""
            label start:
                menu:
                    "先左":
                        $ achievement.grant("ACH_LEFT")
                        $ achievement.grant("ACH_RIGHT")
                        jump end
                    "先右":
                        $ achievement.grant("ACH_RIGHT")
                        $ achievement.grant("ACH_LEFT")
                        jump end
                    "再次左":
                        $ achievement.grant("ACH_LEFT")
                        $ achievement.grant("ACH_RIGHT")
                        $ achievement.grant("ACH_LEFT")
                        jump end
            label end:
                return
        """)
        def effect(choice):
            result = flow.follow('start', ((choice,), (flow.labels['end'],)))
            return flow.effect(result)
        self.assertEqual(len({effect(left), effect(right), effect(repeated)}), 3)
