/**
 * 从 BinderPage 公开模板接口拉取已发布模板，
 * 落盘 data/templates.json 并生成对齐 awesome 规范的 README.md。
 *
 * 用法：
 *   node scripts/generate-readme.mjs
 *   node scripts/generate-readme.mjs --from-file data/templates.json
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_PATH = path.join(ROOT_DIR, 'data', 'templates.json');
const README_PATH = path.join(ROOT_DIR, 'README.md');

const SITE_URL = 'https://binderpage.com';
const GALLERY_URL = `${SITE_URL}/binder-templates`;
const DEFAULT_API_URL =
  process.env.BINDERPAGE_API_URL ||
  new URL('/api/templates?limit=500', SITE_URL).toString();
const FEATURED_LIMIT = 6;

function parseArgs(argv) {
  const args = { api: DEFAULT_API_URL, fromFile: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--api' && argv[i + 1]) {
      args.api = argv[++i];
    } else if (argv[i] === '--from-file' && argv[i + 1]) {
      args.fromFile = path.resolve(ROOT_DIR, argv[++i]);
    }
  }
  return args;
}

function escapeMd(text) {
  return String(text ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim();
}

function escapeHtmlAttr(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatDate(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function formatTimestamp(iso) {
  const date = iso ? new Date(iso) : new Date();
  return date.toLocaleString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
  });
}

function gridLabel(tpl) {
  return `${tpl.cols}×${tpl.rows}`;
}

function gridAnchor(grid) {
  return `grid-${String(grid).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

function renderTemplateBlock(tpl, index, { featured = false } = {}) {
  const title = escapeMd(tpl.title || 'Untitled Binder Page');
  const grid = gridLabel(tpl);
  const cards = Array.isArray(tpl.cards) ? tpl.cards : [];
  const cardCount =
    typeof tpl.cardCount === 'number' ? tpl.cardCount : cards.length;
  const pageUrl = tpl.url || `${SITE_URL}/binder-template/${tpl.id}`;

  const tags = [`\`${grid}\``, `\`${cardCount} cards\``];
  if (featured) {
    tags.push('`Featured`');
  }

  const lines = [];
  lines.push(`### No. ${index}: ${title}`);
  lines.push('');
  lines.push(tags.join(' '));
  lines.push('');

  if (tpl.cover) {
    lines.push('#### Preview');
    lines.push('');
    lines.push(
      `<a href="${escapeHtmlAttr(pageUrl)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtmlAttr(tpl.cover)}" alt="${escapeHtmlAttr(title)}" width="360" /></a>`
    );
    lines.push('');
  }

  if (cards.length > 0) {
    lines.push('<details>');
    lines.push(
      `<summary><strong>Cards in this Layout (${cards.length})</strong></summary>`
    );
    lines.push('');
    lines.push('| Slot | Card | Set | # | Rarity |');
    lines.push('| :--- | :--- | :--- | :--- | :--- |');
    for (const card of cards) {
      const slot =
        card.w > 1 || card.h > 1
          ? `R${card.y + 1}C${card.x + 1} (${card.w}×${card.h})`
          : `R${card.y + 1}C${card.x + 1}`;
      const name = escapeMd(card.name || 'Custom image');
      const setName = escapeMd(card.setName || '—');
      const num = escapeMd(card.number || '—');
      const rarity = escapeMd(card.rarity || '—');
      lines.push(`| ${slot} | ${name} | ${setName} | ${num} | ${rarity} |`);
    }
    lines.push('');
    lines.push('</details>');
    lines.push('');
  }

  lines.push('#### Details');
  lines.push('');
  const metaParts = [
    `**Grid:** ${grid}`,
    `**Cards:** ${cardCount}`,
    `**Published:** ${formatDate(tpl.publishedAt || tpl.updatedAt)}`,
  ];
  if (tpl.sourceUrl) {
    metaParts.push(`**Source:** [Original Post](${tpl.sourceUrl})`);
  }
  lines.push(`- ${metaParts.join(' · ')}`);
  lines.push('');
  lines.push(`**[Open & Use This Template on BinderPage →](${pageUrl})**`);
  lines.push('');
  return lines.join('\n');
}

function buildReadme(payload) {
  const templates = Array.isArray(payload.templates) ? payload.templates : [];
  const generatedAt = payload.generatedAt || new Date().toISOString();

  // 按网格统计分布，方便顶部快速导航。
  const gridMap = new Map();
  for (const tpl of templates) {
    const key = `${tpl.cols}x${tpl.rows}`;
    if (!gridMap.has(key)) gridMap.set(key, []);
    gridMap.get(key).push(tpl);
  }
  const sortedGrids = [...gridMap.entries()].sort(
    (a, b) => b[1].length - a[1].length
  );

  // Featured：按使用数 + 收藏数综合排序取前 N 条。
  const featured = [...templates]
    .sort((a, b) => {
      const scoreB = (b.useCount ?? 0) * 2 + (b.favoriteCount ?? 0);
      const scoreA = (a.useCount ?? 0) * 2 + (a.favoriteCount ?? 0);
      return scoreB - scoreA;
    })
    .slice(0, Math.min(FEATURED_LIMIT, templates.length));

  const sections = [];

  sections.push(`# Awesome Pokémon Binder Pages

A curated collection of Pokémon TCG binder page ideas, layouts, and ready-to-use templates — synced from [BinderPage](${SITE_URL}).

> **Notice:** Pokémon and Pokémon TCG card artwork, names, and trademarks belong to Nintendo, Creatures Inc., GAME FREAK Inc., and The Pokémon Company. All binder page layouts are curated for personal collecting inspiration. If you believe any community layout infringes on your rights, please open an issue and we will remove it promptly.`);

  sections.push(`## View in Web Gallery

**[Browse the Interactive Binder Templates Gallery on BinderPage →](${GALLERY_URL})**

### Why use the Web Gallery?

| Feature | GitHub README | binderpage.com Gallery |
| :--- | :--- | :--- |
| Visual Layout | Linear list | Responsive visual gallery |
| Card & Grid Filter | Ctrl+F only | Filter by grid size & sort by popular / latest |
| One-Click Apply | Link to open | Apply any page directly into your digital binder |
| Print Placeholders | — | Generate printable placeholder sheets & checklists |
| Mobile Experience | Basic | Full-screen mobile binder planner |`);

  if (sortedGrids.length > 0) {
    const gridLinks = sortedGrids
      .map(([grid, list]) => {
        const display = grid.replace('x', '×');
        return `[\`${display} (${list.length})\`](#${gridAnchor(grid)})`;
      })
      .join(' · ');
    sections.push(`## Browse by Grid Size

${gridLinks}`);
  }

  sections.push(`## Table of Contents

- [View in Web Gallery](#view-in-web-gallery)
- [What is BinderPage?](#what-is-binderpage)
- [Statistics](#statistics)
- [Featured Binder Pages](#featured-binder-pages)
- [All Binder Page Templates](#all-binder-page-templates)
- [How to Contribute](#how-to-contribute)
- [License](#license)`);

  sections.push(`## What is BinderPage?

[BinderPage](${SITE_URL}) is a digital Pokémon TCG binder planner built for collectors who want to design their pages before sleeving cards:

- **8 Binder Grid Sizes** — Plan ` + '`2×2`, `3×3`, `4×3`, `4×4`' + ` and more with accurate 8:11 card proportions.
- **Multilingual Card Database** — Search English, Japanese, and French Pokémon TCG cards instantly.
- **Visual Sorting & Custom Inserts** — Sort by color, set, rarity, or upload custom artwork / Michi inserts.
- **Printable Placeholders** — Export ready-to-print placeholder sheets and master set checklists.
- **Shareable Layouts** — Publish your favorite single-page layouts as community templates or share full binders.`);

  sections.push(`## Statistics

| Metric | Count |
| :--- | :--- |
| Total Templates | ${templates.length} |
| Grid Sizes Covered | ${sortedGrids.length} |
| Featured Layouts | ${featured.length} |
| Last Updated | ${formatTimestamp(generatedAt)} |`);

  if (featured.length > 0) {
    const featuredBlocks = featured
      .map((tpl, i) => renderTemplateBlock(tpl, i + 1, { featured: true }))
      .join('\n');
    sections.push(`## Featured Binder Pages

> Most-used and most-favorited Pokémon binder page ideas from the BinderPage community.

${featuredBlocks}`);
  } else {
    sections.push(`## Featured Binder Pages

> Run \`npm run sync\` after deploying the public templates endpoint to populate featured templates automatically.`);
  }

  if (templates.length > 0) {
    const groupBlocks = sortedGrids.map(([grid, list]) => {
      const display = grid.replace('x', '×');
      const items = list
        .map((tpl, i) => renderTemplateBlock(tpl, i + 1))
        .join('\n');
      return `<a id="${gridAnchor(grid)}"></a>\n\n### ${display} Binder Pages (${list.length})\n\n${items}`;
    });
    sections.push(`## All Binder Page Templates

> Grouped by grid size and sorted by publish date (newest first).

${groupBlocks.join('\n\n')}`);
  } else {
    sections.push(`## All Binder Page Templates

> No templates loaded yet. Run \`npm run sync\` to pull all published templates from BinderPage.`);
  }

  sections.push(`## How to Contribute

We welcome all creative Pokémon binder page ideas!

1. **Publish on BinderPage** — Build your layout in the [BinderPage Template Builder](${SITE_URL}/binder-templates/new) and click **Publish**. The daily GitHub Action will automatically sync it here.
2. **Submit via GitHub** — Read [CONTRIBUTING.md](CONTRIBUTING.md) to suggest ideas via Issues or improve the generator scripts via Pull Requests.`);

  sections.push(`## License

This collection is licensed under the [Creative Commons Attribution 4.0 International License](LICENSE) (CC BY 4.0).`);

  return `${sections.join('\n\n')}\n`;
}

async function loadPayload({ api, fromFile }) {
  if (fromFile) {
    const raw = await fs.readFile(fromFile, 'utf8');
    return JSON.parse(raw);
  }
  const response = await fetch(api, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'awesome-pokemon-binder-pages-sync/1.0',
    },
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch ${api}: HTTP ${response.status}`);
  }
  const payload = await response.json();
  await fs.mkdir(path.dirname(DATA_PATH), { recursive: true });
  await fs.writeFile(DATA_PATH, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return payload;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const payload = await loadPayload(args);
  const readme = buildReadme(payload);
  await fs.writeFile(README_PATH, readme, 'utf8');
  const count = Array.isArray(payload.templates) ? payload.templates.length : 0;
  console.log(`Generated README.md with ${count} templates.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
