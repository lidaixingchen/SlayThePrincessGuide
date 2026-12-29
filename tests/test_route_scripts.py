"""用独立的分支片段检查脚本与图上操作的对照。"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from route_scripts import ScriptFlow, compare_grants
from verify_routes import (project_route, verify_bindings, insert_reward, check_global, check_results,
                           required_menu, guide_paths, check_action_binding, check_mirror_boundary,
                           menu_variants, check_alternatives, action_outcomes,
                           ends_with_actions, follows_delivery, check_replay_orders, follows_entry)


STORY = '''label start:
    $ armed = False
    menu:
        "Take":
            $ armed = True
            jump doors
        "Leave":
            jump doors
label doors:
    menu:
        "Ask" if questions < 2:
            $ questions += 1
            jump doors
        "Give" if armed and questions >= 2:
            $ armed = False
            jump prize
        "Stop":
            jump exit
label prize:
    if armed:
        $ gallery_demo.unlock_item(4)
    elif voice == "gentle":
        $ gallery_demo.unlock_item(1)
        $ achievement.grant("ACH_DEMO")
    else:
        $ gallery_demo.unlock_item(2)
    return
label exit:
    return
default questions = 0'''

class RouteScriptTests(unittest.TestCase):
    def setUp(self):
        self.flow = ScriptFlow({'demo': STORY.splitlines()})

    def follow(self, *lines, **facts):
        return self.flow.follow('start', [('demo:' + str(n),) for n in lines], facts=facts)

    def test_map_and_guide_must_both_match(self):
        guide = [('demo:4',), ('demo:11',), ('demo:14',)]
        path = [('demo:4',), ('demo:14',), ('demo:23',)]
        check = self.flow.follow('start', path, required=guide, facts={'voice':'gentle'})
        self.assertEqual(check.status, 'matched')
        self.assertEqual(check.choices, ('demo:4', 'demo:11', 'demo:11', 'demo:14'))
        wrong_turn = [*guide[:-1], ('demo:17',)]
        for checkpoints in (path, path[-1:]):
            self.assertEqual(self.flow.follow('start', checkpoints, required=wrong_turn).status, 'blocked')
        self.assertEqual(self.flow.follow('start', path, required=[('missing',)]).status, 'unmapped')

    def test_obligatory_menu_may_straddle_a_reward(self):
        script = ['label start:', '    $ achievement.grant("ACH_DEMO")',
                  '    menu:', '        "A":', '            return', '        "B":', '            return']
        flow = ScriptFlow({'m':script})
        path = [('m:2',)]
        self.assertEqual(flow.follow('start', path, required=[('m:4','m:6')]).status, 'matched')
        self.assertEqual(flow.follow('start', path, required=[('m:4',),('m:6',)]).status, 'blocked')

    def test_missing_action_cannot_be_filled_by_search(self):
        route = {'id':'demo_1', 'point':'give', 'actionBinding':True}
        with self.assertRaisesRegex(ValueError, '缺少动作绑定'):
            check_action_binding(route, {'operations':{}, 'terminals':{}})
        check_action_binding(route, {'operations':{'give':'demo:14'}, 'terminals':{}})

    def test_menu_contract_respects_sequences_and_alternatives(self):
        route = {'id':'demo_1','menus':[
            {'step':'intro', 'kind':'single', 'options':['demo:7']},
            {'step':'goal-demo_1','kind':'sequence','options':['demo:4','demo:11']},
            {'step':'goal-demo_1','kind':'choose','options':['demo:14','demo:17']},
        ]}
        required = required_menu(route)
        self.assertEqual(required, [('demo:4',), ('demo:11',), ('demo:14','demo:17')])
        route['menus'][-1]['options'] = ['demo:17']
        self.assertEqual(self.flow.follow('start',[('demo:23',)],required=required_menu(route)).status,'blocked')

    def test_guide_paths_keep_each_branch_in_order(self):
        route = {'id': 'demo_1', 'operations': ['blade'], 'menus': [
            {'step': 'entry', 'kind': 'sequence', 'options': ['go', 'meet']},
            {'step': 'room', 'kind': 'sequence', 'blade': 'armed', 'options': ['take', 'enter']},
            {'step': 'room', 'kind': 'single', 'blade': 'unarmed', 'options': ['enter']},
            {'step': 'chase', 'kind': 'single', 'alternative': True, 'options': ['counter']},
            {'step': 'chase', 'kind': 'sequence', 'alternative': True, 'options': ['run', 'hide']},
            {'step': 'answer', 'kind': 'choose', 'options': ['a', 'b']},
            {'step': 'leave', 'kind': 'sequence', 'options': ['leave', 'if_armed'], 'optional': ['if_armed']},
            {'step': 'leave', 'kind': 'reference', 'options': ['other']},
            {'step': 'goal-demo_1', 'kind': 'single', 'options': ['get']},
        ]}
        paths = list(guide_paths(route, {'blade': 'take'}))
        self.assertEqual(paths, [
            [('go',), ('meet',), ('take',), ('enter',), ('counter',), ('a', 'b'), ('leave',)],
            [('go',), ('meet',), ('take',), ('enter',), ('run',), ('hide',), ('a', 'b'), ('leave',)],
        ])

    def test_menu_variants_distinguish_arms_and_whole_paths(self):
        menus = [
            {'step':'room', 'kind':'sequence', 'blade':'armed', 'options':['take','enter']},
            {'step':'room', 'kind':'single', 'blade':'unarmed', 'options':['enter']},
            {'step':'end', 'kind':'single', 'alternative':True, 'options':['finish']},
            {'step':'end', 'kind':'sequence', 'alternative':True, 'options':['accept','wait']},
        ]
        variants = list(menu_variants(menus))
        self.assertEqual(len(variants), 4)
        coverage = set()
        for required, excluded, keys in variants:
            refs = [g[0] for g in required]
            self.assertNotEqual('take' in refs, 'take' in excluded)
            self.assertTrue(refs[-2:] == ['accept','wait'] or refs[-1:] == ['finish'])
            self.assertEqual(len(keys), 2)
            coverage.update(keys)
        self.assertEqual(len(coverage), 4)

    def test_all_offered_actions_need_evidence_for_the_same_target(self):
        flow = ScriptFlow({'m': [
            'label start:', '    menu:', '        "First":', '            jump end',
            '        "Second":', '            jump end', '        "Leave":', '            return',
            'label end:', '    $ achievement.grant("ACH_DEMO")',
        ]})
        menu = {'step':'room','kind':'choose','options':['m:3','m:5','m:7']}
        route = {'id':'ACH_DEMO','origin':'', 'kind':'action','key':'zch1','triggers':['m:10'],
                 'menus':[menu], 'operations':[]}
        row = dict(id='ACH_DEMO', origin='', status='matched', start='start', facts={},
                   choices=['m:3'], checkpoints=[['m:10']])
        row['alternatives'] = check_alternatives(flow, route, row, {}, [])
        self.assertEqual(len(row['alternatives']['covered']), 2)
        self.assertEqual(len(row['alternatives']['missing']), 1)
        with self.assertRaisesRegex(ValueError, 'm:7'):
            check_results([row], [])
        menu['options'].pop()
        row['alternatives'] = check_alternatives(flow, route, row, {}, [])
        check_results([row], [])

    def test_failed_delivery_keeps_the_original_diagnostic(self):
        route = {'id':'demo_1','origin':'','key':'demo','kind':'replay',
                 'menus':[{'step':'visit','kind':'choose','options':['demo:4','demo:7']}]}
        row = {'id':'demo_1','origin':'','status':'blocked'}
        self.assertIsNone(check_alternatives(self.flow, route, row, {}, []))
        with self.assertRaisesRegex(ValueError, 'blocked'):
            check_results([row], [])

    def test_mirror_counts_cover_both_sides_and_unknown(self):
        script = ['label start:', '    if mirror_n_cruel_count >= 2:',
                  '        $ achievement.grant("ACH_END_SLAY_ALT")','    else:',
                  '        $ achievement.grant("ACH_END_SLAY")','    return']
        results = check_mirror_boundary(ScriptFlow({'m':script}), 'start', {})
        self.assertEqual([r['count'] for r in results], [0, 1, 2, None])
        script[1] = '    if mirror_n_cruel_count >= 2 or mirror_n_cruel_count == 1:'
        with self.assertRaisesRegex(ValueError, '残酷回应'):
            check_mirror_boundary(ScriptFlow({'m':script}), 'start', {})

    def test_earlier_visit_distinguishes_reward_and_detour(self):
        script = ['label join:', '    if wounded and visited == False:',
                  '        jump detour', '    else:', '        $ achievement.grant("ACH_TEST")',
                  '    return', 'label detour:', '    return']
        sample = dict(start='join', previous='visited', facts={'wounded':True}, detour='detour',
                      award='ACH_TEST', granted='answer', captured='trap')
        results = action_outcomes(ScriptFlow({'m':script}), sample)
        self.assertEqual(results, [
            {'seen': True, 'outcomes': {'answer':'complete', 'trap':'conflict'}},
            {'seen': False, 'outcomes': {'answer':'conflict', 'trap':'complete'}},
            {'seen': None, 'outcomes': {'answer':'unknown', 'trap':'unknown'}},
        ])
        script[1] = '    if wounded:'
        self.assertNotEqual(action_outcomes(ScriptFlow({'m':script}), sample), results)

    def test_action_proof_is_required_for_each_endpoint(self):
        row = dict(id='demo_1', origin='', status='matched',
                   alternateActions=[dict(point='again', status='blocked')])
        with self.assertRaisesRegex(ValueError, 'again'):
            check_results([row], [])
        row['alternateActions'][0]['status'] = 'matched'
        check_results([row], [])

    def test_order_and_repeat(self):
        result = self.follow(4, 11, 11, 14, 23, 24, voice='gentle')
        self.assertEqual(result.status, 'matched')
        self.assertEqual(result.choices, ('demo:4','demo:11','demo:11','demo:14'))
        self.assertEqual(self.follow(7, 14, 23).status, 'blocked')
        self.assertEqual(self.follow(4, 11, 11, 11, 14, 23).status, 'blocked')
        self.assertEqual(self.follow(4, 14, 21).status, 'blocked')
        self.assertEqual(self.follow(4, 14, 23, voice='harsh').status, 'blocked')

    def test_proof_carries_grants_and_observed_state(self):
        result = self.flow.follow('start', [('demo:4',), ('demo:14',), ('demo:24',)], facts={'voice': 'gentle'},
                                  observe=('armed', 'questions'))
        self.assertEqual(result.grants, ('demo:23', 'demo:24'))
        self.assertEqual(dict(result.values), {'armed': False, 'questions': 2})
        missing = self.flow.follow('start', [('demo:23',)], budget=1)
        self.assertEqual(missing.grants, ())

    def test_unknown_conditions_and_menu_omissions(self):
        result = self.follow(4, 14, 23)
        self.assertEqual(result.status, 'conditional')
        self.assertIn('demo:22',result.unknown)
        self.assertEqual(result.extra,('demo:11','demo:11'))
        self.assertEqual(self.follow(4, 14, 26,voice='harsh').status,'matched')
        self.assertEqual(self.follow(4, 14, 26,voice='gentle').status,'blocked')

    def test_map_projection_uses_operation_ids_and_script_options(self):
        mapping = {
            'entrances': {}, 'chapters': {'doors': 'doors'},
            'operations': {'take': 'demo:4', 'ask': 'demo:11', 'give': 'demo:14'},
            'exclude': {'leave': 'demo:4'},
        }
        points = ['take', 'doors', 'ask', 'ask', 'give']
        verify_bindings(self.flow, mapping, set(points + ['leave']))
        route = dict(key='zch1', origin='', operations=points)
        groups, skip = project_route(self.flow, route, mapping, {})
        self.assertEqual(self.flow.follow('start', groups + [('demo:23',)], excluded=skip,
                                         facts=dict(voice='gentle')).status, 'matched')
        route['operations'][0] = 'leave'
        groups, skip = project_route(self.flow, route, mapping, {})
        self.assertEqual(self.flow.follow('start', groups, excluded=skip).status, 'blocked')
        with self.assertRaises(ValueError):
            verify_bindings(self.flow, mapping, {'doors'})
        mapping['operations']['give'] = 'demo:98'
        with self.assertRaises(ValueError):
            verify_bindings(self.flow, mapping, set(points + ['take']))

    def test_one_pass_and_protected_choices(self):
        self.assertEqual(self.follow(4,7).status,'blocked')
        flow = ScriptFlow({'demo':STORY.replace('    return\nlabel exit:', '    jump start\nlabel exit:').splitlines()})
        self.assertEqual(flow.follow('start', [('demo:4',), ('demo:7',)], barriers={'start'}).status,'blocked')
        self.assertEqual(flow.follow('start', [('demo:4',), ('demo:14',)], excluded={'demo:11'}).status,'blocked')

    def test_cross_file_labels_and_shared_grants(self):
        flow=ScriptFlow({'demo':STORY.splitlines(),'intro':['label other:','    jump start']})
        self.assertEqual(flow.follow('other',[('demo:4','demo:7'), ('demo:16',)]).status,'matched')
        self.assertEqual(compare_grants(flow,'demo:23','demo:24'),'together')
        self.assertEqual(compare_grants(flow,'demo:23','demo:26'),'separate')

    def test_implicit_changes_and_unsupported_values(self):
        flow=ScriptFlow({'s': ['label start:', '    $ ready = game.dynamic()', '    if ready:', '        jump end','    return','label end:','    return']})
        self.assertEqual(flow.follow('start',[('s:6',)]).status,'conditional')
        self.assertEqual(flow.follow('start',[('s:99',)]).status,'unmapped')

    def test_limited_search_cannot_certify_a_conflict(self):
        result = self.flow.follow('start',[('demo:23',)],budget=1)
        self.assertEqual(result.status,'limit')

    def test_reward_before_chapter_transition(self):
        flow = ScriptFlow({'demo': [
            'label start:', '    $ gallery_demo.unlock_item(1)',
            '    jump chapter', 'label chapter:', '    return',
        ]})
        path = [('demo:4',)]
        insert_reward(flow, path, ('demo:2',), {'start'})
        self.assertEqual(path, [('demo:2',), ('demo:4',)])
        self.assertEqual(flow.follow('start', path).status, 'matched')

    def test_acceptance_reports_incomplete_search(self):
        rows = [dict(id='demo_1', origin='', status='limit', site='trial', grants=[])]
        with self.assertRaisesRegex(ValueError, 'demo_1'):
            check_results(rows, [])
        rows[0]['status'] = 'conditional'
        with self.assertRaisesRegex(ValueError, 'demo_1'):
            check_results(rows, [])
        rows[0]['status'] = 'matched'
        check_results(rows, [])
        pair = dict(memory='demo_1', achievement='ACH_DEMO', simultaneous=True,
                    relation='together', linked=[], witnessed=[])
        with self.assertRaisesRegex(ValueError, 'ACH_DEMO'):
            check_results(rows, [pair])
        pair.update(simultaneous=False, relation='exclusive', witnessed=['demo_1'])
        with self.assertRaisesRegex(ValueError, '互斥'):
            check_results(rows, [pair])
        pair.update(relation='route')
        check_results(rows, [pair])

    def test_gallery_capacity_and_credit_condition(self):
        def verify(size, result):
            gallery = [
                'gallery_demo = GalleryParent(2, "demo")', 'routesParent.append(gallery_demo)',
                'if not routesParent[routeIndex].get_flag():',
                '    return', 'if not routesParent[routeIndex].items[itemIndex].get_flag():',
                '    return', 'achievement.grant("ACH_GALLERY_FIXED")',
            ]
            credits = ['label credits:', '    if final_ending != "good":',
                       '        $ achievement.grant("ACH_CREDITS")']
            flow = ScriptFlow({'credits': credits, 'gallery_staging': gallery})
            return check_global(flow, gallery, [{'key': 'demo', 'cells': [None]*size}],
                                [{'result':result}])
        self.assertEqual(verify(2, 'liberation')['画廊格位'], 2)
        with self.assertRaises(ValueError):
            verify(1, 'liberation')
        with self.assertRaises(ValueError):
            verify(2, 'good')

    def test_conditional_loop_between_rewards(self):
        flow = ScriptFlow({'s': [
            'label start:', '    $ gallery_demo.unlock_item(1)',
            'label test:', '    if game_state:', '        jump test',
            '    $ achievement.grant("ACH_DEMO")', '    return',
        ]})
        self.assertEqual(compare_grants(flow, 's:2', 's:6'), 'separate')

    def test_visual_changes_leave_the_same_path(self):
        flow = ScriptFlow({'s': [
            'label start:', '    if persistent.quick_menu:', '        $ visible = False',
            '    else:', '        $ visible = True', '    $ achievement.grant("ACH_DEMO")',
        ]})
        self.assertEqual(flow.follow('start', [('s:6',)]).status, 'matched')

    def test_comparisons_and_nested_visual_branches(self):
        flow = ScriptFlow({'s': [
            'label start:', '    $ active = True', '    $ active == False',
            '    if persistent.tooltip:', '        if platform:', '            $ hidden = False',
            '        else:', '            $ hidden = True', '    if active:',
            '        $ achievement.grant("ACH_DEMO")',
        ]})
        self.assertNotIn('s:3', flow.arcs)
        self.assertEqual(flow.follow('start', [('s:10',)]).status, 'matched')

    def test_game_exit_stops_one_run(self):
        flow = ScriptFlow({'s': [
            'label start:', '    $ renpy.quit()', '    $ achievement.grant("ACH_DEMO")',
        ]})
        self.assertEqual(flow.follow('start', [('s:3',)]).status, 'blocked')

    def test_action_sequence_reaches_the_reward(self):
        steps = [('a:1',), ('a:4', 'a:6'), ('a:6',)]
        self.assertTrue(ends_with_actions(['a:0', 'a:1', 'a:4', 'a:6'], steps))
        self.assertTrue(ends_with_actions(['a:1', 'a:6', 'a:6'], steps))
        self.assertFalse(ends_with_actions(['a:1', 'a:6'], steps))
        self.assertFalse(ends_with_actions(['a:1', 'a:3', 'a:4', 'a:6'], steps))
        self.assertFalse(ends_with_actions(['a:1', 'a:4', 'a:6', 'a:8'], steps))

    def test_entry_examples_cover_each_menu(self):
        entry = ['a:1', 'a:2']
        steps = [('b:1', 'b:2')]
        self.assertTrue(follows_entry(['a:1', 'a:2', 'b:2'], entry, steps, False))
        self.assertTrue(follows_entry(['a:1', 'a:2', 'b:1', 'mirror:1'], entry, steps, True))
        self.assertFalse(follows_entry(['a:1', 'a:2', 'b:1'], entry, steps, True))
        self.assertFalse(follows_entry(['a:1', 'a:2', 'a:3', 'b:1'], entry, steps, False))
        self.assertFalse(follows_entry(['a:1', 'a:3', 'b:1'], entry, steps, False))
        self.assertFalse(follows_entry(['a:1', 'a:2', 'b:1', 'b:2', 'mirror:1'], entry, steps, True))

    def test_delivery_origin_and_order(self):
        scene = {'mode': 'replay', 'deliverySteps': {'left': ['a:1', 'a:3'], 'right': ['b:3']}}
        route = {'key': 'a', 'origin': 'left', 'id': 'a_1', 'menus': [], 'checkpoint': scene}
        self.assertEqual(required_menu(route), [('a:1',), ('a:3',)])
        self.assertTrue(follows_delivery(['x:1', 'a:1', 'a:3', 'mirror:1'], route))
        self.assertFalse(follows_delivery(['a:1', 'a:2', 'a:3', 'mirror:1'], route))
        self.assertFalse(follows_delivery(['b:3', 'mirror:1'], route))
        route['origin'] = 'right'
        self.assertEqual(required_menu(route), [('b:3',)])
        self.assertTrue(follows_delivery(['b:3', 'begin_quiet:1'], route))

    def test_replay_outcome_assignment(self):
        scene = {'mode': 'replay', 'outcomes': ['demo']}
        with self.assertRaisesRegex(ValueError, '多条回放'):
            check_replay_orders(self.flow, [scene, scene], [{'id': 'demo'}], {})
        with self.assertRaisesRegex(ValueError, '一一对应'):
            check_replay_orders(self.flow, [scene], [{'id': 'other'}], {})

    def test_stop_at_grant(self):
        flow = ScriptFlow({'s': [
            'label start:', '    $ gallery_demo.unlock_item(1)', '    menu:',
            '        "Continue":', '            $ gallery_demo.unlock_item(2)',
        ]})
        plan = [('s:2',)]
        self.assertEqual(flow.follow('start', plan, required=[('s:4',)], stop_on=set(plan[0])).status, 'blocked')
        self.assertEqual(flow.follow('start', plan, stop_on=set(plan[0])).status, 'matched')

    def test_indirect_state_and_branches(self):
        flow = ScriptFlow({'s': [
            'label start:', '    $ armed = False', '    $ holding = armed',
            '    if holding:', '        $ achievement.grant("ACH_DEMO")',
        ]})
        self.assertEqual(flow.follow('start', [('s:5',)]).status, 'blocked')

if __name__ == '__main__':
    unittest.main()
