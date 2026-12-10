import math
import re
from pathlib import Path

import numpy as np
import pandas as pd

WEIGHTS = {
    "mood": 3.1,
    "genres": 2.2,
    "primary_genre": 0.55,
    "keywords": 1.5,
    "runtime": 0.6,
    "year": 0.6,
    "popularity": 3.0,
}

SHARED_KEYWORDS_FOR_FULL_SCORE = 2.5
RUNTIME_GAP_MINUTES = 90
DEFAULT_RUNTIME = 105
YEAR_GAP_LIMIT = 28
DEFAULT_YEAR_GAP = 12
POPULARITY_FULL_VOTES = 40000
NEIGHBOR_COUNT = 60

STOP_WORDS = {
    "the", "and", "for", "with", "from", "that", "this", "into", "after",
    "when", "where", "who", "whom", "their", "there", "they", "them", "have",
    "has", "had", "was", "were", "are", "is", "be", "been", "being", "a", "an",
    "of", "to", "in", "on", "at", "by", "as", "it", "its", "his", "her", "out",
    "up", "down", "over", "under", "about", "one", "two", "three", "new", "man",
    "woman", "life", "world", "story", "young", "find", "finds", "must", "will",
}

MOOD_LEXICON = {
    "dark_thriller": [
        "dark", "obsessive", "obsession", "manipulative", "deception", "lies", "secret",
        "secrets", "investigation", "detective", "murder", "killer", "crime", "criminal",
        "night", "media", "press", "journalist", "reporter", "missing", "wife", "husband",
        "marriage", "twisted", "paranoia", "suspense", "psychological", "revenge", "guilt",
        "trap", "danger", "stalk", "chase", "noir", "bleak", "gritty", "zodiac", "gone",
    ],
    "emotional_drama": [
        "family", "grief", "loss", "love", "relationship", "mother", "father",
        "son", "daughter", "brother", "sister", "memory", "memories", "past", "hope",
        "healing", "alone", "loneliness", "identity", "dream", "dreams", "struggle",
        "heart", "soul", "human", "truth", "forgive", "forgiveness", "home", "broken",
    ],
    "sci_fi_mindbend": [
        "space", "planet", "earth", "future", "time", "reality", "alien", "aliens",
        "ai", "artificial", "experiment", "simulation", "dimension", "voyage", "mission",
        "colony", "machine", "machines", "quantum", "cosmic", "stars", "orbit", "survival",
    ],
    "adventure_action": [
        "war", "battle", "fight", "soldier", "army", "mission", "escape", "quest",
        "kingdom", "ancient", "weapon", "hero", "heist", "gang", "outlaw", "survival",
        "action", "explosive", "vengeance", "merciless", "rogue", "strike",
    ],
    "light_fun": [
        "funny", "comedy", "hilarious", "wedding", "party", "friends", "friendship",
        "college", "road", "trip", "quirky", "charming", "romance", "romantic",
        "misadventure", "awkward", "laugh", "laughs", "summer", "crazy",
    ],
    "horror_supernatural": [
        "haunted", "ghost", "ghosts", "demon", "evil", "curse", "cursed", "blood",
        "terror", "nightmare", "monster", "monsters", "witch", "possession", "shadow",
        "shadows", "scream", "creepy", "supernatural", "spirit", "spirits", "get out",
    ],
}
MOODS = list(MOOD_LEXICON)

COMPONENTS = ["mood", "genres", "primary_genre", "keywords", "runtime", "year", "popularity"]


def load_movies(csv_path):
    df = pd.read_csv(csv_path, sep=";")
    df["runtime_minutes"] = pd.to_numeric(df["runtime_minutes"], errors="coerce")
    df = df.dropna(subset=["name", "genres", "runtime_minutes"])
    df = df[df["runtime_minutes"] > 0].copy()

    df["genre_list"] = df["genres"].map(lambda g: [p.strip() for p in str(g).split(",") if p.strip()])
    df = df[df["genre_list"].map(len) > 0]

    release = df["release_date"].fillna("").astype(str)
    df["year"] = release.str[:4].map(lambda y: int(y) if y.isdigit() else None)
    df["title"] = df["name"].astype(str)
    df["overview"] = df["description"].fillna("").astype(str)
    df["votes"] = df["vote_count"].fillna(0).astype(int)
    df["rating"] = df["vote_average"].fillna(0.0).round(2)
    df["id"] = df["tmdb_id"].astype(int)
    df["primary_genre"] = df["genre_list"].map(lambda g: g[0])
    return df.reset_index(drop=True)


def mood_profile(genres, title, overview):
    g = {x.lower() for x in genres}
    text = " " + re.sub(r"[^a-z]+", " ", f"{title} {overview}".lower()) + " "
    s = dict.fromkeys(MOODS, 0.0)
    if g & {"thriller", "crime", "mystery"}:
        s["dark_thriller"] += 1.5
    if "drama" in g:
        s["emotional_drama"] += 1.0
        s["dark_thriller"] += 0.4
    if g & {"science fiction", "fantasy"}:
        s["sci_fi_mindbend"] += 1.3
    if g & {"action", "adventure", "war"}:
        s["adventure_action"] += 1.3
    if g & {"comedy", "romance", "family"}:
        s["light_fun"] += 1.25
    if "horror" in g:
        s["horror_supernatural"] += 1.4
        s["dark_thriller"] += 0.45
    for mood, words in MOOD_LEXICON.items():
        for w in words:
            if f" {w} " in text:
                s[mood] += 0.35
    return [s[m] for m in MOODS]


def keywords(title, overview):
    words = re.findall(r"[a-z]{4,}", f"{title} {overview}".lower())
    return {w for w in words if w not in STOP_WORDS}


class SimilarityModel:
    def __init__(self, movies):
        self.movies = movies
        self.n = len(movies)
        self.ids = movies["id"].to_numpy()
        self.titles = movies["title"].tolist()
        self.index_of = {int(i): k for k, i in enumerate(self.ids)}
        self.genres = movies["genre_list"].tolist()
        self.primary = movies["primary_genre"].tolist()
        self.rating = movies["rating"].to_numpy()

        all_genres = sorted({g for gl in self.genres for g in gl})
        col = {g: k for k, g in enumerate(all_genres)}
        self.genre_matrix = np.zeros((self.n, len(all_genres)))
        for r, gl in enumerate(self.genres):
            for g in gl:
                self.genre_matrix[r, col[g]] = 1.0
        self.genre_sizes = self.genre_matrix.sum(axis=1)
        primary_codes = {g: k for k, g in enumerate(all_genres)}
        self.primary_code = np.array([primary_codes[p] for p in self.primary])

        mood = np.array([
            mood_profile(self.genres[r], self.titles[r], movies["overview"].iat[r]) for r in range(self.n)
        ])
        norms = np.sqrt((mood ** 2).sum(axis=1))
        self.mood_unit = np.divide(mood, norms[:, None], out=np.zeros_like(mood), where=norms[:, None] > 0)

        self.keywords = [keywords(self.titles[r], movies["overview"].iat[r]) for r in range(self.n)]
        self.runtime = movies["runtime_minutes"].to_numpy(dtype=float)
        self.year = movies["year"].astype(float).to_numpy()
        votes = np.maximum(1, movies["votes"].to_numpy(dtype=float))
        self.popularity = np.minimum(1.0, np.log(votes) / math.log(POPULARITY_FULL_VOTES))
        self._cache = {}

    def components(self, i):
        if i in self._cache:
            return self._cache[i]
        shared = self.genre_matrix @ self.genre_matrix[i]
        union = self.genre_sizes + self.genre_sizes[i] - shared
        genres = np.divide(shared, union, out=np.zeros(self.n), where=union > 0)

        base_kw = self.keywords[i]
        kw = np.array([len(base_kw & k) for k in self.keywords], dtype=float)

        year_gap = np.where(
            np.isnan(self.year) | np.isnan(self.year[i]),
            DEFAULT_YEAR_GAP,
            np.minimum(YEAR_GAP_LIMIT, np.abs(self.year - self.year[i])),
        )
        comp = {
            "mood": np.clip(self.mood_unit @ self.mood_unit[i], 0, 1),
            "genres": genres,
            "primary_genre": (self.primary_code == self.primary_code[i]).astype(float),
            "keywords": np.minimum(1.0, kw / SHARED_KEYWORDS_FOR_FULL_SCORE),
            "runtime": np.maximum(0.0, 1 - np.abs(self.runtime - self.runtime[i]) / RUNTIME_GAP_MINUTES),
            "year": 1 - year_gap / YEAR_GAP_LIMIT,
            "popularity": self.popularity,
        }
        self._cache[i] = comp
        return comp

    def scores(self, i, weights=None):
        w = WEIGHTS if weights is None else weights
        comp = self.components(i)
        total = sum(w.values())
        s = sum(comp[k] * w.get(k, 0.0) for k in COMPONENTS) / total
        s = np.clip(s, 0, 1)
        s[i] = 0.0
        return s

    def ranking(self, i, weights=None):
        s = self.scores(i, weights)
        order = np.lexsort((np.arange(self.n), -self.rating, -s))
        return order[order != i], s

    def neighbors(self, i, count=NEIGHBOR_COUNT, doorways=True, weights=None):
        ranked, _ = self.ranking(i, weights)
        picked = {}
        if doorways:
            covered = set(self.genres[i][:2])
            for k in ranked:
                g = self.primary[k]
                if g and g not in covered:
                    covered.add(g)
                    picked[int(k)] = True
        for k in ranked:
            if len(picked) >= count:
                break
            picked.setdefault(int(k), True)
        return list(picked)

    def rank_of(self, i, j, weights=None):
        ranked, _ = self.ranking(i, weights)
        return int(np.where(ranked == j)[0][0]) + 1