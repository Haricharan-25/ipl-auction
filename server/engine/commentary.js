/**
 * Dynamic T20 Ball-by-Ball Broadcast Commentary Engine
 * Zero external APIs — 70+ varied IPL-style templates with anti-repeat tracking.
 */

const TEMPLATES = {
  DOT: [
    'No run! Tight line from {bowler}, {batter} defends back down the pitch.',
    'Beat the outside edge! Cracker from {bowler}, {batter} smiles nervously.',
    'Straight to cover, no single on offer. Dot ball pressure builds.',
    'Good length on off stump, {batter} taps it gently to mid-off.',
    'Dug in short! {batter} sways out of the way cleanly.',
    'Fired into the blockhole by {bowler} — jammed out for no run.'
  ],
  SINGLE: [
    '{batter} nudges it into the gap at mid-wicket for a quick single.',
    'Smart cricket! Soft hands from {batter} to rotate strike.',
    'Tucked off the hips to square leg — easy one taken.',
    'Driven down the ground to long-on for just a single.',
    'Sharp running! {batter} pushes into cover and steals the strike.'
  ],
  DOUBLE: [
    'Great placement! {batter} works it past mid-wicket and rushes back for two.',
    'Driven wide of deep extra cover — hard running yields a brace.',
    'Spliced into the empty pocket on the leg side for a comfortable couple.',
    'Good hustle between the wickets from {batter} to turn one into two!'
  ],
  TRIPLE: [
    'Pierced the deep gap! Excellent chase at the rope saves one, they run three.',
    'Timed sweetly through extra cover — frantic dive stops the boundary, 3 taken!',
    'Swept fine past short fine leg — sprint back gives {batter} three runs.'
  ],
  FOUR: [
    'CRACKING SHOT! {batter} leans into a glorious cover drive for FOUR!',
    'Too short from {bowler} and punished! Pulled fiercely to the mid-wicket fence.',
    'Pierces the infield like a laser! {batter} races away to the boundary.',
    'Delicate late cut past short third man — FOUR more for {team}!',
    'Full toss dealt with ruthlessly! Slammed straight down the ground for FOUR.',
    'Swept behind square with total control — races to the ropes!'
  ],
  SIX: [
    'MASSIVE! {batter} launches {bowler} way over long-on — THAT IS HUGE!',
    'INTO THE SECOND TIER! Clean swing of the bat, effortless SIX from {batter}!',
    'Picked the slower ball early and dispatched it deep into the crowd!',
    'Stand and deliver! {batter} deposits {bowler} straight back over the sightscreen!',
    'Maximum! Crisp sound off the sweet spot — the stadium erupts!',
    'Slogged over cow corner with brutal power — six runs all the way!'
  ],
  WICKET_BOWLED: [
    'TIMBER! {bowler} shatters the stumps! {batter} has to walk back!',
    'CLEANED HIM UP! Right through the gate — off stump cartwheels back!',
    'Castled! Unplayable yorker from {bowler} leaves {batter} rooted to the crease.'
  ],
  WICKET_CAUGHT: [
    'IN THE AIR… TAKEN! {batter} holes out to deep mid-wicket off {bowler}!',
    'Edged and gone! Sharp catch behind the wicket as {bowler} strikes!',
    'Mistimed loft! Straight down the throat of long-off — huge wicket for {bowler}!',
    'Slower ball does the trick! {batter} spoons it straight up and it is held safely.'
  ],
  WICKET_LBW: [
    'Trapped dead in front! Huge appeal from {bowler} and the finger goes UP!',
    'Rapped right on the front pad — {batter} misses the flick and is given LBW!',
    'Nip-backer beats the inside edge! Loud shout, umpire raises the finger!'
  ],
  WICKET_RUNOUT: [
    'DIRECT HIT! Mix-up in the middle and {batter} is well short of the crease!',
    'Disaster! Hesitation costs {batter} their wicket — brilliant throw from the deep!',
    'Risky single attempted and paid the ultimate price! Run out!'
  ],
  WICKET_STUMPED: [
    'GOT HIM! {batter} charges down, beaten in the flight and stumped in a flash!',
    'Lightning glovework! {batter} drags the back foot out — gone stumped!',
    'Drifted past the outside edge — keeper whips off the bails before {batter} returns!'
  ],
  CLUTCH_BAT: [
    '🔥 CLUTCH OVER! {batter} shifts into beast mode in the death overs!',
    '🔥 CLUTCH OVER! {batter} tees off with the match on the line!',
    '🔥 CLUTCH OVER! Pressure? What pressure! {batter} targets the short boundary!'
  ],
  CLUTCH_BOWL: [
    '🎯 YORKER SPECIALIST! {bowler} nails the blockhole under extreme pressure!',
    '🎯 YORKER SPECIALIST! Pinpoint death bowling from {bowler} — batters cannot get underneath it!',
    '🎯 YORKER SPECIALIST! {bowler} swings momentum right back with ice-cold execution!'
  ],
  LHB_RHB_BOOST: [
    '⚡ LHB–RHB combo at the crease — throwing {bowler} off their line and length!',
    '⚡ Left-right pairing forcing constant field adjustments (+5% batting edge)!'
  ],
  FIFTY: [
    '🎉 HALF-CENTURY! {batter} raises the bat for a classy 50 for {team}!',
    '🎉 What a knock! {batter} brings up a pivotal T20 fifty under the lights!'
  ],
  CENTURY: [
    '👑 HUNDRED! A monumental IPL century from {batter} — take a bow!',
    '👑 Unbelievable innings! {batter} smashes a breathtaking ton for {team}!'
  ],
  DUCK: [
    '🦆 Oh dear! {batter} departs for a golden duck — silenced the dugout!',
    '🦆 Back to the pavilion without troubling the scorers! Brutal start for {batter}.'
  ],
  HAT_TRICK: [
    '🎩 HAT-TRICK! {bowler} makes history with THREE wickets in THREE balls!',
    '🎩 Absolute scenes! {bowler} completes an unforgettable T20 hat-trick!'
  ],
  DRS_OUT: [
    '🔴 DRS CONFIRMED: Three reds! {batter} must walk — {team} loses a review!',
    '🔴 Hawk-Eye agrees with the umpire! OUT stands and a review is burned.'
  ],
  DRS_NOT_OUT: [
    '🟢 OVERTURNED! DRS saves {batter}! Crucial reversal — review retained!',
    '🟢 Brilliant review! Replays clear {batter} cleanly, back on strike they go!'
  ],
  DRS_UMPIRES_CALL: [
    '🟡 UMPIRE’S CALL! Marginal clipping — {batter} stays OUT, but {team} keeps the review!',
    '🟡 So close! Too tight to overturn — OUT stands with review retained!'
  ],
  DEW_ACTIVE: [
    '💧 Heavy dew has settled across the outfield — the ball is skidding onto the bat!',
    '💧 Wet outfield alert! Bowlers struggling to grip as chasing side eyes the target.'
  ],
  SPIN_DETERIORATION: [
    '🏜️ Dry surface biting sharply — spinners getting big turn and extra bounce!',
    '🏜️ Pitch deteriorating in Innings 2! Gripping track favors the slow bowlers.'
  ],
  BALL_CHANGED: [
    '🏐 BALL CHANGED! Umpires swap the soaked ball for a drier replacement — dew impact halved!',
    '🏐 Fresh drier ball in play! Relief for {bowler} and the fielding unit.'
  ],
  MOMENTUM_SURGE_BAT: [
    '🔥 ON FIRE! {batter} is tearing the attack apart — unstoppable momentum surge!',
    '🔥 Back-to-back boundaries! {batter} unleashes a fiery Momentum Surge!'
  ],
  MOMENTUM_SURGE_BOWL: [
    '🔥 ON FIRE! {bowler} is steaming in with pure venom after that strike!',
    '🔥 Momentum Surge! {bowler} smells blood and cranks up the intensity!'
  ],
  FRUSTRATED: [
    '😤 Frustrated after three dots, {batter} swings hard and loses shape!',
    '😤 Dot-ball pressure boils over — {batter} takes a rash gamble against {bowler}!'
  ],
  ICE_IN_VEINS: [
    '❄️ Ice in his veins! {batter} absorbs the pressure with ice-cold composure!',
    '❄️ Total calm under fire! {batter} plays the situation like a grandmaster!'
  ],
  ICE_IN_VEINS_BOWL: [
    '❄️ Ice in his veins! {bowler} hits his mark effortlessly under extreme pressure!',
    '❄️ Nerve of steel! {bowler} keeps it ice-cool when the game is on the line!'
  ],
  GAME_READ_BAT: [
    '🧠 Game Read unlocked! {batter} has decoded the attack and works the gaps!',
    '🧠 Chess match! {batter} anticipates the plan and manipulates the field!'
  ],
  GAME_READ_BOWL: [
    '🧠 Game Read active! {bowler} spots the trigger early and adjusts the line!',
    '🧠 Calculated mastery! {bowler} out-thinks the matchup with subtle variations!'
  ]
};

const lastUsedIndex = new Map();

function pickTemplate(category) {
  const list = TEMPLATES[category] || TEMPLATES.DOT;
  if (list.length === 1) return list[0];
  const prevIdx = lastUsedIndex.get(category);
  let idx = Math.floor(Math.random() * list.length);
  if (idx === prevIdx) {
    idx = (idx + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
  }
  lastUsedIndex.set(category, idx);
  return list[idx];
}

export function getCommentary(eventType, context = {}) {
  const category = TEMPLATES[eventType] ? eventType : 'DOT';
  const raw = pickTemplate(category);
  return raw
    .replace(/\{batter\}/g, context.batter ?? 'The batter')
    .replace(/\{bowler\}/g, context.bowler ?? 'The bowler')
    .replace(/\{runs\}/g, String(context.runs ?? 0))
    .replace(/\{overBall\}/g, context.overBall ?? '')
    .replace(/\{rrr\}/g, context.rrr !== null && context.rrr !== undefined ? String(context.rrr) : '')
    .replace(/\{team\}/g, context.team ?? 'the batting side')
    .replace(/\{stance\}/g, context.stance ?? 'BALANCED')
    .replace(/\{overNo\}/g, String(context.overNo ?? ''));
}

export function getTotalTemplateCount() {
  return Object.values(TEMPLATES).reduce((sum, arr) => sum + arr.length, 0);
}
