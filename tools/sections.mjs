import { readFile, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { join } from 'node:path'
import { DATA_READY, INK_FILE, OPTIONS_FILE, choiceFile, drawingFile } from '../src/domain/sections.ts'
import {
  achievements,
  awards,
  BETWEEN,
  chapter,
  chapters as catalog,
  chapterTier,
  FINALE,
  memories,
  variants,
} from '../src/domain/catalog.ts'
import { repeatedFarewell } from '../src/domain/menu-meeting.ts'
import { actionLabels, mapActions } from '../src/domain/map-actions.ts'
import { captions, fromGroup, mapRoute, originAt, vertices, visible } from '../src/domain/navigation.ts'
import { operationsAt, optionOperations } from '../src/domain/route-bindings.ts'
import { positionIndex } from '../src/domain/map-positions.ts'
import { sharedRoute, sharedSteps, routeStepPoint } from '../src/domain/sharing.ts'
import { indexChoices } from '../src/domain/choices.ts'
import { returnRewards } from '../src/domain/return-rewards.ts'
import { createWalkRoute, menuForWalkStep } from '../src/domain/walk-actions.ts'
import { walkSource } from '../src/domain/walk-progress.ts'
import { walkLabels } from '../src/i18n/walk.ts'
import routes from '../src/data/routes.json' with { type: 'json' }
import directions from '../src/data/chapter-directions.json' with { type: 'json' }
import entryMenus from '../src/data/map-entry-menus.json' with { type: 'json' }
import mapEvents from '../src/data/map-events.json' with { type: 'json' }
import conditionalMenus from '../src/data/conditional-menus.json' with { type: 'json' }

const chapters = Object.keys(routes)
const { gameNight, emptyReturn, menus } = conditionalMenus
const menuByOption = new Map(Object.entries(menus).flatMap(([menu, ids]) => ids.map((id) => [id, menu])))
const [firstReturnGoal] = returnRewards[0]
const [finalReturnMemory, finalReturnGoal] = returnRewards.at(-1)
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

export function chapterChoices(data, key) {
  const rows = data.routes.filter((row) => row.chapter === key)
  const ids = new Set(rows.flatMap((row) => [...row.picks, ...row.others.map((item) => item.option)]))
  for (const path of directions) {
    if (path.key === key) for (const option of path.options) ids.add(option)
  }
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
  const options = Object.fromEntries([...ids].map((id) => [id, { label: optionLabel(data, id, key) }]))
  return { routes: rows, options }
}

function optionLabel(data, id, location) {
  const label = data.options[id]?.label ?? actionLabels[id]
  if (
    !Array.isArray(label) ||
    label.length !== 2 ||
    !label.every((text) => typeof text === 'string' && text.trim())
  )
    throw new Error(`缺少选项双语标签 ${id}（${location}）`)
  return label
}

export function validateChapterEntries(entries = variants) {
  for (const [key, paths] of Object.entries(entries)) {
    const origins = paths.map(({ origin }) => origin)
    if (
      !catalog.has(key) ||
      !origins.length ||
      new Set(origins).size !== origins.length ||
      origins.some((origin) => origin && (!catalog.has(origin) || origin === key)) ||
      (origins.includes('') && origins.length > 1)
    )
      throw new Error(`章节 ${key} 的来路不明确（${JSON.stringify(origins)}）`)
  }
}

const goalId = (step) => (step.startsWith('goal-') ? step.slice('goal-'.length) : '')
const targetKind = (id) => (memories.has(id) ? 'memory' : 'achievement')

export function indexOptions(data) {
  validateChapterEntries()
  const finalReturnAchievement = achievements.get(finalReturnGoal)
  if (finalReturnAchievement?.cell !== finalReturnMemory || !memories.has(finalReturnMemory))
    throw new Error(
      `缺少第六次空手返回目标 ${finalReturnGoal} 或关联记忆 ${finalReturnAchievement?.cell ?? ''}`,
    )
  const returnGoalIds = [firstReturnGoal, finalReturnGoal, finalReturnMemory]
  const lookups = new Map(chapters.map((key) => [key, indexChoices(chapterChoices(data, key))]))
  const choicesAt = ({ key }) => lookups.get(key)
  const contexts = new Map()
  function routeFor(key, origin, id, action) {
    const kind = id ? targetKind(id) : 'route'
    const destination = { kind, id: id || key, origin, ...(action && { action }) }
    const identity = JSON.stringify(destination)
    if (!contexts.has(identity)) {
      const route = sharedRoute(destination)
      if (!route || route.key !== key || route.origin !== origin) return
      const track = id ? { kind, id } : null
      const steps = sharedSteps(route)
      contexts.set(identity, {
        destination,
        route,
        steps,
        points: new Map(),
        walk: createWalkRoute({ key, origin, track }, steps, choicesAt),
      })
    }
    return contexts.get(identity)
  }
  const routes = Object.entries(variants).flatMap(([key, paths]) =>
    paths.map(({ origin }) => routeFor(key, origin, '')),
  )
  const goals = [...memories.values(), ...awards].flatMap((item) => {
    const key = item.target ?? item.key
    const paths = variants[key]?.filter(({ origin }) => !item.origin || item.origin === origin)
    if (!paths?.length)
      throw new Error(`找不到搜索目标 ${item.id}（章节 ${key}，来路 ${JSON.stringify(item.origin)}）`)
    return paths.map(({ origin }) => routeFor(key, origin, item.id))
  })
  const allRoutes = [...routes, ...goals].filter(Boolean)
  const result = new Map()
  const indexedSteps = new Set()

  function add(context, stepIndex, option, menu, sub, condition, destinationKey, tier, placement) {
    const { route, destination, steps } = context
    const step = steps[stepIndex]
    const source = walkSource(context.walk.context, stepIndex)
    const key = placement?.key ?? step.scene ?? source.key
    const origin = placement?.origin ?? (key === route.key ? route.origin : source.origin)
    let point = placement?.point ?? context.points.get(stepIndex)
    if (point === undefined) {
      point = routeStepPoint(route.key, route.origin, route.targetId, step, stepIndex, route.action)
      context.points.set(stepIndex, point)
    }
    if (vertices[point]?.key !== key) {
      const actionPoint = optionOperations(option)
        .map((operation) => positionIndex(operation.from))
        .find((point) => vertices[point]?.key === key && originAt(point, origin) === origin)
      point = actionPoint ?? fromGroup(key, origin)
    }
    const label = optionLabel(data, option, `${route.key}/${route.origin}/${step.id}`)
    const level = Math.max(
      chapterTier(key),
      chapterTier(route.key),
      ...(route.origin ? [chapterTier(route.origin)] : []),
      ...(destinationKey ? [chapterTier(destinationKey)] : []),
      tier ?? chapterTier(key),
    )
    const id = JSON.stringify([option, step.id, menu, destination])
    result.set(id, {
      option,
      label,
      key,
      origin,
      menu,
      sub: sub ?? step.title ?? captions[step.anchor] ?? chapter(key).title,
      ...(condition && { condition }),
      level,
      point,
      destination: { ...destination, stepId: step.id },
    })
  }

  function requireStep(key, origin, id, stepId = 'goal-' + id) {
    const context = routeFor(key, origin, id)
    const index = context?.steps.findIndex(({ id }) => id === stepId) ?? -1
    if (index < 0)
      throw new Error(
        `找不到搜索目标 ${id || key}（章节 ${key}，来路 ${JSON.stringify(origin)}，步骤 ${stepId}）`,
      )
    return { context, index }
  }

  for (const id of gameNight.goals) {
    const { context, index } = requireStep(gameNight.chapter, gameNight.origin, id)
    const plan = menuForWalkStep(context.walk, index)
    const options = new Set(plan?.groups.flatMap((group) => group.options.map(({ id }) => id)))
    const parlor = [
      ...gameNight.dinner,
      ...gameNight.afterDinner,
      ...gameNight.torches,
      ...gameNight.shadowPreparation,
    ]
    const expected = [...menus[gameNight.hospitality], ...menus[gameNight.parlor]]
    const missing =
      parlor.find((ref) => !menus[gameNight.parlor].includes(ref)) ??
      expected.find((ref) => !options.has(ref))
    if (missing)
      throw new Error(
        `目标 ${id}（章节 ${gameNight.chapter}，来路 ${gameNight.origin}，步骤 ${context.steps[index].id}）缺少菜单选项 ${missing}`,
      )
  }

  function indexStep(context, index, covered) {
    const step = context.steps[index]
    const plan = menuForWalkStep(context.walk, index)
    if (!plan) return
    const stepKey = JSON.stringify([context.destination, step.id])
    if (indexedSteps.has(stepKey)) return
    indexedSteps.add(stepKey)
    const source = walkSource(context.walk.context, index)
    const key = step.scene ?? source.key
    const origin = key === context.route.key ? context.route.origin : source.origin
    const options = new Map()
    for (const [groupIndex, group] of plan.groups.entries()) {
      for (const [itemIndex, item] of group.options.entries()) {
        if (item.id === repeatedFarewell || item.id.startsWith('verify:') || item.id.startsWith('event:'))
          continue
        const ordinal = group.kind === 'sequence' ? [groupIndex, itemIndex] : [groupIndex]
        const menu = item.menu ?? menuByOption.get(item.id) ?? JSON.stringify([step.id, ...ordinal])
        const id = JSON.stringify([item.id, menu])
        options.set(id, {
          option: item.id,
          menu,
          sub: group.title,
          condition: item.when,
          result: item.outcome,
        })
      }
    }
    for (const item of plan.others) {
      const menu = menuByOption.get(item.option) ?? step.id
      options.set(JSON.stringify([item.option, menu]), { option: item.option, menu, result: item })
    }
    const game =
      gameNight.goals.includes(context.destination.id) && step.id === 'goal-' + context.destination.id
    for (const { option, menu, sub, condition, result } of options.values()) {
      const identity = JSON.stringify([option, key, origin, step.id])
      if (covered?.has(identity)) continue
      const title =
        game && (menu === gameNight.hospitality ? walkLabels.hospitalityQuestion : walkLabels.gameNightStep)
      add(context, index, option, menu, title || sub, condition, result?.key, result?.tier)
    }
  }

  for (const row of data.routes) {
    const target = goalId(row.step)
    if (target && !memories.has(target) && !achievements.has(target))
      throw new Error(
        `找不到搜索目标 ${target}（章节 ${row.chapter}，来路 ${JSON.stringify(row.origin)}，步骤 ${row.step}）`,
      )
    if (!variants[row.chapter]?.some(({ origin }) => origin === row.origin))
      throw new Error(
        `找不到选项来路（章节 ${row.chapter}，来路 ${JSON.stringify(row.origin)}，步骤 ${row.step}）`,
      )
    const direct = routeFor(row.chapter, row.origin, target)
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
    for (const context of candidates)
      indexStep(
        context,
        context.steps.findIndex(({ id }) => id === row.step),
      )
  }
  for (const action of mapActions) {
    for (const id of action.items) {
      const item = memories.get(id) ?? achievements.get(id)
      if (!item) throw new Error(`地图行动 ${action.id} 引用了不存在的目标 ${id}`)
      const key = item.target ?? item.key
      for (const { origin } of variants[key]) {
        if ((action.origin && origin !== action.origin) || (item.origin && origin !== item.origin)) continue
        const context = routeFor(key, origin, id, action.id)
        const stepIndex = context?.steps.findIndex((step) => step.id === 'goal-' + id) ?? -1
        if (stepIndex < 0) continue
        indexStep(context, stepIndex)
        const delivery = action.deliverySteps?.[origin || key]?.map((option) => [option]) ?? []
        const groups = [...(action.mode === 'replay' ? action.steps : []), ...delivery]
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
  const covered = new Set(
    [...result.values()].map(({ option, key, origin, destination }) =>
      JSON.stringify([option, key, origin, destination.stepId]),
    ),
  )
  for (const context of allRoutes) {
    for (const [index] of context.steps.entries()) indexStep(context, index, covered)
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
  for (const site of emptyReturn.sites) {
    for (const origin of site.origins) {
      const context = routeFor(site.chapter, origin, '')
      const inChapter = context.steps.findIndex((step) => step.scene === site.chapter)
      const index = inChapter < 0 ? context.steps.length - 1 : inChapter
      const placement = { key: site.chapter, origin, point: fromGroup(site.chapter, origin) }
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
    const { context, index } = requireStep(BETWEEN, '', id)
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
  const data = await read('choices.json')
  const index = indexOptions(data)
  await Promise.all([
    writeSection(INK_FILE, await read('strokes.json')),
    writeSection(OPTIONS_FILE, index),
    ...chapters.map((key) => writeSection(choiceFile(key), chapterChoices(data, key))),
  ])
}
