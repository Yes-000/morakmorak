// 캐릭터 16종(방석/떡/구름/새싹/찐빵/푸딩/감자/밤/붕어빵/호떡/약과/마카롱/도넛/컵케이크/젤리/솜사탕) — 28열 픽셀 아트.
// Sidey 실물 기준: 배경 없이 캐릭터만, 작게, 또렷한 픽셀.
// 렌더링은 SVG rect, 표시 너비는 28의 정수 배율로 맞춘다.
// 머리 위 김(a 픽셀)은 전원 동일, 개수와 무관하다. 담배 그림 없음.
// 페이스메이커("요즘의 나")는 김 없이, 채도를 낮춘 같은 색으로 구분한다.
// pose: walk(발 교대+몸통 1px 바운스), idle(뜬 눈), doze(가로선 눈),
//       sleep(감긴 눈 + Zzz), sit(앉기: 발을 양옆으로 벌리고 몸통을
//       낮춘다 — 요즘의 나 앞섬/주민 옆 앉기), flop/spin/stretch/
//       hide(주민 시그니처, CSS 애니메이션은 Stage가 건다).
import type { CharacterVariant } from './prefs';
import {
  PIXEL_ALPHABET,
  desaturatedCharacter,
  normalizeCustomCharacterData,
  type CustomCharacterData,
} from '../domain/customCharacter';

export type { CustomCharacterData };

export type CharacterPose =
  | 'walk'
  | 'idle'
  | 'doze'
  | 'sleep'
  | 'sit'
  | 'flop'
  | 'spin'
  | 'stretch'
  | 'hide';
export type { CharacterVariant };

interface Props {
  size?: number;
  bodyColor?: string;
  swirl?: boolean;
  label: string;
  bubble?: string | null;
  onTap?: () => void;
  nameplate?: boolean;
  pose?: CharacterPose;
  variant?: CharacterVariant;
  /**
   * 자체 도트 캐릭터. 있으면 프리셋(variant/bodyColor) 대신 이 그림을
   * 그린다. 깨진 데이터면 프리셋으로 폴백한다.
   */
  custom?: CustomCharacterData | null;
  /** 페이스메이커 구분: 커스텀 팔레트 채도를 낮춘다(투명도는 그대로). */
  customDesaturated?: boolean;
  /** 무대처럼 바깥에서 말풍선·이름표·버튼을 감쌀 때 쓰는 맨몸 렌더링. */
  bare?: boolean;
}

const PALETTE: Record<string, string> = {
  K: '#40322c',
  W: '#fffdf8',
  w: '#e9e1d3',
  P: '#fab9be',
  p: '#f08c9b',
  G: '#96d09b',
  g: '#5ca068',
  B: '#afd0ee',
  b: '#7aa5d4',
  Y: '#fcd878',
  S: '#fdeeda',
  s: '#f0d2a8',
  E: '#342824',
  a: '#bec4cd',
  N: '#8c6950',
  L: '#ffffff',
  C: '#d99a4e',
  c: '#b5762f',
  T: '#e3b77e',
  t: '#c08a4e',
  y: '#eab54f',
  R: '#e86a6a',
  V: '#b79ce0',
};

// 28x26 픽셀 맵 (직접 디자인·검수 완료본 그대로). '.'은 투명,
// 단 몸통 내부의 '.'은 테두리 flood fill로 구분해 얼굴색으로 채운다.
const PIXEL_MAPS: Record<CharacterVariant, string[]> = {
  cushion: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '............................',
    '.......KKKKKKKKKKKKKK.......',
    '.....KKSSSSSSSSSSSSSSKK.....',
    '....KSSLLSSSSSSSSSSSSsSK....',
    '...KSLSSSSSSSSSSSSSSSSsSK...',
    '..KSs.KKKKKKKKKKKKKKKK.sSK..',
    '..KS.KWWWWWWWWWWWWWWWWK.SK..',
    '..KS.KWWWWWWWWWWWWWWWWK.SK..',
    '.KYKWKWWEEWWWWWWEEWWWWKWKYK.',
    '.KYYKKWWEEWWWWWWEEWWWWKKYYK.',
    '..KKWKWWEEWWWWWWEEWWWWKWKK..',
    '.....KWWWWW..KK..WWWWWK.....',
    '.....KWW.PP......PP.WWK.....',
    '..KSs.KWWWWWWWWWWWWWWK.sSK..',
    '...KSsKKKKKKKKKKKKKKKKsSK...',
    '....KSSssssssssssssssSSK....',
    '.....KKKKKKKKKKKKKKKKKK.....',
    '............................',
    '.......KKK......KKK.........',
    '......KNNNK....KNNNK........',
    '.......KKK......KKK.........',
    '............................',
  ],
  tteok: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '............................',
    '..........KKKKKKKK..........',
    '........KKPPPPPPPPKK........',
    '.......KPPpPPPPPPpPPK.......',
    '......KPPPPPPPPPPPPPPK......',
    '.....KWWWWWWWWWWWWWWWWK.....',
    '....KWWLLWWWWWWWWWWWWWWK....',
    '...KWWLWWWWWWWWWWWWWWWWWK...',
    '..KWWWWWWWWWWWWWWWWWWWWWWK..',
    '..KWWWWWWEEWWWWWWEEWWWWWWWK.',
    '..KWWWWWWEEWWWWWWEEWWWWWWWK.',
    '..KWWWWWWEEWWWWWWEEWWWWWWWK.',
    '..KWWWWWWWW..KK..WWWWWWWWK..',
    '..KWWWW.PP........PP.WWWWWK.',
    '...KWWWWWWWWWWWWWWWWWWWWK...',
    '....KwwwwwwwwwwwwwwwwwwK....',
    '.....KKKKKKKKKKKKKKKKKK.....',
    '............................',
    '.......KKK......KKK.........',
    '......KNNNK....KNNNK........',
    '.......KKK......KKK.........',
    '............................',
  ],
  cloud: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '............................',
    '..........KKKKKKKK..........',
    '........KKBBBBBBBBKK........',
    '.......KBBLBBBBBBBBBK.......',
    '..KKKKKBBBBBBBBBBBBBBKKKKK..',
    '.KBBBBKBBBBBBBBBBBBBBKBBBBK.',
    '.KBLLBBBBBBBBBBBBBBBBBBBbBK.',
    'KBLBBBBBBBBBBBBBBBBBBBBBbbBK',
    'KBKBBBBBBBBBBBBBBBBBBBBBbbBK',
    'KBKBBBBBEEBBBBBBEEBBBBBBbBK.',
    '.KBBBBBBEEBBBBBBEEBBBBBbBK..',
    '.KBBBBBBEEBBBBBBEEBBBBbBK...',
    '..KBBBBB....KK....BBbBK.....',
    '..KBB..PP........PP.bBK.....',
    '...KBBBBBBBBBBBBBBBbBK......',
    '....KbbbbbbbbbbbbbbK........',
    '.....KKKKKKKKKKKKKK.........',
    '............................',
    '.......KKK......KKK.........',
    '......KbbbK....KbbbK........',
    '.......KKK......KKK.........',
    '............................',
  ],
  sprout: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '.....KKK..........KKK.......',
    '....KGGGK........KGGGK......',
    '...KGLGGGK......KGGgGGK.....',
    '...KGGGGGGK....KGGGGgK......',
    '....KGGgGGGKKKKGGGgK........',
    '.....KKKGG.KK.GGKKK.........',
    '..........KggK..............',
    '...........KK...............',
    '.......KKKKKKKKKKKK.........',
    '.....KKGGGGGGGGGGGGKK.......',
    '....KGLLGGGGGGGGGGGGGGK.....',
    '...KGLGGGGGGGGGGGGGGGGGK....',
    '..KGGGGGGEEGGGGGGEEGGGGGGK..',
    '..KGGGGGGEEGGGGGGEEGGGGGGK..',
    '..KGGGGGGEEGGGGGGEEGGGGGGK..',
    '..KGGGGGGG...KK...GGGGGGK...',
    '..KGGG.PP........PP.GGGGK...',
    '...KggggggggggggggggggK.....',
    '....KKKKKKKKKKKKKKKKKK......',
    '.......KKK......KKK.........',
    '......KgggK....KgggK........',
    '.......KKK......KKK.........',
    '............................',
  ],
  bun: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '............................',
    '...........KKKKKK...........',
    '.........KKWWWWWWKK.........',
    '........KWWWWKKWWWWK........',
    '.......KWWWWWWWWWWWWK.......',
    '......KWWWWWWWWWWWWWWK......',
    '.....KWWLLWWWWWWWWWWWWK.....',
    '....KWWLWWWWWWWWWWWWWWWK....',
    '...KWWWWWWWWWWWWWWWWWWWWK...',
    '..KWWWWWWWEEWWWWEEWWWWWWWK..',
    '..KWWWWWWWEEWWWWEEWWWWWWWK..',
    '..KWWWWWWWEEWWWWEEWWWWWWWK..',
    '..KWWWWWWWW..KK..WWWWWWWWK..',
    '..KWWWW..PP......PP..WWWWK..',
    '...KWWWWWWWWWWWWWWWWWWWWK...',
    '....KwwwwwwwwwwwwwwwwwwK....',
    '.....KKKKKKKKKKKKKKKKKK.....',
    '............................',
    '.......KKK......KKK.........',
    '......KNNNK....KNNNK........',
    '.......KKK......KKK.........',
    '............................',
  ],
  pudding: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '............................',
    '.........KKKKKKKKKK.........',
    '.......KKCCCCCCCCCCKK.......',
    '......KCCCCCCCCCCCCCCK......',
    '.....KCCcCCCCCCCCCCcCCK.....',
    '....KKKKKKKKKKKKKKKKKKKK....',
    '....KYYYYYYYYYYYYYYYYYYK....',
    '....KYLLYYYYYYYYYYYYYYYK....',
    '....KYYYYYYYYYYYYYYYYYYK....',
    '....KYYYYYEEYYYYEEYYYYYK....',
    '....KYYYYYEEYYYYEEYYYYYK....',
    '....KYYYYYEEYYYYEEYYYYYK....',
    '....KYYYYYY..KK..YYYYYYK....',
    '....KYYY.PP......PP.YYYK....',
    '....KYYYYYYYYYYYYYYYYYYK....',
    '.....KyyyyyyyyyyyyyyyyK.....',
    '......KKKKKKKKKKKKKKKK......',
    '............................',
    '.......KKK......KKK.........',
    '......KNNNK....KNNNK........',
    '.......KKK......KKK.........',
    '............................',
  ],
  potato: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '............................',
    '............................',
    '.........KKKKKKKKKK.........',
    '.......KKTTTTTTTTTTKK.......',
    '......KTTTtTTTTTTTTtTTK.....',
    '.....KTTTTTTTTTTTTTTTTK.....',
    '....KTTLLTTTTtTTTTTTTTTK....',
    '...KTTLTTTTTTTTTTTTtTTTTK...',
    '..KTTTTTTTTTTTTTTTTTTTTTK...',
    '..KTTTTTTTTEETTTTEETTTTTK...',
    '..KTTTTTTTTEETTTTEETTTTTK...',
    '..KTTTTTTTTEETTTTEETTTTTK...',
    '..KTTTTTTTTT..KK..TTTTTTK...',
    '..KTTTT..PP......PP.TTTTK...',
    '...KTTTTtTTTTTTTTTTTTTTK....',
    '....KttttttttttttttttttK....',
    '.....KKKKKKKKKKKKKKKKKK.....',
    '............................',
    '.......KKK......KKK.........',
    '......KNNNK....KNNNK........',
    '.......KKK......KKK.........',
    '............................',
  ],
  chestnut: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '.............KK.............',
    '............KNNK............',
    '...........KNNNNK...........',
    '..........KNNccNNK..........',
    '.........KNNccccNNK.........',
    '........KNNccccccNNK........',
    '.......KNNccccccccNNK.......',
    '......KKKKKKKKKKKKKKKK......',
    '.....KTTTTTTTTTTTTTTTTK.....',
    '....KTTLLTTTTTTTTTTTTTTK....',
    '...KTTLTTTTTTTTTTTTTTTTK....',
    '..KTTTTTTTEETTTTEETTTTTTK...',
    '..KTTTTTTTEETTTTEETTTTTTK...',
    '..KTTTTTTTEETTTTEETTTTTTK...',
    '..KTTTTTTTT..KK..TTTTTTTK...',
    '..KTTTTT.PP......PP.TTTTTK..',
    '...KTTTTTTTTTTTTTTTTTTTTK...',
    '....KttttttttttttttttttK....',
    '.....KKKKKKKKKKKKKKKKKK.....',
    '............................',
    '.......KKK......KKK.........',
    '......KNNNK....KNNNK........',
    '.......KKK......KKK.........',
  ],
  fishbread: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '............................',
    '............................',
    '........KKKKKKKKKK..........',
    '......KKTTTTTTTTTTKK........',
    '.....KTTTtTTTTTTTTTTK.....KK',
    '....KTTLLTTTTTTtTTTTTK...KTK',
    '...KTTtLTTTTTTTTTTTTTTK.KTTK',
    '...KTTTTTTTTTTTTTTtTTTKKTTTK',
    '...KTTTTTEETTTTTTEETTTKTTTTK',
    '...KTTTTTEETTTTTTEETTTKTTTTK',
    '...KTTTTTEETTTTTTEETTTKKTTTK',
    '...KTTTTTTTTTKKTTTTTTTK.KTTK',
    '....KTPPTTTTTTTTTTTTPP...KTK',
    '.....KTtTTTTTTTTTTTTK.....KK',
    '......KKTTTTTTTTtTKK........',
    '........KKKKKKKKKK..........',
    '............................',
    '............................',
    '.......KKK........KKK.......',
    '......KNNNK......KNNNK......',
    '.......KKK........KKK.......',
    '............................',
  ],
  hotteok: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '............................',
    '............................',
    '............................',
    '..........KKKKKKKK..........',
    '.......KKKSScSSSSSKKK.......',
    '.....KKLLSSSSSSSSSSSSKK.....',
    '....KSSLcSSSSSSSScSSSSSK....',
    '...KSSSSSSSSSScSSSSSSSSSK...',
    '...KSSSSSEESSSSSSEESSSSSK...',
    '..KSSSSSSEESSSSSSEEScSSSSK..',
    '...KSSSSSEESSSSSSEESSSSSK...',
    '...KSSScSSSSSKKSSSSSSSSSK...',
    '....KSPPSSSSSSSSSSSSPPSK....',
    '.....KKSSSSSSSSSSScSSKK.....',
    '.......KKKscssssssKKK.......',
    '..........KKKKKKKK..........',
    '............................',
    '............................',
    '.......KKK........KKK.......',
    '......KNNNK......KNNNK......',
    '.......KKK........KKK.......',
    '............................',
  ],
  yakgwa: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '............................',
    '............................',
    '....KKKKKKKKKKKKKKKKKKKK....',
    '....KKKCCCCCCCCCCCCCCKKK....',
    '....KKKCCCCCCccCCCCCCKKK....',
    '....KCCCCCCCCCCCCCCCCCCK....',
    '....KCCCCCcCCCCCCcCCCCCK....',
    '....KCCCCCCCCCCCCCCCCCCK....',
    '....KCCCCEECCCCCCEECCCCK....',
    '....KCCcCEECCCCCCEECcCCK....',
    '....KCCCCEECCCCCCEECCCCK....',
    '....KCCCCCCCCKKCCCCCCCCK....',
    '....KCPPCCCCCCCCCCCCPPCK....',
    '....KCCCCCCCCCCCCCCCCCCK....',
    '....KKKCCCCCCccCCCCCCKKK....',
    '....KKKccccccccccccccKKK....',
    '....KKKKKKKKKKKKKKKKKKKK....',
    '............................',
    '.......KKK........KKK.......',
    '......KNNNK......KNNNK......',
    '.......KKK........KKK.......',
    '............................',
  ],
  macaron: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '............................',
    '............................',
    '.......KKKKKKKKKKKKKK.......',
    '.....KKPPPPPPPPPPPPPPKK.....',
    '....KPPPPEEPPPPPPEEPPPPK....',
    '...KPPPLLEEPPPPPPEEPPPPPK...',
    '...KPPPLPEEPPPPPPEEPPPPPK...',
    '...KPPPPPPPPPKKPPPPPPPPPK...',
    '....KPppPPPPPPPPPPPPppPK....',
    '..KWWWWWWWWWWWWWWWWWWWWWWK..',
    '..KWWWWWWWWWWWWWWWWWWWWWWK..',
    '....KPPPPPPPPPPPPPPPPPPK....',
    '...KPPPPPPPPPPPPPPPPPPPPK...',
    '...KPPPPPPPPPPPPPPPPPPPPK...',
    '....KPPPPPPPPPPPPPPPPPPK....',
    '.....KKPPPPPPPPPPPPPPKK.....',
    '.......KKKKKKKKKKKKKK.......',
    '............................',
    '.......KKK........KKK.......',
    '......KNNNK......KNNNK......',
    '.......KKK........KKK.......',
    '............................',
  ],
  donut: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '............................',
    '............................',
    '.........KKKKKKKKKK.........',
    '.......KKPPPGPPPPPPKK.......',
    '.....KKPBPPPPPPPPYPPPKK.....',
    '....KKPLLPPPPPPPPPPPPPKK....',
    '....KPPLPPPPPPPBPPPPVPPK....',
    '...KPPYPPPRPPPPPPPPPPPPPK...',
    '...KTTTTTTTTTTTTTTTTTTTTK...',
    '...KTTTTTEETTTTTTEETTTTTK...',
    '...KTTTTTEETTTTTTEETTTTTK...',
    '....KTTTTEETTTTTTEETTTTK....',
    '....KKTTTTTTTKKTTTTTTTKK....',
    '.....KPPTTTTTTTTTTTTPPK.....',
    '.......KKTTTTTTTTTTKK.......',
    '.........KKKKKKKKKK.........',
    '............................',
    '............................',
    '.......KKK........KKK.......',
    '......KNNNK......KNNNK......',
    '.......KKK........KKK.......',
    '............................',
  ],
  cupcake: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............g............',
    '.............RRK............',
    '..........KKKRRKKK..........',
    '.......KKKPPPPPPPPKKK.......',
    '......KKPPPPPPPPPPPPKK......',
    '.....KPPPPPPPPPPPPPPPPK.....',
    '.....KPLLEEPPPPPPEEPPPK.....',
    '....KPPLPEEPPPPPPEEPPPPK....',
    '.....KPPPEEPPPPPPEEPPPK.....',
    '.....KPPPPPPPKKPPPPPPPK.....',
    '......KppPPPPPPPPPPppK......',
    '.....KbBBbBBbBBbBBbBBbK.....',
    '.....KbBBbBBbBBbBBbBBbK.....',
    '......KBBbBBbBBbBBbBBK......',
    '......KBBbBBbBBbBBbBBK......',
    '.......KBbBBbBBbBBbBK.......',
    '.......KBbBBbBBbBBbBK.......',
    '........KKKKKKKKKKKK........',
    '............................',
    '.......KKK........KKK.......',
    '......KNNNK......KNNNK......',
    '.......KKK........KKK.......',
    '............................',
  ],
  jelly: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '............................',
    '............................',
    '..........KBBBBBBK..........',
    '.......KBBBBBBBBBBBBK.......',
    '......KBBBBBBBBBBBBBBK......',
    '.....KBBLLBBBBBBBBBBBBK.....',
    '....KBBBLLBBBBBBBBBBBBBK....',
    '...KBBBBBBBBBBBBBBbBBBBBK...',
    '...KBBBBBEEBBBBBBEEBBBBBK...',
    '...KBBBBBEEBBBBBBEEBBBBBK...',
    '...KBBBBBEEBBBBBBEEBBBBBK...',
    '...KBBBBBBBBBKKBBBBBbBBBK...',
    '...KBBPPBBBBBBBBBBBBPPBBK...',
    '...KBBBBBBBBBBBBBBBBBBBBK...',
    '...KBBBBBBBBBBBBBBBBBBBBK...',
    '...KbbbbbbbbbbbbbbbbbbbbK...',
    '...KKKKKKKKKKKKKKKKKKKKKK...',
    '............................',
    '.......KKK........KKK.......',
    '......KNNNK......KNNNK......',
    '.......KKK........KKK.......',
    '............................',
  ],
  cottoncandy: [
    '............................',
    '...............a............',
    '..............a.............',
    '............KKKPK...........',
    '...........KPPPPPK..........',
    '.........KKPPPPPPPKK........',
    '......KKKPPPPPPPPPPKKKK.....',
    '.....KKPPPPPKKPPPPPPPPKK....',
    '.....KPPPPPPPPPPPPPPPPPK....',
    '.....KPPPPPPPPPPPPPPPPPK....',
    '....KPPPPEEPPPPPPEEPPPPPK...',
    '.....KPPPEEPPPPPPEEPPPPK....',
    '.....KPPPEEPPPPPPEEPPPPK....',
    '.....KPPPPPPPKKPPPPPPPPK....',
    '......PPPPPPPPPPPPPPPP......',
    '.......KPPPPPPPPPPPPK.......',
    '..........KKKKNKKK..........',
    '.............KNK............',
    '...........K.KNK.K..........',
    '.............KNK............',
    '.............KNK............',
    '.............KNK............',
    '.......KKK...KNK..KKK.......',
    '......KNNNK..KNK.KNNNK......',
    '.......KKK...KNK..KKK.......',
    '............................',
  ],
};

const MAP_W = 28;

/** 변형별 몸통 주색/음영 글자. bodyColor는 주색을 교체하고 음영은 파생한다. */
const BODY_CHARS: Record<CharacterVariant, { main: string; shade: string; face: string }> = {
  cushion: { main: 'S', shade: 's', face: 'W' },
  tteok: { main: 'W', shade: 'w', face: 'W' },
  cloud: { main: 'B', shade: 'b', face: 'B' },
  sprout: { main: 'G', shade: 'g', face: 'G' },
  // 밤 모자(c/N)·푸딩 카라멜(C/c)은 main/shade 글자가 아니라 bodyColor 교체에서 유지된다.
  bun: { main: 'W', shade: 'w', face: 'W' },
  pudding: { main: 'Y', shade: 'y', face: 'Y' },
  potato: { main: 'T', shade: 't', face: 'T' },
  chestnut: { main: 'T', shade: 't', face: 'T' },
  fishbread: { main: 'T', shade: 't', face: 'T' },
  hotteok: { main: 'S', shade: 's', face: 'S' },
  yakgwa: { main: 'C', shade: 'c', face: 'C' },
  macaron: { main: 'P', shade: 'p', face: 'P' },
  donut: { main: 'T', shade: 't', face: 'T' },
  cupcake: { main: 'P', shade: 'p', face: 'P' },
  jelly: { main: 'B', shade: 'b', face: 'B' },
  cottoncandy: { main: 'P', shade: 'p', face: 'P' },
};

/** 구 파스텔 색상값을 픽셀 팔레트 색으로 옮긴다 (저장된 설정·초대 링크 호환). */
const LEGACY_COLORS: Record<string, string> = {
  '#f3e5c8': '#fdeeda',
  '#dce8d4': '#96d09b',
  '#d4e3f0': '#afd0ee',
  '#f2dcd6': '#fab9be',
  '#e2dcf0': '#cdbce8',
  '#f5dfc4': '#f9c89b',
  '#dce7ef': '#afd0ee',
  '#e4ebe2': '#96d09b',
};

/** 저장된 색상값을 픽셀 팔레트 색으로 옮긴 값 (설정·친구 화면 표시용). */
export function pixelColor(hex: string): string {
  const key = hex.trim().toLowerCase();
  return LEGACY_COLORS[key] ?? hex;
}

/** HSL 명도를 delta만큼 옮긴 색. 음영 파생용 (채도는 유지). */
export function shade(hex: string, delta: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const nl = Math.min(0.97, Math.max(0.05, l + delta));
  const c = (1 - Math.abs(2 * nl - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m2 = nl - c / 2;
  const [rr, gg, bb] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
    : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v: number) =>
    Math.round((v + m2) * 255).toString(16).padStart(2, '0');
  return `#${to(rr)}${to(gg)}${to(bb)}`;
}

/**
 * 채도를 낮춘 색. 페이스메이커("요즘의 나") 구분용 — 투명도는 건드리지
 * 않고 사용자 설정을 다른 캐릭터와 똑같이 따른다.
 */
export function desaturate(hex: string, amount = 0.62): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(pixelColor(hex).trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const gray = 0.299 * r + 0.587 * g + 0.114 * b;
  const mix = (v: number) =>
    Math.round(v + (gray - v) * amount)
      .toString(16)
      .padStart(2, '0');
  return `#${mix(r)}${mix(g)}${mix(b)}`;
}

interface Pixel {
  x: number;
  y: number;
  fill: string;
}

/**
 * 픽셀 맵을 색이 확정된 픽셀 목록으로 바꾼다.
 * - 테두리에서 flood fill로 닿지 않는 내부 '.'은 얼굴색으로 채운다.
 * - bodyColor가 몸통 주색을 교체하고 음영 글자는 명도를 낮춰 파생한다.
 *   (새싹 잎·줄기는 원래 초록을 유지한다: 12행 위쪽 G/g는 교체하지 않음)
 * - doze/sleep은 눈(E)을 한 줄만 남기고 나머지는 얼굴색으로 덮는다.
 * - 김(a)은 따로 모아 천천히 떠오르게 한다.
 */
function resolvePixels(
  variant: CharacterVariant,
  bodyColor: string,
  pose: CharacterPose,
  swirl: boolean,
): { body: Pixel[]; steam: Pixel[]; footL: Pixel[]; footR: Pixel[] } {
  const map = PIXEL_MAPS[variant];
  const mapH = map.length; // 대부분 26행, 새싹(잎)·밤(모자)은 27행
  const chars = BODY_CHARS[variant];
  const main = pixelColor(bodyColor);
  const mainShade = shade(main, -0.14);
  const faceFill = chars.face === chars.main ? main : PALETTE[chars.face];

  const colorOf = (ch: string, y: number): string => {
    if (ch === chars.main && !(variant === 'sprout' && y < 12)) return main;
    if (ch === chars.shade && !(variant === 'sprout' && y < 12)) return mainShade;
    return PALETTE[ch] ?? '#000000';
  };

  // 테두리에서 '.'만 따라 flood fill — 닿은 '.'은 바깥(투명), 못 닿은 '.'은 내부.
  const outside = new Set<string>();
  const queue: [number, number][] = [];
  for (let x = 0; x < MAP_W; x++) queue.push([x, 0], [x, mapH - 1]);
  for (let y = 0; y < mapH; y++) queue.push([0, y], [MAP_W - 1, y]);
  while (queue.length) {
    const [x, y] = queue.pop()!;
    const key = `${x},${y}`;
    if (outside.has(key) || x < 0 || y < 0 || x >= MAP_W || y >= mapH) continue;
    if (map[y][x] !== '.') continue;
    outside.add(key);
    queue.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }

  // 눈 클러스터(좌/우)마다 남길 행: doze는 가운데 줄, sleep은 아래 줄.
  const eyeKeepRow = new Map<string, number>();
  if (pose === 'doze' || pose === 'sleep') {
    for (const side of ['L', 'R'] as const) {
      const ys: number[] = [];
      for (let y = 0; y < mapH; y++)
        for (let x = 0; x < MAP_W; x++)
          if (map[y][x] === 'E' && (x < MAP_W / 2) === (side === 'L')) ys.push(y);
      if (ys.length) {
        const min = Math.min(...ys);
        const max = Math.max(...ys);
        eyeKeepRow.set(side, pose === 'doze' ? Math.round((min + max) / 2) : max);
      }
    }
  }

  const body: Pixel[] = [];
  const steam: Pixel[] = [];
  const footL: Pixel[] = [];
  const footR: Pixel[] = [];
  for (let y = 0; y < mapH; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const ch = map[y][x];
      if (ch === '.') {
        if (!outside.has(`${x},${y}`)) body.push({ x, y, fill: faceFill });
        continue;
      }
      if (ch === 'a') {
        if (swirl) steam.push({ x, y, fill: PALETTE.a });
        continue;
      }
      if (ch === 'E' && eyeKeepRow.size) {
        const side = x < MAP_W / 2 ? 'L' : 'R';
        if (y !== eyeKeepRow.get(side)) {
          body.push({ x, y, fill: faceFill });
          continue;
        }
      }
      const pixel = { x, y, fill: colorOf(ch, y) };
      // 발 행(아래에서 2~4번째 행)은 걷기 교대 오프셋을 위해 좌/우로 나눈다.
      if (y >= mapH - 4 && y <= mapH - 2) (x < MAP_W / 2 ? footL : footR).push(pixel);
      else body.push(pixel);
    }
  }

  return { body, steam, footL, footR };
}

/** 같은 행·같은 색의 연속 픽셀을 rect 하나로 합친다. */
function rects(pixels: Pixel[]) {
  const sorted = [...pixels].sort((a, b) => a.y - b.y || a.x - b.x);
  const out: React.ReactNode[] = [];
  let run: Pixel | null = null;
  let width = 0;
  const flush = () => {
    if (run)
      out.push(
        <rect key={`${run.x}-${run.y}`} x={run.x} y={run.y} width={width} height={1} fill={run.fill} />,
      );
  };
  for (const p of sorted) {
    if (run && p.y === run.y && p.fill === run.fill && p.x === run.x + width) {
      width += 1;
    } else {
      flush();
      run = p;
      width = 1;
    }
  }
  flush();
  return out;
}

/** 커스텀 도트 캐릭터 픽셀 목록. '.'은 투명이라 그리지 않는다. */
function customPixels(data: CustomCharacterData): Pixel[] {
  const out: Pixel[] = [];
  for (let i = 0; i < data.pixels.length; i += 1) {
    const ch = data.pixels[i];
    if (ch === '.') continue;
    const fill = data.palette[PIXEL_ALPHABET.indexOf(ch)];
    if (!fill) continue;
    out.push({ x: i % data.size, y: Math.floor(i / data.size), fill });
  }
  return out;
}

export function Character({
  size = 168,
  bodyColor = '#fdeeda',
  swirl = true,
  label,
  bubble = null,
  onTap,
  nameplate = true,
  pose = 'idle',
  variant = 'cushion',
  custom = null,
  customDesaturated = false,
  bare = false,
}: Props) {
  const walking = pose === 'walk';
  // 자체 도트 캐릭터: 격자 크기(14/28/56)와 무관하게 같은 표시 크기로
  // 정수 배율 렌더링한다. 김은 전원 동일하게 머리 위에 얹고, 걷기 바운스·
  // 앉기·Zzz는 프리셋과 같은 연출을 쓴다(눈 감기만 그림 자체를 존중해 생략).
  const customData = custom ? normalizeCustomCharacterData(custom) : null;
  if (customData) {
    const shown = customDesaturated ? desaturatedCharacter(customData) : customData;
    const scale = Math.max(1, Math.round(size / shown.size));
    const width = shown.size * scale;
    const height = width;
    const sprite = (
      <span className="pixel-sprite" style={{ width, height }}>
        {swirl && (
          // 김은 격자 크기와 무관하게 전원 같은 작은 도트로 머리 위에 얹는다.
          <svg
            className="custom-steam pixel-steam"
            viewBox="0 0 5 7"
            width={10}
            height={14}
            shapeRendering="crispEdges"
            aria-hidden="true"
          >
            <rect x={2} y={0} width={1.6} height={1.6} fill={PALETTE.a} />
            <rect x={1} y={2.4} width={1.6} height={1.6} fill={PALETTE.a} />
            <rect x={2} y={4.8} width={1.6} height={1.6} fill={PALETTE.a} />
          </svg>
        )}
        <svg
          viewBox={`0 0 ${shown.size} ${shown.size}`}
          width={width}
          height={height}
          shapeRendering="crispEdges"
          role="img"
          aria-hidden="true"
        >
          <g
            className={walking ? 'pixel-body pixel-walk-bounce' : 'pixel-body'}
            transform={pose === 'sit' ? `translate(0 ${shown.size / 18})` : undefined}
          >
            {rects(customPixels(shown))}
          </g>
        </svg>
        {pose === 'sleep' && (
          <span className="zzz" aria-hidden="true">
            <i>Z</i>
            <i>z</i>
            <i>z</i>
          </span>
        )}
      </span>
    );
    if (bare) {
      return (
        <span className="character-bare" style={{ width, height }} aria-hidden="true">
          {sprite}
        </span>
      );
    }
    return (
      <button
        type="button"
        className="character"
        style={{ width: Math.max(width, 64) }}
        aria-label={bubble ? `${label}, ${bubble}` : label}
        onClick={onTap}
      >
        <span className="bubble-slot" aria-hidden={!bubble}>
          {bubble ? <span className="bubble">{bubble}</span> : null}
        </span>
        {sprite}
        {nameplate && (
          <span className="nameplate">
            <span className="presence-dot presence-online" aria-hidden="true" />
            {label}
          </span>
        )}
      </button>
    );
  }

  // 정수 배율로만 키운다 (28px 원본의 1x/2x/3x…).
  const scale = Math.max(1, Math.round(size / MAP_W));
  const width = MAP_W * scale;
  const height = PIXEL_MAPS[variant].length * scale;
  const { body, steam, footL, footR } = resolvePixels(variant, bodyColor, pose, swirl);

  const sprite = (
    <span className="pixel-sprite" style={{ width, height }}>
      <svg
        viewBox={`0 0 ${MAP_W} ${PIXEL_MAPS[variant].length}`}
        width={width}
        height={height}
        shapeRendering="crispEdges"
        role="img"
        aria-hidden="true"
      >
        {steam.length > 0 && <g className="pixel-steam">{rects(steam)}</g>}
        <g
          className={walking ? 'pixel-body pixel-walk-bounce' : 'pixel-body'}
          transform={pose === 'sit' ? 'translate(0 1.6)' : undefined}
        >
          {rects(body)}
        </g>
        <g
          className={walking ? 'pixel-foot pixel-foot-l' : 'pixel-foot'}
          transform={pose === 'sit' ? 'translate(-2.4 0.4)' : undefined}
        >
          {rects(footL)}
        </g>
        <g
          className={walking ? 'pixel-foot pixel-foot-r' : 'pixel-foot'}
          transform={pose === 'sit' ? 'translate(2.4 0.4)' : undefined}
        >
          {rects(footR)}
        </g>
      </svg>
      {pose === 'sleep' && (
        <span className="zzz" aria-hidden="true">
          <i>Z</i>
          <i>z</i>
          <i>z</i>
        </span>
      )}
    </span>
  );

  if (bare) {
    return (
      <span className="character-bare" style={{ width, height }} aria-hidden="true">
        {sprite}
      </span>
    );
  }

  return (
    <button
      type="button"
      className="character"
      style={{ width: Math.max(width, 64) }}
      aria-label={bubble ? `${label}, ${bubble}` : label}
      onClick={onTap}
    >
      <span className="bubble-slot" aria-hidden={!bubble}>
        {bubble ? <span className="bubble">{bubble}</span> : null}
      </span>
      {sprite}
      {nameplate && (
        <span className="nameplate">
          <span className="presence-dot presence-online" aria-hidden="true" />
          {label}
        </span>
      )}
    </button>
  );
}
