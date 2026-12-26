#!/usr/bin/env python3
"""Builds the OpenFront source image, painted layers and info.json for Ventotene and Santo Stefano.

Inputs in data/: osm.json and landcover.json (OpenStreetMap, via Overpass) and
w45085_s10.zip (TINITALY 1.1 elevation, 10 m, UTM 32N).
Then run in the game repo: npm run gen-maps -- --maps=ventotene
"""
import io
import json
import math
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

from paint import paint

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / "assets/maps/ventotene"

# Under 4096 tiles wide, the largest texture many phones take.
METRES_PER_TILE = 1.1
MARGIN_M = 80
BREAKWATER_M = 16
SUPERSAMPLE = 4
# Elevation in metres -> terrain magnitude (0-10 plains, 10-20 highland, 20-30 mountain)
ELEVATION_M = [0, 40, 80, 139]
MAGNITUDE = [0, 10, 20, 30]

NATIONS = [
    ("Porto Romano", 40.7968, 13.4322),
    ("Villa Giulia", 40.8015, 13.4308),
    ("Cala Nave", 40.7940, 13.4300),
    ("Cisterne Romane", 40.7945, 13.4225),
    ("Parata Grande", 40.7905, 13.4205),
    ("Punta dell'Arco", 40.7862, 13.4115),
    ("Carcere Borbonico", 40.7903, 13.4545),
    ("Burrone", 40.7886, 13.4520),
]


def utm32(lat, lon):
    """WGS84 -> UTM 32N, Krueger series (accurate well outside the zone)."""
    a, f = 6378137.0, 1 / 298.257223563
    n = f / (2 - f)
    A = a / (1 + n) * (1 + n**2 / 4 + n**4 / 64)
    alpha = [
        n / 2 - 2 * n**2 / 3 + 5 * n**3 / 16,
        13 * n**2 / 48 - 3 * n**3 / 5,
        61 * n**3 / 240,
    ]
    phi, lam = np.radians(lat), np.radians(np.asarray(lon) - 9)
    e = 2 * math.sqrt(n) / (1 + n)
    t = np.sinh(np.arctanh(np.sin(phi)) - e * np.arctanh(e * np.sin(phi)))
    xi = np.arctan2(t, np.cos(lam))
    eta = np.arctanh(np.sin(lam) / np.sqrt(1 + t**2))
    x, y = eta, xi
    for j, c in enumerate(alpha, 1):
        x = x + c * np.cos(2 * j * xi) * np.sinh(2 * j * eta)
        y = y + c * np.sin(2 * j * xi) * np.cosh(2 * j * eta)
    return 500000 + 0.9996 * A * x, 0.9996 * A * y


def load_dem():
    with zipfile.ZipFile(HERE / "data/w45085_s10.zip") as z:
        name = next(n for n in z.namelist() if n.endswith(".tif"))
        img = Image.open(io.BytesIO(z.read(name)))
    scale, tie = img.tag_v2[33550], img.tag_v2[33922]
    return np.array(img, dtype=np.float32), scale[0], tie[3], tie[4]


def main():
    Image.MAX_IMAGE_PIXELS = None
    ways = [
        w for w in json.loads((HERE / "data/osm.json").read_text())["elements"]
        if w["type"] == "way"
    ]
    coast = [w["geometry"] for w in ways if w["tags"].get("natural") == "coastline"]
    walls = [w["geometry"] for w in ways if w["tags"].get("man_made") == "breakwater"]

    points = [p for g in coast + walls for p in g]
    lat0 = max(p["lat"] for p in points)
    lon0 = min(p["lon"] for p in points)
    m_lat = 111045.0
    m_lon = 111320.0 * math.cos(math.radians(40.794))
    width_m = (max(p["lon"] for p in points) - lon0) * m_lon + 2 * MARGIN_M
    height_m = (lat0 - min(p["lat"] for p in points)) * m_lat + 2 * MARGIN_M
    width = math.ceil(width_m / METRES_PER_TILE / 4) * 4
    height = math.ceil(height_m / METRES_PER_TILE / 4) * 4

    def to_px(lat, lon):
        return (
            ((lon - lon0) * m_lon + MARGIN_M) / METRES_PER_TILE,
            ((lat0 - lat) * m_lat + MARGIN_M) / METRES_PER_TILE,
        )

    mask = Image.new("L", (width * SUPERSAMPLE, height * SUPERSAMPLE))
    draw = ImageDraw.Draw(mask)

    def scaled(geometry):
        return [tuple(c * SUPERSAMPLE for c in to_px(p["lat"], p["lon"])) for p in geometry]

    for g in coast:
        if g[0] != g[-1]:
            raise SystemExit("open coastline way: cannot fill it")
        draw.polygon(scaled(g), fill=255)
    for g in walls:
        if g[0] == g[-1]:
            draw.polygon(scaled(g), fill=255)
        else:
            w = round(BREAKWATER_M / METRES_PER_TILE * SUPERSAMPLE)
            draw.line(scaled(g), fill=255, width=w, joint="curve")
    land = np.array(mask.resize((width, height), Image.BOX)) >= 128

    dem, cell, east0, north0 = load_dem()
    ys, xs = np.mgrid[0:height, 0:width] + 0.5
    lat = lat0 - (ys * METRES_PER_TILE - MARGIN_M) / m_lat
    lon = lon0 + (xs * METRES_PER_TILE - MARGIN_M) / m_lon
    east, north = utm32(lat, lon)
    rows, cols = (north0 - north) / cell - 0.5, (east - east0) / cell - 0.5
    r0, r1 = int(rows.min()) - 5, int(rows.max()) + 6
    c0, c1 = int(cols.min()) - 5, int(cols.max()) + 6
    crop = dem[r0:r1, c0:c1]
    valid = np.isfinite(crop) & (crop > 0.1) & (crop < 5000)
    nearest = ndimage.distance_transform_edt(~valid, return_distances=False, return_indices=True)
    elevation = ndimage.map_coordinates(crop[tuple(nearest)], [rows - r0, cols - c0], order=1)
    elevation = ndimage.gaussian_filter(elevation, 4 / METRES_PER_TILE)

    for g in walls:
        px = Image.new("L", (width, height))
        ImageDraw.Draw(px).line(
            [to_px(p["lat"], p["lon"]) for p in g], fill=255, width=round(28 / METRES_PER_TILE)
        )
        elevation[np.array(px) > 0] = 2

    magnitude = np.interp(elevation, ELEVATION_M, MAGNITUDE)
    blue = np.clip(np.round(140 + 2 * magnitude), 140, 200).astype(np.uint8)
    rgba = np.zeros((height, width, 4), np.uint8)
    rgba[land] = np.stack([blue, blue, blue, np.full_like(blue, 255)], -1)[land]

    nations = []
    for name, nlat, nlon in NATIONS:
        x, y = (int(v) for v in to_px(nlat, nlon))
        if not land[y - 8:y + 9, x - 8:x + 9].all():
            raise SystemExit(f"{name} is not well inside land: {x},{y}")
        nations.append({"coordinates": [x, y], "name": name, "flag": "it"})

    OUT.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgba).save(OUT / "image.png", optimize=True)
    paint(land, elevation, METRES_PER_TILE, to_px, OUT)
    info = {
        "$schema": "../../../info.schema.json",
        "id": "Ventotene",
        "name": "Ventotene",
        "translation_key": "map.ventotene",
        "categories": ["featured", "europe", "new"],
        "featured_rank": 1,
        "description": "Ventotene and Santo Stefano, two small volcanic islands in the Tyrrhenian Sea.",
        "location": {"lat": 40.7931, "lon": 13.4266},
        "layers": [
            {"id": "ventotene-land", "placement": "land", "nukeable": True},
            {"id": "ventotene-water", "placement": "water"},
        ],
        "nations": nations,
    }
    (OUT / "info.json").write_text(json.dumps(info, indent=2, ensure_ascii=False) + "\n")

    e = elevation[land]
    print(f"{width}x{height} = {width * height / 1e6:.2f}M tiles, land {land.sum()}")
    print(f"land area {land.sum() * METRES_PER_TILE**2 / 1e6:.2f} km2, max elevation {e.max():.0f} m")
    m = magnitude[land]
    print(f"plains {(m < 10).mean():.0%}, highland {((m >= 10) & (m < 20)).mean():.0%}, mountain {(m >= 20).mean():.0%}")
    labels, count = ndimage.label(land)
    print("landmasses:", sorted(np.bincount(labels.ravel())[1:].tolist(), reverse=True))
    dem_land = ndimage.map_coordinates(valid.astype(float), [rows - r0, cols - c0], order=1) > 0.5
    print(f"DEM/coastline overlap: {(dem_land & land).sum() / (dem_land | land).sum():.1%}")


if __name__ == "__main__":
    main()
