"""Build bmw_listing.json for js/listing-reader.js from the learning preferences talk.

The talk (research/learning-preferences/20-minutes.html) stores one predicted price density for each
piece of text the model reads. Each has 148 log prices and weights that sum to one. This script keeps
the prediction at the end of each whole word and puts every density on one dollar grid.

Run from anywhere: python3 research/reserve-prices/data/export_listing_predictions.py
"""
import json
import math
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
TALK = HERE.parents[1] / "learning-preferences" / "20-minutes.html"
STEP, TOP = 2500, 350000  # dollars
QUANTILES = (0.1, 0.5, 0.9)


def load_talk():
    html = TALK.read_text(encoding="utf-8")
    start = html.index("var jsonData = [") + len("var jsonData = ")
    array = html[start:html.index("</script>", start)].strip().rstrip(";")
    return json.loads(re.sub(r",\s*\]$", "]", array))


def cumulative(entry):
    """Prices and the share of the prediction at or below each one."""
    total, running, prices, shares = sum(entry["y_val"]), 0.0, [], []
    for log_price, weight in zip(entry["x_val"], entry["y_val"]):
        prices.append(math.exp(log_price))
        shares.append((running + weight / 2) / total)  # the point sits mid-way through its own weight
        running += weight
    return prices, shares


def interpolate(x, xs, ys, left, right):
    if x <= xs[0]:
        return left
    for i in range(1, len(xs)):
        if x <= xs[i]:
            span = xs[i] - xs[i - 1]
            return ys[i - 1] + (ys[i] - ys[i - 1]) * ((x - xs[i - 1]) / span if span else 1)
    return right


def main():
    entries = load_talk()
    texts = [e["text"].replace("\ufffd", "") for e in entries]
    words, quantiles, densities, begin = [], [], [], 0
    for i, entry in enumerate(entries):
        # A word ends where the next piece starts with a space. Bare spaces and end marks add nothing.
        rest = texts[i + 1][len(texts[i]):] if i + 1 < len(entries) else " "
        if rest.strip() == "" and i + 1 < len(entries) or not rest[0].isspace():
            continue
        words.append(texts[i][begin:].strip())
        begin = len(texts[i])
        prices, shares = cumulative(entry)
        quantiles.append([round(interpolate(q, shares, prices, prices[0], prices[-1])) for q in QUANTILES])
        edges = [interpolate(p, prices, shares, 0, 1) for p in range(0, TOP + STEP, STEP)]
        densities.append([b - a for a, b in zip(edges, edges[1:])])

    peak = max(map(max, densities))
    out = {
        "source": "research/learning-preferences/20-minutes.html",
        "step": STEP,
        "words": words,
        "quantiles": quantiles,
        "density": [[round(1000 * v / peak) for v in d] for d in densities],
    }
    (HERE / "bmw_listing.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(len(words), "words")


if __name__ == "__main__":
    main()
