"""核对选项提取与朗读开关的菜单行为。"""

import json
import os
from contextlib import closing
from pathlib import Path
import sys
from textwrap import dedent
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))

from choices_verify import choice_records
from extract_game import GameArchive
from route_options import discover_voicing_groups
from route_scripts import ScriptFlow


class RouteOptionsTests(unittest.TestCase):
    def test_extracts_translation_from_the_matching_source(self):
        source = 'scripts/story.rpy'
        locale = 'tl/chinese_simplified/' + source
        files = {
            source: ['menu:', '    "{i}• [[Leave.]{/i}" if ready:'],
            locale: ['translate chinese_simplified strings:', '    old "{i}• [[Leave.]{/i}"',
                     '    new "{i}• [[离开。]{/i}"'],
            'tl/chinese_simplified/scripts/other.rpy': ['    old "{i}• [[Leave.]{/i}"',
                                                        '    new "{i}• [[出去。]{/i}"'],
        }
        records = choice_records(files.__getitem__, files, ['story:2'])
        self.assertEqual(records, {'story:2': {
            'label': ['[离开。]', '[Leave.]'], 'source': [source, 2], 'translation': [locale, 3],
        }})

    def test_groups_only_equal_text_conditions_and_direct_execution(self):
        scripts = {'story': dedent('''\
            label start:
                menu:
                    "Leave." if ready:
                        label leave:
                            return
                    "Leave." if ready and preferences.self_voicing == False:
                        jump leave
                    "Leave." if ready and preferences.self_voicing == False:
                        # 注释与可执行语句分开。
                        jump leave
                    "Stay." if ready and preferences.self_voicing == False:
                        jump leave
                    "Leave." if other and preferences.self_voicing == False:
                        jump leave
                    "Leave." if ready and preferences.self_voicing == True:
                        jump leave
                    "Leave." if ready and preferences.self_voicing == False:
                        narrator "Wait."
                        jump leave
                    "Leave." if ready and preferences.self_voicing == False:
                        jump other_exit
            label other_exit:
                return
        ''').splitlines()}
        flow = ScriptFlow(scripts)
        groups = discover_voicing_groups(flow, scripts)
        self.assertEqual(tuple(groups), ('story:3',))
        group = groups['story:3']
        self.assertEqual((group.menu, group.entry), ('story:2', 'story:4'))
        self.assertEqual(tuple(variant.condition for variant in group.variants),
                         ('ready and preferences.self_voicing == False',) * 2)
        self.assertEqual(group.visibility(True, {'ready': True}), (('story:3',), ()))
        self.assertEqual(group.visibility(False, {'ready': True}), (('story:3', 'story:6', 'story:8'), ()))
        self.assertEqual(group.visibility(False, {'ready': False}), ((), ()))
        self.assertEqual(group.visibility(True, {}), ((), ('story:3',)))
        self.assertEqual(group.visibility(False, {}), ((), ('story:3', 'story:6', 'story:8')))

    @unittest.skipUnless(os.getenv('STP_GAME'), '需要本机游戏包')
    def test_game_voicing_visibility_matches_the_three_documented_menus(self):
        catalog = json.loads((ROOT / 'src' / 'data' / 'choices.json').read_text('utf8'))['options']
        path = Path(os.environ['STP_GAME']) / 'game' / 'archive.rpa'
        archive = GameArchive(path)
        with closing(archive.archive):
            scripts = {
                Path(file).stem: archive.load(file).decode('utf-8-sig').splitlines()
                for file in archive.index if file.startswith('scripts/') and file.endswith('.rpy')
            }
        groups = discover_voicing_groups(ScriptFlow(scripts), scripts)
        for primary, menu, entry, fact, count in (
            ('basement_1_empty:874', 'basement_1_empty:871', 'basement_1_empty:875', 'witch_encountered', 17),
            ('basement_1_empty:1045', 'basement_1_empty:1042', 'basement_1_empty:1046', 'witch_encountered', 19),
            ('basement_1_knife:2168', 'basement_1_knife:2165', 'basement_1_knife:2169', 'tower_encountered', 20),
        ):
            with self.subTest(menu=menu):
                group = groups[primary]
                variants = tuple(variant.ref for variant in group.variants)
                self.assertEqual((group.menu, group.entry, len(variants)), (menu, entry, count))
                self.assertEqual(group.visibility(True, {fact: False}), ((primary,), ()))
                self.assertEqual(group.visibility(False, {fact: False}), ((primary, *variants), ()))
                self.assertEqual(group.visibility(True, {fact: True}), ((), ()))
                self.assertEqual(group.visibility(False, {fact: True}), ((), ()))
                self.assertIn(primary, catalog)
                for ref in variants:
                    self.assertEqual(catalog[ref]['label'], catalog[primary]['label'])
                links = json.loads((ROOT / 'tools' / 'route-links.json').read_text('utf8'))
                actions = [action for group in links['operations'].values()
                           for action in group if primary in action['options']]
                self.assertEqual([action['options'] for action in actions], [[primary, *variants]])
