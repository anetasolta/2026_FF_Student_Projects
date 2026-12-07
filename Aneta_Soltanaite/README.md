# Film Map

An interactive visual map built for people who want to broaden their movie taste by experimenting with similar films and discovering new titles they might enjoy. Instead of scrolling through static lists, users can explore genres, track their watch statuses, and follow their entire discovery map from one film to the next.

## What This Site Does

The web application lets you search for movies and explore connections between them visually:
* **Explore genres and titles:** Search movies by title and filter the map by genre to see how different films relate.
* **Rabbit hole navigation:** Selecting a movie highlights similar films around it; clicking any movie title on the map sets it as the new bold center so you can go deeper.
* **Track watch statuses:** Mark movies as *Seen*, *Want to See*, or *Unseen* to keep track of what you have already watched and what you want to watch next.
* **Track your full map & trail:** Follow your entire discovery path in the **Rabbit Hole Trail**, zoom in and out (`+`, `1x`, `-`) to view the broader map, or reset it anytime with **Reset Map**.

## Data: Source and Structure

* **Primary dataset:** Movie data is stored in `data/tmdb_top_movies.csv` (a semicolon-separated `;` CSV dataset of top TMDB movies).
* **User watch status:** Watch statuses are persisted locally in `data/watch_status.json`, which is read and updated via the `/api/status` endpoint.
* **Record fields:** Each entry includes core fields such as `name`, `runtime_minutes`, and `genres`, alongside metadata, vibe tags, overview text, and user watch status displayed in the interface.

## Data Processing

Rather than relying solely on a separate pre-processed file, the dataset is cleaned and transformed dynamically when loaded by `load_movies()` in `scripts/server.py`:
* **Cleaning and filtering:** Drops rows missing `name`, `runtime_minutes`, or `genres`; converts `runtime_minutes` to numeric values and keeps only movies with positive runtimes (`> 0`).
* **Genre parsing:** Splits the raw `genres` string into a list of individual genres (`genre_list`) and extracts the first genre as `primary_genre` (defaulting to `"Unknown"` if empty).
* **Coordinate scaling:** Computes runtime bounds (`min_rt`, `max_rt`, `rt_span`) and maps primary genres to numeric indices (`genre_to_idx`, `genre_span`) so movies can be positioned on the 2D canvas.

*(Note: If you also ran a separate script or manual cleanup step to generate `tmdb_top_movies.csv`, add a brief bullet here describing that step.)*

## Running Locally

```bash
cd 2026_FF_Student_Projects/Aneta_Soltanaite
python scripts/server.py