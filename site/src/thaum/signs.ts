// Our own small pictures of what research is about, as pixel maps and a few painted ones, and how they are put
// together on 16 pixels. A letter is a colour of INKS. No browser.

import { grain, Sheet, tone, SILVER } from './paint.ts';

const INKS: Record<string, number> = {
  k: 0x1a1018, K: 0x3a3442, s: 0x7e869a, S: 0xc4cad6, w: 0xffffff, r: 0xa3202a, R: 0xe04848, o: 0xd9761e, O: 0xf5a54a, y: 0xc99526, Y: 0xffe27a,
  g: 0x2f7d32, G: 0x6fcf4f, b: 0x2b4fb0, B: 0x5fa0f0, p: 0x6a2c9c, P: 0xb06be0, n: 0x5e3c1e, N: 0x9a6a38, t: 0xd9bf8c, T: 0xf3e4bd,
  c: 0x1f8a8a, C: 0x8cecea, m: 0xb03a80, M: 0xf08ac0, h: 0xe0a878, H: 0xb87850,
};

/** Pixel maps by name. */
const MAPS = {
  // ---- to stand on
  scroll: [
    '.nnnnnnnnnnnnnn.', 'nPPPPPPPPPPPPPpn', 'npnnnnnnnnnnnnpn', '.nTTTTTTTTTTTTn.', '.nTTTTTTTTTTTTn.', '.nTTTTTTTTTTTTn.', '.nTTTTTTTTTTTTn.', '.nTTTTTTTTTTTTn.',
    '.nTTTTTTTTTTTTn.', '.nTTTTTTTTTTTTn.', '.nTTTTTTTTTTTTn.', '.nTTTTTTTTTTTTn.', '.ntTTTTTTTTTTtn.', 'npnnnnnnnnnnnnpn', 'nPPPPPPPPPPPPPpn', '.nnnnnnnnnnnnnn.',
  ],
  revolver: [
    'SSSSSSSSsss.....', 'SwwwwwwSsSSsss..', 'sssssssSsSSsSsN.', '.sss...sssssssNN', '........snsnNNN.', '........s..snNN.', '.........ss.nNn.', '............nnn.',
  ],
  familiar: [
    '....B.....', '...BB..B..', '..BCB.BB..', '..BCCBCB..', '.BCCCCCCB.', '.BCwCCwCB.', '.BCkCCkCB.', '.BCCCCCCB.', '..BCCCCB..', '...BBBB...',
  ],
  focus: [
    '..yyyyyy..', '.yBBBBBBy.', 'yBBCCBBBBy', 'yBCwCBBBBy', 'yBCCBBBBBy', 'yBBBBBBbBy', 'yBBBBBbbBy', 'yBBBBbbBBy', '.yBBBBBBy.', '..yyyyyy..',
  ],
  wand: [
    '.........yyy', '........nyYy', '.......nNnyy', '......nNn...', '.....nNn....', '....nNn.....', '...nNn......', '..nNn.......', 'yynn........', 'yYyn........', 'yyy.........',
  ],
  pedestal: ['SSSSSSSSSSSS', 'ssssssssssss', '...KssssK...', '...KssssK...', '..ssssssss..', '.ssssssssss.'],
  // ---- signs of 9 or 10 pixels, dark enough for the scroll
  heart: ['.rr...rr.', 'rRRr.rRRr', 'rRRRwRRRr', 'rRRwwwRRr', '.rRRwRRr.', '..rRRRr..', '...rRr...', '....r....'],
  quake: ['.b......b.', 'b..b..b..b', 'b.b.bb.b.b', 'b.b.bb.b.b', 'b..b..b..b', '.b......b.', 'nnnnnnnnnn', 'NnNNnNNnNN'],
  target: ['..rrrrr..', '.r.....r.', 'r..rrr..r', 'r.r.k.r.r', 'r.rkkkr.r', 'r.r.k.r.r', 'r..rrr..r', '.r.....r.', '..rrrrr..'],
  fangs: ['kkkkkkkkk', 'krrrrrrrk', 'kwwkkkwwk', '.kwk.kwk.', '.kwk.kwk.', '..k...k..', '....r....', '...rRr...', '...rrr...'],
  bow: ['..nn......', '..snn.....', '..s.nn....', '..s..n..k.', 'kkkkkkkkkk', '..s..n..k.', '..s.nn....', '..snn.....', '..nn......'],
  paw: ['..nn.nn..', '..nn.nn..', 'nn.....nn', 'nn.nnn.nn', '..nnnnn..', '.nnnnnnn.', '.nnnnnnn.', '..nn.nn..'],
  crumble: ['pppp..p..', 'pPPp.p..p', 'pPPPp..p.', 'pPPPp.p..', 'pPPPPp..p', 'pPPPPPp..', 'ppppppp.p'],
  rise: ['....b....', '...bBb...', '..bBbBb..', '.bBb.bBb.', 'bBb.b.bBb', 'bb.bBb.bb', '..bBbBb..', '.bBb.bBb.', 'bBb...bBb'],
  scatter: ['r...r...r', '.r..r..r.', '..r...r..', '....k....', 'rr.kkk.rr', '....k....', '..r...r..', '.r..r..r.', 'r...r...r'],
  feather: ['......bbb', '....bBBBb', '...bBBbBb', '..bBBbBBb', '..bBbBBb.', '.bBbBBb..', '.bbBbb...', '.bbb.....', 'b........'],
  crackedBlock: ['kkkkkkkkk', 'kppppYppk', 'kpppYYppk', 'kppYYpppk', 'kpppYYppk', 'kppppYppk', 'kpppYYppk', 'kppYppppk', 'kkkkkkkkk'],
  tunnel: ['.sssssss.', 'sskkkkkss', 'skkkkkkks', 'skkKKKkks', 'skkKTKkks', 'skkKTKkks', 'skkNNNkks', 'skNNNNNks', 'sNNNNNNNs'],
  skull: ['..kkkkk..', '.kwwwwwk.', 'kwwwwwwwk', 'kwkkwkkwk', 'kwkkwkkwk', 'kwwwkwwwk', '.kwwwwwk.', '.kwkwkwk.', '..k.k.k..'],
  flame: ['....r....', '...rr....', '...rrr.r.', '..rorrrr.', '.rroorrr.', '.roooorr.', '.royyoor.', '.royyyor.', '..royor..'],
  hole: ['....p....', '...pkp...', '...pkp...', '.ppkkkpp.', 'pkkkPkkkp', '.ppkkkpp.', '...pkp...', '...pkp...', '....p....'],
  maw: ['..kkkkk..', '.kwrwrwk.', 'kwrrrrrwk', 'krrkkkrrk', 'kwrkkkrwk', 'krrkkkrrk', 'kwrrrrrwk', '.kwrwrwk.', '..kkkkk..'],
  core: ['..kkkkk..', '.krrrrrk.', 'krooooork', 'kroyyyork', 'kroywyork', 'kroyyyork', 'krooooork', '.krrrrrk.', '..kkkkk..'],
  blast: ['K...o...K', '.K.oyo.K.', '...oyo...', '.ooywyoo.', 'oyywwwyyo', '.ooywyoo.', '...oyo...', '.K.oyo.K.', 'K...o...K'],
  hammer: ['kkkkkkk..', 'krrrrrk..', 'kRrrrrkk.', 'krrrrrk..', 'kkknnkk..', '...nn....', '...nn..r.', '...nn.r.r', '...nn..r.'],
  spoiltCrystal: ['....k....', '...kCk...', '..kCCpk..', '.kCCCppk.', '.kCCpppk.', '.kCCPppk.', '.kCCppPk.', '..kCppk..', '...kpk...', '....k....'],
  coin: ['..nnnnn..', '.nYYYYYn.', 'nYYnnnYYn', 'nYnYYYYYn', 'nYYnnnYYn', 'nYYYYYnYn', 'nYYnnnYYn', '.nYYYYYn.', '..nnnnn..'],
  cap: ['....k....', '..kkkkk..', 'kkkkkkkkk', '..kkkkk.y', '..kKKKk.y', '..kKKKk.y', '...kkk..y'],
  fish: ['.....k....', '.....k....', '..bbbk...b', '.bBBBbb.bb', 'bBkBBBBbBb', 'bBBBBBBbBb', '.bBBBbb.bb', '..bbb....b'],
  vapour: ['.P..P..P.', 'P..P..P..', '.P..P..P.', '....c....', '..c.cC...', '.cCcCCc..', '.cCcCCcC.', 'cCCcCCcCc', 'ccccccccc'],
  touch: ['....y....', '..y.y.y..', '...yyy...', '....n....', '..n.n.n..', '..n.n.n.n', '..nnnnnn.', '..ntttnn.', '...nnnn..'],
  noEye: ['r.......r', '.rkkkkkr.', '.kPPPPrk.', 'kPPkkrPPk', 'kPPkrkPPk', 'kPPrkkPPk', '.krPPPPk.', '.rkkkkkr.', 'r.......r'],
  ooze: ['....p....', '...pPp...', '...pPp...', '..pPPPp..', '.pPPPPPp.', '.pPkPkPp.', '.pPPPPPp.', '..ppppp..', 'p..p...p.'],
  oldBook: ['..kkkkk..', '.kwwPwwk.', 'kwwPkPwwk', '.kwwPwwk.', '..kkkkk..', 'nn.....nn', 'nwwnnnwwn', 'nwwwnwwwn', 'nnnnnnnnn'],
  lock: ['..kkkk..', '.k....k.', '.k....k.', 'kkkkkkkk', 'kSSSSSSk', 'kSSkkSSk', 'kSSkkSSk', 'kSSSSSSk', 'kkkkkkkk'],
  nightEye: ['...b.....', '..bb.....', '..bbb..b.', '...bbbb..', '.kkkkkkk.', 'kwwGGGwwk', 'kwwGkGwwk', '.kwwGwwk.', '..kkkkk..'],
  dropSword: ['k........', 'ksk......', '.ksk.....', '..ksk....', '.r.ksk.k.', '.r..kskn.', 'rrr.knn..', '.r.knn.n.', '......n..'],
  dagger: ['...kkk...', '...knk...', '...knk...', '.kkkkkkk.', '...ksk...', '...ksk...', '...ksk...', '...ksk.r.', '....k.rRr'],
  steps: ['.KK......', 'KKKK.....', 'KKKK..KK.', '.KK..KKKK', '.....KKKK', '.KK...KK.', '.KK......', '......KK.', '......KK.'],
  unseen: ['bbb...b.b', 'bBBbb....', 'bBBBB...b', '.bBBB.b..', '..bBB....', '..bBB.b..', '..bBB....', '..bbb.b..'],
  thrown: ['......k..', '.....kkk.', '......k..', '...r.k.k.', '..r......', '.r..r....', '..nnnnn..', '.nnNNNnn.', '.nn...nn.'],
  tether: ['..bbbb...', '.bCCCCb..', '.bkCkCb..', '.bCCCCb..', '.bCCCCb..', '.bCbCCb..', '..b.bb.K.', '.....K.K.', '......K.K'],
  bareEye: ['y...y...y', '.y..y..y.', '..kkkkk..', '.kwwBwwk.', 'kwwBkBwwk', '.kwwBwwk.', '..kkkkk..', '.y..y..y.', 'y...y...y'],
  // ---- signs of 7, beside something
  eye7: ['..PPP..', '.PwwwP.', 'PwwkwwP', 'PwkkkwP', 'PwwkwwP', '.PwwwP.', '..PPP..'],
  burst7: ['Y..O..Y', '.Y.O.Y.', '..OYO..', 'OOYwYOO', '..OYO..', '.Y.O.Y.', 'Y..O..Y'],
  endless7: ['.GG.GG.', 'G..G..G', 'G..G..G', 'G..G..G', '.GG.GG.'],
  primal7: ['..YY...', '..YY.GG', 'RR...GG', 'RR.w...', '...w.BB', 'SS...BB', 'SS.ss..'],
  book7: ['nn...nn', 'nTTnTTn', 'nTTnTTn', 'nTTnTTn', 'nTTnTTn', 'nnTnTnn', '..nnn..'],
  drop7: ['...P...', '..PpP..', '..PpP..', '.PpppP.', '.PpwpP.', '.PpppP.', '..PPP..'],
  fast7: ['C..C...', '.C..C..', '..C..C.', '...C..C', '..C..C.', '.C..C..', 'C..C...'],
  through7: ['...o...', '...o.w.', '...o..w', 'wwwwwww', '...o..w', '...o.w.', '...o...'],
  moon7: ['..SSS..', '.SSw...', 'SSw....', 'SSw....', 'SSww..S', '.SSSSS.', '..SSS..'],
  weight7: ['..sss..', '..s.s..', '.sssss.', '.sSsss.', 'sSsssss', 'sssssss', 'sssssss'],
  duel7: ['S.....S', '.S...S.', '..S.S..', '...S...', 'y.S.S.y', '.y...y.', 'N.y.y.N'],
  void7: ['..PPP..', '.PkkkP.', 'PkkkkkP', 'PkkpkkP', 'PkkkkkP', '.PkkkP.', '..PPP..'],
  aim7: ['...R...', '..RRR..', '.R.R.R.', 'RRRwRRR', '.R.R.R.', '..RRR..', '...R...'],
  spider7: ['s.....s', '.s.s.s.', '..sss..', 'sssssss', '..sRs..', '.s.s.s.', 's.....s'],
  noEye7: ['R.PPP.R', '.RwwwR.', 'PwRkRwP', 'PwkRkwP', 'PwRkRwP', '.RwwwR.', 'R.PPP.R'],
  bolt7: ['...YYY.', '..YYY..', '.YYY...', 'YYYYY..', '..YY...', '.YY....', '.Y.....'],
  flame7: ['...R...', '..RR...', '..RRR..', '.RoORR.', '.ROYOR.', '.ROYOR.', '..RRR..'],
  skull7: ['.wwwww.', 'wwwwwww', 'wkkwkkw', 'wkkwkkw', 'wwwkwww', '.wwwww.', '.w.w.w.'],
  weaker7: ['..mmm..', '..mMm..', '..mMm..', 'mmmMmmm', '.mMMMm.', '..mMm..', '...m...'],
  reach7: ['...B...', '..BBB..', '.B...B.', 'BB.w.BB', '.B...B.', '..BBB..', '...B...'],
  up7: ['...G...', '..GGG..', '.GGGGG.', 'GGGGGGG', '..GGG..', '..GGG..', '..GGG..'],
  sword7: ['.....sS', '....sSs', '...sSs.', 'n.sSs..', '.nSs...', '.nn....', 'n..n...'],
  sprout7: ['.GG.GG.', 'GgG.GgG', '.GGgGG.', '...g...', '...g...', '..NNN..', '.NNNNN.'],
  gear7: ['..s.s..', '.sSsSs.', 'sSSSSSs', '.sS.Ss.', 'sSSSSSs', '.sSsSs.', '..s.s..'],
  battery7: ['...YY..', '..ssss.', '..sGGs.', '..sGGs.', '..sGGs.', '..sggs.', '..ssss.'],
  branches7: ['C..C..C', 'C..C..C', '.C.C.C.', '..CCC..', '...C...', '...C...', '...C...'],
  star7: ['...Y...', '...Y...', '..YwY..', 'YYwwwYY', '..YwY..', '...Y...', '...Y...'],
  glass: ['..sss...', '.sCCCs..', 'sCwCCCs.', 'sCCCCCs.', '.sCCCs..', '..sssnn.', '.....nnn', '......nn'],
  spark: ['.Y.', 'YwY', '.Y.'],
  plus: ['.G.', 'GGG', '.G.'],
  dot: ['RR', 'RR'],
  gem: ['.RR.', 'RwRR', 'RRRr', '.rr.'],
  // ---- whole pictures
  sheet: ['nnnnnnnn..', 'nTTTTTTn..', '.nTTTTTn..', '.nTnnnTn..', '.nTTTTTn..', '.nTnnnTn..', '.nTTTTTn..', '.nTnnTTn..', '.nTTTTTn..', 'nnTTTTTTn.', 'nTTTTTTTTn', '.nnnnnnnn.'],
  quill: ['........ww', '......wwwS', '.....wwSS.', '....wwSS..', '...wwSS...', '...wSS....', '..kSS.....', '..k.......', '.k........', 'k.........'],
  openBook: ['nTTTTTnnTTTTTn', 'nTkkkTnnTkkkTn', 'nTTTTTnnTTTTTn', 'nTkkkTnnTkkkTn', 'nTTTTTnnTTTTTn', 'nTTTTTnnTTTTTn', 'nnnnnTnnTnnnnn', '.....nnnn.....'],
  spellBook: ['pPPPPPPp', 'pPPYYPPp', 'pPYPPYPp', 'pPPYYPPp', 'pPPPPPPp', 'wwwwwwwp'],
  pech: [
    '....rrrrrr....', '...rRRRRRRr...', '..rrrrrrrrrr..', '.NNNNNNNNNNNN.', 'NNNkkNNNNkkNNN', 'N.NwkNNNNkwN.N', '..NNNNnnNNNN..', '..NNNNnnNNNN..', '..NNNnNNnNNN..', '..TTNNNNNNTT..',
    '..TTTkkkkTTT..', '...TTTTTTTT...', '....TTTTTT....', '.....TTTT.....',
  ],
  bat: ['s....s.s....s', 'ss..sssss..ss', 'sssssRsRsssss', 'sssssssssssss', 'ss.sssssss.ss', 's....sss....s', '......s......'],
  cauldron: ['ssssssssssssss', '.sPpPPpPPPpPs.', '.sPPPpPPpPPPs.', '.ssssssssssss.', '.sKssssssssKs.', '.sKssssssssKs.', '..ssssssssss..', '...ssssssss...', '..ss......ss..'],
  furnace: [
    '.rrrrrrrrrrrrrr.', 'rRrRRRrRRRrRRRrr', 'rrrrrrrrrrrrrrrr', 'rRRrRRRRRRRRrRRr', 'rrrkkkkkkkkkkrrr', 'rRkkkkkkkkkkkkRr', 'rrkkkkoookkkkkrr', 'rRkkkoOOokkkkkRr',
    'rrkkooOYOokkokrr', 'rRkkoOYYYOooOkRr', 'rrkoOYYyYYOOOorr', 'rRkoOYYwYYYOOoRr', 'rrooYYYwwYYYOoor', 'rrrrrrrrrrrrrrrr', 'rRRRrRRRRrRRRRrr', 'rrrrrrrrrrrrrrrr',
  ],
  devil: ['r..........r', 'rR........Rr', '.rRRRRRRRRr.', '.RRRRRRRRRR.', '.RkkRRRRkkR.', '.RkYkRRkYkR.', '.RRkRRRRkRR.', '.RRRRrrRRRR.', '.RkRRRRRRkR.', '.RkwkwkwkwR.', '.RRkkkkkkRR.', '..RRRRRRRR..', '...rrrrrr...'],
  ghost: ['..wwwwwwww..', '.wwwwwwwwww.', 'wwwwwwwwwwww', 'wkkwwwwwwkkw', 'wwkkwwwwkkww', 'wwwkkwwkkwww', 'wwkkkwwkkkww', 'wwwwwwwwwwww', 'wwwwkkkkwwww', 'wwwkkkkkkwww', 'wwwkwwwwkwww', '.wwwwwwwwww.', '..SSSSSSSS..'],
  fiend: ['p..........p', 'pp........pp', 'pPPPPPPPPPPp', 'pPPPPPPPPPPp', 'pPYYPPPPYYPp', 'pPYkPPPPkYPp', 'pPPPPppPPPPp', 'pPPPppppPPPp', 'pPPPPkkPPPPp', 'pPPPkRRkPPPp', 'pPPPPkkPPPPp', '.pPPPRRPPPp.', '..ppprrppp..'],
  shield: ['yyyyyyyyyyyy', 'yBBBBBbbbbby', 'yBBwBBbbwbby', 'yBBwwBbwwbby', 'yBBwBwwbwbby', 'yBBwBBbbwbby', 'yBBwBBbbwbby', 'yBBBBBbbbbby', '.yBBBBbbbby.', '.yBBBBbbbby.', '..yBBBbbby..', '...yBBbby...', '....yyyy....'],
  ring: ['....CC....', '...CwCC...', '....CC....', '..yyyyyy..', '.yy....yy.', '.y......y.', 'yy......yy', '.y......y.', '.yy....yy.', '..yyyyyy..'],
  obelisk: ['...ss...', '..sSSs..', '..sSss..', '.sSSsss.', '.sSPPss.', '.sPPPPs.', '.sPwkPs.', '.sPPPPs.', '.sSPPss.', '.sSSsss.', '.sSSsss.', 'sSSSssss', 'sSSSssss', 'ssssssss'],
  bigEye: ['....sssss....', '..sswwwwwss..', '.swwwPPPwwws.', 'swwwPpkpPwwws', 'swwwPkkkPwwws', 'swwwPpkpPwwws', '.swwwPPPwwws.', '..sswwwwwss..', '....sssss....'],
  arch: ['..ssssssssss..', '.sSSSSSSSSSSs.', ...Array.from({ length: 12 }, () => 'sSs........sSs'), 'ssss......ssss'],
  maze: ['nnnnnnnnnnnnnn', 'nTTTTTTTTTTTTn', 'nTkkkkTkkkkkTn', 'nTkTTTTTTTTkTn', 'nTkTkkkkkTkkTn', 'nTkTkTTTkTTkTn', 'nTTTkTpTkkTkTn', 'nTkTkTTTTTTkTn', 'nTkTkkkkkkTkTn', 'nTkTTTTTTTTkTn', 'nTkkkkkTkkkkTn', 'nTTTTTTTTTTTTn', 'nnnnnnnnnnnnnn'],
  hide: ['NNN.......NNN', '.NNNNNNNNNNN.', '.NNNCNNNCNNN.', '..NNCCNCCNN..', '..NNCNCNCNN..', '..NNCNNNCNN..', '..NNCNNNCNN..', '..NNNNNNNNN..', '.NNNNNNNNNNN.', 'NNN..NNN..NNN', 'NN...NNN...NN', '......N......'],
  villager: ['hhhhhhhhhh', 'hhhhhhhhhh', 'hhhhhhhhhh', 'hnnnnnnnnh', 'hwGhhhhGwh', 'hhhhHHhhhh', 'hhhhHHhhhh', 'hhnnHHnnhh', 'hhhhHHhhhh', '.hhhhhhhh.'],
  golem: ['..ssssss..', '..sPssPs..', '..ssssss..', 'ssssssssss', 's.ssPPss.s', 's.sPkkPs.s', 's.ssPPss.s', 's.ssssss.s', '..ss..ss..', '..ss..ss..', '.sss..sss.'],
  bigHeart: ['..www...www..', '.wSSSw.wSSSw.', 'wSwwSSwSSSSSw', 'wSwSSSSSSSSSw', 'wSSSSSSSSSSSw', '.wSSSSSSSSSw.', '..wSSSSSSSw..', '...wSSSSSw...', '....wSSSw....', '.....wSw.....', '......w......'],
  figure: ['..hhhh..', '..hhhh..', '..hhhh..', '...hh...', '.hhhhhh.', 'hhhhhhhh', 'h.hhhh.h', 'h.hhhh.h', 'h.hhhh.h', '..hhhh..', '..h..h..', '..h..h..', '.hh..hh.'],
  chameleon: ['.....GGGG.....', '..GGGGGGGGG...', '.GwwGGGGGGGG..', 'GGwkGGCGGCGGG.', 'GGGGGGGGGGGGG.', 'RRRgGGGGGGGgGG', '....gg..gg.GG.', '...gg..gg.G.GG', '.........GGGG.'],
  hand: ['...h.h.....', '...h.h.h...', '.h.h.h.h...', '.h.h.h.h...', '.h.h.h.h..h', '.h.h.h.h.hh', '.hhhhhhhhh.', '.hNNNNNhh..', '.hNTNTNh...', '.hNNNNNh...', '.hhhhhhh...', '..hhhhh....'],
  spider: ['s..s......s..s', '.s..s....s..s.', '..s.ssssss.s..', '...ssssssss...', 'ssssRsRRsRssss', '...ssssssss...', '..s.ssssss.s..', '.s..s....s..s.', 's..s......s..s'],
  brain: ['...pPPPPPp..', '.pPPpPPPpPp.', 'pPPpPPpPPPPp', 'pPpPPPPpPpPp', 'pPPPpPPPpPPp', 'pPpPPpPpPPPp', '.pPPpPPPpPp.', '..pppPPppp..', '.....ppp....'],
  vat: ['yyyyyyyyyyyy', 'sBBBBBBBBBBs', 'sBCBBwwBBBBs', 'sBCBBwwBBBBs', 'sBBwwwwwwBBs', 'sBBwwwwwwBBs', 'sBBBBwwBBBBs', 'sBBBBwwBBBBs', 'sBBBBBBBBBBs', 'sBBBCBBBBBBs', 'sBBBBBBBCBBs', 'yyyyyyyyyyyy', 'ssssssssssss'],
  rift: ['......PP', '.....PwP', '....PwP.', '...PwwP.', '..PwwP..', '..PwwwP.', '...PwwwP', '....PwwP', '...PwwP.', '..PwwwP.', '.PwwwP..', 'PwwwP...', '.PwwP...', '..PwP...', '..PP....', '..P.....'],
  chip: ['..y..yy..y..', '..y..yy..y..', 'ssssssssssss', 'sKKKKKKKKKKs', 'sKKKPPPPKKKs', 'sKKPPwPPPKKs', 'sKKPwPPPpKKs', 'sKKKPPppKKKs', 'sKKKKKKKKKKs', 'ssssssssssss', '..y..yy..y..', '..y..yy..y..'],
  grid: ['nnnnnnnnnn', 'nTTnTTnTTn', 'nTTnTTnTTn', 'nnnnnnnnnn', 'nTTnTTnTTn', 'nTTnTTnTTn', 'nnnnnnnnnn', 'nTTnTTnTTn', 'nTTnTTnTTn', 'nnnnnnnnnn'],
  bigDrop: ['....r....', '....r....', '...rRr...', '...rRr...', '..rRRRr..', '..rRRRr..', '.rRRRRRr.', '.rRwRRRr.', 'rRwRRRRRr', 'rRwRRRRRr', 'rRRRRRRRr', '.rRRRRRr.', '..rrrrr..'],
  jar: ['.nnnnnn.', '.NNNNNN.', '.sCCCCs.', 'sCCCCCCs', 'sCPPPPCs', 'sPPPPPPs', 'sPPwPPPs', 'sPPPPPPs', 'sPPPPPPs', '.ssssss.'],
  tendrils: ['..P.....P....', '..PP...PP..P.', '...P...P..PP.', '...PP.PP..P..', '....PPP.PPP..', '..PPPpPPPP...', '.PPpPPPpPPP..', 'PPPPPPPPPPPP.', 'PpPPPpPPPPpPP', 'PPPPPPPPpPPPP', '.pppppppppppp'],
  potion: ['...nnnn...', '....CC....', '....CC....', '...CMMC...', '..CMMMMC..', '.CMwMMMMC.', '.CMwMMMMC.', 'CMMMMMMMMC', 'CMMMMMmMMC', 'CMMMMmmMMC', '.CMMMMMMC.', '..CCCCCC..'],
  ingot: ['..SSSSSS', '.SssssSs', 'SSSSSSss', 'ssssssss', 'sssssss.'],
  cluster: ['...M......', '..MMM..M..', '..MmM.MMM.', '.MMmMMMmM.', '.MmmMMmmMM', 'MMmmMMmmmM', 'ssssssssss', '.ssssssss.'],
  bloom: ['.MM.MM.', 'MMMYMMM', '.MYOYM.', 'MMMYMMM', '.MMgMM.', '...g...', '.g.g.g.', '..ggg..', '...g...'],
  arrow: ['...w..', '...ww.', 'wwwwww', '...ww.', '...w..'],
  shards: ['.S..s.', 'SSs...', '.s..S.', '...SSs', 's...s.'],
} as const satisfies Record<string, readonly string[]>;

const put = (s: Sheet, x: number, y: number, c: string, alpha = 1) => s.put(Math.round(x), Math.round(y), INKS[c], alpha);
/** Those that are easier to paint than to write down; x and y are their middle. */
const PAINTED = {
  /** An aura node: a bright core with rays. */
  node(s: Sheet, cx: number, cy: number) {
    for (let y = -7; y <= 7; y++) for (let x = -7; x <= 7; x++) {
      const r = Math.hypot(x, y), ray = !x || !y || Math.abs(x) === Math.abs(y);
      if (r < 1.5) put(s, cx + x, cy + y, 'w');
      else if (r < 3.2) put(s, cx + x, cy + y, 'C');
      else if (r < 4.6) put(s, cx + x, cy + y, 'B', 0.75);
      else if (ray && r < 7.2) put(s, cx + x, cy + y, x && y ? 'P' : 'C', 1 - (r - 4) / 5);
    }
  },
  swirl(s: Sheet, cx: number, cy: number) {
    for (let i = 0; i < 260; i++) {
      const t = i / 14, r = t * 0.36;
      put(s, cx + Math.cos(t) * r, cy + Math.sin(t) * r, r < 2 ? 'w' : i % 5 ? 'P' : 'M');
    }
  },
  halo(s: Sheet, cx: number, cy: number) {
    s.ring(cx, cy, 7, INKS.P);
    for (let i = 0; i < 8; i++) put(s, cx + Math.sin((i / 8) * 6.283) * 7, cy + Math.cos((i / 8) * 6.283) * 7, 'w');
  },
  orb(s: Sheet, cx: number, cy: number) {
    for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
      const r = Math.hypot(x, y);
      if (r < 3.5) put(s, cx + x, cy + y, Math.hypot(x + 1, y + 1) < 1.3 ? 'w' : r < 2.3 ? 'Y' : 'O');
    }
  },
  waves(s: Sheet, cx: number, cy: number) {
    for (let k = -1; k <= 1; k++) for (let x = -7; x <= 7; x++) for (const d of [0, 1]) put(s, cx + x, cy + k * 5 + Math.sin(x * 0.85) * 1.6 + d, d ? 'p' : k ? 'P' : 'C');
  },
  web(s: Sheet, cx: number, cy: number) {
    const at = (i: number, r: number) => [cx + Math.sin((i / 6) * 6.283) * r, cy - Math.cos((i / 6) * 6.283) * r] as const;
    for (let i = 0; i < 6; i++) {
      s.line(cx, cy, ...at(i, 7), INKS.p);
      for (const r of [3.5, 6.6]) s.line(...at(i, r), ...at(i + 1, r), INKS.P);
    }
    for (let i = 0; i < 6; i++) put(s, ...at(i, 6.8), 'w');
    put(s, cx, cy, 'w');
  },
  orbit(s: Sheet, cx: number, cy: number) {
    for (let i = 0; i < 60; i++) {
      const t = (i / 60) * 6.283, x = Math.cos(t) * 7.4, y = Math.sin(t) * 2.6;
      if (y > -1 || Math.abs(x) > 4) put(s, cx + x, cy + y - x * 0.35, 'O');
    }
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (Math.hypot(x, y) < 4.3 && !(y > 0 && Math.abs(y - 2 + x * 0.35) < 0.8)) put(s, cx + x, cy + y, x + y < -2 ? 'R' : 'r');
  },
  slab(s: Sheet, cx: number, cy: number) {
    for (let y = -7; y < 7; y++) for (let x = -7; x < 7; x++) {
      const d = Math.min(x + 7, 6 - x, y + 7, 6 - y);
      if (!d && Math.abs(x + 0.5) + Math.abs(y + 0.5) > 12.5) continue;
      s.put(cx + x, cy + y, tone(SILVER, d < 1 ? (x + y < 0 ? 0.72 : 0.3) : d < 2 ? 0.22 : 0.42 - (x + y) * 0.012 + (grain(x, y, 3) - 0.5) * 0.1, cx + x, cy + y));
    }
  },
} as const satisfies Record<string, (s: Sheet, cx: number, cy: number) => void>;

export type Part = keyof typeof MAPS | keyof typeof PAINTED;
/** A part with its corner (painted ones: their middle) at x, y; `dye`: pairs of letters with spaces between, a colour and the one it gets instead. */
export type Layer = readonly [part: Part, x: number, y: number, dye?: string];

export const isPainted = (part: Part): part is keyof typeof PAINTED => Object.hasOwn(PAINTED, part);
export const sizeOf = (part: Part): [number, number] => (isPainted(part) ? [0, 0] : [Math.max(...MAPS[part].map((r) => r.length)), MAPS[part].length]);

/** Paints the layers over each other on 16 by 16; each has a dark outline, but not the ink on a scroll. */
export function compose(layers: readonly Layer[]): Sheet {
  const s = new Sheet(16, 16), onPaper = layers[0]?.[0] === 'scroll';
  for (const [part, x, y, dye = ''] of layers) {
    if (isPainted(part)) {
      const own = new Sheet(16, 16);
      PAINTED[part](own, x, y);
      for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) {
        const c = own.at(i, j);
        if (c !== null) s.put(i, j, dyed(c, dye), own.px[(j * 16 + i) * 4 + 3] / 255);
      }
      continue;
    }
    const rows: readonly string[] = MAPS[part];
    const at = (i: number, j: number) => {
      const c = rows[j]?.[i];
      return c && c !== '.' ? c : null;
    };
    if (!onPaper) for (let j = -1; j <= rows.length; j++) for (let i = -1; i <= 16; i++) {
      if (!at(i, j) && (at(i - 1, j) || at(i + 1, j) || at(i, j - 1) || at(i, j + 1))) s.put(x + i, y + j, INKS.k, 0.85);
    }
    rows.forEach((row, j) => [...row].forEach((_, i) => {
      const c = at(i, j);
      if (c) s.put(x + i, y + j, dyed(INKS[c], dye));
    }));
  }
  return s;
}
/** A colour, or the one that `dye` has for its letter. */
function dyed(color: number, dye: string): number {
  for (let i = 0; i + 1 < dye.length; i += 3) if (INKS[dye[i]] === color) return INKS[dye[i + 1]];
  return color;
}

/** Whether every letter of every map is a colour. */
export const unknownInks = () => Object.entries(MAPS).filter(([, rows]) => rows.some((r) => [...r].some((c) => c !== '.' && !INKS[c]))).map(([name]) => name);
