"""用真实交付顺序与回应计数寻找选项来路，再从开局重新执行整段选择。"""

from collections import defaultdict, deque

from route_history import CURRENT_CHAPTER, DELIVERIES, MIRROR, MIRROR_SORT, SETTLEMENT, START, exact_replay, fact
from route_scripts import UNKNOWN, read_names, truth_of, value_of
from route_stages import MOUND_SLOTS, OPEN_FIGHT, VIOLENCE_MENU
from route_witnesses import VOICING


FIGHT_STAGE = 'felina_fight_staging'


def expand_chapters(search, gaps):
    """从实际进过的章节补查同一菜单多次出现后才满足的选项。"""
    chapters = defaultdict(set)
    for ref, gap in gaps.items():
        if gap['reason'] in ('history', 'limit'):
            for entry in gap['entries']:
                if entry != FIGHT_STAGE and search.flow.labels[entry] in search.entries:
                    chapters[entry].add(ref)
    for entry in sorted(chapters):
        StageChoices(search, entry).expand(requested=chapters[entry])


class StageChoices:
    def __init__(self, search, entry):
        self.search = search
        self.flow = search.flow
        self.model = search.model
        self.entry = entry
        self.start = self.flow.labels[entry]
        self.region = set()
        todo = [self.start]
        guards = set()
        writes = set()
        while todo:
            ref = todo.pop()
            if not ref or ref in self.region or (ref != self.start and ref in self.model.barriers):
                continue
            self.region.add(ref)
            todo.extend(self.flow.arcs[ref])
            stmt = self.flow.statements[ref]
            if stmt.kind in ('if', 'elif', 'option'):
                guards.add(frozenset(read_names(stmt.payload)))
            elif stmt.kind == 'assign':
                name, op, expr = stmt.payload
                writes.add(name)
                guards.add(frozenset(read_names(expr) | ({name} if op != '=' else set())))
        self.writes = writes
        observed = set(MOUND_SLOTS) if entry == FIGHT_STAGE else set()
        self.history = sorted(set().union(*guards).difference(writes) | observed)
        # 一条条件同时用到的值一起采样。采样仅用于发现候选，不证明其余走法不可达。
        self.groups = sorted({tuple(sorted(names & writes)) for names in guards if names & writes}) or [()]

    def values(self, state, names):
        return tuple(fact(self.flow.defaults, state, name) for name in names)

    def replay(self, start, choices, state, end=None):
        return exact_replay(self.flow, choices, self.model.barriers, state=state, start=start,
                            end=end, observe=self.model.observed, selected_only=True)

    def outcome_paths(self, bases):
        """同一容器可带入不同结局。用赋值定位候选，从开局重放到镜前才采纳。"""
        ends = {key for key in self.history if key.endswith('_end')}
        mirrors = tuple(self.flow.labels[label] for label in (MIRROR, MIRROR_SORT))
        for ref, stmt in self.flow.statements.items():
            if stmt.kind != 'assign' or stmt.payload[0] not in ends:
                continue
            name, _, expr = stmt.payload
            value = value_of(expr, lambda _: UNKNOWN)
            if value is UNKNOWN or any(fact(self.flow.defaults, state, name) == value for _, state in bases.values()):
                continue
            distances = self.flow.distances((ref,), self.model.barriers)
            for start in sorted(self.search.entries.keys() & distances.keys(), key=lambda r: (distances[r], r)):
                for prefix, state in sorted(self.search.entries[start].items(), key=lambda item: len(item[0])):
                    if fact(self.flow.defaults, state, DELIVERIES) != 0:
                        continue
                    path = self.flow.follow(start, [(ref,), mirrors], facts=state, prefer_known=True,
                                            excluded=self.model.barriers.difference(mirrors), observe=self.model.observed)
                    if path.status != 'matched':
                        continue
                    choices = (*prefix, *path.choices)
                    result = self.replay(START, choices, {VOICING: False})
                    if (result.status == 'matched' and result.stop in (MIRROR, MIRROR_SORT)
                            and result.state.get(name) == value):
                        bases[choices] = result.stop, result.state
                        break
                else:
                    continue
                break

    def first_visits(self, suite):
        """镜前某些经历会改变会面的首个菜单，以当时事实找出能结算的选择。"""
        bases = dict(self.search.first_deliveries)
        for route in suite['deliveries'].values():
            prefix = tuple(route['choices'])
            if prefix in bases:
                continue
            result = self.replay(START, prefix, {VOICING: False})
            if result.status == 'matched' and result.stop in (MIRROR, MIRROR_SORT):
                bases[prefix] = result.stop, result.state
        self.outcome_paths(bases)
        seen = set()
        for prefix, (start, state) in sorted(bases.items(), key=lambda item: (len(item[0]), item[0])):
            # 相同结局可经对白或攻略操作抵达，分别保留两类完整来路。
            key = self.values(state, (CURRENT_CHAPTER, *self.history)), set(prefix) <= self.search.catalog
            if key in seen:
                continue
            choices = tuple(suite['meetings'][0])
            first = self.replay(start, choices, state, START)
            if first.status != 'matched':
                path = self.flow.follow(start, [(self.flow.labels[SETTLEMENT],)], facts=state,
                                        prefer_known=True, observe=self.model.observed)
                if path.status != 'matched':
                    continue
                choices = tuple(path.choices)
                first = self.replay(start, choices, state, START)
            if first.status == 'matched' and first.state.get(MOUND_SLOTS[0]):
                seen.add(key)
                yield (*prefix, *choices), first.state

    def deliveries(self, suite, *, order=None):
        """轮换首个容器。其余顺位只接受经过实际结算且写入预期容器的走法。"""
        routes = suite['deliveries']
        candidates = routes.values() if order is None else [routes[key] for key in order]
        for prefix, state in self.first_visits(suite):
            for index, slot in enumerate(MOUND_SLOTS[1:], start=1):
                final = slot == MOUND_SLOTS[-1]
                used = self.values(state, MOUND_SLOTS[:index])
                for route in candidates:
                    if route['vessel'] in used:
                        continue
                    meeting = suite['meetings'][index]
                    if order is None:
                        meeting = route.get('meeting', meeting)
                    opening = OPEN_FIGHT if final else ()
                    end = self.entry if final else START
                    choices = (*route['choices'], *meeting, *opening)
                    step = self.replay(START, choices, state, end)
                    # 部分章节在镜前直接进入擦拭菜单。按实际出现的菜单对齐本轮会面并重放。
                    if step.status == 'menu' and len(step.choices) == len(route['choices']):
                        for offset, reply in enumerate(meeting):
                            if reply in self.flow.arcs[step.menus[-1]['ref']]:
                                choices = (*route['choices'], *meeting[offset:], *opening)
                                step = self.replay(START, choices, state, end)
                                break
                    if step.status == 'matched' and step.state.get(slot) == route['vessel']:
                        state = step.state
                        prefix += choices
                        break
                else:
                    break
            else:
                yield prefix, state

    def response_paths(self, suite, order):
        """按交付逆序连续回应。由脚本判定本轮返回交锋入口还是进入弑神菜单。"""
        replies = {choice for choice in self.region & self.flow.choices
                   if any(ref == VIOLENCE_MENU for ref, _ in self.model.option_stops(choice))}
        staging = self.flow.labels[self.entry]
        seen = defaultdict(set)
        for prefix, initial in self.deliveries(suite, order=order):
            queue = deque([((), initial)])
            while queue:
                answers, state = queue.popleft()
                menu = self.replay(self.entry, (), state)
                if menu.status != 'matched' or not menu.menus:
                    continue
                for choice in self.flow.arcs[menu.menus[-1]['ref']]:
                    if choice not in replies:
                        continue
                    step = self.replay(self.entry, (choice,), state)
                    if step.status != 'matched' or not step.choices:
                        continue
                    path = (*answers, choice)
                    stop = self.flow.labels.get(step.stop, step.stop)
                    if stop == staging and len(path) < len(MOUND_SLOTS):
                        queue.append((path, step.state))
                    if stop == VIOLENCE_MENU:
                        pairs = {(ref, staging) for ref in answers} | {(choice, stop)}
                        sequence = (*prefix, *path)
                        covered = seen[self.search.catalog.issuperset(sequence[:-1])]
                        if not pairs <= covered:
                            covered.update(pairs)
                            yield sequence

    def last_visits(self, entries, suite):
        """把实际交付过的容器和结局放到最后一位，核对交锋的首轮反应。"""
        names = (CURRENT_CHAPTER, *sorted(key for key in self.history if key.endswith('_end')))
        finishes = {}
        for label in (MIRROR, MIRROR_SORT):
            for path, state in entries.get(self.flow.labels[label], {}).items():
                if fact(self.flow.defaults, state, DELIVERIES) != 0:
                    continue
                key = self.values(state, names)
                if key not in finishes or (len(path), path) < (len(finishes[key]), finishes[key]):
                    finishes[key] = path
        before = [(prefix, state) for prefix, state in entries.get(self.flow.labels[START], {}).items()
                  if fact(self.flow.defaults, state, DELIVERIES) == len(MOUND_SLOTS) - 1]
        before.sort(key=lambda pair: (len(pair[0]), pair[0]))
        for (vessel, *_), path in sorted(finishes.items(), key=lambda item: item[1]):
            final = (*path, *suite['meetings'][-1], *OPEN_FIGHT)
            for prefix, state in before:
                if vessel in self.values(state, MOUND_SLOTS[:-1]):
                    continue
                step = self.replay(START, final, state, self.entry)
                if step.status == 'matched' and step.state.get(MOUND_SLOTS[-1]) == vessel:
                    yield (*prefix, *final), step.state
                    break

    def first_round_paths(self, entries, suite):
        """交锋按交付的逆序展开。首轮可能直接越过后续轮次才开放的菜单。"""
        menus = self.region & self.flow.menu_exits.keys()
        remaining = {(choice, ref) for choice in self.region & self.flow.choices
                     for ref, kind in self.model.option_stops(choice) if kind == 'menu' and ref in menus
                     and not any(ref in record.get('skippedMenus', ()) for record in
                                 self.search.results.get(choice, {}).values())}
        if not remaining:
            return
        for prefix, state in self.last_visits(entries, suite):
            for choice, menu in sorted(remaining):
                path = self.flow.follow(self.entry, [(choice,)], facts=state, excluded=self.model.barriers,
                                        prefer_known=True, observe=self.model.observed)
                if path.status != 'matched':
                    continue
                step = self.replay(self.entry, path.choices, state)
                if step.status == 'matched' and any(row['ref'] == menu and row['index'] == len(path.choices)
                                                    for row in step.skipped_menus):
                    remaining.remove((choice, menu))
                    yield (*prefix, *path.choices)
            if not remaining:
                return

    def expand(self, seeds=(), requested=None):
        targets = (self.region & self.flow.choices) - self.search.results.keys() - self.search.external.keys()
        if requested is not None:
            targets &= requested
        if not targets:
            return
        entries = [*self.search.entries[self.start].items(), *seeds]
        if requested is not None:
            # 本章从未改写的事实可在入口排除，局部变量仍需沿途执行。
            def possible(choice, state):
                condition = self.flow.statements[choice].payload
                return truth_of(condition, lambda name: UNKNOWN if name in self.writes
                                else fact(self.flow.defaults, state, name)) is not False

            entries = [(prefix, state) for prefix, state in entries if any(possible(ref, state) for ref in targets)]
        queue = deque((self.start, state, prefix) for prefix, state in sorted(entries, key=lambda p: len(p[0])))
        seen = defaultdict(set)
        trials = {}
        # 脚本若有持续自增又无退出条件的循环，每种来路最多展开区域大小个不同菜单状态。
        counts = defaultdict(int)
        while queue and len(trials) < len(targets):
            start, state, prefix = queue.popleft()
            upcoming = self.search.next_menu(self.entry, start, state, prefix, False)
            if not upcoming or upcoming[0] != self.entry:
                continue
            _, menu, state = upcoming
            history = self.values(state, self.history)
            samples = {(names, self.values(state, names)) for names in self.groups}
            known = seen[menu, history]
            if samples <= known:
                continue
            if counts[history] >= len(self.region):
                for ref in targets - trials.keys():
                    self.search.pending[ref].add('limit')
                continue
            counts[history] += 1
            known.update(samples)
            for choice in self.flow.arcs[menu]:
                after, _, uncertain = self.flow._advance(choice, state, self.model.observed)
                if uncertain:
                    self.search.pending[choice].add('conditional')
                if not after or uncertain:
                    continue
                replay = self.replay(menu, (choice,), state)
                if replay.status != 'matched':
                    self.search.pending[choice].add(replay.status)
                    continue
                path = (*prefix, choice)
                if choice in targets and (choice not in trials or len(path) < len(trials[choice])):
                    trials[choice] = path
                stop = self.flow.labels.get(replay.stop, replay.stop)
                if stop in self.region:
                    queue.append((stop, replay.state, path))
        if trials:
            self.search.explore(trials.values())
