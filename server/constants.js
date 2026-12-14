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
export const PLAYING_XI_TIMER_SECONDS = 90;

export const ROOM_PHASES = {
  LOBBY: 'LOBBY',
  AUCTION: 'AUCTION',
  ACCELERATED: 'ACCELERATED',
  PLAYING_XI: 'PLAYING_XI',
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
