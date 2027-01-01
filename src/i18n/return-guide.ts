import type { Pair } from '../domain/catalog.ts'

export const returnLabels = {
  title: ['空手返回', 'Return empty-handed'],
  known: ['这次游戏已空手返回 {count} 次。', 'You have returned empty-handed {count} times in this game.'],
  unknown: ['这次游戏的空手返回次数尚未确定。', 'The number of empty returns in this game is unknown.'],
  tally: [
    '存档记录 {file} 次，另有 {pending} 次手动确认。',
    'The save shows {file}. You confirmed {pending} more.',
  ],
  pending: ['已有 {pending} 次手动确认。', 'You have manually confirmed {pending} returns.'],
  remaining: ['距离「{goal}」还差 {count} 次。', '{count} returns to go to reach “{goal}”.'],
  nextGoal: ['下次返回后可核对「{goal}」。', 'After the next return, check for “{goal}”.'],
  nextFinal: [
    '下次返回后，在最后的菜单中选择才能核对收集。',
    'After the next return, make the final choice to unlock the rewards.',
  ],
  reveal: ['查看空手返回的走法', 'See how to return empty-handed'],
  begin: ['从新游戏开始记录', 'Start recording from a new game'],
  supplement: ['补充游戏进度', 'Review game progress'],
  unrecorded: [
    '从新游戏开始记录，或导入这次游戏的存档。也可先看示例。',
    'Start a new record or import a save from this game. You can also read an example first.',
  ],
  example: ['查看新游戏的走法', 'See a route from a new game'],
  map: ['查看本章地图', 'View chapter on the map'],
  from: ['来自{chapter}', 'From {chapter}'],
  woods: ['在林中的菜单选择', 'Choose in the woods'],
  follow: ['跟随这条路线', 'Follow this route'],
  verifyRoute: ['我确认这条路线仍可走', 'I can take this route'],
  otherRoutes: ['查看其他可选章节', 'See other available chapters'],
  otherEntries: ['查看路线前置条件', 'Review route requirements'],
  blocked: [
    '从当前记录无法走到可空手返回的地点。可以查看较早的存档或从新游戏查看走法。',
    'The current record has no route to an empty return. Review an earlier save or see a route from a new game.',
  ],
  blockedByDelivery: [
    '尝试离开后会被拦下，回到本章菜单。请在游戏中从该菜单继续。',
    'The attempt to leave is stopped. Continue from the chapter menu in the game.',
  ],
  checkAttempt: [
    '交付记录尚不完整。请核对游戏是继续离开，还是回到了本章菜单。',
    'The delivery count is incomplete. Check whether the game lets you leave or returns you to the chapter menu.',
  ],
  reportBlocked: ['游戏回到了本章菜单', 'The game returned to the chapter menu'],
  checkVisible: ['请确认游戏显示这项选择', 'Check that the game shows this option'],
  record: ['记录这次空手返回', 'Record this empty return'],
  recorded: ['已记录这次空手返回', 'Empty return recorded'],
  verifyScene: [
    '看到空手返回的剧情后，再记录这次经历。',
    'Record the return after you see the scene in the game.',
  ],
  observedMenu: ['确认游戏里实际选了哪一句。', 'Confirm the option you chose in the game.'],
  explored: ['已经探究过不去小屋的可能', 'Already asked about skipping the cabin'],
  unexplored: ['还没有探究过不去小屋的可能', 'Haven’t asked about skipping the cabin'],
  taken: ['已确认的选择', 'Confirmed choices'],
  undoChoice: ['撤销上一个选择', 'Undo last choice'],
  firstResponse: [
    '首次空手返回时，任选游戏中出现的一句。',
    'On the first empty return, choose either response shown in the game.',
  ],
  unknownResponse: [
    '若游戏显示以下回应，先确认你选的一句。如果已看到返回结果，可直接记录。',
    'If the game offers these replies, confirm the one you chose. If you have already seen the result, record the return.',
  ],
  goOn: ['继续下一次', 'Continue to the next return'],
  checkPast: [
    '这次游戏已过该时机。请核对游戏成就，也可加载那次返回前的存档重看。',
    'You have passed this point in the current game. Check the achievement in the game or revisit a save from before that return.',
  ],
  checkNow: ['现在核对', 'Check now'],
  finalUnknown: [
    '已空手返回六次。请在游戏中核对当前所处阶段。',
    'Six empty returns are recorded. Check where you are in the game.',
  ],
  finalConfirm: ['游戏里还在选择', 'The game is still showing the choice'],
  finalChoice: [
    '已空手返回六次，接下来请选择。',
    'You have returned empty-handed six times. Now make a choice.',
  ],
  finalRepeat: ['游戏回到同一个选择。', 'The game returns to the same choice.'],
  finalResult: [
    '看到游戏中的结果后，可分别核对下方两项。',
    'After you see the result in the game, check each reward below.',
  ],
  resultSeen: ['继续观看片尾', 'Continue to the credits'],
  credits: ['继续观看片尾，留意「我们的歌」。', 'Keep watching the credits, then check for “Our Song”.'],
  collected: ['已收集的结果', 'Collected rewards'],
  routeUnavailable: [
    '当前游戏进度已变化，请重新核对路线。',
    'Game progress has changed. Check the route again.',
  ],
  cancelRoute: ['重新选择路线', 'Choose another route'],
} satisfies Record<string, Pair>
