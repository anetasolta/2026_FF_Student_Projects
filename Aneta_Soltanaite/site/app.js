const NEIGHBOR_COUNT = 60;
const TRAIL_LIMIT = 30;
const SEARCH_LIMIT = 8;

const rootStyle = getComputedStyle(document.documentElement);
const cssVar = (name, fallback) => rootStyle.getPropertyValue(name).trim() || fallback;
const COLORS = {
  unseen: cssVar("--ink", "#141414"),
  seen: cssVar("--seen", "#e557c4"),
  want: cssVar("--want", "#f28531"),
  canvas: cssVar("--canvas-bg", "#fff7fe"),
};

const FONT_STACK = `-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
const LABEL_FONT = `500 12px ${FONT_STACK}`;
const CENTER_FONT = `700 16px ${FONT_STACK}`;
const LABEL_HEIGHT = 17;
const CENTER_HEIGHT = 24;
const LABEL_MIN_WIDTH = 46;
const CENTER_MIN_WIDTH = 80;
const LABEL_MAX_CHARS = 28;
const CENTER_MAX_CHARS = 36;

const WEIGHTS = {
  mood: 3.1,
  genres: 2.2,
  primaryGenre: 0.55,
  keywords: 1.5,
  runtime: 0.6,
  year: 0.6,
  popularity: 3,
};
const WEIGHT_TOTAL = Object.values(WEIGHTS).reduce((sum, w) => sum + w, 0);

const SHARED_KEYWORDS_FOR_FULL_SCORE = 2.5;
const RUNTIME_GAP_MINUTES = 90;
const DEFAULT_RUNTIME = 105;
const YEAR_GAP_LIMIT = 28;
const DEFAULT_YEAR_GAP = 12;
const POPULARITY_FULL_VOTES = 40000;

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "into", "after",
  "when", "where", "who", "whom", "their", "there", "they", "them", "have",
  "has", "had", "was", "were", "are", "is", "be", "been", "being", "a", "an",
  "of", "to", "in", "on", "at", "by", "as", "it", "its", "his", "her", "out",
  "up", "down", "over", "under", "about", "one", "two", "three", "new", "man",
  "woman", "life", "world", "story", "young", "find", "finds", "must", "will",
]);

const MOOD_LEXICON = {
  dark_thriller: [
    "dark", "obsessive", "obsession", "manipulative", "deception", "lies", "secret",
    "secrets", "investigation", "detective", "murder", "killer", "crime", "criminal",
    "night", "media", "press", "journalist", "reporter", "missing", "wife", "husband",
    "marriage", "twisted", "paranoia", "suspense", "psychological", "revenge", "guilt",
    "trap", "danger", "stalk", "chase", "noir", "bleak", "gritty", "zodiac", "gone",
  ],
  emotional_drama: [
    "family", "grief", "loss", "love", "relationship", "mother", "father",
    "son", "daughter", "brother", "sister", "memory", "memories", "past", "hope",
    "healing", "alone", "loneliness", "identity", "dream", "dreams", "struggle",
    "heart", "soul", "human", "truth", "forgive", "forgiveness", "home", "broken",
  ],
  sci_fi_mindbend: [
    "space", "planet", "earth", "future", "time", "reality", "alien", "aliens",
    "ai", "artificial", "experiment", "simulation", "dimension", "voyage", "mission",
    "colony", "machine", "machines", "quantum", "cosmic", "stars", "orbit", "survival",
  ],
  adventure_action: [
    "war", "battle", "fight", "soldier", "army", "mission", "escape", "quest",
    "kingdom", "ancient", "weapon", "hero", "heist", "gang", "outlaw", "survival",
    "action", "explosive", "vengeance", "merciless", "rogue", "strike",
  ],
  light_fun: [
    "funny", "comedy", "hilarious", "wedding", "party", "friends", "friendship",
    "college", "road", "trip", "quirky", "charming", "romance", "romantic",
    "misadventure", "awkward", "laugh", "laughs", "summer", "crazy",
  ],
  horror_supernatural: [
    "haunted", "ghost", "ghosts", "demon", "evil", "curse", "cursed", "blood",
    "terror", "nightmare", "monster", "monsters", "witch", "possession", "shadow",
    "shadows", "scream", "creepy", "supernatural", "spirit", "spirits", "get out",
  ],
};

const canvas = document.getElementById("mapCanvas");
const ctx = canvas.getContext("2d");

const searchInput = document.getElementById("searchInput");
const searchResults = document.getElementById("searchResults");
const genreSelect = document.getElementById("genreSelect");
const emptyCanvasHint = document.getElementById("emptyCanvasHint");

const detailsPanel = document.getElementById("detailsPanel");
const movieTitleEl = document.getElementById("movieTitle");
const movieMetaEl = document.getElementById("movieMeta");
const movieVibeEl = document.getElementById("movieVibe");
const movieOverviewEl = document.getElementById("movieOverview");
const statusButtons = document.querySelectorAll(".actions-row button");
const trailListEl = document.getElementById("trailList");
const resetBtn = document.getElementById("resetBtn");

let movies = [];
let movieById = new Map();
let statuses = {};
let selectedGenre = "ALL";

let centerMovie = null;
let trail = [];

let simNodes = [];
let hitTargets = [];
let animFrameId = null;

let previousCenterId = null;
const backLinks = new Map();
let lastSpots = new Map();

const memoize = (fn) => {
  const cache = new Map();
  return (movie) => {
    if (!cache.has(movie)) cache.set(movie, fn(movie));
    return cache.get(movie);
  };
};

const genresOf = (movie) => (movie.genres && movie.genres.length ? movie.genres : [movie.genre].filter(Boolean));
const primaryGenreOf = (movie) => genresOf(movie)[0] || "";

const extractKeywords = memoize((movie) => {
  const text = `${movie.title || ""} ${movie.overview || ""}`.toLowerCase();
  const words = text.match(/[a-z]{4,}/g) || [];
  return new Set(words.filter((w) => !STOP_WORDS.has(w)));
});

const getMoodProfile = memoize((movie) => {
  const genres = new Set(genresOf(movie).map((g) => String(g).toLowerCase()));
  const text = ` ${`${movie.title || ""} ${movie.overview || ""}`.toLowerCase().replace(/[^a-z]+/g, " ")} `;

  const scores = {
    dark_thriller: 0,
    emotional_drama: 0,
    sci_fi_mindbend: 0,
    adventure_action: 0,
    light_fun: 0,
    horror_supernatural: 0,
  };

  if (genres.has("thriller") || genres.has("crime") || genres.has("mystery")) scores.dark_thriller += 1.5;
  if (genres.has("drama")) {
    scores.emotional_drama += 1.0;
    scores.dark_thriller += 0.4;
  }
  if (genres.has("science fiction") || genres.has("fantasy")) scores.sci_fi_mindbend += 1.3;
  if (genres.has("action") || genres.has("adventure") || genres.has("war")) scores.adventure_action += 1.3;
  if (genres.has("comedy") || genres.has("romance") || genres.has("family")) scores.light_fun += 1.25;
  if (genres.has("horror")) {
    scores.horror_supernatural += 1.4;
    scores.dark_thriller += 0.45;
  }

  for (const [mood, words] of Object.entries(MOOD_LEXICON)) {
    for (const word of words) {
      if (text.includes(` ${word} `)) scores[mood] += 0.35;
    }
  }
  return scores;
});

function moodSimilarity(a, b) {
  const profileA = getMoodProfile(a);
  const profileB = getMoodProfile(b);

  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (const mood of Object.keys(profileA)) {
    dot += profileA[mood] * profileB[mood];
    magA += profileA[mood] ** 2;
    magB += profileB[mood] ** 2;
  }
  if (magA === 0 || magB === 0) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(magA) * Math.sqrt(magB))));
}

function normalizedSimilarity(base, candidate) {
  if (!base || !candidate || base.id === candidate.id) return 0;

  const genresA = genresOf(base);
  const genresB = genresOf(candidate);
  const sharedGenres = genresA.filter((g) => genresB.includes(g)).length;
  const genreJaccard = sharedGenres / (new Set([...genresA, ...genresB]).size || 1);

  const samePrimary = primaryGenreOf(base) && primaryGenreOf(base) === primaryGenreOf(candidate) ? 1 : 0;

  const keywordsB = extractKeywords(candidate);
  let sharedKeywords = 0;
  for (const word of extractKeywords(base)) {
    if (keywordsB.has(word)) sharedKeywords += 1;
  }
  const keywordSim = Math.min(1, sharedKeywords / SHARED_KEYWORDS_FOR_FULL_SCORE);

  const runtimeGap = Math.abs((Number(base.runtime) || DEFAULT_RUNTIME) - (Number(candidate.runtime) || DEFAULT_RUNTIME));
  const runtimeSim = Math.max(0, 1 - runtimeGap / RUNTIME_GAP_MINUTES);

  const yearGap = base.year && candidate.year
    ? Math.min(YEAR_GAP_LIMIT, Math.abs(Number(base.year) - Number(candidate.year)))
    : DEFAULT_YEAR_GAP;
  const yearSim = 1 - yearGap / YEAR_GAP_LIMIT;

  const popularity = Math.min(1, Math.log(Math.max(1, candidate.votes || 1)) / Math.log(POPULARITY_FULL_VOTES));

  const weighted =
    moodSimilarity(base, candidate) * WEIGHTS.mood +
    genreJaccard * WEIGHTS.genres +
    samePrimary * WEIGHTS.primaryGenre +
    keywordSim * WEIGHTS.keywords +
    runtimeSim * WEIGHTS.runtime +
    yearSim * WEIGHTS.year +
    popularity * WEIGHTS.popularity;

  return Math.max(0, Math.min(1, weighted / WEIGHT_TOTAL));
}

function matchesGenre(movie, genre) {
  if (!genre || genre === "ALL") return true;
  return movie.genre === genre || (Array.isArray(movie.genres) && movie.genres.includes(genre));
}

function pickDiscoveryNeighbors(base, count) {
  if (!base) return [];

  const others = movies.filter((m) => m.id !== base.id);
  const inGenre = others.filter((m) => matchesGenre(m, selectedGenre));
  const ranked = (inGenre.length >= count ? inGenre : others)
    .map((movie) => ({ movie, sim: normalizedSimilarity(base, movie) }))
    .sort((a, b) => b.sim - a.sim || (b.movie.rating || 0) - (a.movie.rating || 0));

  const picked = new Map();

  for (const id of backLinks.get(base.id) || []) {
    const movie = movieById.get(id);
    if (movie) picked.set(id, { movie, sim: normalizedSimilarity(base, movie) });
  }

  if (selectedGenre === "ALL") {
    const covered = new Set(genresOf(base).slice(0, 2));
    for (const item of ranked) {
      const genre = primaryGenreOf(item.movie);
      if (genre && !covered.has(genre)) {
        covered.add(genre);
        picked.set(item.movie.id, item);
      }
    }
  }

  for (const item of ranked) {
    if (picked.size >= count) break;
    if (!picked.has(item.movie.id)) picked.set(item.movie.id, item);
  }
  return [...picked.values()];
}

function seeded(n) {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function computeOpenCanvasTargets(items, width, height) {
  const sims = items.map((item) => item.sim);
  const maxSim = Math.max(...sims);
  const span = Math.max(0.01, maxSim - Math.min(...sims));
  const centerId = centerMovie ? Number(centerMovie.id) : 0;

  return items.map((item) => {
    const seed = Number(item.movie.id) + centerId * 31;
    const angle = seeded(seed) * Math.PI * 2;
    const distance = (maxSim - item.sim) / span;
    const radius = Math.min(1, Math.max(0.15, 0.18 + 0.78 * distance + (seeded(seed + 1) - 0.5) * 0.2));
    return {
      movie: item.movie,
      simToCenter: item.sim,
      x: Math.cos(angle) * radius * width * 0.47,
      y: Math.sin(angle) * radius * height * 0.46,
    };
  });
}

function resolveOverlaps(nodes, width, height, center) {
  const padX = 16;
  const padY = 10;
  const boundX = Math.max(140, width * 0.5 - 14);
  const boundY = Math.max(110, height * 0.5 - 14);

  for (let pass = 0; pass < 300; pass++) {
    let anyOverlap = false;

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];

      const overlapCenterX = (a.w + center.w) * 0.5 + 30 - Math.abs(a.x);
      const overlapCenterY = (a.h + center.h) * 0.5 + 18 - Math.abs(a.y);
      if (overlapCenterX > 0 && overlapCenterY > 0) {
        anyOverlap = true;
        if (overlapCenterX < overlapCenterY) a.x += (a.x >= 0 ? 1 : -1) * (overlapCenterX + 1.2);
        else a.y += (a.y >= 0 ? 1 : -1) * (overlapCenterY + 1.2);
      }

      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const overlapX = (a.w + b.w) * 0.5 + padX - Math.abs(dx);
        const overlapY = (a.h + b.h) * 0.5 + padY - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          anyOverlap = true;
          if (overlapX < overlapY) {
            const shift = overlapX * 0.54 + 0.8;
            const dir = dx >= 0 ? 1 : -1;
            a.x -= dir * shift;
            b.x += dir * shift;
          } else {
            const shift = overlapY * 0.54 + 0.8;
            const dir = dy >= 0 ? 1 : -1;
            a.y -= dir * shift;
            b.y += dir * shift;
          }
        }
      }

      const maxX = Math.max(60, boundX - a.w * 0.5);
      const maxY = Math.max(50, boundY - a.h * 0.5);
      a.x = Math.max(-maxX, Math.min(maxX, a.x));
      a.y = Math.max(-maxY, Math.min(maxY, a.y));
    }

    if (!anyOverlap) break;
  }
}

const truncate = (text, maxChars) => (text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text);
const centerLabelOf = (movie) => truncate(movie.title, CENTER_MAX_CHARS);

function rebuildSimulation(movie) {
  const width = canvas.clientWidth || 1100;
  const height = canvas.clientHeight || 760;

  const neighbors = pickDiscoveryNeighbors(movie, NEIGHBOR_COUNT);
  const targets = computeOpenCanvasTargets(neighbors, width, height);

  ctx.font = CENTER_FONT;
  const center = {
    w: Math.max(CENTER_MIN_WIDTH, ctx.measureText(centerLabelOf(movie)).width),
    h: CENTER_HEIGHT,
  };

  ctx.font = LABEL_FONT;
  const layout = targets.map((t) => {
    const label = truncate(t.movie.title, LABEL_MAX_CHARS);
    return {
      movie: t.movie,
      label,
      simToCenter: t.simToCenter,
      x: t.x,
      y: t.y,
      w: Math.max(LABEL_MIN_WIDTH, ctx.measureText(label).width),
      h: LABEL_HEIGHT,
    };
  });

  resolveOverlaps(layout, width, height, center);

  simNodes = layout.map((item) => {
    const old = lastSpots.get(item.movie.id);
    return {
      movie: item.movie,
      label: item.label,
      simToCenter: item.simToCenter,
      w: item.w,
      h: item.h,
      targetX: item.x,
      targetY: item.y,
      x: old ? old.x : item.x * 0.6,
      y: old ? old.y : item.y * 0.6,
    };
  });
  lastSpots = new Map(simNodes.map((n) => [n.movie.id, { x: n.targetX, y: n.targetY }]));
  lastSpots.set(movie.id, { x: 0, y: 0 });

  startGlideLoop();
}

function startGlideLoop() {
  if (animFrameId) cancelAnimationFrame(animFrameId);

  let last = performance.now();
  function tick(now) {
    const dt = Math.min(0.032, Math.max(0.004, (now - last) / 1000));
    const blend = 1 - Math.exp(-6 * dt);
    last = now;

    let moving = false;
    for (const node of simNodes) {
      const dx = node.targetX - node.x;
      const dy = node.targetY - node.y;
      if (Math.hypot(dx, dy) > 0.5) {
        node.x += dx * blend;
        node.y += dy * blend;
        moving = true;
      } else {
        node.x = node.targetX;
        node.y = node.targetY;
      }
    }

    drawMap();
    animFrameId = moving ? requestAnimationFrame(tick) : null;
  }
  animFrameId = requestAnimationFrame(tick);
}

function stopGlideLoop() {
  if (animFrameId) cancelAnimationFrame(animFrameId);
  animFrameId = null;
}

function getStatusColor(movieId) {
  const status = statuses[String(movieId)];
  if (status === "seen") return COLORS.seen;
  if (status === "want_to_see") return COLORS.want;
  return COLORS.unseen;
}

function drawLabel(text, x, y, font, color, minWidth, height, movie, isCenter) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  const w = Math.max(minWidth, ctx.measureText(text).width);
  hitTargets.push({ movie, x: x - w / 2, y: y - height / 2, w, h: height, isCenter });
}

function drawMap() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = COLORS.canvas;
  ctx.fillRect(0, 0, width, height);

  hitTargets = [];
  if (!centerMovie && !simNodes.length) return;

  const cx = width * 0.5;
  const cy = height * 0.5;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (const node of simNodes) {
    drawLabel(node.label, cx + node.x, cy + node.y, LABEL_FONT,
      getStatusColor(node.movie.id), LABEL_MIN_WIDTH, LABEL_HEIGHT, node.movie, false);
  }

  if (centerMovie) {
    drawLabel(centerLabelOf(centerMovie), cx, cy, CENTER_FONT,
      getStatusColor(centerMovie.id), CENTER_MIN_WIDTH, CENTER_HEIGHT, centerMovie, true);
  }
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawMap();
}

function findTitleAt(x, y, pad) {
  return hitTargets.find((t) =>
    x >= t.x - pad && x <= t.x + t.w + pad &&
    y >= t.y - pad && y <= t.y + t.h + pad
  );
}

function formatVibe(movie) {
  const runtime = Number(movie.runtime) || 0;
  const pace = runtime >= 150 ? "Epic & Immersive" : runtime >= 115 ? "Atmospheric & Driven" : "Tight & Punchy";
  const lead = genresOf(movie).slice(0, 2).join(" & ");
  return lead ? `${lead} · ${pace}` : pace;
}

function populateGenres(list) {
  const genres = new Set();
  for (const movie of list) genresOf(movie).forEach((g) => genres.add(g));

  genreSelect.innerHTML = `<option value="ALL">All genres</option>`;
  for (const genre of [...genres].sort()) {
    const option = document.createElement("option");
    option.value = genre;
    option.textContent = genre;
    genreSelect.appendChild(option);
  }
}

function renderDetails() {
  movieTitleEl.textContent = centerMovie.title;

  const meta = [
    centerMovie.year || "N/A",
    centerMovie.genre || "Movie",
    centerMovie.runtime ? `${centerMovie.runtime} min` : "",
    centerMovie.rating ? `★ ${Number(centerMovie.rating).toFixed(1)}` : "",
  ];
  movieMetaEl.textContent = meta.filter(Boolean).join(" · ");

  const label = document.createElement("strong");
  label.textContent = "Vibe:";
  movieVibeEl.replaceChildren(label, ` ${formatVibe(centerMovie)}`);

  movieOverviewEl.textContent = centerMovie.overview || "No description available.";

  const currentStatus = statuses[String(centerMovie.id)] || "";
  statusButtons.forEach((btn) => {
    btn.classList.toggle("selected", (btn.dataset.status || "") === currentStatus);
  });
}

function renderTrail() {
  trailListEl.innerHTML = "";
  trail.forEach((id, index) => {
    const movie = movieById.get(id);
    if (!movie) return;

    const item = document.createElement("li");
    item.textContent = `${index + 1}. ${movie.title}`;
    item.classList.toggle("current", movie.id === centerMovie.id);
    item.addEventListener("click", () => selectMovie(movie, { pushTrail: false }));
    trailListEl.appendChild(item);
  });
  trailListEl.scrollTop = trailListEl.scrollHeight;
}

function renderSidebar() {
  if (!centerMovie) {
    detailsPanel.classList.add("hidden");
    emptyCanvasHint.classList.remove("hidden");
    trailListEl.innerHTML = "";
    return;
  }

  emptyCanvasHint.classList.add("hidden");
  detailsPanel.classList.remove("hidden");
  renderDetails();
  renderTrail();
}

function selectMovie(movie, { pushTrail = true, newSearch = false } = {}) {
  if (!movie) return;

  if (newSearch) previousCenterId = null;
  if (previousCenterId !== null && previousCenterId !== movie.id) {
    if (!backLinks.has(movie.id)) backLinks.set(movie.id, new Set());
    backLinks.get(movie.id).add(previousCenterId);
  }
  previousCenterId = movie.id;
  centerMovie = movie;

  if (pushTrail) {
    trail = trail.filter((id) => id !== movie.id);
    trail.push(movie.id);
    trail = trail.slice(-TRAIL_LIMIT);
  } else if (!trail.includes(movie.id)) {
    trail.push(movie.id);
  }

  rebuildSimulation(movie);
  renderSidebar();
}

function resetMap() {
  stopGlideLoop();
  centerMovie = null;
  trail = [];
  simNodes = [];
  previousCenterId = null;
  backLinks.clear();
  lastSpots = new Map();
  selectedGenre = "ALL";
  genreSelect.value = "ALL";
  searchInput.value = "";
  searchResults.classList.add("hidden");
  renderSidebar();
  drawMap();
}

async function setStatus(nextStatus) {
  if (!centerMovie) return;
  const id = String(centerMovie.id);

  if (nextStatus) statuses[id] = nextStatus;
  else delete statuses[id];
  renderSidebar();
  drawMap();

  try {
    const res = await fetch("/api/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: centerMovie.id, status: nextStatus || null }),
    });
    if (res.ok) {
      statuses = await res.json();
      renderSidebar();
      drawMap();
    }
  } catch (err) {
    console.error("Failed to save watch status:", err);
  }
}

function showSearchResults() {
  const query = searchInput.value.trim().toLowerCase();
  searchResults.innerHTML = "";

  const matches = query
    ? movies.filter((m) => matchesGenre(m, selectedGenre) && m.title.toLowerCase().includes(query)).slice(0, SEARCH_LIMIT)
    : [];
  if (!matches.length) {
    searchResults.classList.add("hidden");
    return;
  }

  for (const movie of matches) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "search-result-item";

    const title = document.createElement("span");
    title.textContent = movie.title;
    const year = document.createElement("span");
    year.className = "search-result-year";
    year.textContent = movie.year || "";
    button.append(title, year);

    button.addEventListener("click", () => {
      searchInput.value = movie.title;
      searchResults.classList.add("hidden");
      selectMovie(movie, { newSearch: true });
    });
    searchResults.appendChild(button);
  }
  searchResults.classList.remove("hidden");
}

searchInput.addEventListener("input", showSearchResults);

document.addEventListener("click", (e) => {
  if (!e.target.closest(".search-box")) searchResults.classList.add("hidden");
});

genreSelect.addEventListener("change", () => {
  selectedGenre = genreSelect.value;
  if (centerMovie) rebuildSimulation(centerMovie);
});

statusButtons.forEach((btn) => {
  btn.addEventListener("click", (event) => {
    event.preventDefault();
    setStatus(btn.dataset.status || "");
  });
});

resetBtn.addEventListener("click", resetMap);

canvas.addEventListener("click", (e) => {
  const rect = canvas.getBoundingClientRect();
  const hit = findTitleAt(e.clientX - rect.left, e.clientY - rect.top, 6);
  if (hit && !hit.isCenter) selectMovie(hit.movie);
});

canvas.addEventListener("mousemove", (e) => {
  const hit = findTitleAt(e.offsetX, e.offsetY, 0);
  canvas.style.cursor = hit && !hit.isCenter ? "pointer" : "default";
});

window.addEventListener("resize", resizeCanvas);

async function init() {
  try {
    const [moviesRes, statusRes] = await Promise.all([fetch("/api/movies"), fetch("/api/status")]);
    if (!moviesRes.ok) throw new Error(`Movies request failed (${moviesRes.status})`);

    movies = await moviesRes.json();
    statuses = statusRes.ok ? await statusRes.json() : {};
  } catch (err) {
    console.error(err);
    emptyCanvasHint.textContent = "Could not load the movies. Is the server running?";
    emptyCanvasHint.classList.remove("hidden");
    return;
  }

  movieById = new Map(movies.map((m) => [m.id, m]));
  populateGenres(movies);
  resizeCanvas();
  resetMap();
}

init();