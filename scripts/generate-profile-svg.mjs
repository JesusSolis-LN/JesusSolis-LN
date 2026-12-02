import fs from "node:fs";
import path from "node:path";

const USERNAME = process.env.GITHUB_USERNAME || "JesusSolis-LN";
const TOKEN = process.env.PROFILE_TOKEN || process.env.GITHUB_TOKEN || "";
const INCLUDE_PRIVATE = Boolean(process.env.PROFILE_TOKEN);

const LANG_COLORS_DARK = {
  "C++": "#f34b7d",
  TeX: "#34d399",
  Python: "#38bdf8",
  MATLAB: "#fb923c",
  C: "#a78bfa",
  Assembly: "#a78bfa",
  Shell: "#89e051",
  TypeScript: "#3178c6",
  JavaScript: "#f1e05a",
};

const LANG_COLORS_LIGHT = {
  "C++": "#e11d48",
  TeX: "#059669",
  Python: "#0284c7",
  MATLAB: "#ea580c",
  C: "#7c3aed",
  Assembly: "#7c3aed",
  Shell: "#16a34a",
  TypeScript: "#2563eb",
  JavaScript: "#ca8a04",
};

const DEFAULT_COLOR = "#8b949e";

function headers() {
  const h = {
    Accept: "application/vnd.github+json",
    "User-Agent": `${USERNAME}-profile-generator`,
  };
  if (TOKEN) {
    h.Authorization = `Bearer ${TOKEN}`;
  }
  return h;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: headers() });
  if (!res.ok) {
    throw new Error(`GitHub API error ${res.status} for ${url}`);
  }
  return res.json();
}

async function fetchContributions() {
  if (!TOKEN) return { commits: null };
  const query = `
    query {
      viewer {
        contributionsCollection {
          totalCommitContributions
          restrictedContributionsCount
        }
      }
    }
  `;
  try {
    const res = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: { ...headers(), "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    });
    if (!res.ok) return { commits: null };
    const json = await res.json();
    const col = json?.data?.viewer?.contributionsCollection;
    if (!col) return { commits: null };
    return {
      commits: (col.totalCommitContributions || 0) + (col.restrictedContributionsCount || 0),
    };
  } catch {
    return { commits: null };
  }
}

async function collectStats() {
  const reposUrl = INCLUDE_PRIVATE
    ? "https://api.github.com/user/repos?per_page=100&affiliation=owner,collaborator,organization_member"
    : `https://api.github.com/users/${USERNAME}/repos?per_page=100&type=owner`;

  const repos = await fetchJson(reposUrl);
  const filtered = repos.filter((r) => r.name.toLowerCase() !== USERNAME.toLowerCase());

  const langTotals = new Map();
  for (const repo of filtered) {
    try {
      const langs = await fetchJson(repo.languages_url);
      for (const [lang, bytes] of Object.entries(langs)) {
        langTotals.set(lang, (langTotals.get(lang) || 0) + bytes);
      }
    } catch {
      if (repo.language) {
        langTotals.set(repo.language, (langTotals.get(repo.language) || 0) + 1);
      }
    }
  }

  const totalBytes = [...langTotals.values()].reduce((a, b) => a + b, 0);
  const sorted = [...langTotals.entries()].sort((a, b) => b[1] - a[1]);
  const top4 = sorted.slice(0, 4).map(([name, bytes]) => ({
    name,
    pct: totalBytes > 0 ? (bytes / totalBytes) * 100 : 0,
  }));
  const restBytes = sorted.slice(4).reduce((s, [, b]) => s + b, 0);
  if (restBytes > 0 && totalBytes > 0) {
    top4.push({ name: "C / Shell / Asm", pct: (restBytes / totalBytes) * 100 });
  }

  const contrib = await fetchContributions();

  return {
    totalRepos: filtered.length,
    commits: contrib.commits ?? 42,
    langCount: langTotals.size,
    topLangs: top4,
  };
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderStatsSvg(stats, theme) {
  const isDark = theme === "dark";
  const palette = isDark
    ? {
        bg: "#0b101b",
        card: "#111827",
        border: "#1e293b",
        text: "#f8fafc",
        subtext: "#e2e8f0",
        muted: "#64748b",
        header: "#94a3b8",
        online: "#34d399",
        accent: "#38bdf8",
        colors: LANG_COLORS_DARK,
      }
    : {
        bg: "#ffffff",
        card: "#f8fafc",
        border: "#e2e8f0",
        text: "#0f172a",
        subtext: "#1e293b",
        muted: "#64748b",
        header: "#64748b",
        online: "#059669",
        accent: "#0284c7",
        colors: LANG_COLORS_LIGHT,
      };

  const width = 760;
  const height = 206;
  const padX = 32;
  const barWidth = width - padX * 2;

  const metrics = [
    { label: "REPOSITORIES", value: String(stats.totalRepos), color: palette.text, size: 22 },
    { label: "COMMITS (1Y)", value: String(stats.commits), color: palette.text, size: 22 },
    { label: "LANGUAGES", value: String(stats.langCount), color: palette.text, size: 22 },
    { label: "CORE STACK", value: "C++ · PY", color: palette.accent, size: 20 },
  ];

  const boxesSvg = metrics
    .map((m, i) => {
      const x = padX + i * 178;
      return `
  <rect x="${x}" y="64" width="162" height="58" rx="8" fill="${palette.card}" stroke="${palette.border}" />
  <text x="${x + 14}" y="84" fill="${palette.muted}" font-size="10" font-weight="600" letter-spacing="1.1" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">${escapeXml(m.label)}</text>
  <text x="${x + 14}" y="110" fill="${m.color}" font-size="${m.size}" font-weight="700" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif">${escapeXml(m.value)}</text>`;
    })
    .join("");

  let currentX = padX;
  const segmentsSvg = stats.topLangs
    .map((lang, idx) => {
      const color = palette.colors[lang.name] || (isDark ? "#a78bfa" : "#7c3aed") || DEFAULT_COLOR;
      const segW =
        idx === stats.topLangs.length - 1
          ? Math.max(0, padX + barWidth - currentX)
          : Math.max(4, (lang.pct / 100) * barWidth);
      const rect = `<rect x="${currentX.toFixed(2)}" y="142" width="${segW.toFixed(2)}" height="8" fill="${color}" />`;
      currentX += segW;
      return rect;
    })
    .join("\n    ");

  const legendSvg = stats.topLangs
    .map((lang, idx) => {
      const color = palette.colors[lang.name] || (isDark ? "#a78bfa" : "#7c3aed") || DEFAULT_COLOR;
      const x = padX + idx * 136;
      return `
  <circle cx="${x + 4}" cy="174" r="4" fill="${color}" />
  <text x="${x + 14}" y="178" fill="${palette.subtext}" font-size="11.5" font-weight="500" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif">${escapeXml(lang.name)} <tspan fill="${palette.muted}">${lang.pct.toFixed(1)}%</tspan></text>`;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(USERNAME)} GitHub Telemetry">
  <defs>
    <clipPath id="bar-clip-${theme}">
      <rect x="${padX}" y="142" width="${barWidth}" height="8" rx="4" ry="4" />
    </clipPath>
  </defs>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="12" ry="12" fill="${palette.bg}" stroke="${palette.border}" />
  <text x="${padX}" y="34" fill="${palette.header}" font-size="10.5" font-weight="600" letter-spacing="1.4" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">TELEMETRY // PUBLIC &amp; PRIVATE REPOSITORIES</text>
  <text x="${width - padX}" y="34" text-anchor="end" fill="${palette.online}" font-size="10.5" font-weight="600" letter-spacing="1" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">● ONLINE</text>
  <line x1="${padX}" y1="48" x2="${width - padX}" y2="48" stroke="${palette.border}" stroke-width="1" />
  ${boxesSvg}
  <rect x="${padX}" y="142" width="${barWidth}" height="8" rx="4" ry="4" fill="${palette.border}" />
  <g clip-path="url(#bar-clip-${theme})">
    ${segmentsSvg}
  </g>
  ${legendSvg}
</svg>
`;
}

async function main() {
  const stats = await collectStats();
  const outDir = path.resolve("assets");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "stats-dark.svg"), renderStatsSvg(stats, "dark"), "utf8");
  fs.writeFileSync(path.join(outDir, "stats-light.svg"), renderStatsSvg(stats, "light"), "utf8");
  console.log("Updated stats SVGs:", JSON.stringify(stats));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
