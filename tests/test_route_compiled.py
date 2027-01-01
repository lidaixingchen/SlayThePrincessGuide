"""对照编译菜单的选项顺序、可选条件与位置。"""

import os
import pickle
from pathlib import Path
import sys
from textwrap import dedent
from types import ModuleType
import unittest
from unittest.mock import patch
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))

from route_compiled import (CompiledOption, HEADER, SLOT, check_compiled, compare_controls, compare_menus,
                            menu_data, read_script)
from route_scripts import ScriptFlow
from verify_routes import script_sources


class CompiledMenuTests(unittest.TestCase):
    def setUp(self):
        self.scripts = {'story': dedent("""
            label start:
                menu:
                    "第  一":
                        return
                    "第二":
                        return
                    "第三" if item == True:
                        return
        """).strip().splitlines()}
        self.flow = ScriptFlow(self.scripts)
        self.items = [
            CompiledOption('第 一', 'True'), CompiledOption('第二', 'True'), CompiledOption('第三', 'item==True', 7),
        ]

    def differences(self, items):
        return list(compare_menus(self.flow, self.scripts, {'story:2': items}))

    def test_whitespace_and_condition_format_follow_the_parser(self):
        self.assertEqual(self.differences(self.items), [])

    def test_order_condition_line_and_count_are_independent_checks(self):
        a, b, c = self.items
        for changed in ([b, a, c], [a, b, CompiledOption('第三', 'item == False', 7)],
                        [a, b, CompiledOption('第三', 'item == True', 6)], [a, c]):
            with self.subTest(items=changed):
                self.assertTrue(self.differences(changed))
        shifted = {'story:4': self.items}
        issues = list(compare_menus(self.flow, self.scripts, shifted))
        self.assertEqual({issue['case'] for issue in issues}, {'story:2', 'story:4'})

    def test_story_branches_match_labels_targets_and_guards(self):
        scripts = {'story': dedent("""
            init python:
                if menu_setting:
                    option = True
            label start:
                if permitted:
                    jump inside
                return
            label inside:
                return
        """).strip().splitlines()}
        flow = ScriptFlow(scripts)
        nodes = {'story:4': ('label', 'start'), 'story:5': ('if', 'permitted'),
                 'story:6': ('jump', 'inside'), 'story:8': ('label', 'inside')}
        self.assertFalse(list(compare_controls(flow, nodes)))
        for ref, change in [('story:4', ('label', 'other')), ('story:5', ('if', 'not permitted')),
                            ('story:6', ('jump', 'other'))]:
            with self.subTest(change=change):
                changed = {**nodes, ref: change}
                self.assertEqual([i['case'] for i in compare_controls(flow, changed)], [ref])
        del nodes['story:5']
        self.assertEqual([i['case'] for i in compare_controls(flow, nodes)], ['story:5'])

    def test_script_slot_preference_and_data_types(self):
        original = zlib.compress(b'original')
        compiled = zlib.compress(b'compiled')
        start = len(HEADER) + SLOT.size * 3
        table = SLOT.pack(1, start, len(original)) + SLOT.pack(2, start + len(original), len(compiled))
        self.assertEqual(menu_data(HEADER + table + SLOT.pack(0, 0, 0) + original + compiled), b'compiled')
        self.assertEqual(read_script(pickle.dumps(({}, []))), ({}, {}))
        with self.assertRaises(ValueError):
            read_script(pickle.dumps(Path))

    def test_compiled_captions_and_story_calls(self):
        renpy = ModuleType('renpy')
        renpy.ast = ModuleType('renpy.ast')
        renpy.ast.Menu = type('Menu', (), {'__module__': 'renpy.ast', '__slots__': ('linenumber', 'items')})
        renpy.ast.Call = type('Call', (), {'__module__': 'renpy.ast', '__slots__': ('linenumber', 'label')})
        menu = renpy.ast.Menu()
        menu.linenumber = 2
        menu.items = [('说明', 'True', None), ('选择', 'True', [])]
        call = renpy.ast.Call()
        call.linenumber, call.label = 4, 'unlock'
        with patch.dict(sys.modules, {'renpy': renpy, 'renpy.ast': renpy.ast}):
            payload = pickle.dumps(({}, [menu, call]))
        menus, nodes = read_script(payload)
        self.assertEqual(menus, {2: [CompiledOption('选择', 'True')]})
        self.assertEqual(nodes, {4: ('call', 'unlock')})
        self.assertTrue(any(item['case'] == 'story:4'
                            for item in compare_controls(self.flow, {'story:4': nodes[4]})))


GAME = Path(os.environ.get('STP_GAME', ''))


@unittest.skipUnless((GAME / 'game' / 'archive.rpa').is_file(), '需要本机游戏包')
class GameCompiledTests(unittest.TestCase):
    def test_compiled_game_and_source_agree_on_story_controls_and_menu_choices(self):
        scripts = script_sources(GAME)
        flow = ScriptFlow(scripts)
        summary = {}
        self.assertEqual(check_compiled(GAME, flow, scripts, summary), [])
        self.assertEqual(summary['编译选项'], len(flow.choices))
        self.assertEqual(summary['编译剧情标签'], len(flow.labels))


if __name__ == '__main__':
    unittest.main()
