// One 16x16 icon per entry of the one-screen retro home, keyed by the entry id (src/data/homeDirectory.ts). Same palette as pixelData.ts.

export const HOME_ICONS: Record<string, readonly string[]> = {
  about: [
    '................', 'kkkkkkkkkkkkkkkk', 'kbbbbbbbbbbbbbbk', 'kbbbbbbbbbbbbbbk', 'kwwwwwwwwwwwwwwk', 'kwwkkkwwwwwwwwwk', 'kwkyyykwwbbbbbwk', 'kwkyyykwwwwwwwwk',
    'kwkyyykwwmmmmmwk', 'kwwkkkwwwwwwwwwk', 'kwkcccckwmmmmmwk', 'kwkcccckwwwwwwwk', 'kwkcccckwmmmwwwk', 'kwwwwwwwwwwwwwwk', 'kkkkkkkkkkkkkkkk', '................',
  ],
  activities: [
    '................', '....kkkkkkkkkkkk', '....kwwwwwwwwwwk', '....kwccccccccwk', '.kkkkkkkkkkkkcwk', '.kwwwwwwwwwwkcwk', '.kwccccccccwkcwk', '.kwcccccyycwkcwk',
    '.kwcccccyycwkcwk', '.kwccgcccccwkwwk', '.kwcgggcggcwkwwk', '.kwggggggggwkkkk', '.kwwwwwwwwwwk...', '.kwwwwwwwwwwk...', '.kkkkkkkkkkkk...', '................',
  ],
  contact: [
    '................', '................', 'kkkkkkkkkkkkkkkk', 'kwwwwwwwwwwwwwwk', 'kwkwwwwwwwwwwkwk', 'kwwkwwwwwwwwkwwk', 'kwwwkwwwwwwkwwwk', 'kwwwwkwwwwkwwwwk',
    'kwwwkwkkkkwkwwwk', 'kwwkwwwrrwwwkwwk', 'kwkwwwwrrwwwwkwk', 'kwwwwwwwwwwwwwwk', 'kmmmmmmmmmmmmmmk', 'kkkkkkkkkkkkkkkk', '................', '................',
  ],
  'study-groups': [
    '................', '..kkkk....kkkk..', '.kyyyyk..kyyyyk.', '.kyyyyk..kyyyyk.', '.kyyyyk..kyyyyk.', '..kkkk....kkkk..', '.kbbbbk..krrrrk.', 'kbbbbbbkkrrrrrrk',
    'kbbbbbbkkrrrrrrk', 'kbbbbbbkkrrrrrrk', 'kkkkkkkkkkkkkkkk', 'kYYYYYYYYYYYYYYk', 'kyyyyyyyyyyyyyyk', 'kkkkkkkkkkkkkkkk', '.kYk........kYk.', '.kkk........kkk.',
  ],
  study: [
    '................', '................', '.kkkkkk..kkkkkk.', 'kwwwwwwkkwwwwwwk', 'kwmmmmwkkwmmmmwk', 'kwwwwwwkkwwwwwwk', 'kwmmmmwkkwmmmmwk', 'kwwwwwwkkwwwwwwk',
    'kwmmmwwkkwmmmwwk', 'kwwwwwwkkwwwwwwk', 'kwwwwwwkkwwwwwwk', 'kbkkkkkkkkkkkkbk', 'kbbbbbbkkbbbbbbk', '.kkkkkkkkkkkkkk.', '................', '................',
  ],
  algorithms: [
    'kkkkkkkkkkkkkkkk', 'kbbbbbbbbbbbbwbk', 'kkkkkkkkkkkkkkkk', 'kkkkkkkkkkkkkkkk', 'kkgkkkkkkkkkkkkk', 'kkkgkkkkkkkkkkkk', 'kkgkkggggkkkkkkk', 'kkkkkkkkkkkkkkkk',
    'kkkkkkkkkkkkkgkk', 'kkkkkkkkkkkkggkk', 'kkkkkkkkgkkggkkk', 'kkkkkkkkggggkkkk', 'kkkkkkkkkggkkkkk', 'kkkkkkkkkkkkkkkk', 'kmmmmmmmmmmmmmmk', 'kkkkkkkkkkkkkkkk',
  ],
  lab: [
    '......kkkk......', '.....krrrrk.....', '....krwrrrrk....', '....krwrrrrk....', '....krrrrrrk....', '....krrrrrrk....', '...kkkkkkkkkk...', '......kk.kk.....',
    '......kk.kk.....', 'kkkkkkkkkkkkkkkk', 'kgggygggggyggggk', 'kggkkkkkgggyyggk', 'kggkmmmkgggggggk', 'kggkkkkkggyygggk', 'kggggggggggggggk', 'kkkkkkkkkkkkkkkk',
  ],
  apps: [
    '................', 'kkkkkkkkkkkk....', 'kbbbbbbbbbbk....', 'kkkkkkkkkkkk....', 'kwwwwwwwwwwk....', 'kwrrrwwwwkkkkkkk', 'kwrrrwwwwkggggkk', 'kwrrrwwwwkkkkkkk',
    'kwwwwwwwwkwwwwwk', 'kwmmmmmwwkwyyywk', 'kwwwwwwwwkwyyywk', 'kkkkkkkkkkwyyywk', '.........kwwwwwk', '.........kwmmmwk', '.........kkkkkkk', '................',
  ],
  opportunities: [
    '..kk........kk..', '..kk........kk..', 'kkkkkkkkkkkkkkkk', 'krrrrrrrrrrrrrrk', 'krrrrrrrrrrrrrrk', 'kkkkkkkkkkkkkkkk', 'kwwwwwwwwwwwwwwk', 'kwmmwmmwmmwmmwwk',
    'kwwwwwwwwwwwwwwk', 'kwmmwmmwrrrrwwwk', 'kwwwwwwwrrrrwwwk', 'kwmmwmmwrrrrwwwk', 'kwwwwwwwwwwwwwwk', 'kwwwwwwwwwwwwwwk', 'kkkkkkkkkkkkkkkk', '................',
  ],
  projects: [
    '................', '.kkkkkk.........', 'kyyyyyyk........', 'kyyyyyyykkkkkkk.', 'kyyyyyyyyyyyyyyk', 'kyyyyyyyyyyyyyYk', 'kyykkkkkkkkkyyYk', 'kyykbbbbbbbkyyYk',
    'kyykbwbwwbbkyyYk', 'kyykbbwbbbbkyyYk', 'kyykbwbbwwbkyyYk', 'kyykkkkkkkkkyyYk', 'kYYYYYYYYYYYYYYk', '.kkkkkkkkkkkkkk.', '................', '................',
  ],
  hackathon: [
    '................', '..kkkkkkkkkkkk..', 'kkkyyyyyyyyYkkk.', 'k.kywyyyyyyYk.k.', 'k.kywyyyyyyYk.k.', 'k.kywyyyyyyYk.k.', '.kkywyyyyyyYkk..', '...kyyyyyyYk....',
    '....kyyyyYk.....', '.....kyYYk......', '......kYk.......', '......kYk.......', '....kkyYYkk.....', '...kbbbbbbbk....', '...kbbbbbbbk....', '...kkkkkkkkk....',
  ],
  community: [
    '................', 'kkkkkkkkkkk.....', 'kwwwwwwwwwk.....', 'kwmmmmmmmwk.....', 'kwwwwwwwwwk.....', 'kwmmmmmwkkkkkkkk', 'kwwwwwwwkccccccc', 'kkkwkkkkkccccccc',
    '..kwk...kcwwwwwc', '..kkk...kccccccc', '........kcwwwccc', '........kccccccc', '........kkkkkcck', '............kck.', '.............kk.', '................',
  ],
  resources: [
    '................', '.kkkkkkkkkkkkkk.', '.kbbmmmmmmmmbbkk', '.kbbmmmmkkmmbbbk', '.kbbmmmmkkmmbbbk', '.kbbmmmmkkmmbbbk', '.kbbmmmmmmmmbbbk', '.kbbbbbbbbbbbbbk',
    '.kbbbbbbbbbbbbbk', '.kbwwwwwwwwwwwbk', '.kbwmmmmmmmmmwbk', '.kbwwwwwwwwwwwbk', '.kbwmmmmmmwwwwbk', '.kbwwwwwwwwwwwbk', '.kkkkkkkkkkkkkkk', '................',
  ],
  'monthly-calendar': [
    '................', '.kk.kk.kk.kk.kk.', 'kkkkkkkkkkkkkkkk', 'kbbbbbbbbbbbbbbk', 'kkkkkkkkkkkkkkkk', 'kwwwkwwwkwwwkwwk', 'kwwwkwwwkwwwkwwk', 'kkkkkkkkkkkkkkkk',
    'kwwwkyyykwwwkwwk', 'kwwwkyyykwwwkwwk', 'kkkkkkkkkkkkkkkk', 'kwwwkwwwkwwwkwwk', 'kwwwkwwwkwwwkwwk', 'kkkkkkkkkkkkkkkk', '................', '................',
  ],
  'team-projects': [
    '................', '.....kkkkkk.....', '.....kbbbbk.....', '.....kbbbbk.....', '.....kbbbbk.....', '.....kkkkkk.....', '.......kk.......', '.......kk.......',
    '..kkkkkkkkkkkk..', '..kk........kk..', 'kkkkkk....kkkkkk', 'krrrrk....kggggk', 'krrrrk....kggggk', 'krrrrk....kggggk', 'kkkkkk....kkkkkk', '................',
  ],
  'activity-events': [
    '.....kkkkk......', '..kkkkmmmkkkk...', '..kYYkkkkkYYk...', '..kYwwwwwwwYk...', '..kYwgwmmmwYk...', '..kYwwwwwwwYk...', '..kYwgwmmmwYkkk.', '..kYwwwwwwwYkrrk',
    '..kYwgwmmmwkrrk.', '..kYwwwwwwkrrk..', '..kYwwwwwkrrkk..', '..kYwwwwkrrkYk..', '..kYwwwwkkkwYk..', '..kYYYYYYYYYYk..', '..kkkkkkkkkkkk..', '................',
  ],
  gatherings: [
    '....m...m.......', '.....m...m......', '....m...m.......', '................', '.kkkkkkkkkkk....', '.kwwwwwwwwwkkkk.', '.kwYYYYYYYwkwwk.', '.kwwwwwwwwwk.wk.',
    '.kwwwwwwwwwk.wk.', '.kwwwwwwwwwkwwk.', '.kwwwwwwwwwkkk..', '..kwwwwwwwk.....', '...kkkkkkk......', 'kkkkkkkkkkkkk...', '.kmmmmmmmmmk....', '..kkkkkkkkk.....',
  ],
  meet: [
    '.....kkkkkk.....', '...kkwwwwwwkk...', '..kwwwwkkwwwwk..', '.kwwwwwwwwwwwwk.', '.kwwwwwkwwwwwwk.', 'kwwwwwwkwwwwwwwk', 'kwwwwwwkwwwwwwwk', 'kkwwwwwkkkkkwwkk',
    'kkwwwwwwwwwwwwkk', 'kwwwwwwwwwwwwwwk', 'kwwwwwwwwwwwwwwk', '.kwwwwwwwwwwwwk.', '.kwwwwwwwwwwwwk.', '..kwwwwkkwwwwk..', '...kkwwwwwwkk...', '.....kkkkkk.....',
  ],
  attendance: [
    '................', '.kkkkkkkkkkkkkk.', '.kwwwwwwwwwwwwk.', '.kwwwwwwwwwwrrk.', '.kwwwwwwwwwrrrk.', '.kwwwwwwwwrrrwk.', '.kwwwwwwwrrrwwk.', '.kwrrwwwrrrwwwk.',
    '.kwrrrwrrrwwwwk.', '.kwwrrrrrwwwwwk.', '.kwwwrrrwwwwwwk.', '.kwwwwrwwwwwwwk.', '.kwwwwwwwwwwwwk.', '.kwmmmmmmmmmmwk.', '.kkkkkkkkkkkkkk.', '................',
  ],
  draw: [
    '................', '...kkkkkkkkkkkk.', '..kwwwwwwwwwwkk.', '.kwwwwwwwwwwkmk.', 'kkkkkkkkkkkkmmk.', 'kwwwwwwwwwwkmmk.', 'kwkkwwwwkkwkmmk.', 'kwkkwwwwkkwkmmk.',
    'kwwwwwwwwwwkmmk.', 'kwwwwrrwwwwkmmk.', 'kwwwwrrwwwwkmmk.', 'kwwwwwwwwwwkmk..', 'kwkkwwwwkkwkk...', 'kwkkwwwwkkwk....', 'kwwwwwwwwwwk....', 'kkkkkkkkkkkk....',
  ],
  notices: [
    '................', '.kkkkkkkkkkkkk..', '.kyyyyyrryyyyk..', '.kyyyyrrrryyyk..', '.kyyyyyrryyyyk..', '.kyyyyyyyyyyyk..', '.kyYYYYYYYYYyk..', '.kyyyyyyyyyyyk..',
    '.kyYYYYYYYYYyk..', '.kyyyyyyyyyyyk..', '.kyYYYYYyykkkk..', '.kyyyyyyykwwk...', '.kyyyyyyykwk....', '.kkkkkkkkkk.....', '................', '................',
  ],
  event: [
    '................', '.kk.............', '.kykkkk....kkk..', '.kykrrrkkkkrrk..', '.kykrrrrrrrrrk..', '.kykrwwrrrrrrk..', '.kykrrwwrrrrrk..', '.kykrrrrwwrrrk..',
    '.kykrrrrrrwrrk..', '.kykkkkrrrrrrk..', '.kyk...kkkkkkk..', '.kyk............', '.kyk............', '.kyk............', 'kkkkk...........', 'kmmmk...........',
  ],
  weekly: [
    '................', '.kkkkkkkkkkkk...', '.kwwwwwwwwwwk...', '.kwkkkkkkkkwkkk.', '.kwkkkkkkkkwkwk.', '.kwwwwwwwwwwkwk.', '.kwcccwmmmmwkwk.', '.kwcccwwwwwwkwk.',
    '.kwcccwmmmmwkwk.', '.kwwwwwwwwwwkwk.', '.kwmmmmmmmmwkwk.', '.kwwwwwwwwwwkwk.', '.kwmmmmmmwwwkwk.', '.kwwwwwwwwwwkwk.', '.kkkkkkkkkkkkkk.', '................',
  ],
}

/** The club's computer, 24x24: the picture of the recruit window. */
export const COMPUTER: readonly string[] = [
  '..kkkkkkkkkkkkkkkkkkkk..', '.kwwwwwwwwwwwwwwwwwwmmk.', '.kwmmmmmmmmmmmmmmmmmmmk.', '.kwmkkkkkkkkkkkkkkkkmmk.',
  '.kwmkbbbbbbbbbbbbbbkmmk.', '.kwmkbwwbbbbbbbbbbbkmmk.', '.kwmkbbbwwbbbbbbbbbkmmk.', '.kwmkbwwbbbbbbbbbbbkmmk.',
  '.kwmkbbbbbyyyybbbbbkmmk.', '.kwmkbbbbbbbbbbbbbbkmmk.', '.kwmkbbbbbbbbbbbbbbkmmk.', '.kwmkkkkkkkkkkkkkkkkmmk.',
  '.kwmmmmmmmmmmmmmmmgmmmk.', '..kkkkkkkkkkkkkkkkkkkk..', '.......kmmmmmmmmk.......', '.kkkkkkkkkkkkkkkkkkkkkk.',
  '.kwwwwwwwwwwwwwwwwwwwwk.', '.kwmmmmmmmmmkkkkkkkkmmk.', '.kwmgmmrmmmmkwwwwwwkmmk.', '.kwmmmmmmmmmkkkkkkkkmmk.',
  '.kkkkkkkkkkkkkkkkkkkkkk.', 'kwmwmwmwmwmwmwmwmwmwmwwk', 'kwwmwmwmmmmmmmmwmwmwmmwk', 'kkkkkkkkkkkkkkkkkkkkkkkk',
]
