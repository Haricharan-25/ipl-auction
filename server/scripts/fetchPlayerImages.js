import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLAYERS_PATH = path.join(__dirname, '..', 'data', 'players.json');
const AUDIT_HTML_PATH = path.join(__dirname, 'image-audit.html');

const USER_AGENT = 'IPLAuctionGame/1.0 (https://github.com/ipl-auction-game)';
const REQUEST_DELAY_MS = 200;

/**
 * Hand-picked overrides preserved even when running with `--force`.
 * Value can be a direct image URL (https://... or /players/...) OR an exact Wikipedia page title.
 */
export const MANUAL_OVERRIDES = {
  // Example:
  // 'Virat Kohli': 'Virat_Kohli',
  // 'Heinrich Klaasen': 'https://example.com/klaasen.png'
};

const CRICKET_KEYWORD_RE =
  /\b(cricketer|cricket|ipl|indian premier league|batsman|batter|bowler|wicket-keeper|wicketkeeper|all-rounder)\b/i;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function isCricketerPage(summaryData) {
  if (!summaryData || summaryData.type === 'disambiguation') return false;
  const combined = `${summaryData.description || ''} ${summaryData.extract || ''}`.toLowerCase();
  return CRICKET_KEYWORD_RE.test(combined);
}

function matchesPlayerIdentity(playerName, summaryData) {
  const normalizedTitle = (summaryData.title || '')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ');
  const tokens = playerName
    .toLowerCase()
    .split(/[\s-]+/)
    .map((t) => t.replace(/[^a-z]/g, ''))
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return true;
  // Require every name token to appear in the Wikipedia page title (or spaceless title for initials like K L Rahul)
  const spacelessTitle = normalizedTitle.replace(/\s+/g, '');
  return tokens.every((t) => normalizedTitle.includes(t) || spacelessTitle.includes(t));
}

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
  const slug = title.trim().replace(/ /g, '_');
  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(slug)}`;
  return fetchJsonWithRetry(url);
}

async function resolveFromSearch(playerName) {
  const searchUrl =
    `https://en.wikipedia.org/w/api.php?action=query&list=search` +
    `&srsearch=${encodeURIComponent(`${playerName} cricketer`)}` +
    `&srlimit=3&format=json`;

  const searchRes = await fetchJsonWithRetry(searchUrl);
  const hits = searchRes.data?.query?.search || [];

  for (const hit of hits) {
    if (!hit?.title) continue;
    await sleep(REQUEST_DELAY_MS);
    const summaryRes = await fetchSummary(hit.title);
    const data = summaryRes.data;
    if (
      summaryRes.status !== 404 &&
      isCricketerPage(data) &&
      matchesPlayerIdentity(playerName, data) &&
      data?.thumbnail?.source
    ) {
      return { url: data.thumbnail.source, source: `search:${hit.title}` };
    }
  }

  return { url: null, source: 'missing' };
}

async function resolvePlayerImage(playerName) {
  // 0. Manual overrides always take precedence (even on --force)
  const override = MANUAL_OVERRIDES[playerName];
  if (override) {
    if (/^(https?:\/\/|\/)/i.test(override)) {
      return { url: override, source: 'override-url' };
    }
    const ovRes = await fetchSummary(override);
    if (ovRes.status !== 404 && ovRes.data?.thumbnail?.source) {
      return { url: ovRes.data.thumbnail.source, source: `override-wiki:${override}` };
    }
  }

  // 1. Direct Lookup
  const directRes = await fetchSummary(playerName);
  if (
    directRes.status !== 404 &&
    isCricketerPage(directRes.data) &&
    directRes.data?.thumbnail?.source
  ) {
    return { url: directRes.data.thumbnail.source, source: 'direct' };
  }

  await sleep(REQUEST_DELAY_MS);

  // 2. Disambiguation Lookup: "${name}_(cricketer)"
  const disambigRes = await fetchSummary(`${playerName} (cricketer)`);
  if (
    disambigRes.status !== 404 &&
    isCricketerPage(disambigRes.data) &&
    disambigRes.data?.thumbnail?.source
  ) {
    return { url: disambigRes.data.thumbnail.source, source: 'disambig' };
  }

  await sleep(REQUEST_DELAY_MS);

  // 3. Wikipedia Search API Fallback (top 3 titles verified via summary + isCricketerPage)
  return resolveFromSearch(playerName);
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function generateAuditHtml(players) {
  const withImages = players.filter((p) => Boolean(p.imageUrl)).length;
  const missingCount = players.length - withImages;

  const cardsHtml = players
    .map((p) => {
      const hasImg = Boolean(p.imageUrl);
      const badgeColor =
        p.role === 'BAT'
          ? '#f59e0b'
          : p.role === 'BOWL'
          ? '#f43f5e'
          : p.role === 'AR'
          ? '#10b981'
          : '#06b6d4';

      return `
      <div class="card ${hasImg ? 'has-img' : 'is-missing'}" data-status="${hasImg ? 'ok' : 'missing'}">
        <div class="thumb-wrap" style="border-color: ${badgeColor}">
          ${
            hasImg
              ? `<img src="${escapeHtml(p.imageUrl)}" alt="${escapeHtml(p.name)}" referrerpolicy="no-referrer" loading="lazy" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" />
                 <div class="missing-badge" style="display:none;">LOAD ERR</div>`
              : `<div class="missing-badge">MISSING</div>`
          }
        </div>
        <div class="meta">
          <div class="top-row">
            <span class="id">${escapeHtml(p.id)}</span>
            <span class="role" style="color:${badgeColor}; border-color:${badgeColor}55">${escapeHtml(p.role)}</span>
          </div>
          <div class="name">${escapeHtml(p.name)}</div>
          <div class="sub">${escapeHtml(p.country)} • ${escapeHtml(p.set)}</div>
        </div>
      </div>`;
    })
    .join('\n');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>IPL Auction — Player Image Audit (${withImages}/${players.length})</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 24px; background: #070b14; color: #e2e8f0; font-family: system-ui, -apple-system, sans-serif; }
    header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 24px; padding-bottom: 16px; border-bottom: 1px solid #1e293b; }
    h1 { margin: 0; font-size: 22px; }
    .stats { font-size: 14px; color: #94a3b8; margin-top: 4px; }
    .stats strong { color: #fbbf24; }
    .filters { display: flex; gap: 8px; }
    .filters button { background: #1e293b; color: #e2e8f0; border: 1px solid #334155; border-radius: 8px; padding: 8px 14px; font-weight: 600; cursor: pointer; }
    .filters button.active { background: #f59e0b; color: #0f172a; border-color: #f59e0b; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(175px, 1fr)); gap: 14px; }
    .card { background: #0f172a; border: 1px solid #1e293b; border-radius: 14px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
    .card.is-missing { border-color: rgba(244, 63, 94, 0.35); }
    .thumb-wrap { width: 100%; aspect-ratio: 3 / 4; border-radius: 10px; overflow: hidden; border: 2px solid #334155; background: #020617; display: flex; align-items: center; justify-content: center; }
    .thumb-wrap img { width: 100%; height: 100%; object-fit: cover; object-position: top; }
    .missing-badge { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: rgba(136, 19, 55, 0.35); color: #fda4af; font-weight: 800; font-size: 13px; letter-spacing: 0.08em; }
    .top-row { display: flex; justify-content: space-between; align-items: center; font-size: 11px; margin-bottom: 4px; }
    .id { font-family: monospace; color: #64748b; }
    .role { font-weight: 700; border: 1px solid; border-radius: 5px; padding: 1px 6px; font-size: 10px; }
    .name { font-weight: 700; font-size: 14px; color: #f8fafc; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sub { font-size: 11px; color: #94a3b8; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>IPL Auction — Player Photo Audit</h1>
      <div class="stats">Populated: <strong>${withImages}</strong> / ${players.length} • Missing: <strong>${missingCount}</strong></div>
    </div>
    <div class="filters">
      <button class="active" onclick="filterCards('all', this)">All (${players.length})</button>
      <button onclick="filterCards('ok', this)">Has Photo (${withImages})</button>
      <button onclick="filterCards('missing', this)">Missing (${missingCount})</button>
    </div>
  </header>
  <div class="grid">
    ${cardsHtml}
  </div>
  <script>
    function filterCards(mode, btn) {
      document.querySelectorAll('.filters button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.querySelectorAll('.card').forEach(c => {
        const s = c.getAttribute('data-status');
        c.style.display = (mode === 'all' || mode === s) ? 'flex' : 'none';
      });
    }
  </script>
</body>
</html>`;

  fs.writeFileSync(AUDIT_HTML_PATH, html, 'utf-8');
  console.log(`Generated visual audit file: ${AUDIT_HTML_PATH}`);
}

async function main() {
  const force = process.argv.includes('--force');
  const retryMissing = process.argv.includes('--retry-missing');
  const players = JSON.parse(fs.readFileSync(PLAYERS_PATH, 'utf-8'));

  let fetchedNow = 0;
  let skipped = 0;

  for (let i = 0; i < players.length; i++) {
    const player = players[i];
    const hasOverride = Boolean(MANUAL_OVERRIDES[player.name]);
    const shouldSkip =
      !force &&
      !hasOverride &&
      (retryMissing ? Boolean(player.imageUrl) : player.imageUrl !== undefined);

    if (shouldSkip) {
      skipped++;
      continue;
    }

    try {
      const { url, source } = await resolvePlayerImage(player.name);
      player.imageUrl = url;
      if (url) fetchedNow++;
      const tag = url ? `OK (${source})` : 'MISS';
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

  generateAuditHtml(players);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
