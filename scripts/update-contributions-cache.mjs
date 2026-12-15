// Refreshes contributions-cache.json from GitHub's own GraphQL API.
//
// Auth comes from the `gh` CLI: in GitHub Actions it reads GH_TOKEN (the
// per-run `github.token`, which expires when the job ends); locally it uses
// your `gh auth login` session. The token never reaches the published JSON,
// which only holds dates, counts and levels.
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";

const username = process.env.GITHUB_USERNAME || "angelfire";
const cacheFile = new URL("../contributions-cache.json", import.meta.url);
const LEVELS = ["NONE", "FIRST_QUARTILE", "SECOND_QUARTILE", "THIRD_QUARTILE", "FOURTH_QUARTILE"];

const query = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel } }
      }
    }
  }
}`;

const calendar = JSON.parse(
  execFileSync(
    "gh",
    [
      "api", "graphql",
      "-f", `query=${query}`,
      "-F", `login=${username}`,
      "--jq", ".data.user.contributionsCollection.contributionCalendar",
    ],
    { encoding: "utf8" },
  ),
);

const data = {
  total: calendar.totalContributions,
  weeks: calendar.weeks.map((week) =>
    week.contributionDays.map((day) => ({
      date: day.date,
      count: day.contributionCount,
      level: Math.max(0, LEVELS.indexOf(day.contributionLevel)),
    })),
  ),
};

// Only rewrite the file when the data actually changed, so the workflow
// doesn't create a commit just because `fetchedAt` moved.
try {
  const previous = JSON.parse(await readFile(cacheFile, "utf8"));
  if (JSON.stringify(previous.data) === JSON.stringify(data)) {
    console.log("Contributions unchanged; cache left as is");
    process.exit(0);
  }
} catch {
  // Missing or invalid cache file: write a fresh one.
}

await writeFile(
  cacheFile,
  `${JSON.stringify({ username, fetchedAt: new Date().toISOString(), data })}\n`,
  "utf8",
);

const first = data.weeks[0][0].date;
const last = data.weeks.at(-1).at(-1).date;
console.log(`Updated contributions-cache.json: ${data.total} contributions, ${first} to ${last}`);
