"""逐前缀菜单和单步首停点的双向差分。"""

from pathlib import Path
import sys
from textwrap import dedent
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from route_menu_audit import menu_differences, web_prefixes
from route_scripts import ScriptFlow


class MenuAuditTests(unittest.TestCase):
    def setUp(self):
        self.flow = ScriptFlow({'story': dedent('''\
            default rounds = 0
            label start:
                jump loop
            label loop:
                menu:
                    "再等一轮":
                        $ rounds += 1
                        jump loop
                    "继续" if rounds:
                        jump arrival
                    "其他":
                        return
            label arrival:
                menu:
                    "离开":
                        return
        ''').splitlines()})
        self.menu = 'story:5'
        self.wait = 'story:6'
        self.leave = 'story:9'
        self.stops = {'start': 'stage', 'arrival': 'chapter'}
        self.links = {'operations': {'point': [{'options': [self.wait, self.leave]}]}}
        self.rows = [{'previousRun': [], 'prefix': [], 'choices': [self.wait]}]

    def compare(self, samples):
        return menu_differences(self.flow, self.links, self.stops, self.rows, samples, mode='off', aliases={})

    def test_web_prefixes_stop_before_the_first_story_choice_and_keep_prior_rounds(self):
        other = 'story:11'
        def path(choice, prior=(), prefix=()):
            return {'basis': 'replay', 'previousRun': prior, 'prefix': prefix, 'choices': [choice]}

        opening = path(other)
        one = path(other, prefix=[self.wait])
        two = path(other, [self.wait], [self.wait])
        shared = path(self.leave, [self.wait], [self.wait, other])
        full = path(self.leave, prefix=[self.wait])
        filtered = {'basis': 'condition'}
        rows = [{'choice': other, 'menu': self.menu, 'stops': [opening, one, two]},
                {'choice': self.leave, 'menu': self.menu, 'stops': [shared, full, filtered]}]
        report, requests = web_prefixes(self.flow, self.links, rows, {'rounds': 0})
        self.assertEqual(report['issues'], [])
        self.assertEqual(report['covered'], 4)
        self.assertEqual(report['reached'], 3)
        self.assertEqual(report['opening'], 1)
        self.assertEqual(len(report['cases']), 3)
        self.assertEqual(shared['webPrefix'], two['webPrefix'])
        self.assertNotIn('webPrefix', full)
        self.assertNotIn('webPrefix', filtered)
        for index, (request, case) in enumerate(requests):
            self.assertIs(case, report['cases'][index])
            self.assertTrue(request['beforeChoice'])
            self.assertEqual(request['menu'], self.menu)
            self.assertEqual(request['choice'], other)
            self.assertEqual(request['values'], {'rounds': index})
            self.assertEqual(list(request['prefix']), [self.wait] * index)
        rows[0]['menu'] = 'story:14'
        result, requests = web_prefixes(self.flow, self.links, rows, {'rounds': 0})
        self.assertTrue(result['issues'])
        self.assertEqual(requests, [])

    def test_single_operation_extension_compares_the_new_menu_and_excludes_unbound_options(self):
        stop = {'kind': 'menu', 'ref': self.menu}
        next_menu = [self.menu, [self.wait, self.leave], [], 'point']
        samples = [[0, 0, self.menu, [self.wait], [], 'point', [[self.wait, stop, next_menu]]]]
        result = self.compare(samples)
        self.assertEqual(result['counts']['expanded'], 1)
        self.assertEqual(result['issues'], [])
        next_menu[1].remove(self.leave)
        broken, = self.compare(samples)['issues']
        self.assertEqual((broken['case'], broken['expected'], broken['actual'], broken['example']),
                         (self.leave, '可选', '隐藏', (self.wait,)))

    def test_each_menu_prefix_and_visible_extension_is_required(self):
        sample = [0, 0, self.menu, [self.wait], [], 'point']
        self.assertEqual(self.compare([])['issues'][0]['reason'], '缺少菜单前缀')
        self.assertEqual(self.compare([sample])['issues'][0]['reason'], '单步扩展范围不符')
        self.rows[0]['choices'].append(self.leave)
        returned = {'kind': 'menu', 'ref': self.menu}
        next_menu = [self.menu, [self.wait, self.leave], [], 'point']
        broken, = self.compare([[*sample, [[self.wait, returned, next_menu]]]])['issues']
        self.assertEqual((broken['reason'], broken['example']), ('缺少菜单前缀', (self.wait,)))

    def test_each_voicing_mode_covers_its_own_prefixes(self):
        sample = [0, 0, self.menu, [self.wait], [], 'point']
        for mode in ('default', 'on'):
            def compare(samples):
                return menu_differences(self.flow, self.links, self.stops, self.rows, samples,
                                        mode=mode, aliases={})

            self.assertEqual(compare([sample])['issues'], [])
            self.assertEqual(compare([])['issues'][0]['reason'], '缺少菜单前缀')

    def test_final_choice_compares_first_boundary_before_entering_the_destination_menu(self):
        self.rows[0]['choices'].append(self.leave)
        arrived = {'kind': 'chapter', 'ref': 'arrival'}
        returned = {'kind': 'menu', 'ref': self.menu}
        menu = [self.menu, [self.wait, self.leave], [], 'point']
        extensions = [[self.wait, returned, menu], [self.leave, arrived]]
        samples = [[0, 0, self.menu, [self.wait], [], 'point', [[self.wait, returned, menu]]],
                   [0, 1, *menu, extensions]]
        result = self.compare(samples)
        self.assertEqual(result['counts']['boundaries'], 1)
        self.assertEqual(result['issues'], [])
        extensions[-1][1] = {'kind': 'menu', 'ref': 'story:14'}
        broken, = self.compare(samples)['issues']
        self.assertEqual(broken['reason'], '单步首个停点不符')
        self.assertEqual(broken['expected'], arrived)
        self.assertEqual(broken['example'], (self.wait, self.leave))

    def test_same_script_prefix_compares_each_web_position(self):
        self.rows[0]['choices'].append(self.leave)
        self.rows.append(self.rows[0])
        samples = [
            [0, 0, self.menu, [self.wait], [], 'point'],
            [0, 1, self.menu, [self.wait, self.leave], [], 'first'],
            [1, 1, self.menu, [self.wait], [], 'second'],
        ]
        result = menu_differences(self.flow, self.links, self.stops, self.rows, samples, mode='on', aliases={})
        self.assertEqual(result['counts']['standard'], 2)
        self.assertEqual(result['counts']['samples'], 3)
        broken, = result['issues']
        self.assertEqual((broken['case'], broken['expected'], broken['actual'], broken['example']),
                         (self.leave, '可选', '隐藏', (self.wait,)))
        self.assertEqual(broken['web'], {'row': 1, 'index': 1, 'position': 'second'})
