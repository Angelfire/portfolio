import { readFile, writeFile } from "node:fs/promises";

const username = process.env.GITHUB_USERNAME || "angelfire";
const endpoint = `https://github-contributions-api.jogruber.de/v4/${username}`;
const cacheFile = new URL("../contributions-cache.json", import.meta.url);

// The graph shows 52 weeks aligned to Sunday (up to 370 days); keep a margin.
const DAYS_TO_KEEP = 380;

const response = await fetch(endpoint);
if (!response.ok) {
  throw new Error(
    `Failed to fetch contributions: ${response.status} ${response.statusText}`,
  );
}

const { total, contributions } = await response.json();

const cutoff = new Date();
cutoff.setUTCDate(cutoff.getUTCDate() - DAYS_TO_KEEP);
const cutoffKey = cutoff.toISOString().slice(0, 10);

const data = {
  total,
  contributions: contributions.filter((entry) => entry.date >= cutoffKey),
};

// Only rewrite the file when the data actually changed, so the workflow
// doesn't create a commit every day just because `fetchedAt` moved.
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

console.log(
  `Updated contributions-cache.json (${data.contributions.length} days)`,
);
