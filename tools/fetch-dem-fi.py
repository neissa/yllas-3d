# Fine relief (zoom 14) around the pistes, from the National Land Survey of Finland 2 m laser
# elevation model (CC BY 4.0), read from the open CSC/Funet mirror. Run by hand after fetch-data.mjs:
#   python tools/fetch-dem-fi.py <download-folder>
# Needs numpy and Pillow. Writes data/dem/14/** and adds the tiles to data/dem/index.json.
import json, math, os, sys, urllib.request
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
MIRROR = 'https://www.nic.funet.fi/index/geodata/mml/dem2m/2008_latest'
Z, MARGIN = 14, 600  # metres kept around every piste and lift
ROWS = 'KLMNPQRSTUVWX'


def tm35(lon, lat):
    """WGS84 degrees -> ETRS-TM35FIN metres (Krüger series, GRS80, central meridian 27°E)."""
    f = 1 / 298.257222101
    n = f / (2 - f)
    A = 6378137 / (1 + n) * (1 + n**2 / 4 + n**4 / 64)
    a = [n / 2 - 2 * n**2 / 3 + 5 * n**3 / 16, 13 * n**2 / 48 - 3 * n**3 / 5, 61 * n**3 / 240]
    e = math.sqrt(2 * f - f * f)
    phi, lam = np.radians(lat), np.radians(lon) - math.radians(27)
    t = np.sinh(np.arctanh(np.sin(phi)) - e * np.arctanh(e * np.sin(phi)))
    xi, eta = np.arctan2(t, np.cos(lam)), np.arctanh(np.sin(lam) / np.sqrt(1 + t * t))
    N, E = xi.copy(), eta.copy()
    for j, aj in enumerate(a, 1):
        N += aj * np.sin(2 * j * xi) * np.cosh(2 * j * eta)
        E += aj * np.cos(2 * j * xi) * np.sinh(2 * j * eta)
    return 500000 + 0.9996 * A * E, 0.9996 * A * N


def sheet(e, n):
    """Name of the 6 x 6 km map sheet holding a TM35FIN point, e.g. U4234A."""
    row, col = int((n - 6570000) // 96000), int((e + 76000) // 192000)
    name, e0, n0, w, h = ROWS[row] + str(2 + col), -76000 + 192000 * col, 6570000 + 96000 * row, 192000, 96000
    for _ in range(3):  # quarters numbered 1 SW, 2 NW, 3 SE, 4 NE
        w, h = w / 2, h / 2
        cx, cy = int(e >= e0 + w), int(n >= n0 + h)
        name += str(1 + 2 * cx + cy)
        e0, n0 = e0 + cx * w, n0 + cy * h
    return name + 'ABCDEFGH'[2 * int((e - e0) // 6000) + int((n - n0) // 6000)]  # 4 columns x 2 rows


def load(name, folder):
    path = os.path.join(folder, name + '.tif')
    if not os.path.exists(path):
        url = f'{MIRROR}/{name[:2]}/{name[:3]}/{name}.tif'
        print('téléchargement', url)
        urllib.request.urlretrieve(url, path)
    im = Image.open(path)
    scale, tie = im.tag_v2[33550], im.tag_v2[33922]  # GeoTIFF pixel size and top-left corner
    assert abs(scale[0] - 2) < 1e-6 and tie[0] == 0 and tie[1] == 0, (name, scale, tie)
    return np.asarray(im, dtype=np.float32), tie[3], tie[4]


def main(folder):
    os.makedirs(folder, exist_ok=True)
    feats = json.load(open(os.path.join(ROOT, 'pistes.geojson'), encoding='utf-8'))['features']
    pts = np.array([c for f in feats for c in (f['geometry']['coordinates'][0] if f['geometry']['type'] == 'Polygon' else f['geometry']['coordinates'])])
    n = 2 ** Z
    wanted = set()
    for dx in (-MARGIN / 42500, 0, MARGIN / 42500):
        for dy in (-MARGIN / 110540, 0, MARGIN / 110540):
            x = np.floor((pts[:, 0] + dx + 180) / 360 * n).astype(int)
            y = np.floor((1 - np.arcsinh(np.tan(np.radians(pts[:, 1] + dy))) / math.pi) / 2 * n).astype(int)
            wanted |= set(zip(x.tolist(), y.tolist()))
    for y in {t[1] for t in wanted}:  # fill each row between its ends, so the fine area has no holes
        row = [t[0] for t in wanted if t[1] == y]
        wanted |= {(x, y) for x in range(min(row), max(row) + 1)}

    sheets, done = {}, []
    px = (np.arange(256) + 0.5) / 256
    for tx, ty in sorted(wanted):
        lon = (tx + px) / n * 360 - 180
        lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * (ty + px) / n))))
        E, N = tm35(*np.meshgrid(lon, lat))
        acc = np.zeros(E.shape)
        # a z14 pixel is about 3.6 m wide: average 2 x 2 samples of the 2 m cells it covers
        for oe, on in ((-0.9, -0.9), (0.9, -0.9), (-0.9, 0.9), (0.9, 0.9)):
            part = np.full(E.shape, np.nan)
            for name in {sheet(e, nn) for e, nn in zip((E + oe)[::15, ::15].ravel(), (N + on)[::15, ::15].ravel())}:
                if name not in sheets:
                    sheets[name] = load(name, folder)
                data, e0, ntop = sheets[name]
                col, rw = np.floor((E + oe - e0) / 2).astype(int), np.floor((ntop - (N + on)) / 2).astype(int)
                ok = (col >= 0) & (col < data.shape[1]) & (rw >= 0) & (rw < data.shape[0])
                part[ok] = data[rw[ok], col[ok]]
            acc += part
        h = acc / 4
        if np.isnan(h).any() or (h < -100).any():  # a gap in the survey: leave this tile to the coarser relief
            print('ignorée (données manquantes)', tx, ty)
            continue
        # shortcut: the coarse Mapzen relief around sits 25 m higher here (measured mean over the 17 tiles; ellipsoid
        # heights), so lift the survey to match and avoid a step at the edge; drop this if every zoom comes from the survey
        v = h + 25 + 32768
        rgb = np.stack([np.floor(v / 256), np.floor(v) % 256, np.floor((v - np.floor(v)) * 256)], axis=-1).astype(np.uint8)
        out = os.path.join(ROOT, 'dem', str(Z), str(tx))
        os.makedirs(out, exist_ok=True)
        Image.fromarray(rgb, 'RGB').save(os.path.join(out, f'{ty}.png'), optimize=True)
        done.append(f'{Z}/{tx}/{ty}')

    # self-check: Yllästunturi summit is 718 m on the maps
    e, nn = tm35(np.array([24.2165]), np.array([67.5660]))
    data, e0, ntop = sheets[sheet(e[0], nn[0])]
    r, c = int((ntop - nn[0]) / 2), int((e[0] - e0) / 2)
    top = data[max(r - 150, 0):r + 150, max(c - 150, 0):c + 150].max()
    assert 700 < top < 730, f'sommet à {top} m : géoréférencement faux'
    print(f'contrôle : sommet à {top:.1f} m')

    index_path = os.path.join(ROOT, 'dem', 'index.json')
    index = [t for t in json.load(open(index_path)) if not t.startswith(f'{Z}/')] + done
    json.dump(index, open(index_path, 'w'), separators=(',', ':'))
    print(len(done), 'tuiles fines,', len(sheets), 'feuilles du relevé')


main(sys.argv[1])
