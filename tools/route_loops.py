"""区分脚本图中的回边与实际等待玩家选择的停点。"""

import ast
from collections import Counter
from graphlib import CycleError, TopologicalSorter

from route_boundaries import source_gaps


def loop_edges(flow, barriers, head):
    """取不经过玩家选择和阶段边界、能从回边目标走回原处的语句。"""
    graph = flow.visibility_graph
    blocked = barriers | flow.choices
    upstream = graph.distances((head,), blocked).keys() - blocked
    edges = {}
    todo = [head]
    while todo:
        ref = todo.pop()
        if ref in upstream and ref not in edges:
            edges[ref] = tuple(dest for dest in graph.arcs[ref] if dest in upstream)
            todo.extend(edges[ref])
    return edges


def can_repeat(edges, head, avoid=None):
    if head == avoid:
        return False
    visited = set()
    todo = list(edges.get(head, ()))
    while todo:
        ref = todo.pop()
        if ref == head:
            return True
        if ref != avoid and ref not in visited:
            visited.add(ref)
            todo.extend(edges[ref])
    return False


def loop_proof(flow, barriers, head):
    """每次回到起点都要经过同一计数更新和上界、下界或等值判断。"""
    edges = loop_edges(flow, barriers, head)
    if not can_repeat(edges, head):
        return
    # 去掉起点后还存在循环时，必须另证内部回边会退出。
    try:
        TopologicalSorter({ref: links for ref, links in edges.items() if ref != head}).prepare()
    except CycleError:
        return
    for ref in sorted(edges):
        stmt = flow.statements[ref]
        if stmt.kind not in ('if', 'elif') or can_repeat(edges, head, ref):
            continue
        yes, no = flow.arcs[ref]
        guard = stmt.payload
        if (yes not in edges or no in edges or not isinstance(guard, ast.Compare) or len(guard.ops) != 1
                or not isinstance(guard.left, ast.Name) or not isinstance(guard.comparators[0], ast.Constant)
                or type(guard.comparators[0].value) is not int):
            continue
        counter = guard.left.id
        if type(flow.defaults.get(counter)) is not int:
            continue
        writes = {key: item.payload for key, item in flow.statements.items()
                  if item.kind == 'assign' and item.payload[0] == counter}
        if not all(isinstance(expr, ast.Constant) and type(expr.value) is int for _, _, expr in writes.values()):
            continue
        updates = writes.keys() & edges.keys()
        if len(updates) != 1:
            continue
        update, = updates
        _, op, expr = writes[update]
        if op not in ('+=', '-=') or can_repeat(edges, head, update):
            continue
        delta = expr.value if op == '+=' else -expr.value
        comparison = guard.ops[0]
        if ((delta > 0 and isinstance(comparison, (ast.Lt, ast.LtE, ast.Eq)))
                or (delta < 0 and isinstance(comparison, (ast.Gt, ast.GtE, ast.Eq)))):
            return {'counter': counter, 'update': update, 'delta': delta, 'guard': ref,
                    'condition': ast.unparse(guard), 'exit': no}


def classify_stops(flow, barriers, archive, result):
    """每个反查候选都必须有明确的证据范围。片尾、等待和不可选项按选择单独核对。"""
    boundaries = result['boundaryChoices'].keys() | result['externalChoices'].keys()
    heads = {item['ref'] for row in result['reverse'] if row['choice'] not in boundaries
             for item in row['stops'] if item['kind'] == 'loop'}
    proofs = {ref: proof for ref in sorted(heads) if (proof := loop_proof(flow, barriers, ref))}
    missing = source_gaps(flow, archive, {proof['counter'] for proof in proofs.values()})
    proofs = {ref: proof for ref, proof in proofs.items() if proof['counter'] not in missing}
    counts = Counter()
    issues = []
    for row in result['reverse']:
        for item in row['stops']:
            if row['choice'] in boundaries:
                basis = 'boundary'
            elif item['status'] == 'matched' and 'prefix' in item:
                basis = 'replay'
            elif item['kind'] == 'loop' and item['ref'] in proofs:
                basis = 'loop'
                item['status'] = 'bounded'
            elif 'entryEvidence' in item:
                basis = 'entry'
            elif 'scriptEvidence' in item:
                basis = 'condition'
            elif item.get('alternative') == 'local':
                basis = 'local'
            else:
                basis = 'pending'
                issues.append({'kind': '反查后继', 'case': row['choice'],
                               'reason': f"候选 {item['ref']} 缺少来路或排除证据"})
            item['basis'] = basis
            counts[basis] += 1
    result['stopEvidence'] = {'counts': dict(counts), 'loops': proofs}
    result['summary']['反查后继待核'] = counts['pending']
    return issues
