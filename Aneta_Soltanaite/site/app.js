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
  if (st === "seen") return "#ec4899";
  if (st === "want_to_see") return "#2563eb";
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

function normalizedSimilarity(base, candidate) {
  if (!base || !candidate || base.id === candidate.id) return 0;

  const baseGenres = new Set(base.genres || (base.genre ? [base.genre] : []));
  const candGenres = new Set(candidate.genres || (candidate.genre ? [candidate.genre] : []));
  let sharedGenres = 0;
  for (const g of baseGenres) {
    if (candGenres.has(g)) sharedGenres += 1;
  }
  const unionGenres = new Set([...baseGenres, ...candGenres]).size || 1;
  const jaccard = sharedGenres / unionGenres;

  const samePrimary = base.genre && candidate.genre && base.genre === candidate.genre ? 1 : 0;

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
    vibeSim * 3.4 +
    jaccard * 2.1 +
    samePrimary * 0.9 +
    kwSim * 1.4 +
    rtSimilarity * 0.6 +
    yearSimilarity * 0.6;

  return Math.max(0, Math.min(1, weighted / 9.0));
}

function pickDiscoveryNeighbors(base, count = 65) {
  if (!base) return [];

  const genrePool = movies.filter((m) => m.id !== base.id && matchesGenre(m, selectedGenre));
  const fullPool = genrePool.length >= count ? genrePool : movies.filter((m) => m.id !== base.id);

  const withSim = fullPool.map((m) => ({
    movie: m,
    sim: normalizedSimilarity(base, m),
  }));

  const unseen = withSim.filter((item) => !shownIds.has(item.movie.id));
  const alreadyShown = withSim.filter((item) => shownIds.has(item.movie.id));

  const rankItems = (list, bonus) =>
    list.map((item) => ({
      ...item,
      rankScore: item.sim + bonus + Math.random() * 0.08,
    }));

  const ranked = [
    ...rankItems(unseen, 0.3),
    ...rankItems(alreadyShown, -0.35),
  ].sort((a, b) => b.rankScore - a.rankScore);

  const picked = ranked.slice(0, count);
  for (const item of picked) {
    shownIds.add(item.movie.id);
  }
  return picked;
}

function formatVibe(movie) {
  const genres = movie.genres && movie.genres.length ? movie.genres : [movie.genre].filter(Boolean);
  const rt = Number(movie.runtime) || 0;
  const pace = rt >= 150 ? "Epic & Immersive" : rt >= 115 ? "Atmospheric & Driven" : "Tight & Punchy";
  const lead = genres.slice(0, 2).join(" & ");
  return lead ? `${lead} · ${pace}` : pace;
}

function computeOpenCanvasTargets(items, width, height) {
  if (!items.length) return [];

  const maxX = Math.max(420, width * 0.48);
  const maxY = Math.max(300, height * 0.46);

  const sorted = [...items].sort((a, b) => b.sim - a.sim);
  const maxSim = sorted[0]?.sim || 1;
  const minSim = sorted[sorted.length - 1]?.sim || 0;
  const simSpan = Math.max(0.05, maxSim - minSim);

  const clusterCount = Math.min(10, Math.max(7, Math.floor(items.length / 7)));
  const clusters = [];

  for (let c = 0; c < clusterCount; c++) {
    const pickIdx = Math.min(
      sorted.length - 1,
      Math.floor((c / clusterCount) * sorted.length)
    );
    const seed = sorted[pickIdx];
    const relSim = (seed.sim - minSim) / simSpan;
    const distNorm = 1 - Math.max(0, Math.min(1, relSim));
    const angle = -Math.PI * 0.9 + c * ((Math.PI * 1.95) / clusterCount) + (Math.random() - 0.5) * 0.4;
    const radScale = 0.25 + distNorm * 0.74;

    clusters.push({
      movie: seed.movie,
      x: Math.cos(angle) * maxX * radScale,
      y: Math.sin(angle) * maxY * radScale,
    });
  }

  return items.map((item, idx) => {
    let bestCluster = clusters[0];
    let bestPairSim = -1;
    for (const cl of clusters) {
      const pSim = normalizedSimilarity(item.movie, cl.movie);
      if (pSim > bestPairSim) {
        bestPairSim = pSim;
        bestCluster = cl;
      }
    }

    const relSim = (item.sim - minSim) / simSpan;
    const clampedRel = Math.max(0, Math.min(1, relSim));
    const simDist = 0.22 + Math.pow(1 - clampedRel, 0.95) * 0.77;

    const sectorAngle = (idx / Math.max(1, items.length)) * Math.PI * 2;
    const angle = sectorAngle + (Math.random() - 0.5) * 0.75;

    const rawCos = Math.cos(angle);
    const rawSin = Math.sin(angle);
    const boxScale = 1 / Math.max(Math.abs(rawCos) * 0.85 + Math.abs(rawSin) * 0.15, Math.abs(rawSin) * 0.85 + Math.abs(rawCos) * 0.15, 0.65);

    const broadX = rawCos * boxScale * maxX * simDist;
    const broadY = rawSin * boxScale * maxY * simDist;

    const pull = Math.min(0.45, Math.max(0.08, bestPairSim * 0.55));
    const spread = 60 + (1 - Math.min(1, bestPairSim)) * 175;
    const cAngle = Math.random() * Math.PI * 2;
    const clusterX = bestCluster.x + Math.cos(cAngle) * spread * 1.15;
    const clusterY = bestCluster.y + Math.sin(cAngle) * spread * 0.95;

    const tx = broadX * (1 - pull) + clusterX * pull;
    const ty = broadY * (1 - pull) + clusterY * pull;

    return {
      movie: item.movie,
      simToCenter: item.sim,
      tx: Math.max(-maxX, Math.min(maxX, tx)),
      ty: Math.max(-maxY, Math.min(maxY, ty)),
    };
  });
}

function resolveOverlaps(nodes, width, height, centerW, centerH) {
  const padX = 16;
  const padY = 10;
  const boundX = Math.max(140, width * 0.5 - 14);
  const boundY = Math.max(110, height * 0.5 - 14);

  for (let pass = 0; pass < 55; pass++) {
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
    candidates = pickDiscoveryNeighbors(movie, 65);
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

function startGlideLoop() {
  if (animFrameId) {
    cancelAnimationFrame(animFrameId);
    animFrameId = null;
  }
  lastFrameTime = performance.now();

  function tick(now) {
    const dt = Math.min(0.032, Math.max(0.004, (now - lastFrameTime) / 1000));
    lastFrameTime = now;

    const blend = 1 - Math.exp(-6.2 * dt);
    let anyMoving = false;

    for (const n of simNodes) {
      const dx = n.targetX - n.x;
      const dy = n.targetY - n.y;
      if (Math.hypot(dx, dy) > 0.5) {
        n.x += dx * blend;
        n.y += dy * blend;
        anyMoving = true;
      } else {
        n.x = n.targetX;
        n.y = n.targetY;
      }
    }

    drawMap();

    if (anyMoving) {
      animFrameId = requestAnimationFrame(tick);
    } else {
      animFrameId = null;
    }
  }

  animFrameId = requestAnimationFrame(tick);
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
    if (trail.length > 10) {
      trail = trail.slice(trail.length - 10);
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
  ctx.fillStyle = "#ffffff";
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

  if (selectedGenre === "ALL") {
    genreBrowseMode = false;
    if (centerMovie) {
      rebuildSimulation(centerMovie);
    } else {
      simNodes = [];
      drawMap();
    }
    return;
  }

  genreBrowseMode = true;
  const firstInGenre = movies.find((m) => matchesGenre(m, selectedGenre));
  if (firstInGenre) {
    centerMovie = firstInGenre;
    emptyCanvasHint.classList.add("hidden");
    renderSidebar();
    rebuildSimulation(firstInGenre);
  }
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
/* ===== Movie Map fixes: keep this at the very bottom of app.js =====
   These functions intentionally replace the earlier ones with the same name. */

var lastBaseId = null;
var backLinks = new Map();   // movie id -> movies you reached it from
var lastSpots = new Map();   // where each title was on the previous map

// Stable neighbors: no randomness, no "already shown" penalty.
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

  // The movies you came from always stay, close to the center.
  const pinned = [...(backLinks.get(base.id) || [])]
    .map((id) => movieById.get(id))
    .filter(Boolean)
    .map((m) => ({ movie: m, sim: ranked[0]?.sim ?? 1 }));
  const pinnedIds = new Set(pinned.map((p) => p.movie.id));

  return [...pinned, ...ranked.filter((r) => !pinnedIds.has(r.movie.id))].slice(0, count);
}

// Same movie, same layout. Better matches sit closer to the center.
function computeOpenCanvasTargets(items, width, height) {
  return items.map((item, i) => {
    const angle = i * 2.39996 + (centerMovie ? Number(centerMovie.id) % 7 : 0);
    const r = 0.2 + 0.78 * Math.sqrt(i / Math.max(1, items.length - 1));
    return {
      movie: item.movie,
      simToCenter: item.sim,
      tx: Math.cos(angle) * r * width * 0.47,
      ty: Math.sin(angle) * r * height * 0.46,
    };
  });
}

// Gentle movement: titles slide from where they were, or drift in a little.
function startGlideLoop() {
  if (animFrameId) cancelAnimationFrame(animFrameId);
  for (const n of simNodes) {
    const old = lastSpots.get(n.movie.id);
    n.x = old ? old.x : n.targetX * 0.88;
    n.y = old ? old.y : n.targetY * 0.88;
  }
  lastSpots = new Map(simNodes.map((n) => [n.movie.id, { x: n.targetX, y: n.targetY }]));
  if (centerMovie) lastSpots.set(centerMovie.id, { x: 0, y: 0 });

  let last = performance.now();
  function tick(now) {
    const blend = 1 - Math.exp(-3.5 * Math.min(0.032, Math.max(0.004, (now - last) / 1000)));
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

// Hand cursor over clickable titles.
document.getElementById("mapCanvas").addEventListener("mousemove", (e) => {
  const over = hitTargets.some((t) => !t.isCenter &&
    e.offsetX >= t.x && e.offsetX <= t.x + t.w && e.offsetY >= t.y && e.offsetY <= t.y + t.h);
  e.target.style.cursor = over ? "pointer" : "default";
});
/* ===== Speed + layout fix: paste BELOW the previous block ===== */

// Work out each movie's mood and keywords once, then reuse them.
const rememberFor = (fn) => {
  const cache = new Map();
  return (movie) => {
    if (!cache.has(movie)) cache.set(movie, fn(movie));
    return cache.get(movie);
  };
};
getMoodProfile = rememberFor(getMoodProfile);
extractKeywords = rememberFor(extractKeywords);

// Irregular but repeatable: the same input always gives the same "random" number.
function seeded(n) {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

// Distance follows the real similarity score, not the position in the list.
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