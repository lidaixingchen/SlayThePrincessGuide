import { readFile, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { join } from 'node:path'
import { DATA_READY, INK_FILE, OPTIONS_FILE, choiceFile, drawingFile } from '../src/domain/sections.ts'
import {
  achievements,
  awards,
  BETWEEN,
  chapter,
  chapterTier,
  FINALE,
  memories,
  variants,
} from '../src/domain/catalog.ts'
import { actionLabels, mapActions } from '../src/domain/map-actions.ts'
import { captions, fromGroup, mapRoute, originAt, vertices, visible } from '../src/domain/navigation.ts'
import { operationsAt } from '../src/domain/route-bindings.ts'
import { positionIndex } from '../src/domain/map-positions.ts'
import { sharedRoute, sharedSteps, routeStepPoint } from '../src/domain/sharing.ts'
import { walkMenu } from '../src/domain/walk-menu.ts'
import routes from '../src/data/routes.json' with { type: 'json' }
import entryMenus from '../src/data/map-entry-menus.json' with { type: 'json' }
import mapEvents from '../src/data/map-events.json' with { type: 'json' }
import conditionalMenus from '../src/data/conditional-menus.json' with { type: 'json' }

const chapters = Object.keys(routes)
const { gameNight, emptyReturn, menus } = conditionalMenus
const menuByOption = new Map(Object.entries(menus).flatMap(([menu, ids]) => ids.map((id) => [id, menu])))
const finalReturnAchievement = achievements.get('ACH_END_VOID')
const firstReturnGoal = 'ACH_VOID1'
const returnGoalIds = [firstReturnGoal, finalReturnAchievement.id, finalReturnAchievement.cell]
export const sectionFiles = [
  INK_FILE,
  OPTIONS_FILE,
  drawingFile('zh'),
  drawingFile('en'),
  ...chapters.map(choiceFile),
]

export async function writeSection(file, data) {
  const encoded = gzipSync(JSON.stringify(data)).toString('base64')
  const script = `document.currentScript.dispatchEvent(new CustomEvent("${DATA_READY}",{detail:"${encoded}"}))`
  await writeFile(join('public', file), script)
}

export function chapterChoices(data, key, index = []) {
  const rows = data.routes.filter((row) => row.chapter === key)
  const ids = new Set(rows.flatMap((row) => [...row.picks, ...row.others.map((item) => item.option)]))
  for (const row of index) if (row.key === key || row.destination.id === key) ids.add(row.option)
  for (const vertex of vertices) {
    if (vertex.key !== key) continue
    for (const action of operationsAt(vertex.id)) for (const option of action.options) ids.add(option)
  }
  if (key === gameNight.chapter)
    for (const menu of [gameNight.parlor, gameNight.hospitality]) {
      for (const id of menus[menu]) ids.add(id)
    }
  if (key === BETWEEN)
    for (const menu of [emptyReturn.first, emptyReturn.sixth]) {
      for (const id of menus[menu]) ids.add(id)
    }
  const exits = emptyReturn.sites.filter(({ chapter }) => chapter === key)
  for (const site of exits) {
    for (const id of site.leave) ids.add(id)
    if (site.explore) ids.add(site.explore)
    for (const id of site.prepare ?? []) ids.add(id)
  }
  const options = Object.fromEntries(
    [...ids].map((id) => [id, { label: data.options[id]?.label ?? actionLabels[id] }]),
  )
  return { routes: rows, options }
}

const goalId = (step) => (step.startsWith('goal-') ? step.slice('goal-'.length) : '')
const targetKind = (id) => (memories.has(id) ? 'memory' : 'achievement')

export function indexOptions(data) {
  const contexts = new Map()
  function routeFor(key, origin, id, action) {
    const kind = id ? targetKind(id) : 'route'
    const destination = { kind, id: id || key, origin, ...(action && { action }) }
    const identity = JSON.stringify(destination)
    if (!contexts.has(identity)) {
      const route = sharedRoute(destination)
      contexts.set(identity, route && { destination, route, steps: sharedSteps(route) })
    }
    return contexts.get(identity)
  }
  const routes = Object.entries(variants).flatMap(([key, paths]) =>
    paths.map(({ origin }) => routeFor(key, origin, '')),
  )
  const goals = [...memories.values(), ...awards].flatMap((item) => {
    const key = item.target ?? item.key
    return variants[key].flatMap(({ origin }) =>
      !item.origin || item.origin === origin ? [routeFor(key, origin, item.id)] : [],
    )
  })
  const allRoutes = [...routes, ...goals].filter(Boolean)
  const result = new Map()
  const labels = new Map(Object.entries(data.options).map(([id, item]) => [id, item.label]))
  const labelFor = (id) => data.options[id]?.label ?? actionLabels[id]

  function add(context, stepIndex, option, menu, sub, condition, destinationKey, tier, placement) {
    const label = labelFor(option)
    if (!label) return
    const { route, destination, steps } = context
    const step = steps[stepIndex]
    const point =
      placement?.point ??
      routeStepPoint(route.key, route.origin, route.targetId, step, stepIndex, route.action)
    const key = placement?.key ?? step.scene ?? vertices[point].key
    const level = Math.max(
      chapterTier(key),
      chapterTier(route.key),
      route.origin ? chapterTier(route.origin) : 1,
      destinationKey ? chapterTier(destinationKey) : 1,
      tier ?? 1,
    )
    const id = JSON.stringify([option, step.id, menu, destination])
    result.set(id, {
      option,
      label,
      key,
      origin: route.origin,
      menu,
      sub: sub ?? step.title ?? captions[step.anchor] ?? chapter(key).title,
      ...(condition && { condition }),
      level,
      point,
      destination: { ...destination, stepId: step.id },
    })
  }

  for (const row of data.routes) {
    const direct = routeFor(row.chapter, row.origin, goalId(row.step))
    const directIndex = direct?.steps.findIndex(({ id }) => id === row.step) ?? -1
    const candidates =
      directIndex >= 0
        ? [direct]
        : allRoutes.filter(
            ({ route, steps }) =>
              route.key === row.chapter &&
              route.origin === row.origin &&
              steps.some(({ id }) => id === row.step),
          )
    for (const context of candidates) {
      const stepIndex = context.steps.findIndex(({ id }) => id === row.step)
      const choices = {
        labels,
        pickIds: row.picks,
        picks: row.picks.map(labelFor),
        others: row.others.map((item) => ({ ...item, label: labelFor(item.option) })),
      }
      const track = context.route.targetId
        ? { id: context.route.targetId, kind: targetKind(context.route.targetId) }
        : null
      const plan = walkMenu(choices, { key: row.chapter, origin: row.origin, track })
      const menuOptions = new Map()
      for (const [groupIndex, group] of plan.groups.entries()) {
        for (const [index, item] of group.options.entries()) {
          const ordinal = group.kind === 'sequence' ? [groupIndex, index] : [groupIndex]
          const menu = menuByOption.get(item.id) ?? item.menu ?? JSON.stringify([row.step, ...ordinal])
          menuOptions.set(item.id, { menu, title: group.title, when: item.when })
        }
      }
      const alternatives = new Map(row.others.map((item) => [item.option, item]))
      for (const option of new Set([...row.picks, ...alternatives.keys(), ...menuOptions.keys()])) {
        const info = menuOptions.get(option)
        const alternative = alternatives.get(option)
        add(
          context,
          stepIndex,
          option,
          info?.menu ?? menuByOption.get(option) ?? row.step,
          info?.title,
          info?.when,
          alternative?.key,
          alternative?.tier,
        )
      }
    }
  }
  for (const action of mapActions) {
    for (const id of action.items) {
      const item = memories.get(id) ?? achievements.get(id)
      if (!item) continue
      const key = item.target ?? item.key
      for (const { origin } of variants[key]) {
        if ((action.origin && origin !== action.origin) || (item.origin && origin !== item.origin)) continue
        const context = routeFor(key, origin, id, action.id)
        if (!context) continue
        const stepIndex = context.steps.findIndex((step) => step.id === 'goal-' + id)
        if (stepIndex < 0) continue
        const delivery = action.deliverySteps?.[origin || key]?.map((option) => [option]) ?? []
        const groups = [...action.steps, ...delivery]
        for (const [index, options] of groups.entries()) {
          for (const option of options) {
            add(
              context,
              stepIndex,
              option,
              menuByOption.get(option) ?? JSON.stringify(['goal-' + id, index]),
              action.title,
            )
          }
        }
      }
    }
  }
  const indexedEntrySteps = new Set()
  for (const context of allRoutes) {
    for (const [index, step] of context.steps.entries()) {
      const options = entryMenus[step.id]
      if (!options) continue
      const key = JSON.stringify([context.route.key, context.route.origin, step.id])
      if (indexedEntrySteps.has(key)) continue
      indexedEntrySteps.add(key)
      for (const option of options) add(context, index, option, menuByOption.get(option) ?? step.id)
    }
  }
  for (const id of gameNight.goals) {
    const context = routeFor(gameNight.chapter, gameNight.origin, id)
    const index = context.steps.findIndex((step) => step.id === 'goal-' + id)
    for (const menu of [gameNight.parlor, gameNight.hospitality]) {
      const title =
        menu === gameNight.hospitality
          ? ['是否接受款待？', 'Accept her hospitality?']
          : ['一起玩游戏', 'Play a game together']
      for (const option of menus[menu]) add(context, index, option, menu, title)
    }
  }
  for (const site of emptyReturn.sites) {
    for (const origin of site.origins) {
      const context = routeFor(site.chapter, origin, '')
      const inChapter = context.steps.findIndex((step) => step.scene === site.chapter)
      const index = inChapter < 0 ? context.steps.length - 1 : inChapter
      const placement = { key: site.chapter, point: fromGroup(site.chapter, origin) }
      const title = ['沿路离开', 'Leave along the path']
      for (const option of [
        ...site.leave,
        ...(site.explore ? [site.explore] : []),
        ...(site.prepare ?? []),
      ]) {
        add(
          context,
          index,
          option,
          menuByOption.get(option),
          title,
          undefined,
          undefined,
          undefined,
          placement,
        )
      }
    }
  }
  for (const id of returnGoalIds) {
    const context = routeFor(BETWEEN, '', id)
    const index = context.steps.findIndex((step) => step.id === 'goal-' + id)
    const menu = id === firstReturnGoal ? emptyReturn.first : emptyReturn.sixth
    const title =
      id === firstReturnGoal
        ? ['第一次空手返回', 'First empty-handed return']
        : ['第六次空手返回', 'Sixth empty-handed return']
    for (const option of menus[menu]) add(context, index, option, menu, title)
  }
  const finale = routeFor(FINALE, '', '')
  const replayReferences = [...mapEvents.replay.opening, ...mapEvents.replay.advance]
  const replay = finale.steps.findIndex((step) => step.scene === FINALE)
  const placement = { key: FINALE, point: positionIndex(mapEvents.replay.position) }
  for (const option of replayReferences)
    add(finale, replay, option, option, undefined, undefined, undefined, undefined, placement)
  // 只在图上出现的操作定位到同一来路上最近的攻略步骤，保留具体选项的位置和菜单。
  const indexed = new Set([...result.values()].map((row) => row.option))
  for (const [point, vertex] of vertices.entries()) {
    const actions = operationsAt(vertex.id)
    const missing = actions.filter((action) => action.options.some((id) => !indexed.has(id)))
    if (!missing.length) continue
    const origin = originAt(point)
    const context = routeFor(vertex.key, origin, '')
    const plan = mapRoute(vertex.key, origin, point)
    const nearest = plan.steps.findLast((step) => step.scene === vertex.key)
    let index = context.steps.findIndex((step) => step.id === nearest?.id)
    if (index < 0) index = context.steps.findIndex((step) => step.scene === vertex.key)
    if (index < 0) index = context.steps.length - 1
    const level = [1, 2, 3, 4].find((tier) => visible(point, tier))
    for (const action of missing) {
      for (const option of action.options) {
        if (indexed.has(option)) continue
        add(context, index, option, action.menu, captions[vertex.n], undefined, undefined, level, {
          key: vertex.key,
          point,
        })
      }
    }
  }
  return [...result.values()]
}

export async function writeReadingSections() {
  const read = async (file) => JSON.parse(await readFile(join('src', 'data', file), 'utf8'))
  await writeSection(INK_FILE, await read('strokes.json'))
  const data = await read('choices.json')
  const index = indexOptions(data)
  await Promise.all([
    writeSection(OPTIONS_FILE, index),
    ...chapters.map((key) => writeSection(choiceFile(key), chapterChoices(data, key, index))),
  ])
}
