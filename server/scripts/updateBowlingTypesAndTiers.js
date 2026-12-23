import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const playersPath = path.join(__dirname, '..', 'data', 'players.json');

const PACE_NAMES = [
  'Jasprit Bumrah', 'Pat Cummins', 'Mitchell Starc', 'Arshdeep Singh', 'Mohammed Shami',
  'Mohammed Siraj', 'Trent Boult', 'Kagiso Rabada', 'Jofra Archer', 'Josh Hazlewood',
  'Matheesha Pathirana', 'Bhuvneshwar Kumar', 'T Natarajan', 'Harshal Patel', 'Prasidh Krishna',
  'Avesh Khan', 'Khaleel Ahmed', 'Mukesh Kumar', 'Deepak Chahar', 'Harshit Rana',
  'Mayank Yadav', 'Anrich Nortje', 'Mark Wood', 'Lockie Ferguson', 'Mustafizur Rahman',
  'Sandeep Sharma', 'Tushar Deshpande', 'Mohit Sharma', 'Nathan Ellis', 'Akash Deep',
  'Yash Dayal', 'Vaibhav Arora', 'Akash Madhwal', 'Mohsin Khan', 'Rasikh Salam',
  'Simarjeet Singh', 'Yash Thakur', 'Vyshak Vijaykumar',
  'Hardik Pandya', 'Andre Russell', 'Sam Curran', 'Cameron Green', 'Marcus Stoinis',
  'Mitchell Marsh', 'Nitish Kumar Reddy', 'Marco Jansen', 'Shardul Thakur', 'Romario Shepherd',
  'Azmatullah Omarzai', 'Ben Stokes', 'Ramandeep Singh', 'Anshul Kamboj'
];

const SPIN_NAMES = [
  'Rashid Khan', 'Kuldeep Yadav', 'Yuzvendra Chahal', 'Varun Chakaravarthy', 'Ravi Bishnoi',
  'Noor Ahmad', 'Maheesh Theekshana', 'Adam Zampa', 'Suyash Sharma', 'Manav Suthar',
  'Sai Kishore', 'Digvesh Rathi',
  'Ravindra Jadeja', 'Sunil Narine', 'Axar Patel', 'Liam Livingstone', 'Glenn Maxwell',
  'Washington Sundar', 'Ravichandran Ashwin', 'Krunal Pandya', 'Riyan Parag', 'Wanindu Hasaranga',
  'Will Jacks', 'Moeen Ali', 'Mitchell Santner', 'Rachin Ravindra', 'Rahul Tewatia',
  'Shahbaz Ahmed', 'Jacob Bethell', 'Glenn Phillips', 'Harpreet Brar', 'Naman Dhir',
  'Vipraj Nigam', 'Swapnil Singh'
];

const RETIERS = {
  'vaibhav suryavanshi': { set: 'Batters', basePrice: 100 },
  'priyansh arya': { set: 'Batters', basePrice: 100 },
  'anshul kamboj': { set: 'All-Rounders', basePrice: 75 }
};

const SET_ORDER = [
  'Marquee',
  'Batters',
  'Bowlers',
  'All-Rounders',
  'Wicketkeepers',
  'Uncapped / Budget'
];

const norm = (s) => String(s || '').trim().toLowerCase();
const paceSet = new Set(PACE_NAMES.map(norm));
const spinSet = new Set(SPIN_NAMES.map(norm));

const players = JSON.parse(fs.readFileSync(playersPath, 'utf-8'));
if (players.length !== 152) {
  throw new Error(`Expected 152 players, got ${players.length}`);
}

const matchedPace = new Set();
const matchedSpin = new Set();
const retiered = [];

for (const p of players) {
  const key = norm(p.name);
  if (paceSet.has(key)) {
    p.bowlingType = 'PACE';
    matchedPace.add(key);
  } else if (spinSet.has(key)) {
    p.bowlingType = 'SPIN';
    matchedSpin.add(key);
  } else {
    p.bowlingType = null;
  }

  if (RETIERS[key]) {
    p.set = RETIERS[key].set;
    p.basePrice = RETIERS[key].basePrice;
    retiered.push(`${p.name} -> ${p.set} (${p.basePrice}L)`);
  }
}

const missingPace = PACE_NAMES.filter((n) => !matchedPace.has(norm(n)));
const missingSpin = SPIN_NAMES.filter((n) => !matchedSpin.has(norm(n)));
if (missingPace.length || missingSpin.length) {
  console.error('Missing PACE:', missingPace);
  console.error('Missing SPIN:', missingSpin);
  process.exit(1);
}

// Re-sort stably by canonical set order
const indexed = players.map((p, origIdx) => ({ p, origIdx }));
indexed.sort((a, b) => {
  const sa = SET_ORDER.indexOf(a.p.set);
  const sb = SET_ORDER.indexOf(b.p.set);
  if (sa !== sb) return sa - sb;
  return a.origIdx - b.origIdx;
});

const finalPlayers = indexed.map(({ p }, idx) => ({
  ...p,
  id: `p${String(idx + 1).padStart(3, '0')}`
}));

const counts = { PACE: 0, SPIN: 0, null: 0 };
for (const p of finalPlayers) {
  counts[p.bowlingType === null ? 'null' : p.bowlingType] += 1;
}

fs.writeFileSync(playersPath, JSON.stringify(finalPlayers, null, 2) + '\n', 'utf-8');
console.log('Re-tiered:', retiered.join(', '));
console.log('Counts:', counts, 'Total:', finalPlayers.length);
console.log('Missing thumbnails:', finalPlayers.filter((p) => !p.imageUrl).length);
