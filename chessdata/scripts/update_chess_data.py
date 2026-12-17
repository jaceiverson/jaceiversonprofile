#!/usr/bin/env python3
"""Refresh Chess.com game and puzzle data for the chess dashboard.

Writes, relative to the chessdata/ folder:
  data/chess_games.csv           one row per finished game
  data/raw_games/YYYY_MM.json    monthly archives as Chess.com returns them
  data/puzzles/puzzles_daily.csv one row per day with rated puzzles
  data/puzzles/puzzle_summary.csv
  data/puzzles/puzzle_rush.csv
  data/puzzles/puzzles_recent.csv
  data/puzzles/puzzle_stats_raw.json
  data/last_updated.txt
  data/data.js                   all dashboard CSVs in one script, so the page also works from file://

Games come from the official public API (api.chess.com/pub). Puzzles come from
the request Chess.com's own stats page makes. That request needs no sign-in, but
it is not a documented API and may change. Run this occasionally, not in a loop.

Usage:
  python3 scripts/update_chess_data.py                 # refresh, re-fetch only recent months
  python3 scripts/update_chess_data.py --full          # re-download every monthly archive
  python3 scripts/update_chess_data.py --user someone  # another account
  python3 scripts/update_chess_data.py --js-only       # rebuild data/data.js from the CSVs, no downloads
Only the Python standard library is used.
"""
import argparse
import csv
import datetime as dt
import json
import ssl
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
RAW = DATA / "raw_games"
PUZ = DATA / "puzzles"
UA = "chess-stats-refresh/1.0 (personal dashboard script)"
DRAW_RESULTS = {"agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"}
PUZZLE_URL = "https://www.chess.com/service/stats/chesscom.stats.v1.StatsService/GetPuzzlesStats"
# The puzzle request is the one Chess.com's stats page makes, so send it the way a browser on that
# page would. Without these, Chess.com answers 403 to requests from cloud servers (GitHub Actions).
BROWSER_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept": "*/*",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": "https://www.chess.com/stats/puzzles",
    "Origin": "https://www.chess.com",
}


def _ssl_context():
    # python.org builds on macOS ship without CA certificates; use certifi or the system bundle.
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        pass
    for path in ("/etc/ssl/cert.pem", "/etc/ssl/certs/ca-certificates.crt"):
        if Path(path).exists():
            return ssl.create_default_context(cafile=path)
    return ssl.create_default_context()


SSL_CTX = _ssl_context()


def get_json(url, body=None, headers=None):
    h = {"User-Agent": UA, "Accept": "application/json"}
    if headers:
        h.update(headers)
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, headers=h, method="POST" if data else "GET")
    with urllib.request.urlopen(req, timeout=60, context=SSL_CTX) as r:
        return json.load(r)


def write_csv(path, rows, fields):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)


# ---------------------------------------------------------------- games
def refresh_games(user, full):
    RAW.mkdir(parents=True, exist_ok=True)
    archives = get_json(f"https://api.chess.com/pub/player/{user}/games/archives")["archives"]
    recent = set(archives[-2:])  # the current and previous month can still change
    fetched = 0
    for url in archives:
        y, m = url.rstrip("/").split("/")[-2:]
        out = RAW / f"{y}_{m}.json"
        if out.exists() and not full and url not in recent:
            continue
        out.write_text(json.dumps(get_json(url)))
        fetched += 1
        time.sleep(0.3)

    rows, uuid = [], None
    for f in sorted(RAW.glob("*.json")):
        for g in json.loads(f.read_text()).get("games", []):
            me = "white" if g["white"]["username"].lower() == user.lower() else "black"
            uuid = uuid or g[me].get("uuid")
            r = g[me]["result"]
            rows.append({
                "end_time": g["end_time"],
                "time_class": g["time_class"],
                "rules": g["rules"],
                "time_control": g["time_control"],
                "rated": str(g.get("rated", False)).lower(),
                "color": me,
                "my_rating": g[me]["rating"],
                "result": "win" if r == "win" else ("draw" if r in DRAW_RESULTS else "loss"),
                "result_detail": r,
                "url": g["url"],
            })
    rows.sort(key=lambda x: x["end_time"])
    write_csv(DATA / "chess_games.csv", rows, list(rows[0]) if rows else ["end_time"])
    print(f"games: {len(rows)} total, {fetched} monthly archives downloaded")
    return uuid


# ---------------------------------------------------------------- puzzles
def refresh_puzzles(player_uuid):
    d = get_json(PUZZLE_URL,
                 body={"playerId": player_uuid, "timeWindow": "TIME_WINDOW_ALL_TIME"},
                 headers={**BROWSER_HEADERS, "Content-Type": "application/json",
                          "Connect-Protocol-Version": "1", "X-Client-Version": "Web1_0"})
    PUZ.mkdir(parents=True, exist_ok=True)
    (PUZ / "puzzle_stats_raw.json").write_text(json.dumps(d, indent=1))
    ps = d.get("puzzlesStats", {})
    att = d.get("puzzlesAttempts", {})

    # Chess.com stamps each day at Pacific midnight, so the UTC date part is that day.
    daily = []
    for h in ps.get("historicalPuzzleStats", []):
        n = int(h.get("totalAttempts", 0))
        if not n:
            continue  # skips the 1969 placeholder and today's "now" row
        daily.append({
            "date": h["timestamp"][:10],
            "rating_open": h.get("ratingOpen"),
            "rating_high": h.get("ratingHigh"),
            "rating_close": h.get("ratingClose"),
            "attempts": n,
            "passed": int(h.get("totalPassed", 0)),
            "failed": int(h.get("totalFailed", 0)),
            "time_spent_s": int(h.get("timeSpent", 0)),
        })
    write_csv(PUZ / "puzzles_daily.csv", daily,
              ["date", "rating_open", "rating_high", "rating_close", "attempts", "passed", "failed", "time_spent_s"])

    summary = [{
        "current_rating": d.get("puzzlesRating", {}).get("rating"),
        "global_percentile": d.get("globalPercentile"),
        "global_rank": d.get("globalRank"),
        "total_puzzles": ps.get("totalPuzzleCount"),
        "total_correct": ps.get("totalCorrectCount"),
        "total_incorrect": ps.get("totalIncorrectCount"),
        "rated_training_seconds": ps.get("ratedTrainingTime"),
        "highest_rating_solved": ps.get("highestRatingSolved"),
        "highest_rating_solved_date": (ps.get("highestRatingSolvedDate") or "")[:10],
        "best_streak": ps.get("highestStreak"),
        "best_streak_date": (ps.get("highestStreakDate") or "")[:10],
    }]
    write_csv(PUZ / "puzzle_summary.csv", summary, list(summary[0]))

    rush = [{"timestamp": r["timestamp"], "score": r.get("result"), "longest_streak": r.get("longestStreak"),
             "time_per_puzzle_s": r.get("timePerPuzzle")} for r in att.get("recentPuzzleRushes", [])]
    write_csv(PUZ / "puzzle_rush.csv", rush, ["timestamp", "score", "longest_streak", "time_per_puzzle_s"])

    recent = [{
        "timestamp": p["timestamp"],
        "puzzle_rating": p.get("puzzleRating"),
        "rating_after": p.get("userPuzzleRating"),
        "rating_change": p.get("userRatingDiff"),
        "result": "solved" if p.get("isPassed") else "failed",
        "moves": p.get("moveCount"),
        "correct_moves": p.get("correctMoveCount", 0),
        "solve_time_s": p.get("userSolveTime"),
        "average_solve_time_s": p.get("averageSolveTime"),
        "target_solve_time_s": p.get("targetSolveTime"),
    } for p in att.get("recentRatedPuzzles", [])]
    write_csv(PUZ / "puzzles_recent.csv", recent,
              ["timestamp", "puzzle_rating", "rating_after", "rating_change", "result", "moves",
               "correct_moves", "solve_time_s", "average_solve_time_s", "target_solve_time_s"])

    total = sum(r["attempts"] for r in daily)
    print(f"puzzles: {total} rated puzzles over {len(daily)} days "
          f"(Chess.com total {ps.get('totalPuzzleCount')}), {len(rush)} rushes, {len(recent)} recent")


# ---------------------------------------------------------------- data.js
# Dataset ids must match SOURCES in dashboard/dash-shim.js.
JS_SOURCES = {
    "games": "chess_games.csv",
    "pz_daily": "puzzles/puzzles_daily.csv",
    "pz_summary": "puzzles/puzzle_summary.csv",
    "pz_rush": "puzzles/puzzle_rush.csv",
    "pz_recent": "puzzles/puzzles_recent.csv",
}


def write_data_js():
    """Bundle the dashboard CSVs into data/data.js as window.CHESS_DATA."""
    sources = {}
    for key, rel in JS_SOURCES.items():
        f = DATA / rel
        if f.exists():
            sources[key] = f.read_text()
    stamp_file = DATA / "last_updated.txt"
    payload = {"updated": stamp_file.read_text().strip() if stamp_file.exists() else None, "sources": sources}
    # json.dumps escapes quotes and newlines; also escape "<" so the text is safe even if inlined in HTML.
    body = json.dumps(payload, separators=(",", ":")).replace("<", "\\u003c")
    out = DATA / "data.js"
    out.write_text("// Generated by scripts/update_chess_data.py. Do not edit by hand.\n"
                   f"window.CHESS_DATA = {body};\n")
    print(f"data.js: {len(sources)} datasets, {out.stat().st_size // 1024} KB")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--user", default="jaceiverson")
    ap.add_argument("--full", action="store_true", help="re-download every monthly game archive")
    ap.add_argument("--skip-puzzles", action="store_true")
    ap.add_argument("--js-only", action="store_true", help="only rebuild data/data.js from the existing CSVs")
    a = ap.parse_args()
    if a.js_only:
        write_data_js()
        return
    before = snapshot()
    uuid = refresh_games(a.user, a.full)
    if not a.skip_puzzles:
        if not uuid:
            raise SystemExit("could not find the player's id in the game data")
        # The puzzle request isn't a public API and can be blocked (e.g. from a cloud server).
        # Keep the games and the last good puzzle files instead of failing the whole refresh.
        try:
            refresh_puzzles(uuid)
        except Exception as err:  # noqa: BLE001
            print(f"puzzles: skipped, request failed ({err})")
    stamp_file = DATA / "last_updated.txt"
    if snapshot() != before or not stamp_file.exists():
        stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        stamp_file.write_text(stamp + "\n")
        print("data changed, updated", stamp)
    else:
        print("no new data; last_updated.txt left alone")
    write_data_js()
    print("done")


def snapshot():
    """The dashboard's CSVs as they are now, to tell whether a refresh changed anything."""
    return {rel: (DATA / rel).read_text() for rel in JS_SOURCES.values() if (DATA / rel).exists()}


if __name__ == "__main__":
    main()
