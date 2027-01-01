"""用独立的分支片段检查脚本与图上操作的对照。"""
import os
import sys
import unittest
from copy import deepcopy
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from route_scripts import UNKNOWN, ScriptFlow, compare_grants, expression, truth_of, value_of
from choices_verify import verify_conditional_menus
from verify_forks import (rule_positions, verify_voices, verify_transfers, verify_neighbors, verify_menus,
                          verify_sources, collection_paths, verify_menu_conditions, verify_sequences,
                          replay_sequences, verify_menu_prefixes)
from verify_routes import (project_route, verify_bindings, insert_reward, check_global, check_results,
                           required_menu, guide_paths, check_action_binding, check_mirror_boundary,
                           menu_variants, check_alternatives, action_outcomes,
                           ends_with_actions, follows_delivery, check_replay_orders, follows_entry,
                           data, script_sources, verify_conditional_catalog, verify_conditional_paths, EXAMPLES)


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
    def test_conditions_retain_operand_values_and_boolean_identity(self):
        def lookup(name):
            return {'value': 0, 'flag': False}.get(name, UNKNOWN)

        self.assertIs(truth_of(expression('value is not False'), lookup), True)
        self.assertIs(truth_of(expression('flag is False'), lookup), True)
        self.assertIs(truth_of(expression('value == False'), lookup), True)
        self.assertIs(truth_of(expression('(value or 2) == 2'), lookup), True)
        self.assertEqual(value_of(expression('value or 2'), lookup), 2)
        self.assertEqual(value_of(expression('2 and "done"'), lookup), 'done')
        self.assertIs(value_of(expression('unknown or 2'), lookup), UNKNOWN)
        self.assertIs(truth_of(expression('unknown or 2'), lookup), True)
        self.assertIs(truth_of(expression('unknown and 0'), lookup), False)
        self.assertIs(truth_of(expression('not (unknown and 0)'), lookup), True)
        self.assertIs(truth_of(expression('value is 0'), lookup), UNKNOWN)

    def test_exact_sequence_precedes_shorter_supplemented_path(self):
        source = '''label start:
    if direct:
        jump leaf
    else:
        menu:
            "快捷路线":
                jump stop
label leaf:
    $ marker = True
    jump link
label link:
    $ marker = False
    jump stop
label stop:
    return
default direct = True'''
        flow = ScriptFlow({'s': source.splitlines()})
        stop = (flow.labels['stop'],)
        self.assertEqual(flow.prove_sequence('start', (stop,)).status, 'exact')
        required = flow.prove_sequence('start', (stop,), facts={'direct': False})
        self.assertEqual(required.status, 'required')
        self.assertEqual(required.exact.status, 'blocked')
        self.assertEqual(required.restricted.status, 'blocked')
        self.assertEqual(set(required.options), flow.choices)
        unknown = ScriptFlow({'s': source.splitlines()[:-1]})
        self.assertEqual(unknown.prove_sequence('start', (stop,)).status, 'conditional')
        self.assertEqual(flow.prove_sequence('start', (stop,), budget=1).status, 'limit')

    def test_omission_compares_stop_values_and_awards(self):
        source = '''label start:
    menu:
        "问一句":
            $ questions += 1
            {effect}
            jump start
        "直接离开":
            jump stop
label stop:
    return
default questions = 0
default trait_guide = False'''
        for effect, expected in (('pass', 'optional'),
                                 ('$ achievement.grant("ACH_REPLY")', 'different'),
                                 ('$ trait_guide = True', 'different')):
            with self.subTest(effect=effect):
                flow = ScriptFlow({'s': source.format(effect=effect).splitlines()})
                ask, leave = sorted(flow.choices, key=lambda r: int(r.split(':')[1]))
                stop = (flow.labels['stop'],)
                scope = {'observe': ('trait_guide',)}
                steps = ((leave,), stop)
                example = flow.follow(ask, steps, **scope)
                self.assertEqual(example.extra, (ask,))
                self.assertEqual(flow.prove_sequence('start', steps, **scope).status, 'exact')
                proof = flow.prove_sequence('start', steps, example=example, **scope)
                self.assertEqual(proof.status, expected)
                self.assertEqual(proof.restricted.choices, (leave,))
    def test_conditional_menu_verifies_script_order_and_visibility(self):
        script = [
            'label start:', '    menu:',
            '        "Ask" if available:', '            jump start',
            '        "Leave" if mound_can_attempt_flee:', '            return',
        ]
        scripts = {'s': script}
        flow = ScriptFlow(scripts)
        catalog = {'options': {ref: {'source': ['scripts/s.rpy', line]}
                               for ref, line in [('s:3', 3), ('s:5', 5)]}}
        table = {
            'menus': {'s:2': ['s:3', 's:5']},
            'conditions': {'s:3': 'available', 's:5': 'mound_can_attempt_flee'},
            'emptyReturn': {'sites': [{'leave': ['s:5']}]},
        }
        verify_conditional_menus(flow, scripts, catalog, table)
        with self.assertRaisesRegex(ValueError, '顺序'):
            verify_conditional_menus(flow, scripts, catalog, {**table, 'menus': {'s:2': ['s:5', 's:3']}})
        with self.assertRaisesRegex(ValueError, '显示条件'):
            verify_conditional_menus(flow, scripts, catalog, {**table, 'conditions': {}})
        with self.assertRaisesRegex(ValueError, '离开菜单覆盖'):
            verify_conditional_menus(flow, scripts, catalog, {**table, 'emptyReturn': {'sites': []}})

    def test_replay_checks_the_complete_order_including_repeated_choices(self):
        walk = {'start': 'start', 'facts': {}, 'choices': ('demo:4', 'demo:11', 'demo:11', 'demo:14')}
        menu = {**walk, 'alternatives': []}
        self.assertEqual(replay_sequences(self.flow, [menu], [{**walk, 'detail': False}]), 1)
        menu['choices'] = ('demo:4', 'demo:11', 'demo:14')
        with self.assertRaisesRegex(ValueError, '菜单回放'):
            replay_sequences(self.flow, [menu], [])

    def test_declared_prefix_must_stop_at_the_script_menu_with_the_target_visible(self):
        take, ask, give = 'demo:4', 'demo:11', 'demo:14'
        prefix = [take, ask, ask]
        proofs = verify_menu_prefixes(self.flow, {give: prefix})
        self.assertEqual(proofs[0]['choices'], (*prefix, give))
        self.assertEqual(replay_sequences(self.flow, [], [], proofs), 1)
        for wrong in ([take, ask], [ask, take, ask], []):
            with self.subTest(prefix=wrong), self.assertRaisesRegex(ValueError, '菜单前缀'):
                verify_menu_prefixes(self.flow, {give: wrong})

    def test_menu_condition_uses_the_visit_and_an_optional_action_in_the_same_menu(self):
        flow = ScriptFlow({'story': [
            'label start:', '    menu:', '        "Take" if not held:', '            $ held = True',
            '            jump start', '        "Use" if held:', '            return',
        ]})
        item = {'point': 2, 'id': 'use', 'script': ['story:6']}
        state = {'conditions': {'blade': False}, 'options': [2]}
        rows = [{'point': 1, 'options': [item], 'contexts': [state]}]
        conditions = {'blade': 'held'}
        with self.assertRaisesRegex(ValueError, '菜单条件'):
            verify_menu_conditions(flow, rows, {}, conditions)
        checks = verify_menu_conditions(flow, rows, {'use': {'set': {'blade': True}}}, conditions)
        self.assertEqual(checks[0]['preparation'], ['story:3', 'story:6'])
        state['conditions']['blade'] = True
        self.assertEqual(verify_menu_conditions(flow, rows, {}, conditions)[0]['preparation'], [])

    def test_adjacent_menu_choices_share_the_same_game_state(self):
        flow = ScriptFlow({'story': [
            'label start:', '    menu:', '        "Take":', '            $ held = True',
            '        "Leave":', '            $ held = False',
            '    menu:', '        "Use" if held:', '            return',
        ]})
        first = {'point': 2, 'script': ['story:5'], 'nextFork': 3, 'nextOptions': [4]}
        later = {'point': 4, 'script': ['story:8']}
        rows = [{'point': 1, 'options': [first]}, {'point': 3, 'options': [later]}]
        mapping = {'chapters': {}, 'entrances': {}}
        neighbors = verify_neighbors(flow, rows, mapping)
        menus = verify_menus(flow, rows, [])
        with self.assertRaisesRegex(ValueError, '连续选项'):
            verify_sequences(flow, neighbors, menus, [])
        first['script'] = ['story:3']
        neighbors = verify_neighbors(flow, rows, mapping)
        menus = verify_menus(flow, rows, [])
        sequence, = verify_sequences(flow, neighbors, menus, [])
        self.assertEqual(sequence['choices'], ('story:3', 'story:8'))

    def test_branch_sources_belong_to_their_map_entrance(self):
        scripts = {'story': [
            'label start:', '    menu:', '        "Walk":', '            jump bridge',
            'label bridge:', '    $ crossed = True', '    jump garden',
            'label garden:', '    $ inside = True',
        ]}
        flow = ScriptFlow(scripts)
        mapping = {'chapters': {'gate': 'garden'}, 'entrances': {}, 'stages': {'begin': ['start']}}
        option = {'point': 2, 'script': ['story:3'], 'scene': [], 'rules': []}
        condition = {'point': 3, 'script': [], 'scene': [], 'rules': ['story:5-6']}
        rows = [{'point': 1, 'entries': ['start'], 'options': [option, condition]}]
        checks = verify_sources(flow, rows, mapping, scripts)
        self.assertEqual(checks[1]['entries'], {'start': ['story:5', 'story:6']})
        option['scene'] = ['story:9']
        with self.assertRaisesRegex(ValueError, 'story:9'):
            verify_sources(flow, rows, mapping, scripts)
        rows[0]['entries'].append('garden')
        checks = verify_sources(flow, rows, mapping, scripts)
        self.assertEqual(checks[0]['entries'], {'start': ['story:3'], 'garden': ['story:9']})
        condition['rules'] = ['story:8-9']
        rows[0]['entries'] = ['start']
        option['scene'] = []
        with self.assertRaisesRegex(ValueError, 'story:8'):
            verify_sources(flow, rows, mapping, scripts)

    def test_collection_evidence_uses_each_visited_branch_and_origin(self):
        route = {'id': 'page', 'origin': 'first', 'operations': ['fork', 'right', 'meeting'],
                 'variants': [{'operations': ['fork', 'left', 'meeting']}], 'alternateActions': []}
        detail = {'status': 'matched', 'variants': [{'status': 'conditional'}], 'alternateActions': []}
        linked = collection_paths([route], [detail])
        self.assertEqual(linked['fork', 'right'], {('page', 'first')})
        self.assertNotIn(('fork', 'left'), linked)
        self.assertNotIn(('fork', 'meeting'), linked)

    def test_consecutive_choices_follow_the_selected_branch(self):
        flow = ScriptFlow({'story': [
            'label start:', '    menu:', '        "Talk":', '            jump meeting',
            '        "Flee":', '            jump outside',
            'label meeting:', '    menu:', '        "Listen":', '            return',
            'label outside:', '    jump meeting',
        ]})
        first = {'point': 2, 'script': ['story:3'], 'nextFork': 3, 'nextOptions': [4]}
        later = {'point': 4, 'script': [], 'scene': ['story:9']}
        rows = [{'point': 1, 'options': [first]}, {'point': 3, 'options': [later]}]
        mapping = {'chapters': {'other': 'outside'}, 'entrances': {}}
        self.assertEqual(len(verify_neighbors(flow, rows, mapping)), 1)
        first['script'] = ['story:5']
        with self.assertRaisesRegex(ValueError, '连续分岔'):
            verify_neighbors(flow, rows, mapping)

    def test_menu_proof_uses_actual_choices_and_conditions(self):
        rows = [{'point': 1, 'options': [{'point': 2, 'script': [], 'scene': ['demo:14']}]}]
        example = {'start': 'start', 'status': 'matched', 'facts': {},
                   'choices': ('demo:4','demo:11','demo:11','demo:17')}
        path, = verify_menus(self.flow, rows, [example])
        self.assertEqual(path['choices'], ('demo:4', 'demo:11', 'demo:11', 'demo:14'))
        blocked = ScriptFlow({'demo': ['label start:', '    menu:', '        "Refuse" if False:',
                                       '            return']})
        rows[0]['options'][0]['scene'] = ['demo:3']
        with self.assertRaisesRegex(ValueError, '菜单'):
            verify_menus(blocked, rows, [])

    def test_every_alternative_requires_a_reachable_choice(self):
        flow = ScriptFlow({'scene': [
            'label start:', '    menu:', '        "Leave":', '            return',
            '        "Remind" if warned:', '            return',
            'label earlier:', '    menu:', '        "Warn":', '            $ warned = True',
            '            return', 'default warned = False',
        ]})
        rows = [{'point': 1, 'options': [{'point': 2, 'script': ['scene:3', 'scene:5']}]}]
        with self.assertRaisesRegex(ValueError, 'scene:5'):
            verify_menus(flow, rows, [])
        setup = {'scene:5': {'start': 'earlier', 'option': 'scene:9', 'effect': 'scene:10'}}
        path, = verify_menus(flow, rows, [], setup)
        self.assertEqual(path['choices'], ('scene:3',))
        other, = path['alternatives']
        self.assertEqual(other['choices'], ('scene:5',))
        self.assertEqual(other['facts'], {'warned': True})

    def test_chapter_transfer_stops_at_the_first_entry(self):
        sample = {'demo': ['label start:', '    menu:', '        "Advance":', '            jump gate',
                           'label gate:', '    jump end', 'label end:', '    return']}
        flow = ScriptFlow(sample)
        item = {'chapterEntry': 'gate', 'script': ['demo:3'], 'point': 2, 'id': 'advance'}
        rows = [{'point': 1, 'options': [item]}]
        bindings = {'chapters': {'a': 'gate', 'b': 'end'}, 'entrances': {}}
        config = {'voices': {'conditions': {}, 'cases': {}}, 'transfers': {}}
        self.assertEqual(len(verify_transfers(flow, rows, bindings, {}, config)), 1)
        item['chapterEntry'] = 'end'
        with self.assertRaises(ValueError):
            verify_transfers(flow, rows, bindings, {}, config)

    def test_guide_menus_fill_gaps_between_mapped_choices(self):
        self.flow.labels['entry_1_start'] = 'demo:19'
        mapping = {'entrances': {'gate': 'entry'}, 'chapters': {}, 'exclude': {},
                   'operations': {'a': 'demo:4', 'c': 'demo:14'}}
        route = dict(key='entry', origin='', operations=['a', 'c', 'gate'])
        groups, _ = project_route(self.flow, route, mapping, {'entry': ['demo:4', 'demo:11', 'demo:14']})
        self.assertEqual(groups, [('demo:4',), ('demo:11',), ('demo:14',), ('demo:19',)])

    def test_fork_sources(self):
        scripts = {'first': [''] * 3, 'second': ['']}
        self.assertEqual(list(rule_positions('first:1,2-3; second:1', scripts)),
                         ['first:1', 'first:2', 'first:3', 'second:1'])
        for location in ['first:0', 'second:1-2', 'first:2-1', 'other:3']:
            with self.assertRaises(ValueError):
                list(rule_positions(location, scripts))

    def test_voice_path_requires_the_chosen_action(self):
        scripts = {'scene': [
            'label start:', '    menu:', '        "Proceed":',
            '            $ trait_hunted = True', '            return',
            '        "Leave":', '            return',
        ]}
        flow = ScriptFlow(scripts)
        rule = {'ref': 'scene:3-7', 'set': {'needleVoice': 'hunted'}}
        scenarios = {'conditions': {}, 'cases': {}}
        actions = {'go': 'scene:3'}
        self.assertEqual(len(verify_voices(flow, scripts, {'go': rule}, actions, scenarios)), 1)
        with self.assertRaises(ValueError):
            verify_voices(flow, scripts, {'go': rule}, {'go': ['scene:3', 'scene:6']}, scenarios)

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

    def test_optional_menu_has_a_path_for_each_choice_and_for_skipping_it(self):
        choices = ['heart:1', 'heart:2']
        menu = {'step': 'goal-heart', 'kind': 'choose', 'options': choices, 'optional': choices}
        self.assertEqual(required_menu({'id': 'heart', 'menus': [menu]}), [])
        variants = list(menu_variants([menu]))
        self.assertEqual({tuple(group[0] for group in path) for path, _, _ in variants},
                         {(), ('heart:1',), ('heart:2',)})
        self.assertEqual(next(excluded for path, excluded, _ in variants if not path), set(choices))

    def test_blade_choices_at_distinct_cabins_are_independent(self):
        menus = [menu for room in ('beast', 'den') for menu in (
            {'step': room, 'kind': 'sequence', 'blade': 'armed', 'options': [room + 'Take', room]},
            {'step': room, 'kind': 'single', 'blade': 'unarmed', 'options': [room]},
        )]
        paths = list(menu_variants(menus))
        self.assertEqual(len(paths), 4)
        self.assertIn(([('beastTake',), ('beast',), ('den',)], {'denTake'}),
                      [(path, excluded) for path, excluded, _ in paths])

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
        rows[0]['site'] = 'wait-with-the-mound'
        with self.assertRaisesRegex(ValueError, 'demo_1'):
            check_results(rows, [])
        rows[0]['status'] = 'resumed'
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

GAME = Path(os.environ.get('STP_GAME', ''))


@unittest.skipUnless((GAME / 'game' / 'archive.rpa').is_file(), '需要本机游戏包')
class GameConditionalMenuTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.flow = ScriptFlow(script_sources(GAME))
        cls.table = data('conditional-menus')
        cls.routes = data('routes')
        cls.choices = data('choices')
        cls.actions = data('map-actions')

    def verify_catalog(self, table):
        verify_conditional_catalog(self.flow, table, self.routes, self.choices, self.actions)

    def test_each_required_option_is_independent_of_its_condition_registration(self):
        self.verify_catalog(self.table)
        for menu, refs in self.table['menus'].items():
            for ref in refs:
                table = deepcopy(self.table)
                table['menus'][menu].remove(ref)
                table['conditions'].pop(ref, None)
                with self.subTest(menu=menu, option=ref), self.assertRaisesRegex(ValueError, '登记不完整'):
                    self.verify_catalog(table)

    def test_each_required_menu_is_rejected_when_its_entire_registration_is_removed(self):
        for menu, refs in self.table['menus'].items():
            table = deepcopy(self.table)
            del table['menus'][menu]
            for ref in refs:
                table['conditions'].pop(ref, None)
            with self.subTest(menu=menu), self.assertRaisesRegex(ValueError, '登记不完整'):
                self.verify_catalog(table)

    def test_second_chapter_leave_requires_the_declared_choices_in_actual_order(self):
        table = deepcopy(self.table)
        table['emptyReturn']['secondChapter'].clear()
        with self.assertRaisesRegex(ValueError, '条件走法'):
            verify_conditional_paths(self.flow, table, self.routes, self.choices)

    def test_declared_game_prefixes_are_replayed_to_their_exact_menus(self):
        declared = EXAMPLES['menuPrefixes']
        self.assertTrue(declared)
        proofs = verify_menu_prefixes(self.flow, declared)
        self.assertEqual(replay_sequences(self.flow, [], [], proofs), len(declared))
        for target, prefix in declared.items():
            with self.subTest(target=target), self.assertRaisesRegex(ValueError, '菜单前缀'):
                verify_menu_prefixes(self.flow, {target: prefix[:-1]})


if __name__ == '__main__':
    unittest.main()
