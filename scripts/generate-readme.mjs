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

/** 剥离历史上游可能附带的 /cdn-cgi/image/... 包装，直接保留底层 R2 公开直链。 */
function normalizeCoverUrl(url) {
  if (!url) return null;
  return String(url).replace(
    /^(?:https?:\/\/[^/]+)?\/cdn-cgi\/image\/[^/]+\//,
    ''
  );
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

function gridAnchor(grid) {
  return `grid-${String(grid).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

const GRID_COLUMNS = 3;

function renderTemplateCell(tpl) {
  const title = escapeMd(tpl.title || 'Untitled Binder Page');
  const pageUrl = tpl.url || `${SITE_URL}/binder-template/${tpl.id}`;
  const coverUrl = normalizeCoverUrl(tpl.cover);

  const linkParts = [`<a href="${escapeHtmlAttr(pageUrl)}">Card List</a>`];
  if (tpl.sourceUrl) {
    linkParts.push(`<a href="${escapeHtmlAttr(tpl.sourceUrl)}">Source</a>`);
  }

  const lines = ['    <td width="33%" align="center" valign="top">'];
  if (coverUrl) {
    lines.push(`      <a href="${escapeHtmlAttr(pageUrl)}">`);
    lines.push(
      `        <img src="${escapeHtmlAttr(coverUrl)}" alt="${escapeHtmlAttr(title)}" width="100%" />`
    );
    lines.push('      </a>');
    lines.push('      <br />');
  }
  lines.push(`      ${linkParts.join(' · ')}`);
  lines.push('    </td>');
  return lines.join('\n');
}

function renderTemplateGrid(templates) {
  const rows = [];
  for (let i = 0; i < templates.length; i += GRID_COLUMNS) {
    const slice = templates.slice(i, i + GRID_COLUMNS);
    const cells = slice.map((tpl) => renderTemplateCell(tpl));
    while (cells.length < GRID_COLUMNS) {
      cells.push('    <td width="33%"></td>');
    }
    rows.push(`  <tr>\n${cells.join('\n')}\n  </tr>`);
  }
  return `<table>\n${rows.join('\n')}\n</table>\n`;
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
    const featuredGrid = renderTemplateGrid(featured);
    sections.push(`## Featured Binder Pages

> Most-used and most-favorited Pokémon binder page ideas from the BinderPage community.

${featuredGrid}`);
  } else {
    sections.push(`## Featured Binder Pages

> Run \`npm run sync\` after deploying the public templates endpoint to populate featured templates automatically.`);
  }

  if (templates.length > 0) {
    const groupBlocks = sortedGrids.map(([grid, list]) => {
      const display = grid.replace('x', '×');
      const itemsGrid = renderTemplateGrid(list);
      return `<a id="${gridAnchor(grid)}"></a>\n\n### ${display} Binder Pages (${list.length})\n\n${itemsGrid}`;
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
  if (Array.isArray(payload.templates)) {
    payload.templates = payload.templates.map((tpl) => ({
      ...tpl,
      cover: normalizeCoverUrl(tpl.cover),
    }));
  }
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
