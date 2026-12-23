export const AUCTION_SETS = [
  'Marquee',
  'Batters',
  'Bowlers',
  'All-Rounders',
  'Wicketkeepers',
  'Uncapped / Budget'
];

export const SET_DISPLAY_NAMES = {
  Marquee: 'SET 1: MARQUEE PLAYERS',
  Batters: 'SET 2: BATTERS',
  Bowlers: 'SET 3: BOWLERS',
  'All-Rounders': 'SET 4: ALL-ROUNDERS',
  Wicketkeepers: 'SET 5: WICKETKEEPERS',
  'Uncapped / Budget': 'SET 6: UNCAPPED & BUDGET'
};

export const SQUAD_MODES = {
  quick: {
    id: 'quick',
    label: 'Quick Party Mode',
    minSquad: 11,
    maxSquad: 15
  },
  full: {
    id: 'full',
    label: 'Full IPL Mode',
    minSquad: 18,
    maxSquad: 25
  }
};

export const PURSE_OPTIONS = [10000, 12000]; // in Lakhs: ₹100 Cr, ₹120 Cr
export const MIN_BASE_PRICE = 20; // ₹20L minimum player base price
export const MAX_OVERSEAS_SQUAD = 8;
export const MAX_OVERSEAS_XI = 4;
export const MAX_TEAMS = 8;
export const MIN_TEAMS_TO_START = 2; // 4-8 recommended, 2+ allowed for testing

export const INITIAL_TIMER_MAIN = 15;
export const INITIAL_TIMER_ACCELERATED = 10;
export const ANTI_SNIPE_RESET_SECONDS = 8;
export const REVEAL_DURATION_MS = 3000;
export const PLAYING_XI_TIMER_SECONDS = null;
export const TRADE_WINDOW_SECONDS = 180;
export const TACTICS_WITH_TRADING_SECONDS = null;
export const TACTICS_NO_TRADING_SECONDS = null;
export const MAX_TRADES_PER_TEAM = 2;

export const VENUE_IDS = [
  'RANDOM',
  'WANKHEDE',
  'CHEPAUK',
  'CHINNASWAMY',
  'EKANA',
  'EDEN_GARDENS',
  'AHMEDABAD'
];

export const CONCRETE_VENUE_IDS = [
  'WANKHEDE',
  'CHEPAUK',
  'CHINNASWAMY',
  'EKANA',
  'EDEN_GARDENS',
  'AHMEDABAD'
];

export const VENUE_META = {
  RANDOM: {
    id: 'RANDOM',
    name: 'Random IPL Venue',
    shortName: 'Random Venue',
    city: 'All India',
    pitchType: 'RANDOM',
    defaultDew: 'NONE',
    par: 'Dynamic',
    notes: 'Picks one of the 6 iconic IPL stadiums before every toss'
  },
  WANKHEDE: {
    id: 'WANKHEDE',
    name: 'Wankhede Stadium, Mumbai',
    shortName: 'Wankhede',
    city: 'Mumbai',
    pitchType: 'PACE',
    defaultDew: 'HEAVY',
    par: '195 Par',
    notes: '+8% PACE swing (Ov 1–6) • +6% boundaries • Heavy 2nd-inn dew (-8% SPIN, +5% chase bat)'
  },
  CHEPAUK: {
    id: 'CHEPAUK',
    name: 'MA Chidambaram (Chepauk), Chennai',
    shortName: 'Chepauk',
    city: 'Chennai',
    pitchType: 'SPIN',
    defaultDew: 'NONE',
    par: '162 Par',
    notes: '+12% SPIN wicket/dot weight • -6% boundaries • No dew relief'
  },
  CHINNASWAMY: {
    id: 'CHINNASWAMY',
    name: 'M. Chinnaswamy Stadium, Bengaluru',
    shortName: 'Chinnaswamy',
    city: 'Bengaluru',
    pitchType: 'FLAT',
    defaultDew: 'MODERATE',
    par: '208 Par',
    notes: 'Short boundaries: +12% 6s, +6% 4s • Moderate dew (-4% SPIN, +3% chase bat)'
  },
  EKANA: {
    id: 'EKANA',
    name: 'BRSABV Ekana Stadium, Lucknow',
    shortName: 'Ekana',
    city: 'Lucknow',
    pitchType: 'SPIN',
    defaultDew: 'NONE',
    par: '158 Par',
    notes: 'Slow/two-paced: +9% SPIN & slower-ball control • -8% 6s'
  },
  EDEN_GARDENS: {
    id: 'EDEN_GARDENS',
    name: 'Eden Gardens, Kolkata',
    shortName: 'Eden Gardens',
    city: 'Kolkata',
    pitchType: 'BALANCED',
    defaultDew: 'HEAVY',
    par: '188 Par',
    notes: 'Balanced carry for PACE & SPIN in Inn 1 • Heavy 2nd-inn dew eases chasing'
  },
  AHMEDABAD: {
    id: 'AHMEDABAD',
    name: 'Narendra Modi Stadium, Ahmedabad',
    shortName: 'Ahmedabad',
    city: 'Ahmedabad',
    pitchType: 'BALANCED',
    defaultDew: 'MODERATE',
    par: '182 Par',
    notes: 'Big outfield: +6% 2s/3s running weight • Neutral PACE/SPIN contest'
  }
};

export const PITCH_TYPES = [
  'RANDOM',
  'BATTING',
  'FLAT',
  'PACE',
  'SPIN',
  'BALANCED',
  ...CONCRETE_VENUE_IDS
];

export const PITCH_META = {
  RANDOM: {
    id: 'RANDOM',
    label: 'Random IPL Venue',
    short: 'Random',
    par: 'Dynamic',
    description: 'Rolls one of 6 real IPL stadiums before every toss'
  },
  FLAT: {
    id: 'FLAT',
    label: 'Flat Track',
    short: 'Flat Track',
    par: '200–215 Par',
    description: 'Short boundaries, high 6s & 4s rate'
  },
  BATTING: {
    id: 'BATTING',
    label: 'Batting Paradise',
    short: 'Batting Paradise',
    par: '195–215 Par',
    description: '+15% runs & boundary rate, lower wicket chance'
  },
  PACE: {
    id: 'PACE',
    label: 'Pace & Bounce',
    short: 'Pace & Bounce',
    par: '165–195 Par',
    description: 'Boosts Powerplay pacers with swing & carry'
  },
  SPIN: {
    id: 'SPIN',
    label: 'Spin Turner',
    short: 'Spin Turner',
    par: '155–165 Par',
    description: 'Boosts SPIN wickets & dot balls, tight boundaries'
  },
  BALANCED: {
    id: 'BALANCED',
    label: 'Balanced T20',
    short: 'Balanced T20',
    par: '175–190 Par',
    description: 'Fair contest for pace, spin, and batting'
  },
  ...Object.fromEntries(
    CONCRETE_VENUE_IDS.map((vid) => [
      vid,
      {
        id: vid,
        label: VENUE_META[vid].name,
        short: VENUE_META[vid].shortName,
        par: VENUE_META[vid].par,
        description: VENUE_META[vid].notes
      }
    ])
  )
};

export const MATCH_SPEED_OPTIONS = [1, 2, 4];
export const MATCH_SPEED_MS = {
  1: 1500,
  2: 750,
  4: 350
};
export const TOSS_BANNER_DURATION_MS = 2000;

export const ROOM_PHASES = {
  LOBBY: 'LOBBY',
  AUCTION: 'AUCTION',
  ACCELERATED: 'ACCELERATED',
  TRADE_WINDOW: 'TRADE_WINDOW',
  TACTICS: 'TACTICS',
  PLAYING_XI: 'TACTICS',
  SIMULATION: 'SIMULATION',
  LEAGUE: 'SIMULATION'
};

export const TEAM_COLORS = [
  '#F59E0B', // Amber Gold
  '#3B82F6', // Royal Blue
  '#EF4444', // Crimson Red
  '#8B5CF6', // Violet
  '#EC4899', // Magenta Pink
  '#10B981', // Emerald
  '#F97316', // Sunset Orange
  '#06B6D4'  // Electric Cyan
];
