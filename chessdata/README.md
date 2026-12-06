# chessdata

Chess.com games and puzzle stats for `jaceiverson`, plus a static dashboard.

```
chessdata/
  scripts/update_chess_data.py   refreshes everything in data/
  data/
    chess_games.csv              one row per finished game
    raw_games/YYYY_MM.json       monthly archives as Chess.com returns them (~5 MB)
    puzzles/puzzles_daily.csv    one row per day with rated puzzles
    puzzles/puzzle_summary.csv   current rating, percentile, best streak
    puzzles/puzzle_rush.csv      recent Puzzle Rush runs
    puzzles/puzzles_recent.csv   last 25 rated puzzles
    puzzles/puzzle_stats_raw.json
    last_updated.txt
    data.js                      all dashboard CSVs in one script (generated)
  dashboard/
    index.html                   the dashboard (Games and Puzzles tabs)
    chess.css                    dashboard styles, built on the site's css/style.css
    puzzles.js                   puzzles tab code
    dash-shim.js                 loads the CSVs and runs the charts
```

## Refresh the data

```sh
python3 scripts/update_chess_data.py           # re-fetches the last two months of games + all puzzle stats
python3 scripts/update_chess_data.py --full    # re-downloads every monthly game archive
python3 scripts/update_chess_data.py --js-only # only rebuilds data/data.js from the CSVs
```

The script uses only the Python standard library and needs no login.
- Games come from the public API at `api.chess.com/pub`.
- Puzzle stats come from the same request Chess.com's stats page makes. That request is not a documented API, so it may change.

## View the dashboard

Every run also writes `data/data.js`, which holds every CSV in one script. With it the page works anywhere: on the site, on a local server, or opened by double-clicking `dashboard/index.html`. If `data.js` is missing, the page fetches the CSVs instead, which needs a server.

To preview with the site's styles and photos, serve the repo root:

```sh
cd jaceiversonprofile && python3 -m http.server 8000
# open http://localhost:8000/chessdata/dashboard/
```

On GitHub Pages it will be at `/chessdata/dashboard/`. Its styles come from the site's `css/style.css` (colors, fonts, navbar, header, footer) plus `dashboard/chess.css`. d3 loads from jsDelivr.

## Notes

- Anything committed here is public on the site, including every game link and rating.
- The dashboard doesn't use `raw_games/`, which is only a cache for the script. Leave it out of git with `chessdata/data/raw_games/` in `.gitignore`. The script then re-downloads it the first time it runs on a new machine.
