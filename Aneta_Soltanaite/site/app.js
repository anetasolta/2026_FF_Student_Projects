const canvas = document.getElementById("mapCanvas");
const ctx = canvas.getContext("2d");

const searchInput = document.getElementById("searchInput");
const searchResults = document.getElementById("searchResults");
const genreSelect = document.getElementById("genreSelect");
const modeBtn = document.getElementById("modeBtn");
const emptyCanvasHint = document.getElementById("emptyCanvasHint");

const detailsPanel = document.getElementById("detailsPanel");
const movieTitleEl = document.getElementById("movieTitle");
const movieMetaEl = document.getElementById("movieMeta");
const movieVibeEl = document.getElementById("movieVibe");
const movieOverviewEl = document.getElementById("movieOverview");

const statusButtons = document.querySelectorAll(".actions-row button");
const trailListEl = document.getElementById("trailList");
const resetBtn = document.getElementById("resetBtn");

const zoomInBtn = document.getElementById("zoomInBtn");
const zoomResetBtn = document.getElementById("zoomResetBtn");
const zoomOutBtn = document.getElementById("zoomOutBtn");

let movies = [];
let movieById = new Map();
let statuses = {};
let selectedGenre = "ALL";
let genreBrowseMode = false;

let centerMovie = null;
let trail = [];
let clickMode = "focus"; // "focus" | "trail"

let shownIds = new Set();
let currentRingNodes = [];

let zoom = 1;
let panX = 0;
let panY = 0;
let isDragging = false;
let dragStartX = 0;
let dragStartY = 0;
let dragMoved = false;

let popProgress = 1;
let animFrameId = null;
let hitTargets = [];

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
  if (Array.isArray(movie.genres) && movie.genres.includes(genre)) return true;
  return false;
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
  const sorted = [...set].sort();
  genreSelect.innerHTML = `<option value="ALL">All genres</option>`;
  for (const g of sorted) {
    const opt = document.createElement("option");
    opt.value = g;
    opt.textContent = g;
    genreSelect.appendChild(opt);
  }
}

// Returns a normalized similarity value in [0, 1] (1 = very similar, 0 = very different)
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
  const rtDiff = Math.abs((Number(base.runtime) || 100) - (Number(candidate.runtime) || 100));
  const rtSimilarity = Math.max(0, 1 - rtDiff / 90);

  const ratingDiff = Math.abs((Number(base.rating) || 7) - (Number(candidate.rating) || 7));
  const ratingSimilarity = Math.max(0, 1 - ratingDiff / 3.5);

  const yearDiff =
    base.year && candidate.year
      ? Math.min(40, Math.abs(Number(base.year) - Number(candidate.year)))
      : 15;
  const yearSimilarity = 1 - yearDiff / 40;

  const weighted =
    jaccard * 3.0 +
    samePrimary * 1.4 +
    rtSimilarity * 1.1 +
    ratingSimilarity * 0.8 +
    yearSimilarity * 0.6;

  // Max possible weighted score is 6.9
  return Math.max(0, Math.min(1, weighted / 6.9));
}

// Converts similarity [0..1] into radial distance from center:
// High similarity -> closer to center (minRadius)
// Low similarity -> farther from center (maxRadius)
function distanceFromSimilarity(sim, minRadius = 95, maxRadius = 310) {
  const clamped = Math.max(0, Math.min(1, sim));
  // Non-linear curve gives clear separation between closest and most distant matches
  const dissimilarity = Math.pow(1 - clamped, 1.15);
  return minRadius + dissimilarity * (maxRadius - minRadius);
}

// Pick 18 similar movies, prioritizing unseen/unshown movies for discovery
function pickDiscoveryNeighbors(base, count = 18) {
  if (!base) return [];

  const genrePool = movies.filter((m) => m.id !== base.id && matchesGenre(m, selectedGenre));
  const fullPool = genrePool.length >= count ? genrePool : movies.filter((m) => m.id !== base.id);

  const unseen = fullPool.filter((m) => !shownIds.has(m.id));
  const alreadyShown = fullPool.filter((m) => shownIds.has(m.id));

  const scoreList = (list, bonus = 0) =>
    list.map((m) => {
      const sim = normalizedSimilarity(base, m);
      return {
        movie: m,
        sim,
        rankScore: sim + bonus + Math.random() * 0.06,
      };
    });

  const ranked = [
    ...scoreList(unseen, 0.35),
    ...scoreList(alreadyShown, -0.3),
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

function triggerPopOut() {
  if (animFrameId) {
    cancelAnimationFrame(animFrameId);
    animFrameId = null;
  }
  popProgress = 0;
  const start = performance.now();
  const duration = 260;

  function step(now) {
    const t = Math.min(1, (now - start) / duration);
    popProgress = 1 - Math.pow(1 - t, 2.4);
    drawMap();
    if (t < 1) {
      animFrameId = requestAnimationFrame(step);
    } else {
      animFrameId = null;
    }
  }

  animFrameId = requestAnimationFrame(step);
}

// Builds nodes either for ALL movies in the chosen genre or 18 similar neighbors around centerMovie
// where distance from center reflects similarity (closer = more similar, farther = less similar)
function buildRingNodes(movie) {
  if (genreBrowseMode && selectedGenre !== "ALL") {
    const allInGenre = movies.filter(
      (m) => (!movie || m.id !== movie.id) && matchesGenre(m, selectedGenre)
    );
    const total = allInGenre.length;
    const perRing = 14;

    return allInGenre.map((m, idx) => {
      const ringIdx = Math.floor(idx / perRing);
      const posInRing = idx % perRing;
      const itemsInThisRing = Math.min(perRing, total - ringIdx * perRing);
      const sim = movie ? normalizedSimilarity(movie, m) : 0.5;
      const baseRingRadius = 115 + ringIdx * 72;
      const simOffset = (0.5 - sim) * 32;
      const radius = Math.max(85, baseRingRadius + simOffset);

      const angle =
        -Math.PI / 2 +
        ringIdx * 0.28 +
        (posInRing / Math.max(1, itemsInThisRing)) * Math.PI * 2;
      const label = m.title.length > 26 ? `${m.title.slice(0, 25)}…` : m.title;

      return {
        movie: m,
        label,
        angle,
        radius,
        x: 0,
        y: 0,
        w: 60,
        h: 18,
      };
    });
  }

  const neighbors = pickDiscoveryNeighbors(movie, 18);
  const total = neighbors.length;

  // Sort by similarity descending so angular spacing is even while radius reflects similarity
  const bySim = [...neighbors].sort((a, b) => b.sim - a.sim);

  return bySim.map((item, idx) => {
    const radius = distanceFromSimilarity(item.sim, 95, 310);
    // Golden-angle spiral spread prevents angular clumping while preserving radial distance
    const angle = -Math.PI / 2 + idx * 2.3999632;
    const label =
      item.movie.title.length > 26
        ? `${item.movie.title.slice(0, 25)}…`
        : item.movie.title;

    return {
      movie: item.movie,
      label,
      angle,
      radius,
      x: 0,
      y: 0,
      w: 60,
      h: 18,
    };
  });
}

function selectMovie(movie, { pushTrail = true, resetView = false, resetDiscovery = false } = {}) {
  if (!movie) return;
  if (resetDiscovery) {
    shownIds = new Set([movie.id]);
  } else {
    shownIds.add(movie.id);
  }

  centerMovie = movie;

  if (pushTrail) {
    if (clickMode === "focus") {
      const existingIdx = trail.indexOf(movie.id);
      if (existingIdx !== -1) {
        trail.splice(existingIdx, 1);
      }
      trail.push(movie.id);
      if (trail.length > 10) {
        trail = trail.slice(trail.length - 10);
      }
    } else {
      const lastId = trail[trail.length - 1];
      if (lastId !== movie.id) {
        trail.push(movie.id);
      }
    }
  } else if (!trail.includes(movie.id)) {
    trail.push(movie.id);
  }

  if (resetView) {
    zoom = 1;
    panX = 0;
    panY = 0;
  }

  currentRingNodes = buildRingNodes(movie);
  renderSidebar();
  triggerPopOut();
}

function resetMap() {
  if (animFrameId) {
    cancelAnimationFrame(animFrameId);
    animFrameId = null;
  }
  centerMovie = null;
  trail = [];
  currentRingNodes = [];
  shownIds = new Set();
  selectedGenre = "ALL";
  genreBrowseMode = false;
  genreSelect.value = "ALL";
  searchInput.value = "";
  searchResults.classList.add("hidden");
  zoom = 1;
  panX = 0;
  panY = 0;
  hitTargets = [];
  renderSidebar();
  drawMap();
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
      selectMovie(m, { pushTrail: false, resetView: false });
    });
    trailListEl.appendChild(li);
  });
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawMap();
}

// Gentle overlap separation that preserves each node's radial distance from the center
function resolveOverlapsRadial(nodes, centerBox, cx, cy, iterations = 36) {
  const padX = 12;
  const padY = 8;

  for (let iter = 0; iter < iterations; iter++) {
    let moved = false;

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];

      if (centerBox) {
        const dxC = a.x - centerBox.x;
        const dyC = a.y - centerBox.y;
        const overlapXC = (a.w + centerBox.w) * 0.5 + padX - Math.abs(dxC);
        const overlapYC = (a.h + centerBox.h) * 0.5 + padY - Math.abs(dyC);
        if (overlapXC > 0 && overlapYC > 0) {
          const dist = Math.hypot(dxC, dyC) || 1;
          const push = Math.min(overlapXC, overlapYC) * 0.65;
          a.x += (dxC / dist) * push;
          a.y += (dyC / dist) * push;
          moved = true;
        }
      }

      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const overlapX = (a.w + b.w) * 0.5 + padX - Math.abs(dx);
        const overlapY = (a.h + b.h) * 0.5 + padY - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          // Nudge mostly tangentially / perpendicular to the radius so distance to center stays faithful
          const rxA = a.x - cx;
          const ryA = a.y - cy;
          const lenA = Math.hypot(rxA, ryA) || 1;
          const tangAx = -ryA / lenA;
          const tangAy = rxA / lenA;

          const pushAmt = Math.min(overlapX, overlapY) * 0.45;
          const dir = dx * tangAx + dy * tangAy >= 0 ? 1 : -1;

          a.x -= tangAx * pushAmt * dir;
          a.y -= tangAy * pushAmt * dir;
          b.x += tangAx * pushAmt * dir;
          b.y += tangAy * pushAmt * dir;
          moved = true;
        }
      }
    }

    if (!moved) break;
  }
}

function drawMap() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  if (!centerMovie && !currentRingNodes.length) return;

  const cx = width * 0.52 + panX;
  const cy = height * 0.54 + panY;

  const centerFontSize = Math.max(13, Math.round(15 * zoom));
  ctx.font = `700 ${centerFontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  const centerLabel = centerMovie
    ? centerMovie.title.length > 34
      ? `${centerMovie.title.slice(0, 33)}…`
      : centerMovie.title
    : "";
  const centerW = centerMovie ? Math.max(70, ctx.measureText(centerLabel).width) : 0;
  const centerH = centerMovie ? centerFontSize + 6 : 0;

  const fontSize = Math.max(11, Math.round(12.5 * zoom));
  ctx.font = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

  const positioned = currentRingNodes.map((n) => {
    const r = n.radius * zoom * popProgress;
    const x = cx + Math.cos(n.angle) * r * 1.28;
    const y = cy + Math.sin(n.angle) * r * 0.92;
    const textW = Math.max(44, ctx.measureText(n.label).width);

    return {
      ...n,
      x,
      y,
      w: textW,
      h: fontSize + 4,
    };
  });

  resolveOverlapsRadial(
    positioned,
    centerMovie ? { x: cx, y: cy, w: centerW, h: centerH } : null,
    cx,
    cy
  );

  hitTargets = [];

  for (const node of positioned) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, popProgress * 1.2);
    ctx.font = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillStyle = getStatusColor(node.movie.id);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(node.label, node.x, node.y);
    ctx.restore();

    hitTargets.push({
      movie: node.movie,
      x: node.x - node.w / 2,
      y: node.y - node.h / 2,
      w: node.w,
      h: node.h,
      isCenter: false,
    });
  }

  if (centerMovie) {
    ctx.font = `700 ${centerFontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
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
      currentRingNodes = buildRingNodes(centerMovie);
      triggerPopOut();
    } else {
      currentRingNodes = [];
      drawMap();
    }
    return;
  }

  genreBrowseMode = true;
  zoom = 1;
  panX = 0;
  panY = 0;

  const firstInGenre = movies.find((m) => matchesGenre(m, selectedGenre));
  if (firstInGenre) {
    centerMovie = firstInGenre;
    emptyCanvasHint.classList.add("hidden");
    renderSidebar();
    currentRingNodes = buildRingNodes(firstInGenre);
    triggerPopOut();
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
      selectMovie(m, { pushTrail: true, resetView: true, resetDiscovery: true });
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

modeBtn.addEventListener("click", () => {
  if (clickMode === "focus") {
    clickMode = "trail";
    modeBtn.textContent = "Rabbit Hole";
    modeBtn.classList.add("active");
  } else {
    clickMode = "focus";
    modeBtn.textContent = "Focus Only";
    modeBtn.classList.remove("active");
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

function setZoom(nextZoom) {
  zoom = Math.min(2.2, Math.max(0.35, Number(nextZoom.toFixed(2))));
  drawMap();
}

zoomInBtn.addEventListener("click", () => setZoom(zoom + 0.15));
zoomOutBtn.addEventListener("click", () => setZoom(zoom - 0.15));
zoomResetBtn.addEventListener("click", () => {
  zoom = 1;
  panX = 0;
  panY = 0;
  drawMap();
});

canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  const delta = e.deltaY < 0 ? 0.1 : -0.1;
  setZoom(zoom + delta);
}, { passive: false });

canvas.addEventListener("mousedown", (e) => {
  isDragging = true;
  dragMoved = false;
  dragStartX = e.clientX - panX;
  dragStartY = e.clientY - panY;
  canvas.classList.add("dragging");
});

window.addEventListener("mousemove", (e) => {
  if (!isDragging) return;
  const nextX = e.clientX - dragStartX;
  const nextY = e.clientY - dragStartY;
  if (Math.hypot(nextX - panX, nextY - panY) > 3) {
    dragMoved = true;
  }
  panX = nextX;
  panY = nextY;
  drawMap();
});

window.addEventListener("mouseup", () => {
  if (!isDragging) return;
  isDragging = false;
  canvas.classList.remove("dragging");
});

canvas.addEventListener("click", (e) => {
  if (dragMoved) {
    dragMoved = false;
    return;
  }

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
    selectMovie(hit.movie, { pushTrail: true, resetView: false, resetDiscovery: false });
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