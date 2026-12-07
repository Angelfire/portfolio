// ==========================================================================
// Game of Life background
// ==========================================================================
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");

const FPS = 18;
const FRAME_INTERVAL = 1000 / FPS;
const CELL_SIZE = 14;
const CELL_INSET = 2;
const MAX_STATE_HISTORY = 12;

const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
const desktopQuery = window.matchMedia("(min-width: 768px)");
const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

const lifeColors = {
  light: {
    bg: "#ffffff",
    cell: "#1f2937",
    fading: "#94a3b8",
    grid: "rgba(15, 23, 42, 0.08)",
    hudBg: "rgba(255, 255, 255, 0.88)",
    hudText: "#1f2937",
  },
  dark: {
    bg: "#0a0a0a",
    cell: "#fafafa",
    fading: "#2a2a2a",
    grid: "rgba(250, 250, 250, 0.08)",
    hudBg: "rgba(10, 10, 10, 0.88)",
    hudText: "#fafafa",
  },
};

// "O" = alive cell, any other character = dead cell.
const PATTERNS = {
  gosperGliderGun: [
    "........................O",
    "......................O.O",
    "............OO......OO............OO",
    "...........O...O....OO............OO",
    "OO........O.....O...OO",
    "OO........O...O.OO....O.O",
    "..........O.....O.......O",
    "...........O...O",
    "............OO",
  ],
  rPentomino: [".OO", "OO.", ".O."],
  acorn: [".O.....", "...O...", "OO..OOO"],
};

let rows = 0;
let cols = 0;
let grid = new Uint8Array(0);
let nextGrid = new Uint8Array(0);
let population = 0;
let generation = 0;
let recentStates = [];
let lastTime = 0;
let rafId = 0;
let backgroundLayer = null;
let viewportWidth = 0;
let viewportHeight = 0;

const getColors = () => lifeColors[darkQuery.matches ? "dark" : "light"];
const isEnabled = () => desktopQuery.matches;
const shouldAnimate = () => isEnabled() && !reducedMotionQuery.matches;

function seedPattern(originRow, originCol, pattern) {
  pattern.forEach((line, rowOffset) => {
    [...line].forEach((char, colOffset) => {
      const row = originRow + rowOffset;
      const col = originCol + colOffset;
      if (char === "O" && row >= 0 && row < rows && col >= 0 && col < cols) {
        grid[row * cols + col] = 1;
      }
    });
  });
}

function countPopulation() {
  let total = 0;
  for (let i = 0; i < grid.length; i += 1) total += grid[i];
  return total;
}

// Cheap 32-bit hash of the live cells; used to detect loops/still lifes.
function hashGrid() {
  let hash = 2166136261;
  for (let i = 0; i < grid.length; i += 1) {
    if (grid[i]) hash = Math.imul(hash ^ i, 16777619);
  }
  return hash;
}

function seedSimulation() {
  grid.fill(0);
  const centerRow = Math.floor(rows / 2);
  const centerCol = Math.floor(cols / 2);

  seedPattern(Math.max(2, centerRow - 12), Math.max(2, centerCol - 20), PATTERNS.gosperGliderGun);
  seedPattern(Math.max(2, centerRow - 2), Math.max(2, centerCol + 10), PATTERNS.rPentomino);
  seedPattern(Math.max(2, centerRow + 10), Math.max(2, centerCol - 8), PATTERNS.acorn);

  generation = 0;
  population = countPopulation();
  recentStates = [hashGrid()];
}

function stepGrid() {
  let nextPopulation = 0;

  for (let row = 0; row < rows; row += 1) {
    const up = ((row - 1 + rows) % rows) * cols;
    const mid = row * cols;
    const down = ((row + 1) % rows) * cols;

    for (let col = 0; col < cols; col += 1) {
      const left = (col - 1 + cols) % cols;
      const right = (col + 1) % cols;
      const neighbors =
        grid[up + left] + grid[up + col] + grid[up + right] +
        grid[mid + left] + grid[mid + right] +
        grid[down + left] + grid[down + col] + grid[down + right];

      const alive = neighbors === 3 || (neighbors === 2 && grid[mid + col] === 1) ? 1 : 0;
      nextGrid[mid + col] = alive;
      nextPopulation += alive;
    }
  }

  [grid, nextGrid] = [nextGrid, grid];
  population = nextPopulation;
  generation += 1;

  const state = hashGrid();
  if (population === 0 || recentStates.includes(state)) {
    seedSimulation();
    return;
  }

  recentStates.push(state);
  if (recentStates.length > MAX_STATE_HISTORY) recentStates.shift();
}

// Static layer (background, grid lines, dead cells) rendered once per
// resize/theme change instead of on every frame.
function buildBackgroundLayer() {
  const colors = getColors();
  const dpr = window.devicePixelRatio || 1;
  const layer = document.createElement("canvas");
  layer.width = canvas.width;
  layer.height = canvas.height;

  const layerCtx = layer.getContext("2d");
  layerCtx.scale(dpr, dpr);
  layerCtx.fillStyle = colors.bg;
  layerCtx.fillRect(0, 0, viewportWidth, viewportHeight);

  layerCtx.strokeStyle = colors.grid;
  layerCtx.lineWidth = 1;
  layerCtx.beginPath();
  for (let x = 0; x <= viewportWidth; x += CELL_SIZE) {
    layerCtx.moveTo(x + 0.5, 0);
    layerCtx.lineTo(x + 0.5, viewportHeight);
  }
  for (let y = 0; y <= viewportHeight; y += CELL_SIZE) {
    layerCtx.moveTo(0, y + 0.5);
    layerCtx.lineTo(viewportWidth, y + 0.5);
  }
  layerCtx.stroke();

  layerCtx.globalAlpha = 0.18;
  layerCtx.fillStyle = colors.fading;
  layerCtx.beginPath();
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      layerCtx.rect(
        col * CELL_SIZE + CELL_INSET,
        row * CELL_SIZE + CELL_INSET,
        CELL_SIZE - CELL_INSET * 2,
        CELL_SIZE - CELL_INSET * 2,
      );
    }
  }
  layerCtx.fill();

  backgroundLayer = layer;
}

function drawHud(colors) {
  const panelWidth = 168;
  const panelHeight = 62;
  const right = viewportWidth - 16;

  ctx.fillStyle = colors.hudBg;
  ctx.fillRect(right - panelWidth, 16, panelWidth, panelHeight);

  ctx.fillStyle = colors.hudText;
  ctx.font = '12px "JetBrains Mono Variable", monospace';
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillText(`generation ${generation}`, right - 12, 28);
  ctx.fillText(`population ${population}`, right - 12, 46);
}

function draw() {
  if (!isEnabled() || !backgroundLayer) return;

  const colors = getColors();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(backgroundLayer, 0, 0);

  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = colors.cell;
  ctx.beginPath();
  for (let i = 0; i < grid.length; i += 1) {
    if (!grid[i]) continue;
    const row = Math.floor(i / cols);
    const col = i - row * cols;
    ctx.rect(
      col * CELL_SIZE + CELL_INSET,
      row * CELL_SIZE + CELL_INSET,
      CELL_SIZE - CELL_INSET * 2,
      CELL_SIZE - CELL_INSET * 2,
    );
  }
  ctx.fill();
  ctx.globalAlpha = 1;

  drawHud(colors);
}

function animate(currentTime) {
  rafId = requestAnimationFrame(animate);
  if (currentTime - lastTime < FRAME_INTERVAL) return;

  lastTime = currentTime;
  stepGrid();
  draw();
}

function stopAnimation() {
  cancelAnimationFrame(rafId);
  rafId = 0;
}

function syncAnimation() {
  if (shouldAnimate()) {
    if (!rafId) rafId = requestAnimationFrame(animate);
  } else {
    stopAnimation();
  }
}

function setupCanvas() {
  if (!isEnabled()) {
    stopAnimation();
    return;
  }

  const width = window.innerWidth;
  const height = window.innerHeight;
  if (width === viewportWidth && height === viewportHeight && backgroundLayer) {
    syncAnimation();
    return;
  }

  const dpr = window.devicePixelRatio || 1;
  viewportWidth = width;
  viewportHeight = height;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  cols = Math.ceil(width / CELL_SIZE);
  rows = Math.ceil(height / CELL_SIZE);
  grid = new Uint8Array(rows * cols);
  nextGrid = new Uint8Array(rows * cols);

  seedSimulation();
  buildBackgroundLayer();
  draw();
  syncAnimation();
}

function handleCanvasClick(event) {
  const rect = canvas.getBoundingClientRect();
  const col = Math.floor((event.clientX - rect.left) / CELL_SIZE);
  const row = Math.floor((event.clientY - rect.top) / CELL_SIZE);
  if (row < 0 || row >= rows || col < 0 || col >= cols) return;

  const index = row * cols + col;
  grid[index] = grid[index] ? 0 : 1;
  population += grid[index] ? 1 : -1;
  draw();
}

let resizeTimer = 0;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(setupCanvas, 150);
});
canvas.addEventListener("click", handleCanvasClick);
darkQuery.addEventListener("change", () => {
  if (!isEnabled()) return;
  buildBackgroundLayer();
  draw();
});
desktopQuery.addEventListener("change", setupCanvas);
reducedMotionQuery.addEventListener("change", syncAnimation);

setupCanvas();

// ==========================================================================
// GitHub Contributions Graph
// ==========================================================================
const GITHUB_USERNAME = "angelfire";
const WEEKS_TO_SHOW = 52;

// Local YYYY-MM-DD (toISOString() would shift the date for UTC+ visitors).
function toDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

async function fetchContributions(username) {
  try {
    const cachedRes = await fetch("/contributions-cache.json", { cache: "no-cache" });
    if (cachedRes.ok) {
      const cachedPayload = await cachedRes.json();
      if (cachedPayload?.data) return cachedPayload.data;
    }
  } catch {
    // Fall through to the live API.
  }

  const apiRes = await fetch(`https://github-contributions-api.jogruber.de/v4/${username}`);
  if (!apiRes.ok) throw new Error("Failed to fetch contributions");
  return apiRes.json();
}

function renderContributionsGraph(data) {
  const graph = document.getElementById("contributions-graph");
  const summary = document.getElementById("contributions-summary");
  if (!graph) return;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayKey = toDateKey(today);

  // The grid starts on the Sunday WEEKS_TO_SHOW weeks ago.
  const startDate = new Date(today);
  startDate.setDate(startDate.getDate() - startDate.getDay() - (WEEKS_TO_SHOW - 1) * 7);

  const contribMap = new Map(data.contributions.map((entry) => [entry.date, entry]));
  const dateFormatter = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  const fragment = document.createDocumentFragment();
  let totalContributions = 0;

  for (let i = 0; i < WEEKS_TO_SHOW * 7; i += 1) {
    const cellDate = new Date(startDate);
    cellDate.setDate(startDate.getDate() + i);
    const dateKey = toDateKey(cellDate);
    const cell = document.createElement("div");

    if (dateKey > todayKey) {
      cell.className = "contrib-cell is-future";
      cell.dataset.level = "0";
    } else {
      const entry = contribMap.get(dateKey);
      const count = entry?.count ?? 0;
      totalContributions += count;
      cell.className = "contrib-cell contrib-tooltip";
      cell.dataset.level = String(entry?.level ?? 0);
      cell.dataset.tooltip = `${count} contribution${count === 1 ? "" : "s"} on ${dateFormatter.format(cellDate)}`;
    }

    fragment.appendChild(cell);
  }

  graph.style.setProperty("--weeks", WEEKS_TO_SHOW);
  graph.replaceChildren(fragment);

  const summaryText = `${totalContributions.toLocaleString("en-US")} contributions in the last year`;
  graph.setAttribute("aria-label", `GitHub contributions graph: ${summaryText}`);
  if (summary) summary.textContent = summaryText;
}

async function initContributions() {
  const graph = document.getElementById("contributions-graph");
  try {
    renderContributionsGraph(await fetchContributions(GITHUB_USERNAME));
  } catch {
    if (graph) {
      graph.innerHTML = '<p class="contributions-loading">Could not load contributions</p>';
      graph.setAttribute("aria-label", "GitHub contributions graph unavailable");
    }
  }
}

initContributions();

// Footer year
const yearEl = document.getElementById("current-year");
if (yearEl) yearEl.textContent = String(new Date().getFullYear());
