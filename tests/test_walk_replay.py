"""分步停点和授予证据的边界。"""

from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))

from walk_passages import first_stops, intermediate_examples
from route_scripts import ScriptFlow
from walk_grants import WalkGrants, replay_evidence, split_at_menu, target_refs
from walk_replay import WalkReplay


class WalkProofTests(unittest.TestCase):
    def test_stops(self):
        row = {'stops': [
            {'ref': 'a', 'kind': 'menu', 'basis': 'condition', 'scriptEvidence': {'start': 'start'}},
            {'ref': 'a', 'kind': 'menu', 'basis': 'replay'},
            {'ref': 'b', 'kind': 'menu', 'basis': 'condition', 'scriptEvidence': {'start': 'chapter'}},
            {'ref': 'c', 'kind': 'restart', 'basis': 'condition', 'scriptEvidence': {'start': 'start'}},
        ]}
        self.assertEqual(first_stops(row), ['stage/c'])

    def test_examples_need_a_consistent_local_path(self):
        route = {'follow': {'example': [
            {'option': 'a', 'scriptMenu': 'first'}, {'option': 'continue'},
            {'option': 'c', 'scriptMenu': 'last'},
        ]}}
        match = {'scope': 'target', 'status': 'matched', 'prefix': [], 'supplement': [(1, 'b')]}
        def paths(*cases):
            return intermediate_examples({'routes': [route] * len(cases)}, {'routes': cases}, {'b'})
        self.assertEqual(paths(match), [{'previous': 'a', 'current': 'c', 'options': ['b']}])
        self.assertFalse(paths(match, {**match, 'supplement': []}))
        self.assertFalse(paths({**match, 'prefix': ['old']}))
        self.assertFalse(paths({**match, 'supplement': [(1, 'missing')]}))

    def test_chapter_examples_cover_entry_and_resumption(self):
        example = {'example': [{'option': 'a', 'scriptMenu': 'first'}, {'option': 'c', 'scriptMenu': 'last'}]}
        routes = {'routes': [], 'chapters': [{'full': example, 'resumed': example}]}
        case = {'status': 'matched', 'prefix': [], 'supplement': [(1, 'b')]}
        replay = {'routes': [{**case, 'scope': scope} for scope in ('full', 'resumed')]}
        self.assertEqual(intermediate_examples(routes, replay, {'b'}), [
            {'previous': 'a', 'current': 'c', 'options': ['b']}])
        replay['routes'][1]['supplement'] = [(1, 'other')]
        self.assertFalse(intermediate_examples(routes, replay, {'b', 'other'}))

    def test_goal_path_keeps_every_stop_and_supplement(self):
        first = {'option': 'choose', 'scriptMenu': 'begin', 'stop': {'ref': 'after'}}
        second = {'option': 'choose', 'scriptMenu': 'begin', 'stop': {'ref': 'end'}}
        row = {'supplement': [(0, 'before'), (1, 'left'), (1, 'back')]}
        report = {'reverse': [{'choice': 'choose', 'stops': [
            {'basis': 'replay', 'start': 'start', 'label': '', 'ref': target, 'stop': target}
            for target in ('after', 'end')
        ]}]}
        flow = type('Flow', (), {'arcs': {'after', 'end'}})()
        replay = WalkReplay(flow, report)
        self.assertEqual(replay.confirmed_path([first, {'option': 'continue'}, second], row), (
            ('before',), ('choose',), ('after',), ('left',), ('back',), ('choose',), ('end',)))
        self.assertEqual(replay.confirmed_path([{'option': 'continue'}], {}), ())

    def test_grant_belongs_to_the_replayed_choices(self):
        script = """label start:
    menu:
        "day":
            $ night = False
        "night":
            $ night = True
    $ achievement.grant('EARLY')
    menu:
        "continue":
            if night:
                $ achievement.grant('STAR')
            jump end
label end:
    return"""
        flow = ScriptFlow({'story': script.splitlines()})
        base = {'basis': 'replay', 'start': 'start', 'entry': 'part', 'choice': 'story:9',
                'label': 'end', 'stop': 'story:13', 'ref': 'story:13'}
        report = {'externalChoices': {}, 'settlements': [], 'finales': [], 'reverse': [
            {'choice': 'story:3', 'menu': 'story:2', 'stops': []},
            {'choice': 'story:5', 'menu': 'story:2', 'stops': []},
            {'choice': 'story:9', 'menu': 'story:8', 'stops': [
                {**base, 'prefix': ['story:3'], 'grants': [], 'grantRefs': []},
                {**base, 'prefix': ['story:5'], 'grants': ['STAR'], 'grantRefs': ['story:11']},
            ]},
        ]}
        verifier = WalkReplay(flow, report)
        grants = WalkGrants(verifier, report, [], [], {})
        entry = {'id': 'STAR', 'origin': '', 'site': 'here', 'triggers': [{'script': 'story', 'line': 11}],
                 'follow': {'example': [{'option': 'story:9', 'scriptMenu': 'story:8',
                                         'stop': {'ref': 'end'}}], 'evidence': {'trigger': 'verify-in-game'}}}
        example = verifier.example(entry, 'target')
        self.assertEqual(example['prefix'], ['story:3'])
        self.assertEqual(example['trigger'], [])
        self.assertEqual(grants.check(entry, example), {
            'kind': 'history', 'references': ['story:11'], 'before': ['story:5'], 'after': []})
        early = {**entry, 'id': 'EARLY', 'triggers': [{'script': 'story', 'line': 7}]}
        past = verifier.example(early, 'target')
        self.assertEqual(past['trigger'], [])
        self.assertEqual(grants.check(early, past)['kind'], 'unverified')

    def test_replay_requires_the_correct_delivery_order_and_goal(self):
        action = {'outcomes': ['special'], 'delivery': 'stranger', 'grants': ['final:9']}
        first = {'outcome': 'special', 'order': 1, 'round': None, 'grants': []}
        second = {'outcome': 'special', 'order': 2, 'round': 1, 'grants': ['final:9']}
        slots = ['first', 'second']

        def check(*rows):
            return replay_evidence(('final:9',), action, rows, slots, 'stranger')

        self.assertEqual(check(first, second), [
            {'outcome': 'special', 'order': 1, 'round': None, 'references': []},
            {'outcome': 'special', 'order': 2, 'round': 1, 'references': ['final:9']},
        ])
        self.assertIsNone(check(first))
        self.assertIsNone(check(first, {**second, 'round': 2}))
        self.assertIsNone(check(first, {**second, 'grants': ['final:7']}))
        self.assertIsNone(check({**first, 'grants': ['final:9']}, second))

    def test_repeated_menu(self):
        menus = {'mirror': 'look', 'first': 'look', 'again': 'look', 'return': 'next'}
        trail = ['first', 'return', 'again']
        self.assertEqual(list(split_at_menu(trail, 'mirror', menus)), [2, 0])

    def test_locations_belong_to_the_requested_goal(self):
        case = {'triggers': [{'script': 'act', 'line': 11}, {'script': 'act', 'line': 13}]}
        self.assertEqual(target_refs(case), ('act:11', 'act:13'))
