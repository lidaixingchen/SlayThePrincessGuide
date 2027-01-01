"""从开局重放菜单边界。只解释本机脚本中的操作，所有存档均为内存中的情景。"""

import ast
from collections import Counter, defaultdict
from pathlib import Path
import re

from route_history import START, exact_replay, fact
from route_scripts import ScriptFlow, Statement, expression, truth_of
from route_witnesses import VOICING


SETTING = re.compile(r'^(persistent\.\w+)\s*=(?!=)\s*(.+)$')
SCRIPT_CALL = re.compile(r'^(?:call\s+(?!screen\b)|jump\s+expression\b|\$\s*renpy\.(?:call|jump)\s*\()')
SCREEN_ENTRY = re.compile(r'\b(Jump|Call|Start)\s*\(([^)]*)\)')


def assignment_targets(line):
    """Python 解包赋值和 store 属性也可能改动剧情条件。"""
    code = line.removeprefix('$').removeprefix('default ').removeprefix('define ').lstrip()
    try:
        tree = ast.parse(code)
    except SyntaxError:
        return
    for node in ast.walk(tree):
        if isinstance(node, (ast.Name, ast.Attribute)) and isinstance(node.ctx, (ast.Store, ast.Del)):
            yield node.id if isinstance(node, ast.Name) else node.attr


def source_gaps(flow, archive, fields):
    """检查条件证明所用字段在正文、界面和初始化脚本中的赋值是否进入了控制流。"""
    missing = defaultdict(list)
    if not fields:
        return missing
    names = '|'.join(map(re.escape, sorted(fields)))
    token = re.compile(rf'\b(?:{names})\b')
    writes = re.compile(rf"""\b({names})\b(?=\s*(?:[-+*/%|&^:]?=(?!=)|["']\s*[\],)]))""")
    for file, lines in archive.items():
        stem = Path(file).stem
        for number, raw in enumerate(lines, 1):
            line = raw.strip()
            if not line or line.startswith('#'):
                continue
            ref = f'{stem}:{number}'
            if SCRIPT_CALL.match(line):
                # 未展开的剧情调用可能返回并携带新的条件值。
                for name in fields:
                    missing[name].append(ref)
                continue
            if not token.search(line):
                continue
            targets = set(writes.findall(line))
            if '=' in line or line.startswith('del '):
                targets.update(fields.intersection(assignment_targets(line)))
            for name in targets:
                stmt = flow.statements.get(ref)
                if not (stmt and stmt.kind in ('default', 'assign', 'setting') and stmt.payload[0] == name
                        and stmt.payload[2] is not None):
                    missing[name].append(ref)
    return missing


def entry_name(node):
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        left, right = entry_name(node.left), entry_name(node.right)
        if left is not None and right is not None:
            return left + right


def isolated_entry(flow, archive, menu, entries):
    """测试入口需要脚本图与全包标签引用同时确认。"""
    upstream = flow.visibility_graph.distances((menu,), frozenset())
    if flow.labels.get(START) in upstream:
        return
    labels = [name for name, ref in flow.labels.items() if ref in upstream]
    if len(labels) != 1 or labels[0] not in entries:
        return
    label = labels[0]
    token = re.compile(rf'\b{re.escape(label)}\b')
    mentions = []
    for file, lines in archive.items():
        for number, raw in enumerate(lines, 1):
            line = raw.strip()
            if not line or line.startswith('#'):
                continue
            if token.search(line):
                mentions.append(f'{Path(file).stem}:{number}')
            if SCRIPT_CALL.match(line):
                return
            for action in SCREEN_ENTRY.finditer(line):
                if action[1] == 'Start' and not action[2].strip():
                    continue
                target = entry_name(expression(action[2].strip()))
                if target is None or target == label:
                    return
    if mentions == [flow.labels[label]]:
        return label


def literal_call(node, function):
    if (isinstance(node, ast.Call) and ast.unparse(node.func) == function
            and len(node.args) == 1 and isinstance(node.args[0], ast.Constant)
            and isinstance(node.args[0].value, str) and not node.keywords):
        return node.args[0].value


class PcConditions(ast.NodeTransformer):
    def visit_Call(self, node):
        variant = literal_call(node, 'renpy.variant')
        if variant == 'pc':
            return ast.Constant(True)
        if variant == 'console' or (variant and variant.startswith('console_')):
            return ast.Constant(False)
        return node


def script_effects(scripts):
    """标记桌面版设置、外链和读写档调用，保留原语句位置及缩进。"""
    for file, lines in scripts.items():
        for number, raw in enumerate(lines, 1):
            line = raw.strip()
            if not line.startswith(('$', 'default ')):
                continue
            code = line.removeprefix('$').removeprefix('default ').lstrip()
            ref = f'{file}:{number}'
            if match := SETTING.match(code):
                kind = 'default' if line.startswith('default ') else 'assign'
                yield ref, Statement(ref, kind, (match[1], '=', expression(match[2])))
            elif code.startswith('renpy.'):
                call = expression(code)
                if not isinstance(call, ast.Call):
                    continue
                name = ast.unparse(call.func)
                if name in ('renpy.save', 'renpy.load', 'renpy.unlink_save'):
                    kind = 'return' if name == 'renpy.load' else 'effect'
                    yield ref, Statement(ref, kind, (name, literal_call(call, name)))
                elif name == 'renpy.quit':
                    yield ref, Statement(ref, 'return', (name, None))
                elif name == 'renpy.run' and call.args and literal_call(call.args[0], 'OpenURL'):
                    yield ref, Statement(ref, 'effect', ('OpenURL', None))


class BoundaryReplay:
    def __init__(self, scripts, profile=None):
        effects = dict(script_effects(scripts))
        self.flow = ScriptFlow(scripts, effects=effects)
        self.events = {ref: stmt.payload for ref, stmt in effects.items() if stmt.kind in ('effect', 'return')}
        self.flow.read.update(stmt.payload[0] for stmt in effects.values() if stmt.kind == 'assign')
        self.endings = {}
        pc = PcConditions()
        for stmt in self.flow.statements.values():
            if stmt.kind in ('if', 'elif', 'option') and stmt.payload is not None:
                stmt.payload = pc.visit(stmt.payload)
        self.opening = exact_replay(self.flow, (), (), state={VOICING: False, **(profile or {})}, selected_only=True)

    def follow(self, choices, *, start=None, state=None, trace=(), end=None):
        # 从首个菜单继续，交付后重入 start 时沿用完整状态。
        if start is None:
            start, state = self.opening.stop, self.opening.state
        return exact_replay(self.flow, choices, (), start=start, state=state, end=end, selected_only=True,
                            trace=self.events.keys() | set(trace))

    def presentation(self, prefix, choice):
        replay = self.follow(prefix)
        if replay.status != 'matched' or choice not in self.flow.arcs.get(replay.stop, ()):
            return
        guard = self.flow.statements[choice].payload

        def lookup(name):
            return fact(self.flow.defaults, replay.state, name)

        if truth_of(guard, lookup) is False:
            return {True: 'disabled', False: 'hidden'}.get(self.flow.includes_disabled(replay.state))

    def credits(self, prefix, choice, ending):
        entry = self.flow.labels.get(ending)
        key = ending, tuple(prefix)
        if key not in self.endings:
            self.endings[key] = self.follow(prefix, trace=(entry,))
        arrival = self.endings[key]
        if arrival.status != 'matched' or not any(
                row['ref'] == entry and row['index'] == len(prefix) for row in arrival.boundaries):
            return
        replay = self.follow((choice,), start=arrival.stop, state=arrival.state)
        if replay.choices != [choice]:
            return
        links = [row['ref'] for row in replay.boundaries if row['index'] == len(replay.choices)
                 and self.events.get(row['ref'], (None,))[0] == 'OpenURL']
        if replay.status == 'matched' and choice in self.flow.arcs.get(replay.stop, ()) and links:
            return {'action': 'link', 'calls': links, 'stop': replay.stop}
        if (replay.status == 'terminal' and self.flow.statements[replay.stop].kind == 'return'
                and replay.stop not in self.events and not links):
            return {'action': 'return', 'stop': replay.stop}

    def startup(self, state, slots):
        """新进程只继承持久变量。存档查询按 Ren'Py 的槽名正则匹配。"""
        state = {k: v for k, v in state.items() if k.startswith('persistent.')}
        available = set(slots)
        start = 'splashscreen'
        seen = set()
        while start not in seen:
            seen.add(start)
            step = self.follow((), start=start, state=state)
            for row in step.boundaries:
                action, slot = self.events[row['ref']]
                if action == 'renpy.unlink_save':
                    available.discard(slot)
                elif action == 'renpy.load' and slot not in available:
                    return
            if step.status != 'conditional':
                return step
            guard = self.flow.statements[step.stop].payload
            pattern = literal_call(guard, 'renpy.list_saved_games')
            if pattern is None:
                return step
            present = any(re.match(pattern, slot) for slot in available)
            start = self.flow.arcs[step.stop][0 if present else 1]
            if start is None:
                return
            state = step.state

    def visible_menu(self, replay):
        if replay.status != 'matched' or replay.stop not in self.flow.arcs:
            return False

        def lookup(name):
            return fact(self.flow.defaults, replay.state, name)

        return any(ref in self.flow.choices and truth_of(self.flow.statements[ref].payload, lookup) is True
                   for ref in self.flow.arcs[replay.stop])

    def wait(self, choices, destination, case):
        """核对主动存档与退出、下次启动选档，以及读回该存档后抵达的菜单。"""
        slot, quick = case['save'], case['fallback']
        label = self.flow.labels.get(destination)
        labels = frozenset(self.flow.labels.values())
        exit_run = self.follow(choices, trace=labels)
        if (not label or exit_run.status != 'terminal' or self.events.get(exit_run.stop) != ('renpy.quit', None)
                or len(exit_run.choices) != len(choices)
                or any(g['index'] == len(choices) and g['item'] == case['grant'] for g in exit_run.grants)):
            return
        # 标签强制开启回滚记录，读档从保存时的回滚位置重新执行。
        checkpoint = None
        slots = {}
        for row in exit_run.boundaries:
            if row['index'] != len(choices):
                continue
            ref = row['ref']
            if ref in labels:
                checkpoint = row['at']
                continue
            action, name = self.events[ref]
            if action == 'renpy.save':
                slots[name] = (checkpoint, ref)
            elif action == 'renpy.unlink_save':
                slots.pop(name, None)
        if slot not in slots or slots[slot][0] != case['checkpoint']:
            return
        checkpoint, save = slots[slot]
        saved = self.follow(choices, end=checkpoint)

        def flag(run, key):
            return fact(self.flow.defaults, run.state, case[key])

        if (saved.status != 'matched' or flag(exit_run, 'flag') is not True
                or flag(exit_run, 'resume') is not False):
            return
        primary = self.startup(exit_run.state, slots)
        both = self.startup(exit_run.state, (*slots, quick))
        fallback = self.startup(exit_run.state, (quick,))
        empty = self.startup(exit_run.state, ())
        for run, target in ((primary, slot), (both, slot), (fallback, quick)):
            if (not run or run.status != 'terminal' or self.events.get(run.stop) != ('renpy.load', target)
                    or flag(run, 'resume') is not True):
                return
        if (not empty or empty.status != 'terminal' or empty.stop in self.events
                or self.flow.statements[empty.stop].kind != 'return'
                or flag(empty, 'flag') is not False or flag(empty, 'resume') is not False):
            return
        # 普通变量取保存时的快照，持久变量取启动脚本选档时的值。
        restored = {k: v for k, v in saved.state.items() if not k.startswith('persistent.')}
        restored.update((k, v) for k, v in primary.state.items() if k.startswith('persistent.'))
        back = self.follow((), start=checkpoint, state=restored, trace=(label,))
        visits = [row['ref'] for row in back.boundaries]
        grants = [row['ref'] for row in back.grants if row['item'] == case['grant']]
        removed = [ref for ref in visits if self.events.get(ref) == ('renpy.unlink_save', slot)]
        # 只有同一处判断在退出前为假、读档后为真，才能解释单次执行时的待定条件。
        before = {test['ref'] for test in exit_run.conditions if test['index'] == len(choices)
                  and test['expression'] == case['resume'] and test['value'] is False}
        resumed = [test['ref'] for test in back.conditions if test['ref'] in before and test['value'] is True]
        if (resumed and self.visible_menu(back) and label in visits and len(grants) == len(removed) == 1
                and save in visits and visits.index(save) < visits.index(removed[0])
                and flag(back, 'flag') is False and flag(back, 'resume') is False):
            return {'checkpoint': checkpoint, 'save': save, 'quit': exit_run.stop,
                    'load': primary.stop, 'fallback': fallback.stop,
                    'empty': empty.stop, 'unlink': removed[0], 'grant': grants[0],
                    'resumedAt': resumed, 'destination': destination, 'menu': back.stop}


def menu_prefixes(reverse, menus):
    """同一菜单只需一条能重放的来路说明该次如何显示，排除可选性另用全图条件证明。"""
    paths = {}
    for row in reverse:
        menu = row['menu']
        if menu not in menus:
            continue
        for stop in row['stops']:
            if stop['status'] != 'matched' or 'prefix' not in stop:
                continue
            prefix = (*stop['previousRun'], *stop['prefix'])
            if menu not in paths or len(prefix) < len(paths[menu]):
                paths[menu] = prefix
    return paths


def ending_prefixes(result, ending):
    for key in ('settlements', 'finales'):
        for index, path in enumerate(result[key]):
            row = path['witness']
            if row['status'] in ('exact', 'expanded') and row['stop'] == ending:
                yield key, index, (*row['previousRun'], *row['prefix'], *row['choices'])


def check_stop_paths(flow, barriers, reverse):
    """从开局独立执行每条反查证据。在共用前缀处复用菜单状态，最后一步核对首个停点。"""
    opening = exact_replay(flow, (), (), state={VOICING: False}, selected_only=True)
    menus = {(): (opening.stop, opening.state)}
    issues = []
    continuations = []
    verified = set()
    count = 0

    def before(prefix):
        for index, choice in enumerate(prefix):
            next_prefix = prefix[:index + 1]
            if next_prefix in menus:
                continue
            start, state = menus[prefix[:index]]
            replay = exact_replay(flow, (choice,), (), start=start, state=state, selected_only=True)
            if replay.status != 'matched':
                return
            menus[next_prefix] = replay.stop, replay.state
        return menus[prefix]

    for row in reverse:
        ref = row['choice']
        for stop in row['stops']:
            if stop['status'] != 'matched' or 'prefix' not in stop:
                continue
            count += 1
            choices = (*stop['previousRun'], *stop['prefix'], *stop['choices'])
            origin = before(choices[:-1])
            if not origin or not choices or choices[-1] != ref:
                issues.append({'kind': '反查停点', 'case': ref, 'reason': '从开局无法还原选择前缀'})
                continue
            menu, state = origin
            step = exact_replay(flow, (ref,), barriers, start=menu, state=state)
            actual = flow.labels.get(step.stop, step.stop)
            skipped = [item['ref'] for item in step.skipped_menus]
            if (step.status != 'matched' or actual != stop['ref'] or skipped != stop.get('skippedMenus', [])
                    or menu != row['menu']):
                issues.append({'kind': '反查停点', 'case': ref,
                               'reason': f"预期 {stop['ref']}，实际 {actual} / {step.status}", 'skipped': skipped})
                continue
            if stop['kind'] == 'menu' and not step.menus[-1]['visible'] and not step.menus[-1]['unknown']:
                if flow.includes_disabled(step.state) is not True:
                    issues.append({'kind': '反查停点', 'case': ref, 'reason': f'{actual} 没有可显示的选项'})
                    continue
            verified.add(ref)
            if skipped:
                following = exact_replay(flow, (ref,), (), start=menu, state=state)
                if following.status not in ('matched', 'terminal'):
                    issues.append({'kind': '空菜单续行', 'case': ref, 'reason': f'{following.stop} / {following.status}'})
                    continue
                continuations.append({'choice': ref, 'skipped': skipped, 'stop': step.stop, 'next': following.stop})
    return {'count': count, 'choices': len(verified), 'issues': issues, 'continuations': continuations}


def check_boundaries(flow, scripts, archive, result, cases):
    """每个选项归入一种核对结果。搜索原因、入口样例和脚本证据分别保留。"""
    gaps = result['unprovenChoices']
    external = result['externalChoices']
    checked = {}
    issues = []
    wait = cases['wait']
    replay = BoundaryReplay(scripts, wait.get('profile'))
    fields = {k for row in gaps.values() if 'scriptEvidence' in row for k in row['scriptEvidence']['fields']}
    missing = source_gaps(flow, archive, fields)
    prefixes = menu_prefixes(result['reverse'], {row['menu'] for row in gaps.values()})
    endings = list(ending_prefixes(result, cases['ending']))
    for ref, row in gaps.items():
        menu = row['menu']
        if 'scriptEvidence' in row:
            absent = {k: missing[k] for k in row['scriptEvidence']['fields'] if k in missing}
            if absent:
                row['untrackedWrites'] = absent
                continue
            if menu in prefixes and (mode := replay.presentation(prefixes[menu], ref)):
                checked[ref] = {**row, 'classification': mode, 'prefix': prefixes[menu]}
        elif row['reason'] == 'entry':
            if label := isolated_entry(flow, archive, menu, cases['isolated']):
                checked[ref] = {**row, 'classification': 'isolated', 'label': label}
        elif row['reason'] == 'credits' and endings:
            paths = []
            for key, index, prefix in endings:
                proof = replay.credits(prefix, ref, cases['ending'])
                if not proof:
                    row['failedEnding'] = {'group': key, 'index': index}
                    break
                paths.append({'group': key, 'index': index, **proof})
            else:
                checked[ref] = {**row, 'classification': 'credits', 'paths': paths}
    pending = {ref: row for ref, row in gaps.items() if ref not in checked}
    for ref, row in pending.items():
        issues.append({'kind': '菜单边界', 'case': ref, 'reason': '存在未纳入脚本图的赋值'
                       if 'untrackedWrites' in row else '缺少完整来路或排除证据'})
    for ref in sorted(external.keys() | wait['returns'].keys()):
        row = external.get(ref)
        destination = wait['returns'].get(ref)
        if row and destination:
            choices = (*row['previousRun'], *row['prefix'], *row['choices'])
            if proof := replay.wait(choices, destination, wait):
                row['continuation'] = proof
                continue
        issues.append({'kind': '等待与重启', 'case': ref, 'reason': '需核对选择、选档、授予和返回菜单'})
    result['boundaryChoices'] = checked
    result['unprovenChoices'] = pending
    counts = Counter(row['classification'] for row in checked.values())
    ordinary = result['summary']['开局可复现选项']
    resumed = sum('continuation' in row for row in external.values())
    ordinary_refs = {row['choice'] for row in result['reverse']
                     if any(stop['status'] == 'matched' and 'prefix' in stop for stop in row['stops'])}
    categories = Counter((*ordinary_refs, *checked, *pending, *external))
    for ref in sorted(flow.choices | categories.keys()):
        if ref not in flow.choices or categories[ref] != 1:
            issues.append({'kind': '菜单边界', 'case': ref, 'reason': '每个游戏选项应且仅应归入一类核对结果'})
    result['summary'].update({
        '开局来路待核': len(pending), '开局脚本条件排除': counts['disabled'] + counts['hidden'],
        '禁用显示': counts['disabled'], '条件隐藏': counts['hidden'], '独立测试入口选项': counts['isolated'],
        '片尾可选': counts['credits'], '片尾重放来路': len(endings),
        '等待重启已核': resumed, '外部后续待核': len(external) - resumed,
        '已核可选合计': ordinary + counts['credits'] + resumed,
        '核对源文件': len(archive), '核对条件字段': len(fields),
    })
    return issues
