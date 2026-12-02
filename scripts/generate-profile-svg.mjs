import fs from "node:fs";
import path from "node:path";

const USERNAME = process.env.GITHUB_USERNAME || "JesusSolis-LN";
const TOKEN = process.env.GITHUB_TOKEN || "";

const LANG_COLORS = {
  TypeScript: "#3178c6",
  JavaScript: "#f1e05a",
  Python: "#3572a5",
  "C++": "#f34b7d",
  C: "#555555",
  MATLAB: "#e16737",
  Shell: "#89e051",
  HTML: "#e34c26",
  CSS: "#563d7c",
  TeX: "#3d6117",
  Go: "#00add8",
  Rust: "#dea584",
  Java: "#b07219",
  SQL: "#e38c00",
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

async function fetchContributions(login) {
  if (!TOKEN) return { commits: null, prs: null };
  const query = `
    query($login: String!) {
      user(login: $login) {
        contributionsCollection {
          totalCommitContributions
          totalPullRequestContributions
        }
      }
    }
  `;
  try {
    const res = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        ...headers(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query, variables: { login } }),
    });
    if (!res.ok) return { commits: null, prs: null };
    const json = await res.json();
    const col = json?.data?.user?.contributionsCollection;
    return {
      commits: col?.totalCommitContributions ?? null,
      prs: col?.totalPullRequestContributions ?? null,
    };
  } catch {
    return { commits: null, prs: null };
  }
}

async function collectStats() {
  const user = await fetchJson(`https://api.github.com/users/${USERNAME}`);
  const repos = await fetchJson(
    `https://api.github.com/users/${USERNAME}/repos?per_page=100&type=owner`
  );

  const ownedRepos = repos.filter(
    (r) => !r.fork && r.name.toLowerCase() !== USERNAME.toLowerCase()
  );

  const totalStars = ownedRepos.reduce((sum, r) => sum + (r.stargazers_count || 0), 0);
  const langTotals = new Map();

  for (const repo of ownedRepos) {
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
  const topLangs = [...langTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, bytes]) => ({
      name,
      pct: totalBytes > 0 ? (bytes / totalBytes) * 100 : 0,
      color: LANG_COLORS[name] || DEFAULT_COLOR,
    }));

  const contrib = await fetchContributions(USERNAME);

  return {
    publicRepos: user.public_repos ?? ownedRepos.length,
    followers: user.followers ?? 0,
    totalStars,
    commits: contrib.commits,
    prs: contrib.prs,
    topLangs,
  };
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderSvg(stats, theme) {
  const palette =
    theme === "dark"
      ? {
          bg: "#0d1117",
          border: "#21262d",
          text: "#e6edf3",
          muted: "#8b949e",
          track: "#161b22",
          accent: "#58a6ff",
        }
      : {
          bg: "#ffffff",
          border: "#e5e7eb",
          text: "#1f2328",
          muted: "#656d76",
          track: "#f3f4f6",
          accent: "#0969da",
        };

  const width = 680;
  const height = 196;
  const padX = 28;
  const barWidth = width - padX * 2;

  const metrics = [
    { label: "REPOS", value: String(stats.publicRepos) },
    { label: "STARS", value: String(stats.totalStars) },
    {
      label: "COMMITS (1Y)",
      value: stats.commits !== null ? String(stats.commits) : "—",
    },
    {
      label: "PRS (1Y)",
      value: stats.prs !== null ? String(stats.prs) : String(stats.followers),
    },
  ];
  if (stats.prs === null) {
    metrics[3].label = "FOLLOWERS";
  }

  const colWidth = barWidth / metrics.length;
  const metricsSvg = metrics
    .map((m, i) => {
      const x = padX + i * colWidth;
      return `
      <text x="${x}" y="72" fill="${palette.muted}" font-size="10" font-weight="600" letter-spacing="1.2" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">${escapeXml(m.label)}</text>
      <text x="${x}" y="98" fill="${palette.text}" font-size="22" font-weight="600" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif">${escapeXml(m.value)}</text>`;
    })
    .join("");

  let currentX = padX;
  const segmentsSvg =
    stats.topLangs.length > 0
      ? stats.topLangs
          .map((lang, idx) => {
            const segW =
              idx === stats.topLangs.length - 1
                ? Math.max(0, padX + barWidth - currentX)
                : Math.max(4, (lang.pct / 100) * barWidth);
            const rect = `<rect x="${currentX.toFixed(2)}" y="132" width="${segW.toFixed(2)}" height="6" fill="${lang.color}" />`;
            currentX += segW;
            return rect;
          })
          .join("\n      ")
      : `<rect x="${padX}" y="132" width="${barWidth}" height="6" fill="${palette.accent}" />`;

  const legendItems =
    stats.topLangs.length > 0
      ? stats.topLangs
          .map((lang, idx) => {
            const x = padX + idx * 126;
            const pctText = `${lang.pct.toFixed(1)}%`;
            return `
      <circle cx="${x + 4}" cy="162" r="4" fill="${lang.color}" />
      <text x="${x + 14}" y="166" fill="${palette.text}" font-size="11.5" font-weight="500" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif">${escapeXml(lang.name)} <tspan fill="${palette.muted}">${pctText}</tspan></text>`;
          })
          .join("")
      : `<text x="${padX}" y="166" fill="${palette.muted}" font-size="11.5" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif">No public language data yet</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(USERNAME)} GitHub Overview">
  <defs>
    <clipPath id="bar-clip">
      <rect x="${padX}" y="132" width="${barWidth}" height="6" rx="3" ry="3" />
    </clipPath>
  </defs>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="10" ry="10" fill="${palette.bg}" stroke="${palette.border}" />
  <text x="${padX}" y="34" fill="${palette.muted}" font-size="11" font-weight="600" letter-spacing="1.4" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">${escapeXml(USERNAME.toUpperCase())} // GITHUB OVERVIEW</text>
  <line x1="${padX}" y1="46" x2="${width - padX}" y2="46" stroke="${palette.border}" stroke-width="1" />
  ${metricsSvg}
  <rect x="${padX}" y="132" width="${barWidth}" height="6" rx="3" ry="3" fill="${palette.track}" />
  <g clip-path="url(#bar-clip)">
      ${segmentsSvg}
  </g>
  ${legendItems}
</svg>
`;
}

async function main() {
  const stats = await collectStats();
  const outDir = path.resolve("assets");
  fs.mkdirSync(outDir, { recursive: true });

  fs.writeFileSync(path.join(outDir, "stats-dark.svg"), renderSvg(stats, "dark"), "utf8");
  fs.writeFileSync(path.join(outDir, "stats-light.svg"), renderSvg(stats, "light"), "utf8");

  console.log("Generated assets/stats-dark.svg and assets/stats-light.svg");
  console.log(JSON.stringify(stats, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
