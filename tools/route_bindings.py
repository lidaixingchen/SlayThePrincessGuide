"""按稳定图元解析菜单操作，区分图上路线、分岔、后续菜单及攻略选项。"""


def binding_issues(flow, links, positions):
    seen = set()
    for point in links.get('settlements', {}):
        if point not in positions:
            yield {'kind': 'settlement', 'id': point, 'ref': point}
    for point, actions in links['operations'].items():
        orders = {action['order'] for action in actions if 'order' in action}
        if orders and orders != set(range(1, len(orders) + 1)):
            yield {'kind': 'order', 'id': point, 'ref': sorted(orders)}
        for action in actions:
            key = action['id']
            if key in seen or not key or not action['options']:
                yield {'kind': 'operation', 'id': point, 'ref': key}
            seen.add(key)
            for position in (point, action['from']):
                if position not in positions:
                    yield {'kind': 'position', 'id': point, 'ref': position}
            menu = action['menu']
            if menu not in flow.arcs or flow.statements[menu].kind != 'menu':
                yield {'kind': 'menu', 'id': point, 'ref': menu}
                continue
            for ref in action['options']:
                if ref not in flow.choices or ref not in flow.arcs[menu]:
                    yield {'kind': 'option', 'id': point, 'ref': ref, 'menu': menu}


def project_bindings(links, *, collection=False):
    """收集走法核对必经节点。全图反查保留具体选择，剧情节点不消耗选择。"""
    mapping = {key: value for key, value in links.items() if key not in ('operations', 'checkpoints', 'settlements')}
    roles = {'route'} if collection else {'route', 'branch', 'follow'}
    operations = {}
    for position, actions in links['operations'].items():
        choices = tuple(ref for action in actions if action['role'] in roles
                        for ref in (action['options'][:1] if collection else action['options']))
        if choices:
            operations[position] = choices
    if collection:
        operations.update(links['checkpoints'])
    else:
        mapping['steps'] = {}
        mapping['departures'] = {}
        mapping['choices'] = {}
        mapping['catalog'] = {}
        for position, actions in links['operations'].items():
            ordered = {}
            # 终点也可能是另一条线的选择。仅从声明的起点经过时才消耗该操作。
            departures = {a['options'][0]: a['from'] for a in actions
                          if a['role'] in ('route', 'branch') and a['from'] != position}
            if departures:
                mapping['departures'][position] = departures
            for action in actions:
                for option in action['options']:
                    mapping['catalog'].setdefault(option, []).append({
                        'position': position, 'operationId': action['id'], 'origin': action['origin'],
                        'from': action['from'], 'menu': action['menu'], 'role': action['role'],
                    })
                if action['role'] == 'guide':
                    continue
                primary = action['options'][0]
                for option in action['options']:
                    mapping['choices'][position, option] = primary
                if action['role'] != 'follow' or 'order' in action:
                    ordered.setdefault(action.get('order', 1), []).append(primary)
            mapping['steps'][position] = tuple(tuple(ordered[k]) for k in sorted(ordered))
        mapping['scenes'] = {**mapping['scenes']}
        for position, refs in links['checkpoints'].items():
            mapping['scenes'][position] = [*mapping['scenes'].get(position, ()), *refs]
    mapping['operations'] = operations
    return mapping
