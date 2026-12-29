import type { Pair } from '../domain/catalog.ts'

export const noteText: Readonly<
  Record<
    | 'details'
    | 'legend'
    | 'readWide'
    | 'close'
    | 'reveal'
    | 'conceal'
    | 'locate'
    | 'example'
    | 'achievements'
    | 'achievementIndex'
    | 'gallery'
    | 'beforePossession'
    | 'afterPossession'
    | 'possessionLocation'
    | 'upstairs'
    | 'downstairs'
    | 'repetition'
    | 'delivery'
    | 'denBlade'
    | 'witchBlade'
    | 'nearbyHero',
    Pair
  >
> = {
  details: ['地图说明', 'Map note'],
  legend: ['地图图例', 'Map legend'],
  readWide: ['打开阅读面板', 'Open reading panel'],
  close: ['关闭阅读面板', 'Close reading panel'],
  reveal: ['显示此处说明', 'Reveal this note'],
  conceal: ['隐藏此处说明', 'Hide this note'],
  locate: ['在图中查看', 'Locate on map'],
  example: ['例如', 'For example'],
  achievements: ['特殊成就', 'Special achievements'],
  achievementIndex: ['成就一览', 'Achievement index'],
  gallery: ['记忆画廊', 'Memory gallery'],
  beforePossession: [
    '她的态度取决于附身前的对待方式',
    'Her attitude depends on how you treat her before possession',
  ],
  afterPossession: [
    '开场位置取决于附身后在哪里动手',
    'The starting location depends on where you attack after possession',
  ],
  possessionLocation: [
    '附身后在楼上或楼下动手，都能进入「公主与龙」。动手地点只改变开场位置。',
    'Attacking yourself upstairs or downstairs after possession leads to The Princess and the Dragon. The two locations change the starting location.',
  ],
  upstairs: ['楼上拿刀后动手', 'Attack after taking the blade upstairs'],
  downstairs: ['持刀在楼下动手', 'Attack downstairs with the blade'],
  repetition: ['这是你应得的', 'This is what you deserve'],
  delivery: ['五次交付', 'Five deliveries'],
  denBlade: ['巢穴的持刀状态', 'The blade in the Den'],
  witchBlade: ['女巫章的交刀条件', 'Giving the Witch the blade'],
  nearbyHero: ['几乎始终在场', 'Present on most paths'],
}

export interface NoteRule {
  text: Pair
  example?: Pair
}

export const lockingRules: readonly NoteRule[] = [
  {
    text: [
      '进入第二章即使用本轮的路线名额。即使空手返回，本轮也不能重新进入这一章。',
      'Entering Chapter II uses that path for the run, even if you return empty-handed.',
    ],
    example: [
      '交付野兽后不能再去巢穴。进入陌生人后，第一章不能再次转身离开。',
      'Delivering the Beast closes the Den. After the Stranger, you can no longer turn away in Chapter I.',
    ],
  },
  {
    text: [
      '愤怒、灰公主、荒野和亡灵各有两个来源。本轮从其中一路进入共享章节后，另一入口也会被锁定。',
      'The Fury, the Grey, the Wild, and the Wraith each have two entrances. Using one locks the other for the run.',
    ],
    example: [
      '先由对手进入愤怒，之后从塔楼仍可走向成神，或以塔楼形态完成交付。',
      'After reaching the Fury through the Adversary, the Tower can still lead to the Apotheosis or be delivered herself.',
    ],
  },
  {
    text: [
      '记忆可跨流程收集。在分歧前存档，方便回看另一种结果。',
      'Memories carry over between runs. Save before a fork to explore both outcomes.',
    ],
  },
]

export const returnRules: readonly NoteRule[] = [
  {
    text: [
      '成功交付不足两个容器时，可以尝试空手返回。交付第二个后，千变之丘会拦下离开尝试。',
      'You can attempt to return empty-handed before your second successful delivery. After that, the Shifting Mound intervenes.',
    ],
    example: [
      '先交付恰好一个容器，走陌生人时可选择留在林中。澄明时分也可待在原处，继续什么都不做。',
      'After exactly one delivery, you can stay in the Stranger’s woods. In the Moment of Clarity, wait where you are and keep doing nothing.',
    ],
  },
]

export const voiceAliases: Readonly<Record<string, Pair>> = {
  zch1: ['英雄', 'Hero'],
  stranger: ['逆反', 'Contrarian'],
  razor: ['受骗／受骗者', 'Cheated'],
  prisoner: ['怀疑', 'Skeptic'],
  nightmare: ['偏执', 'Paranoid'],
  damsel: ['痴情／坠入情网', 'Smitten'],
  tower: ['崩坏', 'Broken'],
  spectre: ['冷淡', 'Cold'],
  witch: ['投机／投机者', 'Opportunist'],
  adversary: ['固执', 'Stubborn'],
  beast: ['被害／被害者', 'Hunted'],
}

export const voiceIntro: Pair = [
  '图中以简称标记声音。可搜索中英文全名或简称。LQ 指长终之寂。',
  'The chart uses short names for voices. Search by the full name or alias in either language. LQ stands for the Long Quiet.',
]

export const galleryOverview: Pair = [
  '在记忆画廊按行列查找插图与解锁条件。打开单格记忆可查看路线和脚本出处。',
  'Use the gallery to look up memories by row and column. Open a memory for its route and script reference.',
]

export const finaleMemory: Pair = [
  '点选最终小屋的室内图，可查看对应记忆。',
  'Select the final cabin interior for its memory.',
]

export const bladeConditions: Readonly<Record<'den' | 'witch', Pair>> = {
  den: [
    '进入巢穴时会重置持刀状态。本章的持刀选项取决于在巢穴拿刀。',
    'Entering the Den resets your blade state. The choices that require the blade depend on taking it in this chapter.',
  ],
  witch: [
    '把刀给女巫前，你必须先拿刀并且仍持有它。可在小屋拿刀前存档，方便回看空手分支。',
    'You must take the blade and still have it to give it to the Witch. Save before taking it in the cabin to revisit the unarmed branch.',
  ],
}

export const voiceConditions: Readonly<Record<'thorn' | 'happy' | 'apotheosis', Pair>> = {
  thorn: [
    '向女巫交刀后，说「你好美」或承认双方都害怕、都受伤，会带入坠入情网的声音，解救棘刺时便有机会亲吻她。沉默或让她决定会带来受骗者。',
    'After giving the Witch the blade, call her beautiful or say you are both scared and hurt to bring the Smitten, who opens the kiss when you free the Thorn. Staying silent or leaving the decision to her brings the Cheated.',
  ],
  happy: [
    '少女变化三次后提出原地留下，会带入怀疑的声音。在楼上提出一起生活并坚持留下，会带入投机者的声音。',
    'Choose to stay after the Damsel changes three times to bring the Skeptic. Propose living together upstairs and insist on staying to bring the Opportunist.',
  ],
  apotheosis: [
    '塔楼章拿过刀，进入成神时会有逆反的声音同行，可走向伤眼、束缚与放飞。没拿刀则带入偏执的声音，可以走向反击与崩解。',
    'Taking the blade in the Tower brings the Contrarian into the Apotheosis and opens the routes to blind, bind, or release her. Leaving the blade brings the Paranoid and opens the route to fight back and unravel her.',
  ],
}
