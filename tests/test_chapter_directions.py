"""重放章节攻略的每条去向，核对章节入口、容器状态和收集时机。"""

import os
import sys
import unittest
from collections import defaultdict
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[1] / 'tools'
sys.path.insert(0, str(TOOLS))

from route_history import exact_replay
from route_scripts import ScriptFlow
from verify_routes import data, read, script_sources


GAME = Path(os.environ.get('STP_GAME', ''))


@unittest.skipUnless((GAME / 'game' / 'archive.rpa').is_file(), '需要本机游戏包')
class ChapterDirectionsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.flow = ScriptFlow(script_sources(GAME))
        cls.starts = read(TOOLS / 'direction-starts.json')
        entries = data('map-entry-menus')
        cls.entrances = {
            (key, route['origin']): entries[step['id']]
            for key, routes in data('routes').items() for route in routes
            for step in route['steps'] if step['id'] in entries
        }

    def replay(self, options):
        result = exact_replay(
            self.flow, options, set(), state={'preferences.self_voicing': False},
            observe=tuple(self.flow.defaults),
        )
        self.assertEqual(result.status, 'matched', result.detail)
        return result

    def test_routes_and_rewards(self):
        outcomes = {item['id']: item for item in data('outcomes')}
        chapters = {item['id']: item['key'] for item in data('achievements')}
        chapters.update({cell['id']: group['key'] for group in data('gallery') for cell in group['cells']})
        for route in data('chapter-directions'):
            key, origin, dest = route['key'], route.get('origin', ''), route['id']
            with self.subTest(chapter=key, origin=origin, destination=dest):
                prefix = (self.starts['origins'][route['via']] if 'via' in route
                          else self.entrances.get((key, origin), []))
                start = prefix + self.starts['cabins'].get(key, [])
                result = self.replay(start + route['options'])
                outcome = outcomes.get(dest)
                if outcome:
                    self.assertTrue(result.stop.startswith(('mirror_', 'begin_quiet:')), result.stop)
                    self.assertEqual(result.state.get('current_princess'), outcome['state'])
                    if outcome['flag']:
                        self.assertEqual(result.state.get(outcome['flag']), outcome['value'])
                else:
                    parent = key if key != 'zch1' else ''
                    expected = self.replay(self.entrances[dest, parent])
                    self.assertEqual(result.stop, expected.stop)
                grants = defaultdict(list)
                for grant in result.grants:
                    item = grant['item']
                    index = grant['index'] - len(start)
                    if index >= 0 and chapters.get(item) == key and item not in grants[str(index)]:
                        grants[str(index)].append(item)
                self.assertEqual(route['items'], dict(grants))
