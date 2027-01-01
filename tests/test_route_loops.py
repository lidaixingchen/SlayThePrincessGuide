"""检查自动回边的计数界限与停点证据。"""

from pathlib import Path
import sys
from textwrap import dedent
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))

from route_loops import classify_stops, loop_proof
from route_scripts import ScriptFlow


STORY = dedent("""
    default count = 0
    label start:
        menu:
            "进入":
                jump again
    label again:
        if count < 3:
            $ count += 1
            jump again
        return
""").strip()


def proof(script):
    flow = ScriptFlow({'story': script.splitlines()})
    return loop_proof(flow, frozenset(), flow.labels['again'])


class LoopProofTests(unittest.TestCase):
    def test_full_script_evidence_takes_precedence_over_observed_entries(self):
        flow = ScriptFlow({'story': STORY.splitlines()})
        item = {'ref': flow.labels['again'], 'kind': 'label', 'status': 'blocked',
                'entryEvidence': {'entries': {'start': 1}}}
        choice, = flow.choices
        result = {'summary': {}, 'reverse': [{'choice': choice, 'stops': [item]}],
                  'boundaryChoices': {}, 'externalChoices': {}}
        for basis in ('entry', 'condition', 'replay'):
            self.assertFalse(classify_stops(flow, frozenset(), {}, result))
            self.assertEqual(result['stopEvidence']['counts'], {basis: 1})
            self.assertEqual(item['basis'], basis)
            if basis == 'entry':
                item['scriptEvidence'] = {'start': 'start'}
            elif basis == 'condition':
                item.update(status='matched', prefix=())

    def test_guard_and_progress_are_required_for_each_return(self):
        self.assertEqual(proof(STORY)['delta'], 1)
        self.assertEqual(proof(STORY.replace('count < 3', 'count == 0'))['condition'], 'count == 0')
        countdown = STORY.replace('count < 3', 'count > 0').replace('+=', '-=')
        self.assertEqual(proof(countdown)['delta'], -1)
        for variant in (
            STORY.replace('+= 1', '+= 0'),
            STORY.replace('+= 1', '-= 1'),
            STORY.replace('+= 1', '= 1'),
            STORY.replace('count < 3', 'count > 3'),
            STORY.replace('count < 3', 'count < threshold'),
            STORY.replace('$ count += 1', 'if permitted:\n            $ count += 1'),
            STORY.replace('if count < 3:', 'if other:\n        jump again\n    if count < 3:'),
        ):
            with self.subTest(variant=variant):
                self.assertIsNone(proof(variant))

    def test_missing_replay_or_external_counter_write_keeps_a_candidate_pending(self):
        flow = ScriptFlow({'story': STORY.splitlines()})
        item = {'ref': flow.labels['again'], 'kind': 'loop', 'status': 'unresolved'}
        row = {'choice': 'story:4', 'stops': [item]}
        result = {'summary': {}, 'reverse': [row], 'boundaryChoices': {}, 'externalChoices': {}}
        archive = {'scripts/story.rpy': STORY.splitlines()}
        self.assertFalse(classify_stops(flow, frozenset(), archive, result))
        self.assertEqual(result['stopEvidence']['counts'], {'loop': 1})
        archive['screens.rpy'] = ['action SetVariable("count", 0)']
        self.assertTrue(classify_stops(flow, frozenset(), archive, result))
        self.assertEqual(result['summary']['反查后继待核'], 1)
        item.update(ref='story:10', kind='return', status='matched')
        self.assertTrue(classify_stops(flow, frozenset(), archive, result))
        item.update(prefix=())
        self.assertFalse(classify_stops(flow, frozenset(), archive, result))


if __name__ == '__main__':
    unittest.main()
