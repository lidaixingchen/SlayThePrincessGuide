"""核查跟随示例对应的授予位置，区分交付前史、后续选择、终局回顾和外部操作。"""

from collections import Counter, defaultdict


def target_refs(record):
    return tuple(f"{item['script']}:{item['line']}" for item in record['triggers'])


def split_at_menu(trail, option, menus):
    # 多次交付会重复进入同一个镜前菜单，从最近一次开始对照。
    for index in reversed(range(len(trail))):
        if menus[trail[index]] == menus[option]:
            yield index


def replay_evidence(refs, action, orders, slots, skip_first):
    # 同一回顾可以对应几种交付结局。每种结局都要单独覆盖全部交付顺位。
    required = {(outcome, order) for outcome in action['outcomes'] for order in range(1, len(slots) + 1)}
    references = set(action['grants']).intersection(refs)
    if not required or not references:
        return
    evidence = []
    for item in orders:
        key = item['outcome'], item['order']
        if key not in required:
            return
        required.remove(key)
        skipped = item['order'] == 1 and action['delivery'] == skip_first
        expected = None if skipped else len(slots) - item['order'] + 1
        found = sorted(references.intersection(item['grants']))
        if item['round'] != expected or bool(found) == skipped:
            return
        evidence.append({'outcome': item['outcome'], 'order': item['order'],
                         'round': expected, 'references': found})
    if not required:
        return evidence


def deferred_evidence(records, verified, actions, slots, skip_first):
    origins = {(row['id'], row['origin']): row for row in verified['routes']}
    bindings = {action['id']: action for action in actions if action['mode'] == 'replay'}
    orders = defaultdict(list)
    for sample in verified['replayOrders']:
        orders[sample['action']].append(sample)
    results = {}
    for record in records:
        key = record['id'], record['origin']
        source = origins[key]
        site = record['site']
        refs = target_refs(record)
        if source['status'] == 'resumed':
            continuations = source['continuations']
            if (source['site'] == site and source['stop'] in refs and continuations
                    and all(sample['grant'] == source['stop'] for sample in continuations)):
                results[key + (site,)] = {'reference': source['stop'], 'resumptions': len(continuations)}
        elif record['follow']['evidence']['trigger'] == 'replay':
            action = bindings.get(site)
            if (source['kind'] != 'replay' or source['status'] != 'matched'
                    or source['deliveryPath']['status'] != 'matched'
                    or not action or record['id'] not in action['items']):
                continue
            samples = replay_evidence(refs, action, orders[site], slots, skip_first)
            if samples:
                results[key + (site,)] = {'site': site, 'orders': samples}
    return results


class WalkGrants:
    def __init__(self, verifier, report, meetings, dialogue, deferred):
        self.deferred = deferred
        self.verifier = verifier
        self.flow = verifier.flow
        self.menus = {row['choice']: row['menu'] for row in report['reverse']}
        self.external = {case['continuation']['grant']: case for case in report['externalChoices'].values()
                         if case.get('continuation', {}).get('grant')}
        self.cases = defaultdict(list)
        self.by_reference = defaultdict(list)
        self.by_choice = defaultdict(set)
        self.by_chapter = defaultdict(set)
        for row in report['reverse']:
            for stop in row['stops']:
                if stop['basis'] == 'replay' and stop['start'] == 'start':
                    path = stop['prefix'] + [row['choice']]
                    for grant in stop['grants']:
                        self.cases[grant].append(path)
                    for ref in stop['grantRefs']:
                        self.by_reference[ref].append(path)
        for item in report['finales']:
            proof = item['witness']
            for event in proof['trace']:
                for grant in event['grants']:
                    self.cases[grant].append(proof['previousRun'] + proof['prefix'] + proof['choices'])
        self.mirrors = [row['prefix'] + row['choices'] for row in meetings if row['status'] == 'matched']
        for row in report['settlements']:
            if row['expected']['kind'] != 'delivery':
                continue
            proof = row['witness']
            # 有的容器交付时已经经过镜前的最后一句。
            tail = proof['choices']
            meeting = dialogue[dialogue.index(tail[-1]) + 1:] if tail and tail[-1] in dialogue else dialogue
            self.by_chapter[proof['entry']].add(tuple(tail + meeting))
            # 进入下一章之前就可能授予上一章的记忆。
            trail = proof['prefix'] + tail
            for index, option in enumerate(trail):
                self.by_choice[option].add(tuple(trail[index + 1:] + meeting))

    def samples(self, record, prefix, choices):
        last = next((step for step in reversed(record['follow']['example']) if step.get('scriptMenu')), {})
        chapter = last.get('stop', {}).get('ref')
        routes = [path for ref in target_refs(record) for path in self.by_reference[ref]]
        for trail in routes + self.cases[record['id']] + self.mirrors:
            if not choices:
                yield [], trail
                continue
            if prefix:
                for at in split_at_menu(trail, choices[0], self.menus):
                    end = at + len(choices)
                    if end <= len(trail) and self.menus[trail[end - 1]] == self.menus[choices[-1]]:
                        yield trail[:at], trail[end:]
            for at in split_at_menu(trail, choices[-1], self.menus):
                yield prefix, trail[at + 1:]
        if choices:
            for completions in (self.by_chapter[chapter], self.by_choice[choices[-1]]):
                for suffix in sorted(completions, key=lambda seq: (len(seq), seq)):
                    yield prefix, list(suffix)

    def check(self, record, row):
        refs = target_refs(record)
        if row['trigger']:
            return {'kind': 'within', 'references': row['trigger']}
        key = record['id'], record['origin'], record['site']
        later = self.deferred.get(key)
        if record['follow']['evidence']['trigger'] == 'replay':
            if not later or 'orders' not in later:
                return {'kind': 'unverified', 'references': refs}
            return {'kind': 'replay', **later}
        for ref in refs:
            if ref in self.external:
                if not later or later.get('reference') != ref:
                    return {'kind': 'unverified', 'references': refs}
                evidence = self.external[ref]
                return {'kind': 'external', **later, 'option': evidence['choice'],
                        'continuation': evidence['continuation']}
        if not refs or row['status'] not in ('matched', 'instructions'):
            return {'kind': 'unverified'}
        choices = row.get('choices', [])
        prefix = row.get('prefix', [])
        confirmed = self.verifier.confirmed_path(record['follow']['example'], row)
        scripts = {ref.partition(':')[0] for ref in refs}
        seen = set()

        def confirm(before, tail, *, search=False):
            path = tuple((option,) for option in before) + confirmed + tuple((option,) for option in tail)
            key = (len(before), path, search)
            if key in seen:
                return
            seen.add(key)
            # 地图示例只建议前史和后续，已展示的所有操作必须原序连续出现。
            grant_start = len(before) + 1 if before else 0
            # 更换前史时，授予也可能位于最后一次选择与其停点（如片尾）之间。
            if before != prefix and not tail and not search:
                replay = self.flow.follow('start', path, allow_extra=False, grant_after=grant_start)
                triggered = sorted(set(refs).intersection(replay.grants))
                if replay.status == 'matched' and triggered:
                    return {'kind': 'history', 'references': triggered, 'before': before, 'after': []}
            boundary = (self.flow.labels['start'],) if choices or search else ()
            result = self.flow.follow('start', path + (refs,), allow_extra=search,
                                      grant_after=grant_start, stop_on=boundary,
                                      stop_after=len(before) + 1,
                                      accept=(lambda hit: all(index == len(path) for index, _ in hit.extra_at))
                                      if search else None)
            if result.status != 'matched' or result.stop not in result.grants:
                return
            suffix = tail + list(result.extra)
            kind = ('instructions' if not choices else 'history' if before != prefix
                    else 'additional' if suffix else 'automatic')
            return {'kind': kind, 'reference': result.stop, 'before': before, 'after': suffix}

        found = confirm(prefix, [])
        if found:
            return found
        # 有明确的菜单顺序时优先复用经脚本核对的前史，搜索只在攻略操作之后补选。
        samples = self.samples(record, prefix, choices)
        for before, tail in samples:
            if before != prefix:
                found = confirm(before, [])
                if found:
                    return found
            found = confirm(before, tail)
            if found:
                return found
            if record['id'] in self.cases or any(item.partition(':')[0] in scripts for item in tail):
                for length in range(1, len(tail)):
                    found = confirm(before, tail[:length])
                    if found:
                        return found
        return confirm(prefix, [], search=True) or {'kind': 'unverified', 'references': refs}

    def audit(self, records, rows):
        for record, row in zip(records, rows, strict=True):
            row['goal'] = self.check(record, row)
        return dict(Counter(row['goal']['kind'] for row in rows))
