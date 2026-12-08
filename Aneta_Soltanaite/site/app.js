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
let genreBrowseMode = false;

let centerMovie = null;
let trail = [];

let shownIds = new Set();
let simNodes = [];

let animFrameId = null;
let lastFrameTime = 0;
let hitTargets = [];

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "into", "after",
  "when", "where", "who", "whom", "their", "there", "they", "them", "have",
  "has", "had", "was", "were", "are", "is", "be", "been", "being", "a", "an",
  "of", "to", "in", "on", "at", "by", "as", "it", "its", "his", "her", "out",
  "up", "down", "over", "under", "about", "one", "two", "three", "new", "man",
  "woman", "life", "world", "story", "young", "find", "finds", "must", "will"
]);

const MOOD_LEXICON = {
  dark_thriller: [
    "dark", "obsessive", "obsession", "manipulative", "deception", "lies", "secret",
    "secrets", "investigation", "detective", "murder", "killer", "crime", "criminal",
    "night", "media", "press", "journalist", "reporter", "missing", "wife", "husband",
    "marriage", "twisted", "paranoia", "suspense", "psychological", "revenge", "guilt",
    "trap", "danger", "stalk", "chase", "noir", "bleak", "gritty", "zodiac", "gone"
  ],
  emotional_drama: [
    "family", "grief", "loss", "love", "relationship", "mother", "father",
    "son", "daughter", "brother", "sister", "memory", "memories", "past", "hope",
    "healing", "alone", "loneliness", "identity", "dream", "dreams", "struggle",
    "heart", "soul", "human", "truth", "forgive", "forgiveness", "home", "broken"
  ],
  sci_fi_mindbend: [
    "space", "planet", "earth", "future", "time", "reality", "alien", "aliens",
    "ai", "artificial", "experiment", "simulation", "dimension", "voyage", "mission",
    "colony", "machine", "machines", "quantum", "cosmic", "stars", "orbit", "survival"
  ],
  adventure_action: [
    "war", "battle", "fight", "soldier", "army", "mission", "escape", "quest",
    "kingdom", "ancient", "weapon", "hero", "heist", "gang", "outlaw", "survival",
    "action", "explosive", "vengeance", "merciless", "rogue", "strike"
  ],
  light_fun: [
    "funny", "comedy", "hilarious", "wedding", "party", "friends", "friendship",
    "college", "road", "trip", "quirky", "charming", "romance", "romantic",
    "misadventure", "awkward", "laugh", "laughs", "summer", "crazy"
  ],
  horror_supernatural: [
    "haunted", "ghost", "ghosts", "demon", "evil", "curse", "cursed", "blood",
    "terror", "nightmare", "monster", "monsters", "witch", "possession", "shadow",
    "shadows", "scream", "creepy", "supernatural", "spirit", "spirits", "get out"
  ]
};

function normalizeStatus(raw) {
  if (raw === "seen" || raw === "watched") return "seen";
  if (raw === "want_to_see" || raw === "watchlist") return "want_to_see";
  return "";
}

function getStatusColor(movieId) {
  const st = normalizeStatus(statuses[String(movieId)]);
  if (st === "seen") return "#e557c4";
  if (st === "want_to_see") return "#f28531";
  return "#141414";
}

function matchesGenre(movie, genre) {
  if (!genre || genre === "ALL") return true;
  if (movie.genre === genre) return true;
  return Array.isArray(movie.genres) && movie.genres.includes(genre);
}

function populateGenres(list) {
  const set = new Set();
  for (const m of list) {
    if (m.genre) set.add(m.genre);
    if (Array.isArray(m.genres)) {
      for (const g of m.genres) {
        if (g) set.add(g);
      }
    }
  }
  genreSelect.innerHTML = `<option value="ALL">All genres</option>`;
  [...set].sort().forEach((g) => {
    const opt = document.createElement("option");
    opt.value = g;
    opt.textContent = g;
    genreSelect.appendChild(opt);
  });
}

function extractKeywords(movie) {
  const text = `${movie.title || ""} ${movie.overview || ""}`.toLowerCase();
  const words = text.match(/[a-z]{4,}/g) || [];
  const kw = new Set();
  for (const w of words) {
    if (!STOP_WORDS.has(w)) kw.add(w);
  }
  return kw;
}

function getMoodProfile(movie) {
  const genres = new Set(
    (movie.genres && movie.genres.length ? movie.genres : [movie.genre].filter(Boolean)).map((g) =>
      String(g).toLowerCase()
    )
  );
  const text = ` ${`${movie.title || ""} ${movie.overview || ""}`.toLowerCase().replace(/[^a-z]+/g, " ")} `;

  const scores = {
    dark_thriller: 0,
    emotional_drama: 0,
    sci_fi_mindbend: 0,
    adventure_action: 0,
    light_fun: 0,
    horror_supernatural: 0,
  };

  if (genres.has("thriller") || genres.has("crime") || genres.has("mystery")) {
    scores.dark_thriller += 1.5;
  }
  if (genres.has("drama")) {
    scores.emotional_drama += 1.0;
    scores.dark_thriller += 0.4;
  }
  if (genres.has("science fiction") || genres.has("fantasy")) {
    scores.sci_fi_mindbend += 1.3;
  }
  if (genres.has("action") || genres.has("adventure") || genres.has("war")) {
    scores.adventure_action += 1.3;
  }
  if (genres.has("comedy") || genres.has("romance") || genres.has("family")) {
    scores.light_fun += 1.25;
  }
  if (genres.has("horror")) {
    scores.horror_supernatural += 1.4;
    scores.dark_thriller += 0.45;
  }

  for (const [bucket, words] of Object.entries(MOOD_LEXICON)) {
    for (const term of words) {
      if (text.includes(` ${term} `)) {
        scores[bucket] += 0.35;
      }
    }
  }

  return scores;
}

function moodSimilarity(a, b) {
  const pA = getMoodProfile(a);
  const pB = getMoodProfile(b);
  const keys = Object.keys(pA);

  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (const k of keys) {
    dot += pA[k] * pB[k];
    magA += pA[k] * pA[k];
    magB += pB[k] * pB[k];
  }
  if (magA === 0 || magB === 0) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(magA) * Math.sqrt(magB))));
}

function getTopTwoGenres(movie) {
  if (!movie) return [];
  if (Array.isArray(movie.genres) && movie.genres.length) {
    return movie.genres
      .map((g) => String(g || "").trim())
      .filter(Boolean)
      .slice(0, 2);
  }
  return movie.genre ? [String(movie.genre).trim()] : [];
}

function normalizedSimilarity(base, candidate) {
  if (!base || !candidate || base.id === candidate.id) return 0;

  const topA = getTopTwoGenres(base);
  const topB = getTopTwoGenres(candidate);
  const setA = new Set(topA);
  const setB = new Set(topB);

  let sharedTopTwo = 0;
  for (const g of setA) {
    if (setB.has(g)) sharedTopTwo += 1;
  }
  const unionTopTwo = new Set([...topA, ...topB]).size || 1;
  const twoGenreJaccard = (base.genres || []).filter((g) => (candidate.genres || []).includes(g)).length /
  (new Set([...(base.genres || []), ...(candidate.genres || [])]).size || 1);

  const primaryA = topA[0] || base.genre || "";
  const primaryB = topB[0] || candidate.genre || "";
  const samePrimary = primaryA && primaryB && primaryA === primaryB ? 1 : 0;

  const kwA = extractKeywords(base);
  const kwB = extractKeywords(candidate);
  let sharedKw = 0;
  for (const k of kwA) {
    if (kwB.has(k)) sharedKw += 1;
  }
  const kwSim = Math.min(1, sharedKw / 2.5);

  const vibeSim = moodSimilarity(base, candidate);

  const rtDiff = Math.abs((Number(base.runtime) || 105) - (Number(candidate.runtime) || 105));
  const rtSimilarity = Math.max(0, 1 - rtDiff / 90);

  const yearDiff =
    base.year && candidate.year
      ? Math.min(28, Math.abs(Number(base.year) - Number(candidate.year)))
      : 12;
  const yearSimilarity = 1 - yearDiff / 28;

  const weighted =
    vibeSim * 3.1 +
    twoGenreJaccard * 2.2 +
    samePrimary * 0.55 +
    kwSim * 1.5 +
    rtSimilarity * 0.6 +
    yearSimilarity * 0.6 +
    3 * Math.min(1, Math.log(Math.max(1, candidate.votes || 1)) / Math.log(40000));

  return Math.max(0, Math.min(1, weighted / 11.55));
}


function formatVibe(movie) {
  const genres = movie.genres && movie.genres.length ? movie.genres : [movie.genre].filter(Boolean);
  const rt = Number(movie.runtime) || 0;
  const pace = rt >= 150 ? "Epic & Immersive" : rt >= 115 ? "Atmospheric & Driven" : "Tight & Punchy";
  const lead = genres.slice(0, 2).join(" & ");
  return lead ? `${lead} · ${pace}` : pace;
}

function resolveOverlaps(nodes, width, height, centerW, centerH) {
  const padX = 16;
  const padY = 10;
  const boundX = Math.max(140, width * 0.5 - 14);
  const boundY = Math.max(110, height * 0.5 - 14);

  for (let pass = 0; pass < 300; pass++) {
    let anyOverlap = false;

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];

      if (centerMovie) {
        const reqCX = (a.w + centerW) * 0.5 + 30;
        const reqCY = (a.h + centerH) * 0.5 + 18;
        const ovX = reqCX - Math.abs(a.x);
        const ovY = reqCY - Math.abs(a.y);

        if (ovX > 0 && ovY > 0) {
          anyOverlap = true;
          if (ovX < ovY) {
            a.x += (a.x >= 0 ? 1 : -1) * (ovX + 1.2);
          } else {
            a.y += (a.y >= 0 ? 1 : -1) * (ovY + 1.2);
          }
        }
      }

      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const reqX = (a.w + b.w) * 0.5 + padX;
        const reqY = (a.h + b.h) * 0.5 + padY;

        const ovX = reqX - Math.abs(dx);
        const ovY = reqY - Math.abs(dy);

        if (ovX > 0 && ovY > 0) {
          anyOverlap = true;
          if (ovX < ovY) {
            const dir = dx >= 0 ? 1 : -1;
            const shift = ovX * 0.54 + 0.8;
            a.x -= dir * shift;
            b.x += dir * shift;
          } else {
            const dir = dy >= 0 ? 1 : -1;
            const shift = ovY * 0.54 + 0.8;
            a.y -= dir * shift;
            b.y += dir * shift;
          }
        }
      }

      const maxX = Math.max(60, boundX - a.w * 0.5);
      const maxY = Math.max(50, boundY - a.h * 0.5);
      if (a.x < -maxX) a.x = -maxX;
      else if (a.x > maxX) a.x = maxX;
      if (a.y < -maxY) a.y = -maxY;
      else if (a.y > maxY) a.y = maxY;
    }

    if (!anyOverlap) break;
  }
}

function rebuildSimulation(movie) {
  const width = canvas.clientWidth || 1100;
  const height = canvas.clientHeight || 760;

  let candidates = [];
  if (genreBrowseMode && selectedGenre !== "ALL") {
    candidates = movies
      .filter((m) => (!movie || m.id !== movie.id) && matchesGenre(m, selectedGenre))
      .slice(0, 65)
      .map((m) => ({
        movie: m,
        sim: movie ? normalizedSimilarity(movie, m) : 0.5,
      }));
  } else {
    candidates = pickDiscoveryNeighbors(movie, 60);
  }

  const rawTargets = computeOpenCanvasTargets(candidates, width, height);
  ctx.font = `500 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

  const centerLabel = movie
    ? movie.title.length > 36
      ? `${movie.title.slice(0, 35)}…`
      : movie.title
    : "";
  ctx.font = `700 16px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  const centerW = movie ? Math.max(80, ctx.measureText(centerLabel).width) : 0;
  const centerH = movie ? 24 : 0;

  ctx.font = `500 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

  const settledTargets = rawTargets.map((t) => {
    const label = t.movie.title.length > 28 ? `${t.movie.title.slice(0, 27)}…` : t.movie.title;
    const w = Math.max(46, ctx.measureText(label).width);
    const h = 17;
    return {
      movie: t.movie,
      label,
      simToCenter: t.simToCenter,
      x: t.tx,
      y: t.ty,
      w,
      h,
    };
  });

  resolveOverlaps(settledTargets, width, height, centerW, centerH);

  simNodes = settledTargets.map((item, idx) => {
    const angle = (idx / Math.max(1, settledTargets.length)) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
    const startRadius = 110 + Math.random() * 240;
    return {
      movie: item.movie,
      label: item.label,
      simToCenter: item.simToCenter,
      targetX: item.x,
      targetY: item.y,
      x: Math.cos(angle) * startRadius * 1.4,
      y: Math.sin(angle) * startRadius * 0.98,
      w: item.w,
      h: item.h,
    };
  });

  startGlideLoop();
}

function selectMovie(movie, { pushTrail = true, resetDiscovery = false } = {}) {
  if (!movie) return;

  if (resetDiscovery) {
    shownIds = new Set([movie.id]);
  } else {
    shownIds.add(movie.id);
  }

  centerMovie = movie;

  if (pushTrail) {
    const existingIdx = trail.indexOf(movie.id);
    if (existingIdx !== -1) {
      trail.splice(existingIdx, 1);
    }
    trail.push(movie.id);
    if (trail.length > 30) {
      trail = trail.slice(trail.length - 30);
    }
  } else if (!trail.includes(movie.id)) {
    trail.push(movie.id);
  }

  rebuildSimulation(movie);
  renderSidebar();
}

function resetMap() {
  if (animFrameId) {
    cancelAnimationFrame(animFrameId);
    animFrameId = null;
  }
  centerMovie = null;
  trail = [];
  simNodes = [];
  shownIds = new Set();
  selectedGenre = "ALL";
  genreBrowseMode = false;
  genreSelect.value = "ALL";
  searchInput.value = "";
  searchResults.classList.add("hidden");
  hitTargets = [];
  renderSidebar();
  drawMap();
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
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
  movieTitleEl.textContent = centerMovie.title;

  const yearPart = centerMovie.year || "N/A";
  const genrePart = centerMovie.genre || (centerMovie.genres && centerMovie.genres[0]) || "Movie";
  const runtimePart = centerMovie.runtime ? `${centerMovie.runtime} min` : "";
  const ratingPart = centerMovie.rating ? `★ ${Number(centerMovie.rating).toFixed(1)}` : "";
  movieMetaEl.textContent = [yearPart, genrePart, runtimePart, ratingPart]
    .filter(Boolean)
    .join(" · ");

  movieVibeEl.innerHTML = `<strong>Vibe:</strong> ${escapeHtml(formatVibe(centerMovie))}`;
  movieOverviewEl.textContent = centerMovie.overview || "No description available.";

  const currentStatus = normalizeStatus(statuses[String(centerMovie.id)]);
  statusButtons.forEach((btn) => {
    const btnStatus = btn.dataset.status || "";
    btn.classList.toggle("selected", btnStatus === currentStatus);
  });

  trailListEl.innerHTML = "";
  trail.forEach((id, index) => {
    const m = movieById.get(id);
    if (!m) return;
    const li = document.createElement("li");
    li.textContent = `${index + 1}. ${m.title}`;
    if (m.id === centerMovie.id) {
      li.classList.add("current");
    }
    li.addEventListener("click", () => {
      selectMovie(m, { pushTrail: false });
    });
    trailListEl.appendChild(li);
  });
  trailListEl.scrollTop = trailListEl.scrollHeight;
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawMap();
}

function drawMap() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#fff7fe";
  ctx.fillRect(0, 0, width, height);

  if (!centerMovie && !simNodes.length) return;

  const cx = width * 0.5;
  const cy = height * 0.5;

  hitTargets = [];
  ctx.font = `500 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

  for (const node of simNodes) {
    const screenX = cx + node.x;
    const screenY = cy + node.y;
    const textW = Math.max(46, ctx.measureText(node.label).width);
    const textH = 17;

    ctx.fillStyle = getStatusColor(node.movie.id);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(node.label, screenX, screenY);

    hitTargets.push({
      movie: node.movie,
      x: screenX - textW / 2,
      y: screenY - textH / 2,
      w: textW,
      h: textH,
      isCenter: false,
    });
  }

  if (centerMovie) {
    ctx.font = `700 16px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    const centerLabel =
      centerMovie.title.length > 36
        ? `${centerMovie.title.slice(0, 35)}…`
        : centerMovie.title;
    const centerW = Math.max(80, ctx.measureText(centerLabel).width);
    const centerH = 24;

    ctx.fillStyle = getStatusColor(centerMovie.id);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(centerLabel, cx, cy);

    hitTargets.push({
      movie: centerMovie,
      x: cx - centerW / 2,
      y: cy - centerH / 2,
      w: centerW,
      h: centerH,
      isCenter: true,
    });
  }
}

genreSelect.addEventListener("change", () => {
  selectedGenre = genreSelect.value;
  genreBrowseMode = false;
  if (centerMovie) rebuildSimulation(centerMovie);
});

searchInput.addEventListener("input", () => {
  const q = searchInput.value.trim().toLowerCase();
  if (!q) {
    searchResults.classList.add("hidden");
    searchResults.innerHTML = "";
    return;
  }

  const matches = movies
    .filter((m) => matchesGenre(m, selectedGenre) && m.title.toLowerCase().includes(q))
    .slice(0, 8);

  searchResults.innerHTML = "";
  if (!matches.length) {
    searchResults.classList.add("hidden");
    return;
  }

  matches.forEach((m) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "search-result-item";
    btn.innerHTML = `<span>${escapeHtml(m.title)}</span><span class="search-result-year">${escapeHtml(m.year || "")}</span>`;
    btn.addEventListener("click", () => {
      genreBrowseMode = false;
      searchInput.value = m.title;
      searchResults.classList.add("hidden");
      selectMovie(m, { pushTrail: true, resetDiscovery: true });
    });
    searchResults.appendChild(btn);
  });

  searchResults.classList.remove("hidden");
});

document.addEventListener("click", (e) => {
  if (!e.target.closest(".search-box")) {
    searchResults.classList.add("hidden");
  }
});

statusButtons.forEach((btn) => {
  btn.addEventListener("click", async (event) => {
    event.preventDefault();
    if (!centerMovie) return;

    const idKey = String(centerMovie.id);
    const nextStatus = btn.dataset.status || "";

    if (nextStatus) {
      statuses[idKey] = nextStatus;
    } else {
      delete statuses[idKey];
    }

    renderSidebar();
    drawMap();

    try {
      const res = await fetch("/api/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: centerMovie.id,
          status: nextStatus || null,
        }),
      });
      if (res.ok) {
        const saved = await res.json();
        if (saved && typeof saved === "object" && !Array.isArray(saved)) {
          statuses = saved;
          renderSidebar();
          drawMap();
        }
      }
    } catch (err) {
      console.error("Failed to save watch status:", err);
    }
  });
});

resetBtn.addEventListener("click", resetMap);

canvas.addEventListener("click", (e) => {
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;

  const pad = 6;
  const hit = hitTargets.find(
    (t) =>
      x >= t.x - pad &&
      x <= t.x + t.w + pad &&
      y >= t.y - pad &&
      y <= t.y + t.h + pad
  );

  if (hit && !hit.isCenter) {
    genreBrowseMode = false;
    selectMovie(hit.movie, { pushTrail: true });
  }
});

window.addEventListener("resize", resizeCanvas);

async function init() {
  const [moviesRes, statusRes] = await Promise.all([
    fetch("/api/movies"),
    fetch("/api/status"),
  ]);

  movies = await moviesRes.json();
  statuses = await statusRes.json();
  movieById = new Map(movies.map((m) => [m.id, m]));

  populateGenres(movies);
  resizeCanvas();
  resetMap();
}

init();

var lastBaseId = null;
var backLinks = new Map();
var lastSpots = new Map();

function pickDiscoveryNeighbors(base, count = 45) {
  if (!base) return [];
  if (lastBaseId !== null && lastBaseId !== base.id) {
    if (!backLinks.has(base.id)) backLinks.set(base.id, new Set());
    backLinks.get(base.id).add(lastBaseId);
  }
  lastBaseId = base.id;

  const others = movies.filter((m) => m.id !== base.id);
  const inGenre = others.filter((m) => matchesGenre(m, selectedGenre));
  const ranked = (inGenre.length >= count ? inGenre : others)
    .map((m) => ({ movie: m, sim: normalizedSimilarity(base, m) }))
    .sort((a, b) => b.sim - a.sim || (b.movie.rating || 0) - (a.movie.rating || 0));

  const picked = new Map();
  for (const id of backLinks.get(base.id) || []) {
    const m = movieById.get(id);
    if (m) picked.set(id, { movie: m, sim: normalizedSimilarity(base, m) });
  }

  if (selectedGenre === "ALL") {
    const covered = new Set(getTopTwoGenres(base));
    for (const item of ranked) {
      const genre = getTopTwoGenres(item.movie)[0];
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

function startGlideLoop() {
  if (animFrameId) cancelAnimationFrame(animFrameId);
  for (const n of simNodes) {
    const old = lastSpots.get(n.movie.id);
    n.x = old ? old.x : n.targetX * 0.6;
    n.y = old ? old.y : n.targetY * 0.6;
  }
  lastSpots = new Map(simNodes.map((n) => [n.movie.id, { x: n.targetX, y: n.targetY }]));
  if (centerMovie) lastSpots.set(centerMovie.id, { x: 0, y: 0 });

  let last = performance.now();
  function tick(now) {
    const blend = 1 - Math.exp(-6 * Math.min(0.032, Math.max(0.004, (now - last) / 1000)));
    last = now;
    let moving = false;
    for (const n of simNodes) {
      const dx = n.targetX - n.x;
      const dy = n.targetY - n.y;
      if (Math.hypot(dx, dy) > 0.5) {
        n.x += dx * blend;
        n.y += dy * blend;
        moving = true;
      } else {
        n.x = n.targetX;
        n.y = n.targetY;
      }
    }
    drawMap();
    animFrameId = moving ? requestAnimationFrame(tick) : null;
  }
  animFrameId = requestAnimationFrame(tick);
}

document.getElementById("mapCanvas").addEventListener("mousemove", (e) => {
  const over = hitTargets.some((t) => !t.isCenter &&
    e.offsetX >= t.x && e.offsetX <= t.x + t.w && e.offsetY >= t.y && e.offsetY <= t.y + t.h);
  e.target.style.cursor = over ? "pointer" : "default";
});

const rememberFor = (fn) => {
  const cache = new Map();
  return (movie) => {
    if (!cache.has(movie)) cache.set(movie, fn(movie));
    return cache.get(movie);
  };
};
getMoodProfile = rememberFor(getMoodProfile);
extractKeywords = rememberFor(extractKeywords);

function seeded(n) {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function computeOpenCanvasTargets(items, width, height) {
  const sims = items.map((i) => i.sim);
  const max = Math.max(...sims);
  const span = Math.max(0.01, max - Math.min(...sims));
  const centerId = centerMovie ? Number(centerMovie.id) : 0;

  return items.map((item) => {
    const key = Number(item.movie.id) + centerId * 31;
    const angle = seeded(key) * Math.PI * 2;
    const distance = (max - item.sim) / span;
    const r = Math.min(1, Math.max(0.15, 0.18 + 0.78 * distance + (seeded(key + 1) - 0.5) * 0.2));
    return {
      movie: item.movie,
      simToCenter: item.sim,
      tx: Math.cos(angle) * r * width * 0.47,
      ty: Math.sin(angle) * r * height * 0.46,
    };
  });
}