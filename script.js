// ==========================================================================
// Game of Life background
// ==========================================================================
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");

const FPS = 10;
const FRAME_INTERVAL = 1000 / FPS;
const CELL_SIZE = 14;
const CELL_INSET = 2;
const MAX_STATE_HISTORY = 12;

const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
const desktopQuery = window.matchMedia("(min-width: 768px)");
const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

const lifeColors = {
  light: {
    bg: "#e9e8e3",
    cell: "#3a3d38",
    newborn: "#1f6aa8",
    fading: "#b8b6ad",
    grid: "rgba(40, 40, 30, 0.07)",
  },
  dark: {
    bg: "#0a0a0a",
    cell: "#fafafa",
    newborn: "#5aa9e6",
    fading: "#2a2a2a",
    grid: "rgba(250, 250, 250, 0.08)",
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
let currentPattern = "all";

const lifeHud = document.querySelector(".life-hud");
const lifeGeneration = document.getElementById("life-generation");
const lifePopulation = document.getElementById("life-population");
const patternButtons = lifeHud.querySelectorAll("[data-pattern]");

const getColors = () => lifeColors[darkQuery.matches ? "dark" : "light"];
const isDesktop = () => desktopQuery.matches;
const shouldAnimate = () => !reducedMotionQuery.matches;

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
  nextGrid.fill(0);
  const centerRow = Math.floor(rows / 2);
  const centerCol = Math.floor(cols / 2);

  if (!isDesktop()) {
    // The mobile strip is too small for the big patterns: start from a
    // random soup instead (it reseeds itself whenever it dies out or loops).
    for (let i = 0; i < grid.length; i += 1) grid[i] = Math.random() < 0.3 ? 1 : 0;
  } else if (currentPattern === "all") {
    seedPattern(Math.max(2, centerRow - 12), Math.max(2, centerCol - 20), PATTERNS.gosperGliderGun);
    seedPattern(Math.max(2, centerRow - 2), Math.max(2, centerCol + 10), PATTERNS.rPentomino);
    seedPattern(Math.max(2, centerRow + 10), Math.max(2, centerCol - 8), PATTERNS.acorn);
  } else {
    // A single pattern goes in the middle of the area the card doesn't cover,
    // so you can watch it from generation 0.
    const pattern = PATTERNS[currentPattern];
    const height = pattern.length;
    const width = Math.max(...pattern.map((line) => line.length));
    const cardRight = Math.ceil(document.querySelector(".container").getBoundingClientRect().right / CELL_SIZE);
    const freeCols = cols - cardRight;
    // Too narrow to fit whole: push it against the right edge so most stays visible.
    const originCol = freeCols >= width + 4
      ? cardRight + Math.floor((freeCols - width) / 2)
      : cols - width - 2;
    seedPattern(Math.max(0, centerRow - Math.floor(height / 2)), Math.max(0, originCol), pattern);
  }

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

function updateHud() {
  lifeGeneration.textContent = generation.toLocaleString("en-US");
  lifePopulation.textContent = population.toLocaleString("en-US");
}

function draw() {
  if (!backgroundLayer) return;

  const colors = getColors();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(backgroundLayer, 0, 0);

  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // After a step, `nextGrid` holds the previous generation, so cells alive now
  // but dead before are newborns: paint those in the accent color.
  const survivors = new Path2D();
  const newborns = new Path2D();
  for (let i = 0; i < grid.length; i += 1) {
    if (!grid[i]) continue;
    const row = Math.floor(i / cols);
    const col = i - row * cols;
    (nextGrid[i] ? survivors : newborns).rect(
      col * CELL_SIZE + CELL_INSET,
      row * CELL_SIZE + CELL_INSET,
      CELL_SIZE - CELL_INSET * 2,
      CELL_SIZE - CELL_INSET * 2,
    );
  }
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = colors.cell;
  ctx.fill(survivors);
  ctx.fillStyle = colors.newborn;
  ctx.fill(newborns);
  ctx.globalAlpha = 1;

  updateHud();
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
  // The canvas size comes from CSS: the full viewport on desktop, a short
  // strip above the card on mobile.
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width === viewportWidth && height === viewportHeight && backgroundLayer) {
    syncAnimation();
    return;
  }

  const dpr = window.devicePixelRatio || 1;
  viewportWidth = width;
  viewportHeight = height;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);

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
patternButtons.forEach((button) => {
  button.addEventListener("click", () => {
    currentPattern = button.dataset.pattern;
    patternButtons.forEach((other) => other.setAttribute("aria-pressed", String(other === button)));
    seedSimulation();
    draw();
  });
});
darkQuery.addEventListener("change", () => {
  buildBackgroundLayer();
  draw();
});
desktopQuery.addEventListener("change", setupCanvas);
reducedMotionQuery.addEventListener("change", syncAnimation);

setupCanvas();

// ==========================================================================
// GitHub Contributions Graph
// ==========================================================================
const contribWrapper = document.querySelector(".contributions-wrapper");
const contribGraph = document.getElementById("contributions-graph");
const contribMonths = document.getElementById("contributions-months");
const contribCount = document.getElementById("contributions-count");
const contribCaption = document.getElementById("contributions-caption");
const contribTooltip = document.getElementById("contributions-tooltip");
const contribRing = document.getElementById("contributions-ring");
const legendButtons = [...document.querySelectorAll(".contributions-legend button")];

// Dates come from GitHub as YYYY-MM-DD; read and print them in UTC so the
// visitor's timezone can never shift a day.
const utcFormat = (options) => new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
const dayFormat = utcFormat({ month: "short", day: "numeric", year: "numeric" });
const monthShortFormat = utcFormat({ month: "short" });
const monthLongFormat = utcFormat({ month: "long", year: "numeric" });

let contribDays = [];
let contribTotal = 0;

const toUtcDate = (key) => new Date(`${key}T00:00:00Z`);
const plural = (n, word) => `${word}${n === 1 ? "" : "s"}`;

async function fetchContributions() {
  const res = await fetch("/contributions-cache.json", { cache: "no-cache" });
  if (!res.ok) throw new Error(`Failed to load contributions: ${res.status}`);
  const payload = await res.json();
  if (!Array.isArray(payload?.data?.weeks)) throw new Error("Unexpected cache format");
  return payload.data;
}

function setCaption(value, text) {
  contribCount.textContent = value.toLocaleString("en-US");
  contribCaption.textContent = text;
}

// focus: null | { kind: "month", key, label } | { kind: "level", level }
function setFocus(focus) {
  for (const day of contribDays) {
    const dimmed =
      focus?.kind === "month" ? day.month !== focus.key
      : focus?.kind === "level" ? day.level !== focus.level
      : false;
    day.el.classList.toggle("is-dim", dimmed);
  }
  for (const label of contribMonths.children) {
    label.classList.toggle("is-dim", focus?.kind === "month" && label.dataset.month !== focus.key);
  }
  for (const button of legendButtons) {
    button.classList.toggle("is-active", focus?.kind === "level" && Number(button.dataset.level) === focus.level);
  }

  if (focus?.kind === "month") {
    const sum = contribDays.reduce((total, day) => total + (day.month === focus.key ? day.count : 0), 0);
    setCaption(sum, `${plural(sum, "contribution")} in ${focus.label}`);
  } else if (focus?.kind === "level") {
    const days = contribDays.filter((day) => day.level === focus.level).length;
    setCaption(days, focus.level === 0 ? `${plural(days, "day")} with no contributions` : `${plural(days, "day")} at level ${focus.level} of 4`);
  } else {
    setCaption(contribTotal, `${plural(contribTotal, "contribution")} in the last year`);
  }
}

function renderMonths(weeks) {
  const labels = [];
  weeks.forEach((week, col) => {
    const key = week[0].date.slice(0, 7);
    if (labels.at(-1)?.key !== key) labels.push({ key, col, date: toUtcDate(week[0].date) });
  });

  // A month needs at least 4 columns before the next label, or the labels touch on phones.
  const visible = labels.filter((label, i) => (labels[i + 1]?.col ?? Infinity) - label.col >= 4);

  contribMonths.replaceChildren(
    ...visible.map((label, i) => {
      const button = document.createElement("button");
      const nextCol = visible[i + 1]?.col ?? weeks.length;
      const long = monthLongFormat.format(label.date);
      button.type = "button";
      button.className = "contrib-month";
      button.dataset.month = label.key;
      button.textContent = monthShortFormat.format(label.date);
      button.setAttribute("aria-label", `Show contributions in ${long}`);
      button.style.gridColumn = `${label.col + 1} / ${nextCol + 1}`;
      const focusMonth = () => setFocus({ kind: "month", key: label.key, label: long });
      button.addEventListener("pointerenter", focusMonth);
      button.addEventListener("focus", focusMonth);
      button.addEventListener("pointerleave", () => setFocus(null));
      button.addEventListener("blur", () => setFocus(null));
      return button;
    }),
  );
}

function renderContributionsGraph({ total, weeks }) {
  contribTotal = total;
  contribDays = [];
  const fragment = document.createDocumentFragment();

  weeks.forEach((week, col) => {
    for (const day of week) {
      const date = toUtcDate(day.date);
      const el = document.createElement("span");
      el.className = "contrib-cell";
      el.dataset.level = String(day.level);
      el.dataset.index = String(contribDays.length);
      el.style.gridColumn = String(col + 1);
      el.style.gridRow = String(date.getUTCDay() + 1);
      contribDays.push({ ...day, date, month: day.date.slice(0, 7), el });
      fragment.appendChild(el);
    }
  });

  contribWrapper.style.setProperty("--weeks", weeks.length);
  contribGraph.replaceChildren(fragment);
  renderMonths(weeks);
  contribGraph.setAttribute(
    "aria-label",
    `GitHub contributions graph: ${total.toLocaleString("en-US")} ${plural(total, "contribution")} in the last year`,
  );
  setFocus(null);
}

// One tooltip and one hover ring for the whole graph, positioned in JS so the
// tooltip can be clamped inside the graph and opened with a tap on touch screens.
function showTooltip(cell) {
  const day = contribDays[Number(cell.dataset.index)];
  if (!day) return;

  const frame = contribWrapper.getBoundingClientRect();
  const box = cell.getBoundingClientRect();
  const centerX = box.left + box.width / 2 - frame.left;
  const wasHidden = contribTooltip.hidden;

  contribTooltip.textContent =
    day.count === 0
      ? `No contributions on ${dayFormat.format(day.date)}`
      : `${day.count.toLocaleString("en-US")} ${plural(day.count, "contribution")} on ${dayFormat.format(day.date)}`;
  contribTooltip.hidden = false;
  contribRing.hidden = false;

  const half = contribTooltip.offsetWidth / 2;
  const tipX = Math.min(Math.max(centerX, half), frame.width - half);

  // Appear in place the first time; glide between cells afterwards.
  for (const el of [contribTooltip, contribRing]) el.classList.toggle("is-entering", wasHidden);

  contribTooltip.style.setProperty("--x", `${tipX}px`);
  contribTooltip.style.setProperty("--y", `${box.top - frame.top}px`);
  contribTooltip.style.setProperty("--arrow", `${centerX - tipX}px`);
  contribRing.style.setProperty("--x", `${box.left - frame.left - 2}px`);
  contribRing.style.setProperty("--y", `${box.top - frame.top - 2}px`);
  contribRing.style.setProperty("--size", `${box.width + 4}px`);
}

function hideTooltip() {
  contribTooltip.hidden = true;
  contribRing.hidden = true;
}

const cellFromEvent = (event) => event.target.closest?.(".contrib-cell[data-index]");

contribGraph.addEventListener("pointerover", (event) => {
  const cell = cellFromEvent(event);
  if (cell) showTooltip(cell);
});
contribGraph.addEventListener("pointerleave", (event) => {
  // Touch fires pointerleave right after the tap that opened the tooltip.
  if (event.pointerType !== "touch") hideTooltip();
});
document.addEventListener("pointerdown", (event) => {
  if (!cellFromEvent(event)) hideTooltip();
});
window.addEventListener("resize", hideTooltip);

for (const button of legendButtons) {
  const focusLevel = () => setFocus({ kind: "level", level: Number(button.dataset.level) });
  button.addEventListener("pointerenter", focusLevel);
  button.addEventListener("focus", focusLevel);
  button.addEventListener("pointerleave", () => setFocus(null));
  button.addEventListener("blur", () => setFocus(null));
}

async function initContributions() {
  try {
    renderContributionsGraph(await fetchContributions());
  } catch {
    contribGraph.innerHTML = '<p class="contributions-loading">Could not load contributions</p>';
    contribGraph.setAttribute("aria-label", "GitHub contributions graph unavailable");
    contribCaption.textContent = "";
  }
}

initContributions();
