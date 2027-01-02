import type { Pair } from '../domain/catalog.ts'

export const directionLabels = {
  choose: ['想走哪条路线？', 'Where do you want to go?'],
  heading: ['本章收集', 'Chapter collectibles'],
  map: ['本章路线图', 'Chapter map'],
  go: ['前往{chapter}', 'Reach {chapter}'],
  give: ['交付{chapter}', 'Bring {chapter} to Her'],
  memories: ['{count} 格', '{count} memories'],
  achievements: ['{count} 项', '{count} achievements'],
  already: ['已经在游戏里？', 'Already playing?'],
  find: ['按当前选项查找', 'Find my current choice'],
  search: ['输入游戏里的选项原文', 'Search the choices on screen'],
  noMatches: ['没找到这句，可以试试更短的关键词。', 'Try a shorter part of the choice.'],
  chooseAgain: ['换条路线', 'Change path'],
  return: ['返回选路', 'Back to paths'],
  cabin: ['小屋里', 'In the cabin'],
  descend: ['空手下楼', 'Go downstairs unarmed'],
  takeBlade: ['进屋后，先拿起桌上的利刃。', 'Pick up the blade on the table when you enter the cabin.'],
  leaveBlade: ['把利刃留在桌上，直接下楼。', 'Leave the blade on the table and go downstairs.'],
  carryBlade: ['拿刀后会回到同一个菜单。', 'After taking the blade, you return to the same menu.'],
  armed: ['持刀下楼后', 'Downstairs with the blade'],
  unarmed: ['空手下楼后', 'Downstairs without the blade'],
  armedStart: ['已持刀下楼，从见到她开始', 'Already downstairs with the blade'],
  unarmedStart: ['已空手下楼，从见到她开始', 'Already downstairs without the blade'],
  completed: ['已走完这条路线', 'Path complete'],
  open: ['查看「{chapter}」攻略', 'Open the guide for {chapter}'],
  arrive: ['接下来进入「{chapter}」。', 'The next chapter is {chapter}.'],
  mirror: ['走到镜子前，继续完成交付。', 'Continue to the mirror to finish the delivery.'],
  delivered: ['交付后可收集', 'After delivery'],
  plan: ['查看周目规划', 'Open the run planner'],
  resume: ['继续第 {step} 步', 'Resume at step {step}'],
  again: ['从头跟随', 'Start again'],
  fromWoods: ['从林间小路开始', 'Start on the path in the woods'],
  step: ['第 {step} 步', 'Step {step}'],
  match: ['你看到了哪个选项？', 'Which choice can you see?'],
  previous: ['返回上个菜单', 'Back to the previous menu'],
  followMenus: ['按游戏菜单跟随', 'Follow the in-game menus'],
  matching: [
    '选中游戏里的原文，从下一步继续。',
    'Select the line you chose in the game to continue from the next step.',
  ],
  shared: ['通往 {count} 条路线', 'Shared by {count} paths'],
} as const satisfies Record<string, Pair>

export const collectionTips: Readonly<Record<string, Pair>> = {
  adversary_1: ['走进小屋时解锁。', 'Enter the cabin.'],
  adversary_2: ['下楼后听完公主和旁白的对话。', 'Listen to the Princess and the Narrator on the stairs.'],
  adversary_3: ['刀卡在她手臂上时继续用力。', 'Keep pushing when the blade catches in her arm.'],
  adversary_7: ['起身后，见证她的复活。', 'Get back up and watch her revive.'],
  adversary_8: ['趁她让你先出手时再次进攻。', 'Strike again when she gives you the first move.'],
  ACH_ADV_BAIT: ['明知是诱饵，仍然进攻。', 'Attack even though you know it is a trap.'],
  adversary_9: ['旁白阻拦时，坚持解救她。', 'Insist on rescuing her when the Narrator protests.'],
  adversary_11: ['赤手空拳攻击她。', 'Attack her unarmed.'],
  adversary_12: ['承受她的反击。', 'Take her counterattack.'],
  adversary_13: ['第一次倒下后站起来。', 'Get back up after the first fall.'],
  adversary_14: ['再次选择放公主自由。', 'Choose to free the Princess again.'],
  ACH_ADV_UNARMED: ['徒手战斗，坚持到最后。', 'See the unarmed fight through to the end.'],
}

export const directionHints: Readonly<Record<string, Pair>> = {
  adversary: ['拿刀下楼，先交谈，再战斗到底。', 'Take the blade, talk first, then see the fight through.'],
  tower: ['拿刀下楼，先交谈，搏斗时放弃。', 'Take the blade, talk first, then give up in the fight.'],
  spectre: ['直接动手，拒绝留在小屋里。', 'Slay her immediately, then refuse to stay in the cabin.'],
  nightmare: ['空手下楼，把公主锁在地下室里。', 'Go down unarmed and lock her in the basement.'],
  razor: ['动手后怀疑她没死，检查脉搏。', 'After slaying her, check her pulse.'],
  beast: [
    '空手答应救她，取刀后动手，最后放弃。',
    'Offer help unarmed, fetch the blade, attack, then give up.',
  ],
  witch: [
    '空手答应救她，取刀后动手，完成任务。',
    'Offer help unarmed, fetch the blade, then finish the job.',
  ],
  stranger: ['转身离开，一路走到尽头。', 'Turn away and keep walking to the end of the path.'],
  prisoner: [
    '持刀下楼再放下刀，救她并抵抗旁白。',
    'Bring the blade, lower it, help her and resist the Narrator.',
  ],
  damsel: ['空手下楼，救她并抵抗旁白。', 'Go down unarmed, save her and resist the Narrator.'],
  needle: ['拿刀下楼，尝试放公主自由。', 'Take the blade downstairs and try to free her.'],
  'adversary-fury': ['空手迎战，倒下后再站起来。', 'Fight bare-handed and get back up each time.'],
  'tower-fury': ['拿刀抵抗她的命令，坚持将她杀死。', 'Take the blade, resist her orders and slay her.'],
  apotheosis: ['持刀反抗，把利刃转向自己。', 'Resist her and turn the blade on yourself.'],
  dragon: ['拿刀下楼，让她附身后再动手。', 'Bring the blade and use it once she possesses you.'],
  'spectre-wraith': ['空手抓住她，拒绝她的请求。', 'Grab her unarmed, then refuse her request.'],
  'nightmare-wraith': ['拿刀下楼，动手后取回利刃。', 'Slay her, then pull the blade free.'],
  clarity: ['空手下楼，坚持和她留在一起。', 'Go down unarmed and insist on staying with her.'],
  den: ['拿刀下楼，引她现身后反击。', 'Bring the blade, draw her out and counterattack.'],
  'beast-wild': ['空手下楼，站着不动，等待死亡。', 'Go down unarmed, stand still and wait for death.'],
  'witch-wild': ['空手下楼，搏斗时放弃抵抗。', 'Go down unarmed and give up during the fight.'],
  thorn: ['把利刃交给她，告诉她你想救她。', 'Give her the blade and tell her you want to help.'],
  cage: [
    '留下她的头颅，接受奖励后把刀交给怀疑的声音。',
    'Leave her head, accept the reward and give the blade to the Skeptic.',
  ],
  'damsel-grey': ['持刀下楼，杀死少女后保持沉默。', 'Take the blade, slay the Damsel and remain silent.'],
  'prisoner-grey': [
    '坐近囚徒，动手后接受奖励。',
    'Sit close to the Prisoner, slay her and accept the reward.',
  ],
  happy: ['救出少女，上楼后坚持留在小屋。', 'Save the Damsel and insist on staying upstairs.'],
  'adversary-fight': ['拿起利刃，和她战斗到底。', 'Pick up the blade and keep fighting her.'],
  'tower-submit': [
    '空手下楼，宣誓效忠，帮她打破锁链。',
    'Go down unarmed, swear fealty and break her chains.',
  ],
  'spectre-free': ['让她附身，带她走出小屋。', 'Let her possess you and carry her outside.'],
  'nightmare-free': ['答应她的请求，一起走出小屋。', 'Accept her request and go outside together.'],
  'beast-free': [
    '空手下楼，在她腹中答应放她走。',
    'Go down unarmed and let her leave once she swallows you.',
  ],
  'stranger-merge': [
    '走下左边的楼梯，尝试解救公主。',
    'Take the left staircase and try to save the Princess.',
  ],
  'witch-witch_betray_lock': ['空手下楼，坚持让她先上楼。', 'Go down unarmed and insist she go first.'],
  'witch-witch_betray': [
    '空手下楼，答应和她一起走，自己先踏上台阶。',
    'Go down unarmed, agree to leave and go first.',
  ],
  'witch-player_betray': [
    '带刀让她先上楼，趁她背对你时动手。',
    'Bring the blade, let her lead and strike from behind.',
  ],
  'prisoner-free': [
    '把刀放下，转过头，离开时带上她。',
    'Lower the blade, turn away and take her with you.',
  ],
  'prisoner-stuck': [
    '坐在她指定的位置，检查墙上的镣铐。',
    'Sit where she asks and examine the spare shackle.',
  ],
  'damsel-free': ['救她上楼，打开门一起离开。', 'Rescue her, open the door and leave together.'],
  'damsel-dereal': ['反复追问她到底想要什么。', 'Keep asking her what she really wants.'],
  'razor-fight': ['持刀下楼，继续迎战。', 'Take the blade downstairs and keep fighting.'],
  'razor-peace': ['空手下楼，放下抵抗。', 'Go down empty-handed and stop resisting.'],
  'needle-fight_succeed': [
    '需要被害者之声。引她到屋外，抓住机会反击。',
    'With the Hunted, draw her outside and strike.',
  ],
  'needle-free': [
    '需要怀疑的声音。引她出门，告诉她这就是自由。',
    'With the Skeptic, lure her outside and show her freedom.',
  ],
  'needle-flee_fail': ['空手下楼，试图取回利刃。', 'Go down unarmed and try to fetch the blade.'],
  'needle-fight_fail': ['拿刀下楼，在地下室迎战。', 'Bring the blade and face her in the basement.'],
  'apotheosis-prison': ['接纳她，让她和你一起受苦。', 'Accept her and share your suffering.'],
  'apotheosis-fly': ['接纳她，独自承受黑暗。', 'Accept her and endure the darkness alone.'],
  'apotheosis-defy': [
    '带逆反的声音，刺向她的心脏，再把刀掷向她的眼睛。',
    'With the Contrarian, pierce her heart and aim for her eye.',
  ],
  'apotheosis-unraveled': [
    '带偏执的声音迎战，感到疼痛时反击。',
    'With the Paranoid, fight back when you feel the pain.',
  ],
  'fury-free': [
    '带冷淡的声音坚持到最后，向她伸手。',
    'With the Cold, endure to the end and offer your hand.',
  ],
  'fury-leave': ['带冷淡的声音坚持到最后，独自离开。', 'With the Cold, endure to the end and leave alone.'],
  'fury-slay': [
    '带冷淡的声音坚持到最后，捡起刀动手。',
    'With the Cold, endure to the end and pick up the blade.',
  ],
  'fury-slay_unarmed': ['空手下楼，被击倒后坚持向她靠近。', 'Go down unarmed and keep moving towards her.'],
  'fury-slay_tower': [
    '从塔楼进入，拿起利刃，一次次重新迎战。',
    'From the Tower, take the blade and keep fighting.',
  ],
  'fury-heart': [
    '空手下楼，让她继续拆解，直到无话可说。',
    'Go down unarmed and let her unravel you until you have nothing left to say.',
  ],
  'den-coup': [
    '需要怀疑的声音。等她卡住后，藏起利刃再靠近。',
    'With the Skeptic, hide the blade when she gets stuck.',
  ],
  'den-free_succeed': [
    '需要怀疑的声音。把她拉出隧道，一起挖出去。',
    'With the Skeptic, pull her free and dig your way out.',
  ],
  'den-starve': [
    '需要怀疑的声音。她卡住后，试图独自离开。',
    'With the Skeptic, try to leave once she gets stuck.',
  ],
  'den-slay': [
    '带固执的声音持刀迎战，抓住破绽刺向她的心脏。',
    'With the Stubborn, take the blade and strike her heart when you see an opening.',
  ],
  'den-consume': [
    '带固执的声音持刀迎战，选择拥抱本能。',
    'With the Stubborn, take the blade and embrace instinct in the fight.',
  ],
  'den-free_fail': [
    '带怀疑的声音引她进隧道，靠近她后选择退缩。',
    'With the Skeptic, lure her into the tunnel, approach her and flinch.',
  ],
  'den-fight_fail': [
    '带固执的声音空手下楼，踏入阴影迎战。',
    'With the Stubborn, go down unarmed and step into the shadows to fight.',
  ],
  'dragon-free': [
    '先隐瞒自己的身份，放下利刃，再把刀交给她。',
    'Keep your presence a secret, put down the blade, then give it to her.',
  ],
  'dragon-fusion': [
    '让同伴听见你的声音，回到原来的身体。',
    'Call out to the voices and return to your body.',
  ],
  'dragon-abandon': [
    '回到原来的身体后，转身独自离开。',
    'Return to your body, then turn and walk away alone.',
  ],
  'wraith-free': ['擦干净镜子，答应让她带你出去。', 'Wipe the mirror clean and let her take you outside.'],
  'wraith-slay': [
    '擦干净镜子，挣扎着将身体投向深渊。',
    'Wipe the mirror clean, struggle and hurl your body into the abyss.',
  ],
  'clarity-free': [
    '拿起利刃，见到她后握住她的手。',
    'Pick up the blade and take her hand when you meet her.',
  ],
  'thorn-free_kiss': ['赢得她的信任，解救她后吻她。', 'Earn her trust, free her and kiss her.'],
  'thorn-free': ['解救她后，答应和她一起离开。', 'Free her and agree to leave together.'],
  'thorn-abandoned': ['伸手取回利刃，把她留在原地。', 'Reach for the blade and leave her behind.'],
  'thorn-slay_attempt': [
    '取回利刃后，试着送公主上路。',
    'Take back the blade and try to slay the Princess.',
  ],
  'thorn-stuck': [
    '拒绝交谈，荆棘挡路时什么都不做。',
    'Refuse to talk and do nothing when the thorns close in.',
  ],
  'thorn-stuck_together': [
    '指出她困住了自己，再冲向利刃。',
    'Tell her she trapped herself and lunge for the blade.',
  ],
  'cage-free': [
    '在林间丢掉利刃，解救她后抓住铁链，一起离开。',
    'Ditch the blade in the woods, free her, hold on to the chains and leave together.',
  ],
  'cage-drop': [
    '在林间丢掉利刃，抓住铁链后追问自由意志，再抛下她。',
    'Ditch the blade, grab the chains, ask about free will and drop her.',
  ],
  'cage-stuck': [
    '带刀进屋，等她先出手，再放下利刃。',
    'Bring the blade into the cabin, wait for her to act, then put it down.',
  ],
  'grey-burn': [
    '从少女进入，小屋起火后冲向门边。',
    'Enter from the Damsel and rush to the door as the cabin burns.',
  ],
  'grey-drown': [
    '从囚徒进入，小屋进水后冲向门边。',
    'Enter from the Prisoner and rush to the door as the cabin floods.',
  ],
  'happy-dance': [
    '等最后一支火炬熄灭，离开时向她伸出手。',
    'Let the last torch go out and offer her your hand as you leave.',
  ],
  'happy-free': [
    '等最后一支火炬熄灭，在楼梯边直接离开。',
    'Let the last torch go out and leave at the stairs.',
  ],
  'happy-slay': [
    '等火炬熄灭，送公主上路，坚持自己的决定。',
    'Let the torches go out, slay the Princess and stand by your choice.',
  ],
  'happy-tend': [
    '拒绝款待，设法让最后一支火炬继续燃烧。',
    'Decline her hospitality and keep the last torch burning.',
  ],
  'cage-slay': [
    '带偏执的声音持刀下楼，割断束缚。',
    'With the Paranoid, bring the blade and cut the bindings.',
  ],
  'wild-joined': ['压下心中的感受，和她一起寻找出路。', 'Bury the feeling and find a way out together.'],
  'wild-separate': ['直面内心的感受，和她分开后解救她。', 'Face your feelings, separate and free her.'],
  'wild-slay': ['直面内心的感受，和她分开后动手。', 'Face your feelings, separate and slay her.'],
}
