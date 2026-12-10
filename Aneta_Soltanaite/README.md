# Movie Map

A map of movies. Click a movie and 60 others appear around it, the closer the more similar. It is built with Flask and a canvas in the browser, on a dataset of 9,990 well-rated movies from TMDB.

[Movie-Map](https://www.movie-map.com) (part of Gnod) builds its map from what its users say they like. I wanted to test whether a map built only from data about the movies themselves (genres, description, release year, runtime and number of votes) can still put similar movies close together.

## Question

Does a movie map built only from data about the movies themselves put movies that people consider similar close together, and does it lead the user into other genres?

I tested this in three parts, all in `notebooks/analysis.ipynb`:

1. **Pairs test:** does the map show the movie people expect?
2. **Signal test:** which information matters most?
3. **Doorway test:** does the map lead into other genres, and what does that cost?

## How to run

You need Python 3.9 or newer (I used 3.12). Open a terminal in this project's folder (`Aneta_Soltanaite`) and run:

```
pip install -r requirements.txt
python scripts/server.py
```

Then open http://127.0.0.1:5000 in your browser. The commands use python and pip. If those are not found on your computer, use python3 and pip3 (macOS and Linux) or py (Windows).

If you see "Address already in use" on macOS, port 5000 is taken by AirPlay Receiver. Turn it off in System Settings, or change `port=5000` in the last line of `scripts/server.py` to `5001` and open http://127.0.0.1:5001.

To read the analysis, run `jupyter notebook notebooks/analysis.ipynb` and choose Run All. The charts are saved in `results/`. When you mark movies as seen or want-to-see on the site, they are saved in `data/watch_status.json`, which the server creates on its own.

## How the map works

The similarity of two movies is a weighted sum of seven signals: mood (from the description), genres, same main genre, keywords, runtime, release year and number of votes. The movies with the highest score appear around the clicked one. Some of the 60 are "doorways", the best match from each other main genre, so the map leads into other genres. The weights were chosen by hand. The full table is in section 2 of the notebook, and the formula is in `notebooks/similarity.py`, a Python copy of what the website does.

## Data

The movies come from TMDB (The Movie Database): every movie with at least 100 votes, sorted by rating, 9,997 rows and 15 columns in `data/tmdb_top_movies.csv`. The server keeps 9,990 of them, after dropping the ones with no name, genres or runtime. The map uses 8 of the 15 columns:

| Column | Used for |
|---|---|
| `tmdb_id` | movie id |
| `name` | title |
| `release_date` | release year |
| `genres` | genre signals and mood; the first genre is the main genre |
| `description` | mood and keywords |
| `runtime_minutes` | runtime signal |
| `vote_count` | number of votes signal |
| `vote_average` | rating, used to break ties |

The other 7 columns (`imdb_id`, `production_countries`, `country_codes`, `popularity`, `original_language`, `budget`, `revenue`) are not used.

`data/pairs.csv` has the 65 pairs of similar movies used in the pairs test:

| Column | Meaning |
|---|---|
| `pair_id` | number of the pair |
| `level` | easy, medium or hard, by how obviously alike the two movies are |
| `used_while_tuning` | `True` for the one pair used while tuning the method, which is left out of the tests |
| `movie_id`, `movie` | the first movie |
| `partner_ids`, `partners` | the expected movie, or several, separated by `\|` |

## Results

- **Pairs test:** the map showed the expected movie for **33 of 64 pairs (52%)**. A random choice of 60 movies would find a given movie in about 0.6% of cases. Easy pairs were found most often (14 of 20) and hard pairs least often (7 of 19).

![Pairs test](results/success_rate_by_level.png)

- **Signal test:** genres find the most pairs on their own (22 of 64). The number of votes matters most in the full map: without it the result drops from 33 to 21. Taking genres out did not make it worse (39). Release year and runtime add little.

![Signal test 1](results/signal_test_alone.png)
![Signal test 2](results/signal_test_without.png)

- **Doorway test:** over 300 random movies, a map shows 3.8 different genres without doorways and 18.9 with them (out of 19), and the average similarity only falls from 0.75 to 0.72.

![Doorway test 1](results/doorway_test_genres.png)
![Doorway test 2](results/doorway_test_similarity.png)

## Limitations

- The weights were chosen by hand.
- The pairs are my judgement of which movies are similar, and 64 pairs is a small number, so the results are only indications.
- The dataset only has well-known, well-rated movies (at least 100 votes), so the results may not hold for lesser-known movies.
- The number of votes helps in the test partly because people think of famous movies when they write pairs.
- The doorway test counts the genres on the map, not what users click, and reaching 19 genres is partly by design.
- I did not compare the map with one built from data that users submit.

## Project structure

```
data/        movie data and the test pairs
notebooks/   analysis.ipynb and similarity.py
results/     charts made by the notebook
scripts/     server.py, the Flask server
site/        the website (index.html, styles.css, app.js)
```

## AI use

I used Claude (Anthropic), an AI assistant, for most of the website and server code and it helped to formulate the text in `analysis.ipynb` and `README.md`. Gemini (Google) wrote the script that downloaded the movie data. I wrote the code for the analysis and visualizations, using AI tools to troubleshoot and optimize the scripts, decided what the project should test, chose the weights and the pairs, ran everything and checked the results.

This product uses the TMDB API but is not endorsed or certified by TMDB.
I did not use Movie-Map's code or data.