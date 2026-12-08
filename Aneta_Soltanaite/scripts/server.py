import json
from pathlib import Path

import pandas as pd
from flask import Flask, jsonify, request, send_from_directory

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
SITE_DIR = BASE_DIR / "site"

CSV_PATH = DATA_DIR / "tmdb_top_movies.csv"
STATUS_PATH = DATA_DIR / "watch_status.json"

VALID_STATUSES = {"seen", "want_to_see"}

app = Flask(__name__, static_folder=str(SITE_DIR), static_url_path="")


def load_movies():
    if not CSV_PATH.exists():
        raise FileNotFoundError(f"Dataset not found at {CSV_PATH}")

    df = pd.read_csv(CSV_PATH, sep=";")
    df["runtime_minutes"] = pd.to_numeric(df["runtime_minutes"], errors="coerce")
    df = df.dropna(subset=["name", "genres", "runtime_minutes"])
    df = df[df["runtime_minutes"] > 0]

    movies = []
    for row in df.itertuples(index=False):
        genres = [g.strip() for g in str(row.genres).split(",") if g.strip()]
        if not genres:
            continue

        release_date = str(row.release_date) if pd.notna(row.release_date) else ""
        movies.append({
            "id": int(row.tmdb_id),
            "title": str(row.name),
            "year": release_date[:4],
            "runtime": int(row.runtime_minutes),
            "genre": genres[0],
            "genres": genres,
            "rating": round(float(row.vote_average), 2) if pd.notna(row.vote_average) else 0.0,
            "votes": int(row.vote_count) if pd.notna(row.vote_count) else 0,
            "overview": str(row.description) if pd.notna(row.description) else "",
        })
    return movies


def load_statuses():
    if not STATUS_PATH.exists():
        return {}
    try:
        data = json.loads(STATUS_PATH.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return {}
    return data if isinstance(data, dict) else {}


def save_statuses(statuses):
    STATUS_PATH.parent.mkdir(parents=True, exist_ok=True)
    STATUS_PATH.write_text(json.dumps(statuses, indent=2), encoding="utf-8")


MOVIES = load_movies()


@app.route("/")
def index():
    return send_from_directory(SITE_DIR, "index.html")


@app.route("/api/movies")
def api_movies():
    return jsonify(MOVIES)


@app.route("/api/status", methods=["GET", "POST"])
def api_status():
    statuses = load_statuses()

    if request.method == "POST":
        payload = request.get_json(silent=True) or {}
        if "id" not in payload:
            return jsonify({"error": "Missing 'id'"}), 400

        status = payload.get("status")
        key = str(payload["id"])
        if not status:
            statuses.pop(key, None)
        elif status in VALID_STATUSES:
            statuses[key] = status
        else:
            return jsonify({"error": f"Unknown status '{status}'"}), 400
        save_statuses(statuses)

    return jsonify(statuses)


if __name__ == "__main__":
    print(f"Loaded {len(MOVIES)} movies. Open http://127.0.0.1:5000")
    app.run(debug=True, port=5000)