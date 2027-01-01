"""按地图分岔验证游戏菜单、前后选择、章节入口和同行声音。"""

import ast
import json
from collections import Counter, defaultdict, deque
from itertools import pairwise
from route_scripts import UNKNOWN, value_of

RUN_BOUNDARIES = {'start', 'restart_start', 'credits'}


def collection_paths(routes, results):
    """以经过分岔的相邻位置为准，汇合点相同的走法仍分别关联各自的收集目标。"""
    linked = defaultdict(set)
    for route, result in zip(routes, results, strict=True):
        pairs = [(route, result)]
        for field in ('variants', 'alternateActions'):
            pairs.extend(zip(route[field], result[field], strict=True))
        for path, evidence in pairs:
            if evidence['status'] == 'matched':
                for segment in pairwise(path['operations']):
                    linked[segment].add((route['id'], route['origin']))
    return linked


def menu_refs(flow, item):
    return tuple(ref for ref in item['script'] or item.get('scene', ()) if ref in flow.choices)


def prepare_in_menu(flow, targets, facts, changes):
    """地图把拿刀和下一项行动写在一起时，在同一个菜单中查找能实际改变状态的选项。"""
    required = {key: value for key, value in changes.items() if key in facts and facts[key] != value}
    if not required:
        return
    for target in targets:
        for menu in flow.reverse[target]:
            if flow.statements[menu].kind != 'menu':
                continue
            for option in flow.arcs[menu]:
                if option == target:
                    continue
                path = flow.follow(option, [(option,), (target,)], facts=facts, observe=tuple(required),
                                   excluded=flow.choices - {option, target})
                if (path.status == 'matched' and path.choices == (option, target)
                        and dict(path.values) == required):
                    return list(path.choices)


def verify_menu_conditions(flow, rows, rules, bindings):
    """仅在脚本明确排斥地图的已知状态时判定冲突。保留影响判断的变量与同菜单操作。"""
    checks = []
    for row in rows:
        for item in row['options']:
            targets = menu_refs(flow, item)
            conditions = [flow.statements[ref].payload for ref in targets]
            names = {node.id for expr in conditions if expr for node in ast.walk(expr)
                     if isinstance(node, ast.Name)}
            checked = set()
            for context in row['contexts']:
                if item['point'] not in context['options']:
                    continue
                facts = {bindings[name]: value for name, value in context['conditions'].items()
                         if bindings.get(name) in names}
                key = frozenset(facts.items())
                if not facts or key in checked:
                    continue
                checked.add(key)
                preparation = []
                if all(value_of(expr, lambda k: facts.get(k, UNKNOWN)) is False for expr in conditions):
                    updates = rules.get(item['id'], {}).get('set', {})
                    changes = {bindings[k]: v for k, v in updates.items() if k in bindings}
                    preparation = prepare_in_menu(flow, targets, facts, changes)
                    if not preparation:
                        raise ValueError(f"分岔 {row['point']} → {item['point']} 在 {facts} 下"
                                         f"与菜单条件冲突 {targets}")
                checks.append({'source': row['point'], 'point': item['point'], 'facts': facts,
                               'targets': targets, 'preparation': preparation})
    return checks


def chapter_labels(mapping):
    return set(mapping['chapters'].values()) | {k + '_1_start' for k in mapping['entrances'].values()}


def chapter_boundaries(flow, mapping):
    stops = RUN_BOUNDARIES | {'mirror_sort', 'begin_quiet'}
    return frozenset(flow.labels[name] for name in chapter_labels(mapping) | (stops & flow.labels.keys()))


def verify_sources(flow, rows, mapping, scripts):
    """从实际入口正向遍历，检查分支引用的每个脚本位置都在相应的章节内。"""
    entries = chapter_labels(mapping) | {label for names in mapping['stages'].values() for label in names}
    boundaries = {flow.labels[name] for name in entries | (RUN_BOUNDARIES & flow.labels.keys())}
    reachable = {}
    for label in entries:
        start = flow.labels[label]
        seen = {start}
        queue = deque([start])
        while queue:
            for ref in flow.arcs[queue.popleft()]:
                if ref is not None and ref not in seen and ref not in boundaries:
                    seen.add(ref)
                    queue.append(ref)
        reachable[label] = seen
    records = []
    for row in rows:
        for item in row['options']:
            # 选项附带的条件可能描述下一章的结果。纯条件分支以条件所在的语句为锚点。
            refs = item['script'] + item['scene'] or [
                ref for rule in item['rules'] for ref in rule_positions(rule, scripts) if ref in flow.statements
            ]
            matches = defaultdict(list)
            for ref in dict.fromkeys(refs):
                label = next((name for name in row['entries'] if ref in reachable[name]), None)
                if not label:
                    raise ValueError(f"分岔 {row['point']} → {item['point']} 的脚本位置 {ref} "
                                     f"从 {row['entries']} 无法在本章抵达")
                matches[label].append(ref)
            if not matches:
                raise ValueError(f"分岔 {row['point']} → {item['point']} 缺少可执行的脚本位置")
            records.append({'source': row['point'], 'point': item['point'], 'entries': dict(matches)})
    return records


def verify_neighbors(flow, rows, mapping):
    """地图上连续可选的两步，在剧本中也要按序相连。重开和跨章节不能充当连接。"""
    barriers = chapter_boundaries(flow, mapping)
    lookup = {row['point']: {entry['point']: menu_refs(flow, entry) for entry in row['options']}
              for row in rows}
    checks = []
    for row in rows:
        for item in row['options']:
            starts = lookup[row['point']][item['point']]
            if not starts or 'nextFork' not in item:
                continue
            for option in item['nextOptions']:
                targets = lookup[item['nextFork']][option]
                if not targets:
                    continue
                distances = flow.distances(targets, barriers)
                connected = tuple(ref for ref in starts
                                  if any(p not in barriers and p in distances for p in flow.arcs[ref]))
                # 一次菜单选择有时分两处标注，后者用持刀等条件细分前者。
                detail = not connected and set(targets) < set(starts)
                if not connected and not detail:
                    raise ValueError(f"连续分岔 {row['point']} → {item['point']} → "
                                     f"{item['nextFork']} → {option} 在剧本中断开，{starts} → {targets}")
                checks.append({'source': row['point'], 'option': item['point'], 'next': item['nextFork'],
                               'choice': option, 'detail': detail, 'starts': connected or targets, 'to': targets})
    return checks


def route_examples(routes):
    for route in routes:
        for path in (route, *route.get('variants', ()), *route.get('alternateActions', ())):
            if path['status'] == 'matched' and path.get('kind') != 'replay' and path.get('start'):
                yield path


def sequence_prefixes(paths, starts, targets):
    for start in starts:
        for path, index in paths[start]:
            yield path, tuple(path['choices'][:index + 1])
    # 两个示例的较早选择可能不同。在共同的菜单操作处换用另一条来路，重新推演整段。
    for start in starts:
        for path, index in paths[start]:
            left = tuple(path['choices'][:index + 1])
            for target in targets:
                for other, end in paths[target]:
                    right = tuple(other['choices'][:end])
                    for position in reversed(range(len(right))):
                        if right[position] in left:
                            prefix = right[:position] + left[left.index(right[position]):]
                            yield other, prefix
                            yield path, prefix
                            break


def sequence_path(flow, paths, starts, targets):
    for start in starts:
        for path, index in paths[start]:
            choices = path['choices']
            for end in range(index + 1, len(choices)):
                if choices[end] in targets:
                    return path, tuple(choices[:end + 1]), index
    attempted = set()
    for path, prefix in sequence_prefixes(paths, starts, targets):
        key = path['start'], frozenset(path['facts'].items()), prefix
        if key in attempted:
            continue
        attempted.add(key)
        steps = [(ref,) for ref in prefix] + [targets]
        result = flow.follow(path['start'], steps, facts=path['facts'], barriers=RUN_BOUNDARIES)
        if result.status == 'matched':
            index = max(i for i, ref in enumerate(result.choices[:-1]) if ref == prefix[-1])
            return path, result.choices, index


def verify_sequences(flow, neighbors, menus, routes):
    """两项选择必须能在同一次脚本推演中依次发生。"""
    paths = defaultdict(list)
    witnesses = [path for menu in menus for path in (menu, *menu['alternatives'])]
    for path in (*route_examples(routes), *witnesses):
        for index, ref in enumerate(path['choices']):
            paths[ref].append((path, index))
    verified = []
    for pair in neighbors:
        if pair['detail']:
            verified.append(pair)
            continue
        result = sequence_path(flow, paths, pair['starts'], pair['to'])
        if not result:
            raise ValueError(f"连续选项 {pair['source']} → {pair['option']} → {pair['next']} → "
                             f"{pair['choice']} 缺少满足同一组条件的走法")
        path, choices, index = result
        verified.append({**pair, 'start': path['start'], 'facts': path['facts'], 'choices': choices,
                         'firstIndex': index})
    return verified


def replay_sequences(flow, menus, neighbors, prefixes=()):
    """从各自起点重走报告中的完整选项序列，逐次计入重复选择。"""
    paths = [path for menu in menus for path in (menu, *menu['alternatives'])]
    paths.extend(pair for pair in neighbors if not pair['detail'])
    paths.extend(prefixes)
    replayed = set()
    for path in paths:
        choices = tuple(path['choices'])
        key = path['start'], frozenset(path['facts'].items()), choices
        if key in replayed:
            continue
        replay = flow.follow(path['start'], [(ref,) for ref in choices],
                             facts=path['facts'], barriers=RUN_BOUNDARIES)
        if replay.status != 'matched' or replay.choices != choices:
            raise ValueError(f"菜单回放 {path['start']} → {choices[-1]} 与报告不符，"
                             f"{replay.status}，额外选项 {replay.extra}")
        replayed.add(key)
    return len(replayed)


def verify_menu_prefixes(flow, prefixes):
    """逐项执行声明的开局选择，并在目标选项所属的菜单停下。"""
    from route_history import exact_replay

    boundaries = {flow.labels[name] for name in RUN_BOUNDARIES if name in flow.labels}
    paths = []
    for target, choices in prefixes.items():
        replay = exact_replay(flow, choices, boundaries)
        menu = replay.menus[-1] if replay.menus else None
        if (replay.status != 'matched' or replay.choices != list(choices) or not menu
                or menu['ref'] != replay.stop or target not in menu['visible']):
            raise ValueError(f'菜单前缀未抵达可选的 {target}：{replay.stop}，'
                             f'{replay.status}，{replay.detail}')
        paths.append({'start': 'start', 'facts': {}, 'menu': menu['ref'], 'choices': (*choices, target)})
    return paths


def menu_prefixes(flow, target, examples, boundaries):
    """从目标菜单反向找已走过的选项。同一菜单换选项时，保留到该菜单为止的前缀。"""
    queue = deque([target])
    seen = {target}
    while queue:
        ref = queue.popleft()
        if ref in boundaries:
            continue
        if ref in examples:
            example, index = examples[ref]
            yield example, index + 1
        if flow.statements[ref].kind == 'menu' and target in flow.arcs[ref]:
            for sibling in flow.arcs[ref]:
                if sibling in examples:
                    yield examples[sibling]
        for previous in flow.reverse[ref]:
            if previous not in seen:
                seen.add(previous)
                queue.append(previous)
    yield {'start': 'start', 'facts': {}, 'choices': ()}, 0


def earlier_choice(flow, setup):
    """从先前章节实际触发一次赋值，把结果带入后续阶段的检查。"""
    if 'delivery' in setup:
        from route_history import delivery_state
        return delivery_state(flow, *setup['delivery'])
    effect = flow.statements[setup['effect']]
    if effect.kind != 'assign' or setup['option'] not in flow.choices:
        raise ValueError(f'菜单前置缺少选项或赋值 {setup}')
    name = effect.payload[0]
    result = flow.follow(setup['start'], [(setup['option'],), (effect.ref,)], observe=(name,))
    facts = dict(result.values)
    if result.status != 'matched' or name not in facts:
        raise ValueError(f'菜单前置未触发 {setup}')
    return facts


def menu_path(flow, target, examples, setup, boundaries):
    if target in examples and not setup:
        path, index = examples[target]
        return {'start': path['start'], 'facts': path['facts'], 'choices': path['choices'][:index + 1]}
    prior = earlier_choice(flow, setup) if setup else {}
    if setup and 'delivery' in setup:
        steps = [(ref,) for ref in (*setup.get('prefix', ()), target)]
        path = flow.follow('start', steps, facts=prior, barriers=RUN_BOUNDARIES)
        if path.status == 'matched':
            return {'start': 'start', 'facts': prior, 'choices': path.choices, 'prior': setup}
        return
    attempts = set()
    for path, size in menu_prefixes(flow, target, examples, boundaries):
        prefix = tuple(path['choices'][:size])
        facts = {**path['facts'], **prior}
        key = path['start'], frozenset(facts.items()), prefix
        if key in attempts:
            continue
        attempts.add(key)
        steps = [(ref,) for ref in (*prefix, target)]
        result = flow.follow(path['start'], steps, facts=facts, barriers=RUN_BOUNDARIES)
        if result.status == 'matched':
            return {'start': path['start'], 'facts': facts, 'choices': result.choices,
                    **({'prior': setup} if setup else {})}


def verify_menus(flow, rows, routes, prerequisites=None):
    """同一分支可能对应多个游戏选项，逐项核对后按地图位置归组。"""
    prerequisites = prerequisites or {}
    boundaries = {flow.labels[name] for name in RUN_BOUNDARIES if name in flow.labels}
    examples = {}
    for path in route_examples(routes):
        for index, ref in enumerate(path['choices']):
            if ref not in examples or examples[ref][1] > index:
                examples[ref] = path, index
    paths = []
    witnesses = {}
    for row in rows:
        for item in row['options']:
            targets = menu_refs(flow, item)
            if not targets:
                continue
            for ref in targets:
                if ref not in witnesses:
                    path = menu_path(flow, ref, examples, prerequisites.get(ref), boundaries)
                    if not path:
                        raise ValueError(f"分岔 {row['point']} → {item['point']} 未找到菜单 {ref} 的走法")
                    witnesses[ref] = path
            first, *others = (witnesses[ref] for ref in targets)
            paths.append({'source': row['point'], 'point': item['point'], **first, 'alternatives': others})
    return paths


def rule_positions(source, scripts):
    for group in source.split(';'):
        name, lines = group.strip().split(':')
        for span in lines.split(','):
            first, _, last = span.partition('-')
            start, end = int(first), int(last or first)
            if not 1 <= start <= end <= len(scripts.get(name, ())):
                raise ValueError(f'地图条件引用范围有误 {name}:{span}')
            for line in range(start, end + 1):
                yield f'{name}:{line}'


def scenario_facts(rule, point, scenarios):
    inputs = scenarios['conditions']
    facts = {inputs[q['name']]: q['value'] for q in rule.get('requires', []) if q['name'] in inputs}
    facts.update(scenarios['cases'].get(point, {}).get('facts', {}))
    return facts


def verify_voices(flow, scripts, rules, operations, scenarios):
    paths = []
    for point, rule in rules.items():
        for name, value in rule.get('set', {}).items():
            if not name.endswith('Voice') or value == 'none':
                continue
            trait = 'trait_' + value
            targets = [ref for ref in rule_positions(rule['ref'], scripts)
                       if (stmt := flow.statements.get(ref)) and stmt.kind == 'assign' and stmt.payload[0] == trait]
            case = scenarios['cases'].get(point, {})
            facts = scenario_facts(rule, point, scenarios)
            milestones = [(ref,) for ref in case.get('milestones', [])]
            choices = operations[point]
            starts = [choices] if isinstance(choices, str) else choices
            for start in starts:
                prior = {**facts, **case.get('prior', {}).get(start, {})}
                reached = flow.follow(start, [*milestones, targets], facts=prior, observe=(trait,))
                if (reached.status != 'matched' or dict(reached.values).get(trait) is not True
                        or not reached.choices or reached.choices[0] != start
                        or set(reached.choices) - set(starts) - set(case.get('milestones', []))):
                    raise ValueError(f'{point} 的 {start} 与同行声音 {value} 不符，{reached}')
                paths.append({'point': point, 'start': start, 'voice': value, 'targets': targets,
                              'choices': reached.choices, 'prior': prior})
    return paths


def verify_transfers(flow, rows, mapping, rules, scenarios):
    """地图走到首个章节入口时，脚本必须在同一轮、进入其他章节之前抵达该入口。"""
    barriers = chapter_boundaries(flow, mapping)
    paths = []
    for row in rows:
        for item in row['options']:
            if not item.get('chapterEntry'):
                continue
            target = flow.labels[item['chapterEntry']]
            sources = item['script'] or item.get('scene')
            if not sources:
                raise ValueError(f"{item['id']} 直达章节的分支缺少可执行脚本位置")
            point = item['id']
            base = scenario_facts(rules.get(point, {}), point, scenarios['voices'])
            for ref in sources:
                case = scenarios['transfers'].get(ref, {})
                start = case.get('from', ref)
                inputs = {**base, **case.get('facts', {})}
                path = flow.follow(start, [(ref,), (target,)], facts=inputs, excluded=barriers - {target})
                if path.status != 'matched' or ref == target:
                    raise ValueError(f"地图 {row['point']} → {item['point']}，"
                                     f"脚本 {ref} → {item['chapterEntry']}，核对结果 {path.status}")
                paths.append({'source': row['point'], 'point': item['point'], 'label': item['chapterEntry'],
                              'start': start, 'action': ref, 'inputs': inputs, 'choices': path.choices})
    return paths


def evidence(flow, item):
    if item['script']:
        menu = all(flow.statements[ref].kind == 'option' for ref in item['script'])
        return ('菜单选项' if menu else '剧情节点'), item['script']
    if menu_refs(flow, item):
        return '场景菜单', item['scene']
    if item['rules']:
        return '条件出处', item['rules']
    return '场景参考', item['scene']


def cell(label):
    return label.replace('\n', ' ').replace('|', r'\|')


def verify_forks(folder, flow, scripts, rules, mapping, scenarios, chart, captions, routes, results):
    report = json.loads((folder / '全图排查.json').read_text(encoding='utf-8'))
    for rule in rules.values():
        list(rule_positions(rule['ref'], scripts))
    sources = verify_sources(flow, report['rows'], mapping, scripts)
    guards = verify_menu_conditions(flow, report['rows'], rules, scenarios['menuConditions'])
    paths = verify_voices(flow, scripts, rules, mapping['operations'], scenarios['voices'])
    transfers = verify_transfers(flow, report['rows'], mapping, rules, scenarios)
    prefixes = verify_menu_prefixes(flow, scenarios['menuPrefixes'])
    menus = verify_menus(flow, report['rows'], results, scenarios['menuPrerequisites'])
    neighbors = verify_sequences(flow, verify_neighbors(flow, report['rows'], mapping), menus, results)
    replayed = replay_sequences(flow, menus, neighbors, prefixes)
    linked = collection_paths(routes, results)
    collections = []
    targets = {path['choices'][-1] for entry in menus for path in (entry, *entry['alternatives'])}
    anchors = {(path['source'], path['point']): path['choices'][-1] for path in menus}
    starts = Counter(path['start'] for path in menus)
    refinements = sum(row['detail'] for row in neighbors)
    preparations = sum(bool(check['preparation']) for check in guards)
    chapters = defaultdict(list)
    counts = Counter()
    for row in report['rows']:
        for item in row['options']:
            category, refs = evidence(flow, item)
            counts[category] += 1
            label = chart['vertices'][item['destination']]['n']
            end = ''.join(captions[label][0].split())
            if item.get('leadsTo'):
                end += ' → ' + item['leadsTo'][0]
            description = cell(item['title'][0])
            if item.get('voice'):
                description += ' · ' + item['voice'][0]
            menu = anchors.get((row['point'], item['point']), '—')
            goals = sorted(linked.get((row['id'], item['id']), ()))
            if goals:
                collections.append({'source': row['point'], 'point': item['point'],
                                    'targets': [{'id': key, 'origin': origin} for key, origin in goals]})
            href = '../../../web-dist/index.html'
            chapters[row['chapter']].append(
                f"| [{row['point']} {cell(row['label'])}]({href}{row['link']}) | "
                f"[{item['point']} {description}]({href}{item['link']}) | "
                f"{item['destination']} {cell(end)} | {category} | {menu} | {'、'.join(refs)} | {len(goals) or '—'} |"
            )
    stats = report['stats']
    detail = [
        '# 全图分岔核对', '',
        f"共 {len(chapters)} 个地图区域，{stats['分岔']} 处分岔，{stats['分支']} 条分支。"
        f"其中 {stats['同终点分岔']} 处分岔有多个选项通往同一地点。", '',
        f"检查 {stats['条件组合']} 组路线状态，包含部分条件未知的状态。"
        f"按剧透范围和可见选项去重后有 {stats['剧透范围与选项组合']} 组显示结果。"
        f"双语重名、路径覆盖和预览检查共发现 {stats['待核对']} 个问题。", '',
        '| 依据 | 分支数 | 核对范围 |', '| --- | ---: | --- |',
        f"| 菜单选项 | {counts['菜单选项']} | 地图操作直接绑定菜单，每个绑定选项均有走法 |",
        f"| 场景菜单 | {counts['场景菜单']} | 同一场景中有实际可选的菜单，可能包含多种说法或操作 |",
        f"| 剧情节点 | {counts['剧情节点']} | 直接绑定剧情标签、状态变化或跳转等位置 |",
        f"| 条件出处 | {counts['条件出处']} | 定位路线条件所引用的可执行语句 |",
        f"| 场景参考 | {counts['场景参考']} | 定位相关场景，部分走法还需结合前文判读 |", '',
        f"从地图反向查找每处分岔的入口，再从入口沿脚本正向检查。{len(sources)} 条分支的操作、场景或条件出处"
        "都能在相应章节内找到。此项只检查脚本连接关系，遇到下一章、重开或片尾即停止。", '',
        f"共 {len(menus)} 条分支关联 {len(targets)} 个不同的游戏选项，已逐项找到满足脚本条件的走法。"
        f"各分支的首个示例中，{starts['start']} 条从新游戏开始，"
        f"{starts['mirror_n_wipe']} 条从终局镜前开始。其他选项见脚本走法中的 alternatives。"
        '单个菜单可达不能证明所有前提和后续选项都同时成立。'
        '收集目标的连续操作与授予条件见[脚本对照](../事件/脚本对照.json)。', '',
        f"地图记录和游戏菜单可直接比较的条件有 {len(guards)} 组。"
        f"其中 {preparations} 组需先在同一菜单完成一步操作，已按脚本检查其状态变化。"
        '未知变量保留为未知。', '',
        f"另有 {len(neighbors)} 组相邻走法可对照两端菜单。"
        f"其中 {len(neighbors) - refinements} 组已在同一条脚本路径中依次选中，"
        f"{refinements} 组由地图分两步描述同一次菜单选择。"
        '两次选择之间可能还有对话或其他操作。每组提供一个成立的例子，未穷举游戏变量。', '',
        f"按起点、初始条件和选项顺序去重后，共回放 {replayed} 条菜单走法。"
        '每条走法都从自己的起点重走，实际选项与报告逐项一致，包括重复选择。', '',
        f"有 {len(collections)} 条分支出现在已核对的收集走法中。表末按目标和入口组合计数，"
        '表示走法经过该操作，解锁可能在后续章节。点击地点或选项可在已构建的本地网页版定位。', '',
        f"其中有 {stats['直达章节']} 条分支在下一个分岔前进入另一章，逐项在游戏脚本中找到 "
        f"{len(transfers)} 条抵达对应章节的路径。每次检查都在进入其他章节或重开时停止。"
        '各区域表中的数字为地图位置编号，行号对应本机游戏脚本。'
        '起始条件与经过的菜单见[脚本走法](脚本走法.json)，分支状态见[全图排查](全图排查.json)。', '',
        '## 同行声音', '',
        f"从 {len({p['point'] for p in paths})} 个地图操作分别进入 {len(paths)} 条菜单路径，"
        '沿脚本检查对应的声音赋值。下表列出每条路径上的游戏选项和赋值位置。', '',
        '| 地图操作 | 游戏选项顺序 | 同行声音 | 赋值位置 |', '| --- | --- | --- | --- |',
    ]
    vertices = {v['id']: i for i, v in enumerate(chart['vertices'])}
    for path in paths:
        detail.append(f"| {vertices[path['point']]} | {' → '.join(path['choices'])} | "
                      f"{path['voice']} | {'、'.join(path['targets'])} |")
    for name, lines in chapters.items():
        detail.extend(['', '## ' + name, '', '| 地点 | 走法或条件 | 去向 | 依据 | 选项示例 | 脚本位置 | 收集走法 |',
                       '| --- | --- | --- | --- | --- | --- | ---: |', *lines])
    detail.extend(['', '## 同名标注', '', '只有同章内值得比较的不同走法显示对照。站内搜索保留所有标注。', '',
                   '| 图中文字 | 出现次数 | 走法对照位置 |', '| --- | ---: | --- |'])
    for group in report['names']:
        locations = '、'.join(str(vertices[key]) for key in group['comparisons'])
        detail.append(f"| {cell(group['title'][0])} | {group['count']} | {locations or '—'} |")
    (folder / '全图分岔核对.md').write_text('\n'.join(detail) + '\n', encoding='utf-8')
    (folder / '脚本走法.json').write_text(
        json.dumps({'sources': sources, 'guards': guards, 'menus': menus, 'prefixes': prefixes, 'neighbors': neighbors,
                    'transfers': transfers, 'voices': paths,
                    'collections': collections},
                   ensure_ascii=False, indent=2) + '\n',
        encoding='utf-8',
    )
    return {'分岔依据': dict(counts), '章内出处': len(sources), '菜单条件对照': len(guards), '同菜单准备': preparations,
            '可达菜单分支': len(menus), '可达选项': len(targets), '相邻走法': len(neighbors),
            '连续选项': len(neighbors) - refinements, '完整菜单回放': replayed, '显式菜单前缀': len(prefixes),
            '直达章节路径': len(transfers), '同行声音路径': len(paths), '收集走法经过分支': len(collections)}
