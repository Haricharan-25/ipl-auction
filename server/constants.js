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

export const PITCH_TYPES = ['RANDOM', 'BATTING', 'PACE', 'SPIN', 'BALANCED'];

export const PITCH_META = {
  RANDOM: {
    id: 'RANDOM',
    label: 'Random Per Match',
    short: 'Random',
    par: 'Dynamic',
    description: 'Rolls a fresh pitch condition before every match toss'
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
    par: '160–175 Par',
    description: 'Boosts Powerplay & Death pacers with extra wicket threat'
  },
  SPIN: {
    id: 'SPIN',
    label: 'Spin Track',
    short: 'Spin Track',
    par: '150–165 Par',
    description: 'Boosts Middle-over spinners and lowers scoring rate'
  },
  BALANCED: {
    id: 'BALANCED',
    label: 'Neutral T20',
    short: 'Neutral T20',
    par: '170–180 Par',
    description: 'Standard balanced T20 batting and bowling conditions'
  }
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
