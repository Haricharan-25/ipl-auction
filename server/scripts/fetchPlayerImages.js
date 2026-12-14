import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLAYERS_PATH = path.join(__dirname, '..', 'data', 'players.json');

const USER_AGENT = 'IPLAuctionGame/1.0 (https://github.com/ipl-auction-game)';
const REQUEST_DELAY_MS = 200;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJsonWithRetry(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json'
        }
      });

      if (res.status === 429) {
        const retryAfter = res.headers.get('retry-after');
        const waitMs = retryAfter ? Math.max(1000, Number(retryAfter) * 1000 || 3000) : 3000;
        console.warn(`Rate limited (429). Waiting ${waitMs}ms...`);
        await sleep(waitMs);
        continue;
      }

      if (res.status === 404) {
        return { status: 404, data: null };
      }

      if (!res.ok) {
        return { status: res.status, data: null };
      }

      const data = await res.json();
      return { status: res.status, data };
    } catch (err) {
      if (attempt === 2) throw err;
      await sleep(500 * (attempt + 1));
    }
  }
  return { status: 429, data: null };
}

async function fetchSummary(title) {
  const slug = title.trim().replace(/\s+/g, '_');
  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(slug)}`;
  return fetchJsonWithRetry(url);
}

async function searchCricketerThumbnail(playerName) {
  const url =
    `https://en.wikipedia.org/w/api.php?action=query&generator=search` +
    `&gsrsearch=${encodeURIComponent(`${playerName} cricketer`)}` +
    `&gsrlimit=3&prop=pageimages&piprop=thumbnail&pithumbsize=400&format=json`;
  const res = await fetchJsonWithRetry(url);
  const pages = res.data?.query?.pages;
  if (!pages) return null;

  const list = Object.values(pages).sort((a, b) => (a.index || 99) - (b.index || 99));
  const match = list.find((p) => p.thumbnail?.source);
  return match?.thumbnail?.source || null;
}

async function resolvePlayerImage(playerName) {
  // 1. Exact name lookup
  const first = await fetchSummary(playerName);
  const firstThumb = first.data?.thumbnail?.source;
  const isDisambig = first.data?.type === 'disambiguation';

  if (first.status !== 404 && !isDisambig && firstThumb) {
    return firstThumb;
  }

  await sleep(REQUEST_DELAY_MS);

  // 2. Retry with "(cricketer)" suffix
  const retry = await fetchSummary(`${playerName} (cricketer)`);
  const retryThumb = retry.data?.thumbnail?.source;
  if (retry.status !== 404 && retry.data?.type !== 'disambiguation' && retryThumb) {
    return retryThumb;
  }

  await sleep(REQUEST_DELAY_MS);

  // 3. Fallback search for qualifiers like "(cricketer, born 2000)" or "(South African cricketer)"
  return searchCricketerThumbnail(playerName);
}

async function main() {
  const force = process.argv.includes('--force');
  const retryMissing = process.argv.includes('--retry-missing');
  const players = JSON.parse(fs.readFileSync(PLAYERS_PATH, 'utf-8'));

  let fetchedNow = 0;
  let skipped = 0;

  for (let i = 0; i < players.length; i++) {
    const player = players[i];
    const shouldSkip =
      !force && (retryMissing ? Boolean(player.imageUrl) : player.imageUrl !== undefined);

    if (shouldSkip) {
      skipped++;
      continue;
    }

    try {
      const imageUrl = await resolvePlayerImage(player.name);
      player.imageUrl = imageUrl;
      if (imageUrl) fetchedNow++;
      const tag = imageUrl ? 'OK' : 'MISS';
      console.log(`[${i + 1}/${players.length}] ${tag} - ${player.name}`);
    } catch (err) {
      player.imageUrl = null;
      console.warn(`[${i + 1}/${players.length}] ERR - ${player.name}: ${err.message}`);
    }

    await sleep(REQUEST_DELAY_MS);
  }

  fs.writeFileSync(PLAYERS_PATH, `${JSON.stringify(players, null, 2)}\n`, 'utf-8');

  const withImages = players.filter((p) => Boolean(p.imageUrl)).length;
  const missing = players.filter((p) => !p.imageUrl).map((p) => p.name);

  console.log('');
  console.log(
    `Fetched ${withImages} / ${players.length} player images (new: ${fetchedNow}, skipped: ${skipped}).`
  );
  console.log(`Missing (${missing.length}): ${JSON.stringify(missing)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
