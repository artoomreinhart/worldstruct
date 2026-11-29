#!/usr/bin/env python3
"""Bake the built-in Earth map from open geodata.

    python scripts/bake-earth.py [--width 1024] [--cache .cache/earth] [--out public/maps]

Writes  <out>/earth-<width>.wsmap   gzip of: header, JSON meta, then one byte per tile for each of the
                                     layers height, temperature, moisture, river, lake (see
                                     src/core/terrain.ts for the reader)
        <out>/earth-places.json      gazetteer for the in-game place search
        <cache>/earth-<width>.png    a quick-look picture of the result

Sources (downloaded into the cache on first run):
  * ETOPO2v2 global relief, NOAA National Centers for Environmental Information (public domain)
  * Natural Earth 1:10m land, lakes, rivers and populated places (public domain)
  * Koppen-Geiger climate classification 1991-2020, Beck et al. 2023, Scientific Data 10:724 (CC BY 4.0)

Needs numpy and Pillow.  The projection is Miller cylindrical, cut in the Bering Strait (central meridian
11 E) so no continent is split, from 84 N down to the Antarctic coast.
"""

import argparse
import gzip
import json
import math
import os
import struct
import sys
import urllib.request
import zipfile

import numpy as np
from PIL import Image, ImageDraw

Image.MAX_IMAGE_PIXELS = None

# ---- must match src/core/constants.ts and src/worldgen/biomes.ts ----
SEA_LEVEL = 24
MAX_HEIGHT = 112
MOUNTAIN_LEVEL = 46
SNOW_LEVEL = 72
COAST_DEPTH = 5

LON0 = 11.0  # central meridian: the map edge runs through the Bering Strait at 169 W
LAT_N = 84.0
LAT_S_TARGET = -71.5

NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/'
SOURCES = {
    'etopo2/ETOPO2v2g_i2_LSB.zip': 'https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2/ETOPO2v2-2006/ETOPO2v2g/raw_binary/ETOPO2v2g_i2_LSB.zip',
    'koppen/koppen_geiger_tif.zip': 'https://ndownloader.figshare.com/files/61012822',
    'naturalearth/ne_10m_land.geojson': NE + 'ne_10m_land.geojson',
    'naturalearth/ne_10m_minor_islands.geojson': NE + 'ne_10m_minor_islands.geojson',
    'naturalearth/ne_10m_lakes.geojson': NE + 'ne_10m_lakes.geojson',
    'naturalearth/ne_10m_rivers_lake_centerlines_scale_rank.geojson': NE + 'ne_10m_rivers_lake_centerlines_scale_rank.geojson',
    'naturalearth/ne_10m_populated_places_simple.geojson': NE + 'ne_10m_populated_places_simple.geojson',
}

# metres above the sea -> height level.  Lowlands get most of the resolution; MOUNTAIN_LEVEL sits near
# 2400 m and SNOW_LEVEL near 5200 m, so the Alps read as mountains and Tibet as a high bare plateau.
LAND_M = [0, 100, 300, 600, 1000, 1500, 2000, 2400, 3000, 4000, 5000, 5500, 6000, 7000, 8000, 8850]
LAND_L = [24.3, 26.4, 29.6, 33.2, 37, 40.6, 43.6, 46, 51, 60, 70, 75, 80, 92, 104, 112]
# metres below the sea -> height level.  Continental shelves stay within COAST_DEPTH.
SEA_M = [0, 60, 200, 1000, 3000, 5000, 7000, 11000]
SEA_L = [23, 22.5, 21, 17.6, 11, 6, 2.5, 0]

# Koppen-Geiger class -> (temperature, moisture) on the game's 0..1 scales, chosen so classifyLand()
# turns each climate into its natural vegetation.
CLIMATE = {
    1: (0.92, 0.82), 2: (0.90, 0.74), 3: (0.87, 0.41),  # Af Am Aw
    4: (0.86, 0.07), 5: (0.50, 0.07), 6: (0.80, 0.30), 7: (0.50, 0.21),  # BWh BWk BSh BSk
    8: (0.66, 0.37), 9: (0.56, 0.43), 10: (0.42, 0.43),  # Csa Csb Csc
    11: (0.69, 0.52), 12: (0.56, 0.48), 13: (0.42, 0.46),  # Cwa Cwb Cwc
    14: (0.67, 0.58), 15: (0.50, 0.58), 16: (0.40, 0.55),  # Cfa Cfb Cfc
    17: (0.52, 0.31), 18: (0.44, 0.37), 19: (0.31, 0.37), 20: (0.25, 0.37),  # Dsa Dsb Dsc Dsd
    21: (0.52, 0.46), 22: (0.43, 0.44), 23: (0.31, 0.42), 24: (0.25, 0.40),  # Dwa Dwb Dwc Dwd
    25: (0.52, 0.42), 26: (0.44, 0.52), 27: (0.31, 0.50), 28: (0.25, 0.45),  # Dfa Dfb Dfc Dfd
    29: (0.15, 0.30), 30: (0.03, 0.20),  # ET EF
}

# Narrow waters that must stay open and land bridges that must stay closed, as (lat, lon) points.
STRAITS = [
    (35.95, -5.6), (41.0, 29.0), (40.2, 26.4), (12.6, 43.4), (26.5, 56.4), (1.3, 103.6), (2.6, 101.4),
    (51.0, 1.5), (55.7, 12.7), (65.8, -169.0), (38.2, 15.6), (-40.9, 174.5), (5.9, 80.0), (9.6, 79.6),
    (-10.6, 142.2), (45.3, 36.6), (60.0, 26.0), (54.4, 11.0),
]
BRIDGES = [(9.1, -79.7), (30.5, 32.4), (10.2, 99.0), (30.0, 32.6)]

# Great wetlands (lat, lon, radius in degrees) that the climate classes alone would not show.
WETLANDS = [
    (25.6, -80.9, 0.8), (-17.8, -57.2, 1.6), (7.6, 30.4, 1.6), (-19.4, 22.8, 0.8), (31.0, 47.2, 0.9),
    (29.7, -90.6, 0.9), (45.1, 29.4, 0.6), (52.0, 27.0, 1.2), (15.2, -4.3, 0.9), (22.0, 89.4, 0.8),
    (-2.4, -54.5, 1.2), (-3.3, -61.0, 1.4), (0.3, 18.0, 1.5), (30.9, -91.5, 0.6), (-3.0, 114.0, 1.0),
]


def miller(lat_deg):
    return 1.25 * np.log(np.tan(np.pi / 4 + 0.4 * np.radians(lat_deg)))


def miller_inv(m):
    return np.degrees(2.5 * (np.arctan(np.exp(0.8 * m)) - np.pi / 4))


def fetch(cache, rel, url):
    path = os.path.join(cache, rel)
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    print(f'  downloading {url}')
    req = urllib.request.Request(url, headers={'User-Agent': 'earth-map-bake/1.0'})
    with urllib.request.urlopen(req, timeout=900) as r, open(path + '.part', 'wb') as f:
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            f.write(chunk)
    os.replace(path + '.part', path)
    return path


def value_noise(rng, h, w, cell):
    """Smooth 0..1 noise: a coarse random grid, bilinearly stretched to (h, w)."""
    gh, gw = h // cell + 3, w // cell + 3
    g = rng.random((gh, gw)).astype(np.float32)
    ys = np.arange(h, dtype=np.float32) / cell
    xs = np.arange(w, dtype=np.float32) / cell
    y0 = ys.astype(int)
    x0 = xs.astype(int)
    fy = (ys - y0)[:, None]
    fx = (xs - x0)[None, :]
    fy = fy * fy * (3 - 2 * fy)
    fx = fx * fx * (3 - 2 * fx)
    a = g[y0][:, x0]
    b = g[y0][:, x0 + 1]
    c = g[y0 + 1][:, x0]
    d = g[y0 + 1][:, x0 + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def blur(a, passes=1):
    for _ in range(passes):
        p = np.pad(a, 1, mode='edge')
        a = (p[1:-1, 1:-1] * 4 + p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 8
    return a


def neighbours4(mask):
    """How many of each tile's 4 neighbours are set (east-west wraps, like the planet)."""
    m = mask.astype(np.int8)
    out = np.roll(m, 1, 1) + np.roll(m, -1, 1)
    out[1:] += m[:-1]
    out[:-1] += m[1:]
    return out


def label4(mask):
    """4-connected components of a boolean mask (east-west wraps). Returns labels (0 = unset) and count."""
    H, W = mask.shape
    lab = np.zeros((H, W), dtype=np.int32)
    count = 0
    for y0, x0 in zip(*np.nonzero(mask)):
        if lab[y0, x0]:
            continue
        count += 1
        lab[y0, x0] = count
        stack = [(y0, x0)]
        while stack:
            y, x = stack.pop()
            for ny, nx in ((y - 1, x), (y + 1, x), (y, (x - 1) % W), (y, (x + 1) % W)):
                if 0 <= ny < H and mask[ny, nx] and not lab[ny, nx]:
                    lab[ny, nx] = count
                    stack.append((ny, nx))
    return lab, count


def classify(h, t, m, sea_adj):
    """Python copy of classifyLand() in src/worldgen/biomes.ts — only used for the preview and stats."""
    if h >= SNOW_LEVEL:
        return 12
    if h >= MOUNTAIN_LEVEL:
        return 12 if t < 0.12 else 13
    if t < 0.08:
        return 12
    if sea_adj and h <= SEA_LEVEL + 2 and t > 0.2:
        return 3
    if t < 0.22:
        return 11
    if t < 0.38:
        return 11 if m < 0.2 else 9 if m < 0.34 else 10
    if m >= 0.86 and h <= SEA_LEVEL + 5:
        return 14
    hot = t >= 0.7
    dth = 0.12 + 0.13 * min(1, max(0, (t - 0.4) / 0.3))
    if m < dth:
        return 8
    if m < dth + 0.09:
        return 7 if hot else 9
    if hot:
        return 7 if m < 0.46 else 4 if m < 0.58 else 5 if m < 0.7 else 6
    return 4 if m < 0.4 else 5


BIOME_RGB = [
    (38, 78, 140), (58, 112, 176), (70, 132, 196), (226, 212, 160), (124, 176, 84), (58, 124, 62),
    (30, 98, 48), (188, 178, 92), (222, 196, 132), (170, 166, 108), (62, 104, 84), (150, 156, 136),
    (236, 242, 246), (128, 120, 112), (78, 108, 78), (80, 70, 66),
]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--width', type=int, default=1024)
    ap.add_argument('--cache', default='.cache/earth')
    ap.add_argument('--out', default='public/maps')
    args = ap.parse_args()
    W = args.width
    if W % 16 or W < 128 or W > 4096:
        sys.exit('--width must be a multiple of 16 between 128 and 4096')
    cache = args.cache

    print('sources')
    paths = {rel: fetch(cache, rel, url) for rel, url in SOURCES.items()}

    # ------------------------------------------------------------------ projection
    m_n = float(miller(LAT_N))
    H = int(round(W * (m_n - float(miller(LAT_S_TARGET))) / (2 * math.pi) / 16)) * 16
    m_s = m_n - H / W * 2 * math.pi
    lat_s = float(miller_inv(m_s))
    S = max(2, min(8, 8192 // W))  # sub-samples per tile edge
    print(f'map {W} x {H} tiles, {LAT_N:.1f} N .. {-lat_s:.2f} S, {S}x{S} samples per tile')

    sub_lon = LON0 - 180 + (np.arange(W * S) + 0.5) / (W * S) * 360
    sub_lon = (sub_lon + 180) % 360 - 180
    sub_lat = miller_inv(m_n - (np.arange(H * S) + 0.5) / (H * S) * (m_n - m_s))
    tile_lat = miller_inv(m_n - (np.arange(H) + 0.5) / H * (m_n - m_s))

    def to_px(lon, lat, scale):
        """Unwrapped pixel coordinates at `scale` pixels per tile (x may be slightly negative)."""
        x = (np.asarray(lon, dtype=np.float64) - LON0 + 180) / 360 * W * scale
        y = (m_n - miller(np.clip(lat, -89.5, 89.5))) / (m_n - m_s) * H * scale
        return x, y

    def tile_of(lat, lon):
        x, y = to_px(lon, lat, 1)
        return int(y), int(x) % W

    # ------------------------------------------------------------------ elevation
    print('elevation')
    with zipfile.ZipFile(paths['etopo2/ETOPO2v2g_i2_LSB.zip']) as z:
        with z.open('ETOPO2v2g_i2_LSB.bin') as f:
            etopo = np.frombuffer(f.read(), dtype='<i2').reshape(5401, 10801)
    rows = np.clip(np.rint((90 - sub_lat) * 30).astype(int), 0, 5400)
    cols = np.rint((sub_lon + 180) * 30).astype(int) % 10800
    elev = etopo[rows][:, cols].reshape(H, S, W, S).transpose(0, 2, 1, 3).reshape(H, W, S * S).astype(np.float32)
    del etopo

    # ------------------------------------------------------------------ land & lake masks
    def rasterize(files, keep=lambda p: True):
        img = Image.new('L', (W * S, H * S), 0)
        draw = ImageDraw.Draw(img)
        for rel in files:
            with open(paths[rel], encoding='utf-8') as f:
                gj = json.load(f)
            for feat in gj['features']:
                if not keep(feat['properties']):
                    continue
                g = feat['geometry']
                polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
                for poly in polys:
                    for k, ring in enumerate(poly):
                        r = np.asarray(ring, dtype=np.float64)
                        x, y = to_px(r[:, 0], r[:, 1], S)
                        for shift in (0, W * S):
                            pts = list(zip((x + shift).tolist(), y.tolist()))
                            if len(pts) >= 3:
                                draw.polygon(pts, fill=1 if k == 0 else 0)
        return np.asarray(img, dtype=np.float32).reshape(H, S, W, S).mean(axis=(1, 3))

    print('coastlines')
    land_cov = rasterize(['naturalearth/ne_10m_land.geojson', 'naturalearth/ne_10m_minor_islands.geojson'])
    lake_cov = rasterize(['naturalearth/ne_10m_lakes.geojson'])
    land = land_cov >= 0.5
    # small islands that would vanish between tiles keep one tile
    land |= (land_cov >= 0.24) & (neighbours4(land) == 0)
    for lat, lon in STRAITS:
        land[tile_of(lat, lon)] = False
    for lat, lon in BRIDGES:
        land[tile_of(lat, lon)] = True
    lake = land & (lake_cov >= 0.45)

    # lakes open to the sea are bays, not lakes
    lab, count = label4(lake)
    sea_touch = neighbours4(~land) > 0
    for k in set(lab[lake & sea_touch].tolist()):
        land[lab == k] = False
        lake[lab == k] = False
    print(f'  land {land.mean() * 100:.1f}% of the map, lakes {lake.sum()} tiles')

    # ------------------------------------------------------------------ heights
    srt = np.sort(elev, axis=2)
    pos = srt > 0
    npos = pos.sum(axis=2)
    mean_land = np.where(npos > 0, (srt * pos).sum(axis=2) / np.maximum(npos, 1), 1.0)
    hi_idx = np.clip(S * S - 1 - (npos * 0.15).astype(int), 0, S * S - 1)
    high_land = np.take_along_axis(srt, hi_idx[:, :, None], axis=2)[:, :, 0]
    high_land = np.where(npos > 0, np.maximum(high_land, 1), 1.0)
    eff = 0.45 * mean_land + 0.55 * high_land  # mean blended with the high ground so ranges keep their crests
    nneg = (S * S - npos)
    mean_sea = np.where(nneg > 0, (srt * ~pos).sum(axis=2) / np.maximum(nneg, 1), -8.0)
    del srt, pos, elev

    level = np.where(land, np.interp(eff, LAND_M, LAND_L), np.interp(-np.minimum(mean_sea, 0), SEA_M, SEA_L))
    height = np.rint(level).astype(np.int32)
    height = np.where(land, np.clip(height, SEA_LEVEL, MAX_HEIGHT), np.clip(height, 0, SEA_LEVEL - 1))

    # ------------------------------------------------------------------ climate
    print('climate')
    with zipfile.ZipFile(paths['koppen/koppen_geiger_tif.zip']) as z:
        with z.open('1991_2020/koppen_geiger_0p1.tif') as f:
            kg = np.array(Image.open(f))
    for _ in range(80):  # spread classes over the no-data sea so every coastal tile finds one
        empty = kg == 0
        if not empty.any():
            break
        for shift, axis in ((1, 0), (-1, 0), (1, 1), (-1, 1)):
            nb = np.roll(kg, shift, axis)
            take = empty & (nb != 0)
            kg[take] = nb[take]
            empty &= ~take
    lut_t = np.zeros(31, dtype=np.float32)
    lut_m = np.zeros(31, dtype=np.float32)
    for k, (t, m) in CLIMATE.items():
        lut_t[k], lut_m[k] = t, m
    lut_t[0], lut_m[0] = 0.5, 0.5
    S2 = min(S, 4)
    c_lon = LON0 - 180 + (np.arange(W * S2) + 0.5) / (W * S2) * 360
    c_lon = (c_lon + 180) % 360 - 180
    c_lat = miller_inv(m_n - (np.arange(H * S2) + 0.5) / (H * S2) * (m_n - m_s))
    krows = np.clip(((90 - c_lat) * 10).astype(int), 0, 1799)
    kcols = np.clip(((c_lon + 180) * 10).astype(int), 0, 3599)
    ksub = kg[krows][:, kcols]
    temp = lut_t[ksub].reshape(H, S2, W, S2).mean(axis=(1, 3))
    moist = lut_m[ksub].reshape(H, S2, W, S2).mean(axis=(1, 3))
    kclass = ksub.reshape(H, S2, W, S2)[:, S2 // 2, :, S2 // 2]

    rng = np.random.default_rng(20261129)
    temp = blur(temp) + (value_noise(rng, H, W, 9) - 0.5) * 0.03
    moist = blur(moist) + (value_noise(rng, H, W, 7) - 0.5) * 0.05 + (value_noise(rng, H, W, 3) - 0.5) * 0.025
    # the frozen and the scorched stay what they are
    temp = np.where(kclass == 30, np.minimum(temp, 0.05), temp)
    temp = np.where(kclass == 29, np.clip(temp, 0.13, 0.2), temp)
    moist = np.where((kclass == 4) | (kclass == 5), np.minimum(moist, 0.11), moist)

    # ------------------------------------------------------------------ rivers
    print('rivers')
    max_rank = 2 if W < 384 else 3 if W < 768 else 5 if W < 1536 else 7
    river = np.zeros((H, W), dtype=np.uint8)
    with open(paths['naturalearth/ne_10m_rivers_lake_centerlines_scale_rank.geojson'], encoding='utf-8') as f:
        gj = json.load(f)
    dry = land & ~lake

    def mark(y, x, s):
        if 0 <= y < H and dry[y, x % W]:
            river[y, x % W] = max(river[y, x % W], s)

    for feat in gj['features']:
        p = feat['properties']
        if p.get('featurecla') == 'Canal' or (p.get('scalerank') or 0) > max_rank:
            continue
        if p.get('featurecla') == 'River (Intermittent)' and (p.get('scalerank') or 0) > max_rank - 2:
            continue
        sw = p.get('strokeweig') or 0.2
        size = 3 if sw >= 0.8 else 2 if sw >= 0.4 else 1
        g = feat['geometry']
        if g is None:
            continue
        lines = g['coordinates'] if g['type'] == 'MultiLineString' else [g['coordinates']]
        for line in lines:
            r = np.asarray(line, dtype=np.float64)
            xs, ys = to_px(r[:, 0], r[:, 1], 1)
            prev = None
            for k in range(len(xs) - 1):
                x0, y0, x1, y1 = xs[k], ys[k], xs[k + 1], ys[k + 1]
                if abs(x1 - x0) > W / 2:
                    prev = None
                    continue
                steps = max(1, int(math.ceil(max(abs(x1 - x0), abs(y1 - y0)) * 4)))
                for s in range(steps + 1):
                    cx = int(math.floor(x0 + (x1 - x0) * s / steps))
                    cy = int(math.floor(y0 + (y1 - y0) * s / steps))
                    if prev is not None and (cx, cy) != prev:
                        if cx != prev[0] and cy != prev[1]:  # keep the course 4-connected
                            mark(prev[1], cx, size) if 0 <= prev[1] < H and dry[prev[1], cx % W] else mark(cy, prev[0], size)
                    mark(cy, cx, size)
                    prev = (cx, cy)
    print(f'  rivers on {(river > 0).sum() / max(1, dry.sum()) * 100:.2f}% of dry land (ranks <= {max_rank})')

    # rivers and lakes green their banks: the Nile, Indus and Tigris run through desert
    wet = np.zeros((H, W), dtype=np.float32)
    src = np.where(river >= 2, 1.0, np.where(river == 1, 0.6, 0.0)).astype(np.float32)
    src = np.maximum(src, lake.astype(np.float32) * 0.6)
    ring1 = np.maximum.reduce([np.roll(src, 1, 0), np.roll(src, -1, 0), np.roll(src, 1, 1), np.roll(src, -1, 1)])
    ring2 = np.maximum.reduce([np.roll(ring1, 1, 0), np.roll(ring1, -1, 0), np.roll(ring1, 1, 1), np.roll(ring1, -1, 1)])
    wet = np.maximum.reduce([src * 0.22, ring1 * 0.12, ring2 * 0.05])
    moist = moist + wet
    moist = np.minimum(moist, 0.84)  # swamps only where named below
    lat2d = np.repeat(tile_lat[:, None], W, axis=1)
    lon2d = np.repeat(((LON0 - 180 + (np.arange(W) + 0.5) / W * 360 + 180) % 360 - 180)[None, :], H, axis=0)
    marsh_noise = value_noise(rng, H, W, 2)
    for lat, lon, rad in WETLANDS:
        d = np.hypot(lat2d - lat, (lon2d - lon) * math.cos(math.radians(lat)))
        moist = np.where((d < rad * (0.7 + 0.6 * marsh_noise)) & land, 0.92, moist)
    # the wettest river lowlands of the tropics flood
    moist = np.where((kclass <= 2) & (river >= 2) & (eff < 90) & (marsh_noise > 0.45), 0.92, moist)

    # ------------------------------------------------------------------ shores, lakes, valleys
    sea = ~land
    sea_adj = np.zeros((H, W), dtype=bool)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            sh = np.roll(sea, dx, 1)
            if dy == 1:
                sh = np.vstack([sh[1:], sh[-1:]])
            elif dy == -1:
                sh = np.vstack([sh[:1], sh[:-1]])
            sea_adj |= sh
    sea_adj &= land
    # Low shores would all classify as beach. Keep sandy stretches (more of them on dry, hot coasts) and
    # lift the rest just clear of the beach rule.
    sand = value_noise(rng, H, W, 4) < (0.3 + 0.25 * (moist < 0.2) + 0.1 * (temp >= 0.7))
    height = np.where(sea_adj & ~lake & ~sand & (height <= SEA_LEVEL + 2), SEA_LEVEL + 3, height)

    # rivers run along the floor of their valleys
    big = np.full((H, W), 999, dtype=np.int32)
    hl = np.where(dry, height, big)
    floor = np.minimum.reduce([hl, np.roll(hl, 1, 1), np.roll(hl, -1, 1), np.vstack([hl[:1], hl[:-1]]), np.vstack([hl[1:], hl[-1:]])])
    carved = np.maximum(SEA_LEVEL, floor - (river >= 2))
    height = np.where(river > 0, np.minimum(height, carved), height)

    # every lake is flat and nothing around it lies lower
    lab, count = label4(lake)
    for k in range(1, count + 1):
        m = lab == k
        ring = (neighbours4(m) > 0) & ~m
        lvl = max(SEA_LEVEL, int(min(height[m].min(), height[ring].min() if ring.any() else 999)))
        height[m] = lvl
    for _ in range(2):
        nb_lake_lvl = np.zeros((H, W), dtype=np.int32)
        lk = np.where(lake, height, 0)
        nb_lake_lvl = np.maximum.reduce([np.roll(lk, 1, 1), np.roll(lk, -1, 1), np.vstack([lk[:1], lk[:-1]]), np.vstack([lk[1:], lk[-1:]])])
        height = np.where(~lake & land, np.maximum(height, nb_lake_lvl), height)
    river[lake | sea] = 0

    # ------------------------------------------------------------------ sea climate, encode
    e = np.abs(lat2d) / 90
    temp = np.where(sea, np.clip(1.07 - 1.1 * e, 0, 1), temp)
    moist = np.where(sea, 0.6, moist)
    t8 = np.clip(np.rint(temp * 255), 0, 255).astype(np.uint8)
    m8 = np.clip(np.rint(moist * 255), 0, 255).astype(np.uint8)
    h8 = height.astype(np.uint8)

    meta = {
        'name': 'Earth',
        'geo': {'kind': 'miller', 'lon0': LON0, 'latN': LAT_N, 'latS': round(lat_s, 5)},
        'attribution': 'Relief: ETOPO2v2, NOAA NCEI. Coasts, rivers, lakes: Natural Earth. '
        'Climate: Koppen-Geiger maps by Beck et al. 2023 (CC BY 4.0).',
    }
    mj = json.dumps(meta).encode('utf-8')
    layers = [h8, t8, m8, river, lake.astype(np.uint8)]
    raw = b'WSMP' + struct.pack('<HHHBBI', 1, W, H, len(layers), 0, len(mj)) + mj + b''.join(a.tobytes() for a in layers)
    os.makedirs(args.out, exist_ok=True)
    out = os.path.join(args.out, f'earth-{W}.wsmap')
    with open(out, 'wb') as f:
        f.write(gzip.compress(raw, 9, mtime=0))
    print(f'wrote {out}: {os.path.getsize(out) / 1024:.0f} KB ({len(raw) / 1024:.0f} KB unpacked)')

    # ------------------------------------------------------------------ gazetteer
    with open(paths['naturalearth/ne_10m_populated_places_simple.geojson'], encoding='utf-8') as f:
        gj = json.load(f)
    places = []
    for feat in gj['features']:
        p = feat['properties']
        name = p.get('nameascii') or p.get('name')
        if not name:
            continue
        places.append([name, p.get('adm0name') or '', round(p['latitude'], 3), round(p['longitude'], 3), int(p.get('pop_max') or 0)])
    places.sort(key=lambda r: -r[4])
    pout = os.path.join(args.out, 'earth-places.json')
    with open(pout, 'w', encoding='utf-8') as f:
        json.dump(places, f, ensure_ascii=False, separators=(',', ':'))
    print(f'wrote {pout}: {len(places)} places, {os.path.getsize(pout) / 1024:.0f} KB')

    # ------------------------------------------------------------------ preview & stats
    names = ['Ocean', 'Coast', 'Lake', 'Beach', 'Grassland', 'Forest', 'Rainforest', 'Savanna', 'Desert', 'Steppe',
             'Taiga', 'Tundra', 'Ice', 'Mountain', 'Swamp', 'Wasteland']
    biome = np.zeros((H, W), dtype=np.uint8)
    for y in range(H):
        for x in range(W):
            hh = int(h8[y, x])
            if hh < SEA_LEVEL:
                biome[y, x] = 1 if SEA_LEVEL - hh <= COAST_DEPTH else 0
            elif lake[y, x]:
                biome[y, x] = 2
            else:
                biome[y, x] = classify(hh, t8[y, x] / 255, m8[y, x] / 255, bool(sea_adj[y, x]))
    rgb = np.asarray(BIOME_RGB, dtype=np.float32)[biome]
    shade = np.clip(1 + (h8.astype(np.float32) - np.roll(h8, 1, 1).astype(np.float32)) * 0.035, 0.6, 1.4)
    shade = np.where(biome <= 2, 1.0, shade)
    rgb = np.clip(rgb * shade[:, :, None], 0, 255)
    rgb[river > 0] = (70, 132, 196)
    Image.fromarray(rgb.astype(np.uint8)).resize((W * max(1, 2048 // W), H * max(1, 2048 // W)), Image.NEAREST).save(os.path.join(cache, f'earth-{W}.png'))
    counts = np.bincount(biome.ravel(), minlength=16)
    nland = max(1, int(counts[3:].sum()))
    print('biomes: ' + ', '.join(f'{names[k]} {counts[k] / nland * 100:.1f}%' for k in range(3, 16) if counts[k]))
    print(f'highest tile {h8.max()}, land tiles {nland}, steepest step {int(np.abs(np.diff(height, axis=1)).max())}')


if __name__ == '__main__':
    main()
