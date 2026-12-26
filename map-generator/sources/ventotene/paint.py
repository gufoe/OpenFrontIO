"""Paints the land and sea pictures drawn over the Ventotene terrain.

Buildings, roads, fields and mapped vegetation are OpenStreetMap shapes
(data/landcover.json). Ground nobody has mapped, single trees and the sea's
colours are made up from elevation, slope, distance to the shore and noise.
"""
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

DATA = Path(__file__).resolve().parent / "data/landcover.json"
SS = 4  # drawing scale for smooth edges

GROUND = {
    "scrub": (62, 92, 42),
    "heath": (104, 116, 60),
    "grassland": (142, 152, 78),
    "grass": (110, 146, 66),
    "park": (98, 140, 62),
    "garden": (92, 138, 60),
    "common": (128, 146, 76),
    "greenfield": (140, 146, 84),
    "flowerbed": (150, 116, 92),
    "bare_rock": (164, 146, 116),
    "scree": (150, 134, 108),
    "beach": (226, 206, 158),
    "residential": (158, 150, 118),
    "farmyard": (160, 142, 106),
    "cemetery": (142, 152, 116),
    "industrial": (168, 160, 144),
    "construction": (180, 160, 126),
    "pitch": (88, 152, 84),
    "parking": (150, 148, 142),
    "pedestrian": (204, 190, 164),
}
FIELDS = [
    (150, 160, 74), (186, 170, 98), (120, 146, 62), (164, 126, 80),
    (202, 184, 116), (98, 132, 56), (172, 146, 90),
]
TREES_PER_HA = {
    "scrub": 95, "heath": 22, "garden": 45, "park": 45, "residential": 18,
    "grassland": 5, "grass": 10, "farmland": 5, "unmapped": 34,
}
CANOPY = [(44, 78, 34), (56, 92, 38), (68, 104, 46), (84, 114, 58), (48, 84, 48)]
ROOFS = [
    (238, 230, 214), (232, 216, 186), (226, 190, 160), (206, 122, 84),
    (192, 104, 72), (236, 206, 142), (222, 172, 158), (214, 206, 196),
]
# highway -> width in metres, colour
ROADS = {
    "residential": (5.5, (196, 190, 178)),
    "unclassified": (5.5, (196, 190, 178)),
    "service": (4.0, (200, 192, 174)),
    "pedestrian": (5.0, (214, 200, 174)),
    "track": (3.4, (204, 178, 132)),
    "footway": (2.6, (214, 194, 154)),
    "path": (2.4, (206, 182, 138)),
    "steps": (2.6, (220, 208, 184)),
}


def noise(rng, shape, metres_wide, metres):
    """Smooth noise with blobs about `metres_wide` across, mean 0, deviation 1."""
    h, w = shape
    size = max(round(metres_wide / metres), 2)
    small = rng.standard_normal((math.ceil(h / size) + 4, math.ceil(w / size) + 4))
    big = ndimage.zoom(small, size, order=3)[size:size + h, size:size + w]
    return (big - big.mean()) / big.std()


def blend(a, b, t):
    return a + (np.asarray(b, np.float32) - a) * t[..., None]


def ramp(value, stops):
    xs, colours = zip(*stops)
    return np.stack(
        [np.interp(value, xs, [c[i] for c in colours]) for i in range(3)], -1
    ).astype(np.float32)


def kind_of(tags):
    for key in ("landuse", "natural", "leisure", "amenity"):
        value = tags.get(key)
        if value == "farmland" or value == "vineyard":
            return "farmland"
        if value in GROUND:
            return value
    return None


def paint_sea(land, metres, rng):
    away = ndimage.distance_transform_edt(~land) * metres
    away = away * (1 + 0.22 * noise(rng, land.shape, 120, metres)) + 5 * noise(rng, land.shape, 32, metres)
    sea = ramp(away, [
        (0, (126, 206, 196)), (14, (78, 184, 188)), (45, (44, 146, 170)),
        (110, (28, 106, 146)), (240, (20, 74, 118)), (600, (14, 52, 92)),
    ])
    meadow = np.clip(noise(rng, land.shape, 44, metres) - 0.5, 0, 1)
    meadow *= np.interp(away, [10, 35, 110, 200], [0, 0.55, 0.45, 0])
    sea = blend(sea, (20, 78, 96), meadow)
    sea += 2.2 * (noise(rng, land.shape, 10, metres) + noise(rng, land.shape, 280, metres))[..., None]
    shore = ndimage.distance_transform_edt(~land)
    foam = (shore * metres <= 3 + 1.8 * noise(rng, land.shape, 18, metres)) * 0.6
    return blend(sea, (236, 246, 240), foam)


def paint_land(land, elevation, metres, to_px, rng):
    h, w = land.shape
    ways = json.loads(DATA.read_text())
    shapes = [(way["tags"], [to_px(lat, lon) for lon, lat in way["line"]]) for way in ways]

    def mask(size=1):
        img = Image.new("L", (w * SS, h * SS))
        return img, ImageDraw.Draw(img)

    def big(points, dx=0.0, dy=0.0):
        return [((x + dx) * SS, (y + dy) * SS) for x, y in points]

    def coverage(img):
        return np.asarray(img.resize((w, h), Image.BOX), np.float32) / 255

    # Unmapped ground: scrub and dry grass, bare rock where it is steep.
    dy, dx = np.gradient(ndimage.gaussian_filter(elevation, 3 / metres), metres)
    slope = np.degrees(np.arctan(np.hypot(dx, dy)))
    patches = 0.65 * noise(rng, land.shape, 90, metres) + 0.35 * noise(rng, land.shape, 22, metres)
    ground = ramp(patches, [
        (-1.6, (172, 162, 96)), (-0.5, (134, 144, 74)),
        (0.4, (98, 122, 56)), (1.5, (68, 98, 44)),
    ])
    shore = ndimage.distance_transform_edt(land) * metres
    rocky = np.clip((slope - 27 + 4 * patches) / 12, 0, 1)
    rocky = np.maximum(rocky, np.clip(1 - (shore - 5 - 3 * patches) / 7, 0, 1))
    strata = 11 * np.sin(elevation * 1.1 + 1.5 * patches)
    rock = np.asarray((170, 150, 118), np.float32) + strata[..., None]
    ground = ground + (rock - ground) * rocky[..., None]

    kinds = np.full(land.shape, "unmapped", dtype="<U12")
    kinds[rocky > 0.5] = "rock"
    ys, xs = np.mgrid[0:h, 0:w]
    areas = [(t, p) for t, p in shapes if kind_of(t) and len(p) > 3 and p[0] == p[-1]]

    def area(points):
        x, y = np.array(points).T
        return abs(np.dot(x[:-1], y[1:]) - np.dot(x[1:], y[:-1])) / 2

    for tags, points in sorted(areas, key=lambda s: -area(s[1])):
        kind = kind_of(tags)
        x, y = np.array(points).T
        x0, x1 = max(int(x.min()) - 1, 0), min(int(x.max()) + 2, w)
        y0, y1 = max(int(y.min()) - 1, 0), min(int(y.max()) + 2, h)
        if x0 >= x1 or y0 >= y1:
            continue
        img = Image.new("L", ((x1 - x0) * SS, (y1 - y0) * SS))
        ImageDraw.Draw(img).polygon(big(points, -x0, -y0), fill=255)
        cover = np.asarray(img.resize((x1 - x0, y1 - y0), Image.BOX), np.float32) / 255
        box = np.s_[y0:y1, x0:x1]
        colour = np.empty((*cover.shape, 3), np.float32)
        if kind == "farmland":
            colour[:] = FIELDS[rng.integers(len(FIELDS))]
            edges = np.hypot(np.diff(x), np.diff(y))
            i = int(edges.argmax())
            angle = math.atan2(y[i + 1] - y[i], x[i + 1] - x[i])
            across = ys[box] * math.cos(angle) - xs[box] * math.sin(angle)
            colour += (10 * np.sign(np.sin(across * metres * 2 * math.pi / 8)))[..., None]
        else:
            colour[:] = GROUND[kind]
            colour += (9 * patches[box])[..., None]
        ground[box] = ground[box] + (colour - ground[box]) * (cover * 0.92)[..., None]
        kinds[box][cover > 0.5] = kind

    ground += (3.5 * rng.standard_normal(land.shape) + 4 * noise(rng, land.shape, 8, metres))[..., None]

    # Light from the north-west.
    light = (-dx * -0.6 + -dy * -0.6 + 1.0) / np.sqrt(1 + dx**2 + dy**2)
    light = np.clip(0.55 + 0.45 * light / 1.0, 0.6, 1.28)
    ground *= light[..., None]

    def lay(img, colour, strength=1.0):
        nonlocal ground
        ground = blend(ground, colour, coverage(img) * strength)

    img, draw = mask()
    for tags, points in shapes:
        if tags.get("natural") == "cliff":
            draw.line(big(points), fill=255, width=round(3.2 / metres * SS), joint="curve")
    lay(img, (92, 78, 60), 0.6)

    # Roads: a darker edge under every road first, so that junctions stay open.
    roads = [(ROADS[t["highway"]], p) for t, p in shapes if t.get("highway") in ROADS]
    img, draw = mask()
    for (width, _), points in roads:
        draw.line(big(points), fill=255, width=round((width / metres + 1.2) * SS), joint="curve")
    lay(img, (84, 80, 58), 0.55)
    for style in sorted(set(ROADS.values())):
        img, draw = mask()
        for road, points in roads:
            if road == style:
                draw.line(big(points), fill=255, width=round(style[0] / metres * SS), joint="curve")
        lay(img, style[1])
    paved = coverage(img) * 0
    img, draw = mask()
    for (width, _), points in roads:
        draw.line(big(points), fill=255, width=round((width / metres + 1) * SS), joint="curve")
    houses = [(t, p) for t, p in shapes if "building" in t and len(p) > 3]
    for _, points in houses:
        draw.polygon(big(points), fill=255, outline=255, width=SS)
    paved = coverage(img)

    # Trees: each one a shadow, a canopy and a lit side.
    shadow, shadow_draw = mask()
    crowns = Image.new("RGB", (w * SS, h * SS))
    crown_mask, crown_draw = mask()
    paint = ImageDraw.Draw(crowns)
    per_tile = np.zeros(land.shape, np.float32)
    for kind, density in TREES_PER_HA.items():
        per_tile[kinds == kind] = density * metres**2 / 10000
    clumps = np.clip(1 + 0.8 * noise(rng, land.shape, 28, metres), 0.05, 3)
    grow = (per_tile * clumps > rng.random(land.shape)) & land & (paved < 0.05) & (shore > 8)
    trees = [(x + 0.5, y + 0.5) for y, x in np.argwhere(grow)]
    trees += [p[0] for t, p in shapes if t.get("natural") == "tree"]
    for x, y in trees:
        r = rng.uniform(2.0, 4.6) / metres
        colour = np.array(CANOPY[rng.integers(len(CANOPY))]) + rng.integers(-6, 7)

        def disc(d, cx, cy, radius, fill):
            d.ellipse([(cx - radius) * SS, (cy - radius) * SS,
                       (cx + radius) * SS, (cy + radius) * SS], fill=fill)

        disc(shadow_draw, x + 1.4 / metres, y + 1.4 / metres, r, 255)
        disc(crown_draw, x, y, r, 255)
        disc(paint, x, y, r, tuple(int(c) for c in colour))
        disc(paint, x - r * 0.3, y - r * 0.3, r * 0.5, tuple(int(c) + 26 for c in colour))
    lay(shadow, (24, 34, 20), 0.5)
    # Straight from the drawing: canopy edges average with black, so undo that.
    cover = coverage(crown_mask)
    colour = np.asarray(crowns.resize((w, h), Image.BOX), np.float32)
    colour /= np.maximum(cover, 1e-3)[..., None]
    ground += (colour - ground) * cover[..., None]

    # Houses.
    shadow, draw = mask()
    for _, points in houses:
        for step in np.arange(0.5, 3 / metres + 0.25, 0.5):
            draw.polygon(big(points, step, step), fill=255)
    lay(shadow, (40, 36, 30), 0.55)
    roofs = Image.new("RGB", (w * SS, h * SS))
    paint = ImageDraw.Draw(roofs)
    roof_mask, draw = mask()
    for _, points in houses:
        roof = ROOFS[rng.integers(len(ROOFS))]
        draw.polygon(big(points), fill=255)
        paint.polygon(big(points), fill=roof, outline=tuple(int(c * 0.72) for c in roof), width=2)
    cover = coverage(roof_mask)
    colour = np.asarray(roofs.resize((w, h), Image.BOX), np.float32)
    colour /= np.maximum(cover, 1e-3)[..., None]
    ground += (colour - ground) * cover[..., None]
    return ground


def paint(land, elevation, metres, to_px, out):
    rng = np.random.default_rng(1941)
    for name, picture, where in (
        ("ventotene-land", paint_land(land, elevation, metres, to_px, rng), land),
        ("ventotene-water", paint_sea(land, metres, rng), ~land),
    ):
        # Two tiles past the shoreline, so smaller scales don't blend in black.
        alpha = ndimage.binary_dilation(where, iterations=2) * 255
        rgba = np.dstack([np.clip(picture, 0, 255), alpha]).astype(np.uint8)
        Image.fromarray(rgba).save(out / f"{name}.png", optimize=True)
