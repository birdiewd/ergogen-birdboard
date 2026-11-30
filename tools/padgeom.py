"""Pad shape helpers: distance between pad copper (rect/circle, rotated) on a layer."""
import math

def corners(p):
    a = math.radians(-p['rot']); c, s = math.cos(a), math.sin(a)
    hw, hh = p['w'] / 2, p['h'] / 2
    return [(p['x'] + dx * c - dy * s, p['y'] + dx * s + dy * c) for dx, dy in ((-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh))]

def on_layer(p, layer):
    return layer in p['layers'] or '*.Cu' in p['layers']

def sd_pad(p, x, y):
    """signed distance from point to pad copper (neg inside)."""
    if p['shape'] == 'circle':
        return math.hypot(x - p['x'], y - p['y']) - p['w'] / 2
    a = math.radians(p['rot']); c, s = math.cos(a), math.sin(a)  # inverse of corners() rotation
    dx, dy = x - p['x'], y - p['y']
    lx = dx * c - dy * s
    ly = dx * s + dy * c
    qx, qy = abs(lx) - p['w'] / 2, abs(ly) - p['h'] / 2
    return math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0)

def pad_gap(a, b):
    """approx min distance between two pads' copper (neg = overlap) by boundary sampling."""
    best = 1e9
    for P, Q in ((a, b), (b, a)):
        pts = sample(P)
        for (x, y) in pts:
            best = min(best, sd_pad(Q, x, y))
    return best

def sample(p, n=24):
    if p['shape'] == 'circle':
        r = p['w'] / 2
        return [(p['x'] + r * math.cos(2 * math.pi * i / n), p['y'] + r * math.sin(2 * math.pi * i / n)) for i in range(n)] + [(p['x'], p['y'])]
    cs = corners(p); pts = []
    for i in range(4):
        (x0, y0), (x1, y1) = cs[i], cs[(i + 1) % 4]
        for k in range(8):
            t = k / 8; pts.append((x0 + (x1 - x0) * t, y0 + (y1 - y0) * t))
    return pts + [(p['x'], p['y'])]
