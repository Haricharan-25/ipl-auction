import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLAYERS_PATH = path.join(__dirname, '..', 'data', 'players.json');

const USER_AGENT = 'IPLAuctionGame/1.0 (https://github.com/Haricharan-25/ipl-auction)';
const DELAY_MS = 180;

const PRIORITY_NAMES = new Set([
  'Heinrich Klaasen', 'Nicholas Pooran', 'Matheesha Pathirana', 'Varun Chakaravarthy',
  'Abhishek Sharma', 'Sai Sudharsan', 'Rajat Patidar',
  'Ben Stokes', 'Glenn Phillips', 'Nathan Ellis', 'Dewald Brevis',
  'Shahrukh Khan', 'Akash Deep', 'Nitish Kumar Reddy', 'Vaibhav Suryavanshi'
]);

const CRICKET_RE = /\b(cricketer|cricket|ipl|indian premier league|batsman|batter|bowler|wicket-?keeper|all-?rounder)\b/i;
const BAD_IMG_RE = /(flag|logo|icon|map|signature|autograph|trophy|stadium|ground|pitch|svg|bat_and_ball|jersey)/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function normTokens(name) {
  return String(name || '')
    .toLowerCase()
    .split(/[\s-]+/)
    .map((t) => t.replace(/[^a-z]/g, ''))
    .filter((t) => t.length >= 2);
}

function titleMatchesPlayer(playerName, title) {
  const low = String(title || '').toLowerCase().replace(/\./g, '');
  const spaceless = low.replace(/[\s_-]+/g, '');
  const tokens = normTokens(playerName);
  return tokens.length > 0 && tokens.every((t) => low.includes(t) || spaceless.includes(t));
}

async function fetchJson(url) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000)
    });
    if (res.status === 429) {
      await sleep(2500);
      const retry = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(8000)
      });
      if (!retry.ok) return null;
      return retry.json();
    }
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

async function tryWikipediaSummary(slug) {
  const data = await fetchJson(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(slug.replace(/ /g, '_'))}`
  );
  if (!data || data.type === 'disambiguation') return null;
  const text = `${data.description || ''} ${data.extract || ''}`;
  if (!CRICKET_RE.test(text)) return null;
  const thumb = data.thumbnail?.source;
  if (!thumb || BAD_IMG_RE.test(thumb)) return null;
  return { url: thumb, source: `wiki:${data.title}` };
}

async function tryWikipediaSearch(name) {
  const url =
    `https://en.wikipedia.org/w/api.php?action=query&list=search` +
    `&srsearch=${encodeURIComponent(name + ' cricketer')}&srlimit=3&format=json`;
  const data = await fetchJson(url);
  for (const hit of data?.query?.search || []) {
    if (!hit?.title || !titleMatchesPlayer(name, hit.title)) continue;
    await sleep(DELAY_MS);
    const res = await tryWikipediaSummary(hit.title);
    if (res) return res;
  }
  return null;
}

async function tryWikimediaCommons(name) {
  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search` +
    `&gsrnamespace=6&gsrsearch=${encodeURIComponent(name + ' cricketer')}` +
    `&gsrlimit=6&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=320&format=json`;
  const data = await fetchJson(url);
  const pages = Object.values(data?.query?.pages || {});
  // Prefer jpg/png portraits matching the player's name tokens
  const candidates = pages
    .map((pg) => {
      const info = pg.imageinfo?.[0];
      return {
        title: pg.title || '',
        mime: info?.mime || '',
        thumbUrl: info?.thumburl || info?.url || '',
        w: info?.width || 0,
        h: info?.height || 0
      };
    })
    .filter(
      (c) =>
        (c.mime === 'image/jpeg' || c.mime === 'image/png' || c.mime === 'image/webp') &&
        c.thumbUrl &&
        !BAD_IMG_RE.test(c.title) &&
        !BAD_IMG_RE.test(c.thumbUrl) &&
        titleMatchesPlayer(name, c.title) &&
        c.w >= 160 &&
        c.h >= 160
    );

  // Prefer portrait-ish or square photos
  candidates.sort((a, b) => {
    const aScore = a.h >= a.w * 0.85 ? 1 : 0;
    const bScore = b.h >= b.w * 0.85 ? 1 : 0;
    return bScore - aScore || b.w * b.h - a.w * a.h;
  });

  if (candidates.length > 0) {
    return { url: candidates[0].thumbUrl, source: `commons:${candidates[0].title}` };
  }
  return null;
}

async function main() {
  const players = JSON.parse(fs.readFileSync(PLAYERS_PATH, 'utf-8'));
  const missing = players
    .filter((p) => !p.imageUrl)
    .sort((a, b) => {
      const ap = PRIORITY_NAMES.has(a.name) ? 0 : 1;
      const bp = PRIORITY_NAMES.has(b.name) ? 0 : 1;
      if (ap !== bp) return ap - bp;
      return (b.ratings?.overall || 0) - (a.ratings?.overall || 0);
    });

  console.log(`Checking ${missing.length} players missing thumbnails...`);
  let fetched = 0;
  const stillMissing = [];

  for (const p of missing) {
    let found = await tryWikipediaSummary(p.name);
    if (!found) {
      await sleep(DELAY_MS);
      found = await tryWikipediaSummary(`${p.name} (cricketer)`);
    }
    if (!found) {
      await sleep(DELAY_MS);
      found = await tryWikipediaSearch(p.name);
    }
    if (!found) {
      await sleep(DELAY_MS);
      found = await tryWikimediaCommons(p.name);
    }

    if (found?.url) {
      p.imageUrl = found.url;
      fetched += 1;
      console.log(`  [+] ${p.name} -> ${found.source}`);
    } else {
      stillMissing.push(p.name);
      console.log(`  [-] ${p.name} (kept null)`);
    }
    await sleep(DELAY_MS);
  }

  fs.writeFileSync(PLAYERS_PATH, JSON.stringify(players, null, 2) + '\n', 'utf-8');
  const totalWithImg = players.filter((p) => Boolean(p.imageUrl)).length;
  console.log(
    `\nDone! Added ${fetched} new thumbnails. Total with images: ${totalWithImg}/${players.length}. Still null: ${stillMissing.length}`
  );
  if (stillMissing.length > 0) {
    console.log('Still null:', stillMissing.join(', '));
  }
}

main();
