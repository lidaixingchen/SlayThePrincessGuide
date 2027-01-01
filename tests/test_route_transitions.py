"""选择后只执行到第一个可见停点，分支条件与赋值分开验证。"""

import sys
from pathlib import Path
from textwrap import dedent
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from route_scripts import ScriptFlow, expression
from route_transitions import TransitionGraph, condition, prove_cycles


class TransitionTests(unittest.TestCase):
    def test_bare_truth_and_explicit_equality_are_distinct(self):
        self.assertEqual(condition(expression('timer')), {'name': 'timer', 'truthy': True})
        self.assertEqual(condition(expression('timer == True')), {'name': 'timer', 'value': True})

    def test_cycle_proof_checks_the_compiled_graph_as_a_whole(self):
        nodes = {
            'advance': {'next': 'test', 'effects': [{'name': 'round', 'add': 1}]},
            'test': {'when': {'name': 'round', 'max': 2}, 'yes': 'advance', 'no': 'done'},
            'done': {'stop': {'kind': 'menu', 'ref': 'done'}},
        }
        with self.assertRaisesRegex(ValueError, '循环'):
            prove_cycles(nodes, {'round': 0})
        nodes['test']['yes'] = 'done'
        self.assertEqual(prove_cycles(nodes, {'round': 0}), {})

    def test_cycle_progress_requires_all_paths_to_advance(self):
        nodes = {
            'start': {'next': 'test', 'loop': True},
            'test': {'when': {'name': 'round', 'max': 4}, 'yes': 'split', 'no': 'done'},
            'split': {'when': {'name': 'blade', 'value': True}, 'yes': 'next', 'no': 'again'},
            'next': {'effects': [{'name': 'round', 'add': 1}], 'next': 'start'},
            'again': {'effects': [{'name': 'round', 'add': 2}], 'next': 'start'},
            'done': {'stop': {'kind': 'menu', 'ref': 'done'}},
        }
        self.assertEqual(prove_cycles(nodes, {'round': 0}), {'start': {'name': 'round', 'min': 0}})
        nodes['again']['effects'].clear()
        with self.assertRaisesRegex(ValueError, 'start'):
            prove_cycles(nodes, {'round': 0})

    def setUp(self):
        self.flow = ScriptFlow({'story': dedent("""\
            label start:
                menu:
                    "Try" if ready:
                        $ count += 1
                        if count >= 2:
                            $ trait_cheated = True
                            $ achievement.grant("ACH_TRY")
                            jump destination
                        else:
                            jump start
            label destination:
                menu:
                    "Leave":
                        return
        """).splitlines()})

    def test_first_stop_after_ordered_assignment(self):
        graph = TransitionGraph(self.flow, {'destination': 'chapter'})
        first = graph.compile('story:3')
        self.assertEqual(condition(self.flow.statements['story:3'].payload), {'name': 'ready', 'truthy': True})
        node = graph.nodes[first]
        self.assertEqual(node['effects'], [{'name': 'count', 'add': 1}])
        check = graph.nodes[node['next']]
        self.assertEqual(check['when'], {'name': 'count', 'min': 2})
        self.assertEqual(graph.nodes[check['no']]['stop'], {'kind': 'menu', 'ref': 'story:2'})
        effect = graph.nodes[check['yes']]
        self.assertEqual(effect['effects'], [{'name': 'traitCheated', 'set': True}])
        event = graph.nodes[effect['next']]
        self.assertEqual(event['events'], ['ACH_TRY'])
        self.assertEqual(graph.nodes[event['next']]['stop'], {'kind': 'chapter', 'ref': 'destination'})

    def test_equivalent_branches_share_a_stop(self):
        flow = ScriptFlow({'story': dedent("""\
            label start:
                if cosmetic:
                    jump destination
                else:
                    jump destination
            label destination:
                return
        """).splitlines()})
        graph = TransitionGraph(flow, {'destination': 'stage'})
        self.assertEqual(graph.nodes[graph.compile('story:1')]['stop'], {'kind': 'stage', 'ref': 'destination'})

    def test_declared_boundaries_and_unresolved_conditions(self):
        graph = TransitionGraph(self.flow, {'start': 'stage'})
        self.assertEqual(graph.nodes[graph.compile('story:1')]['stop']['kind'], 'stage')
        self.assertEqual(graph.nodes[graph.compile('story:12')]['stop']['kind'], 'menu')
        with self.assertRaises(ValueError):
            condition(None)
