from pathlib import Path
import json
import pandas as pd
from flask import Flask, jsonify, request, send_from_directory

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
SITE_DIR = BASE_DIR / "site"

CSV_PATH = DATA_DIR / "tmdb_top_movies.csv"
STATUS_PATH = DATA_DIR / "watch_status.json"

app = Flask(__name__, static_folder=str(SITE_DIR), static_url_path="")


def load_movies():
    if not CSV_PATH.exists():
        raise FileNotFoundError(f"Dataset not found at {CSV_PATH}")

    df = pd.read_csv(CSV_PATH, sep=";")
    df = df.dropna(subset=["name", "runtime_minutes", "genres"]).copy()
    df["runtime_minutes"] = pd.to_numeric(df["runtime_minutes"], errors="coerce")
    df = df[df["runtime_minutes"] > 0].reset_index(drop=True)

    min_rt = float(df["runtime_minutes"].min())
    max_rt = float(df["runtime_minutes"].max())
    rt_span = max(1.0, max_rt - min_rt)

    df["genre_list"] = df["genres"].apply(
        lambda g: [part.strip() for part in str(g).split(",") if part.strip()]
    )
    df["primary_genre"] = df["genre_list"].apply(lambda lst: lst[0] if lst else "Unknown")

    genres_sorted = sorted(df["primary_genre"].unique())
    genre_to_idx = {g: i for i, g in enumerate(genres_sorted)}
    genre_span = max(1, len(genres_sorted) - 1)

    movies = []
    for idx, row in df.iterrows():
        rt_val = int(row["runtime_minutes"])
        primary_g = str(row["primary_genre"])
        release = str(row["release_date"]) if pd.notna(row["release_date"]) else ""
        rating_val = round(float(row["vote_average"]), 2) if pd.notna(row["vote_average"]) else 0.0
        overview_val = str(row["description"]) if pd.notna(row["description"]) else ""

        movies.append({
            "id": int(idx),
            "title": str(row["name"]),
            "year": release[:4],
            "runtime": rt_val,
            "genre": primary_g,
            "genres": row["genre_list"],
            "rating": rating_val,
            "votes": int(row["vote_count"]) if pd.notna(row["vote_count"]) else 0,
            "overview": overview_val,
            "runtime_norm": round(((rt_val - min_rt) / rt_span) * 2.0 - 1.0, 4),
            "genre_norm": round((genre_to_idx[primary_g] / genre_span) * 2.0 - 1.0, 4),
        })

    return movies


def load_statuses():
    if STATUS_PATH.exists():
        return json.loads(STATUS_PATH.read_text(encoding="utf-8"))
    return {}


def save_statuses(statuses):
    STATUS_PATH.parent.mkdir(parents=True, exist_ok=True)
    STATUS_PATH.write_text(json.dumps(statuses, indent=2), encoding="utf-8")


@app.route("/")
def index():
    return send_from_directory(SITE_DIR, "index.html")


@app.route("/api/movies")
def api_movies():
    try:
        return jsonify(load_movies())
    except FileNotFoundError as exc:
        return jsonify({"error": str(exc)}), 404


@app.route("/api/status", methods=["GET", "POST"])
def api_status():
    statuses = load_statuses()
    if request.method == "POST":
        payload = request.get_json(force=True)
        if "id" not in payload or "status" not in payload:
            return jsonify({"error": "Missing 'id' or 'status'"}), 400
        statuses[str(payload["id"])] = payload["status"]
        save_statuses(statuses)
    return jsonify(statuses)


if __name__ == "__main__":
    app.run(debug=True, port=5000)