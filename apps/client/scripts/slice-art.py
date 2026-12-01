# Slices an alpha mask into horizontal rounded strokes, like the todalo logo
# (logo: row pitch 39.4, stroke 14 in an 893-wide box, ~20 rows).
import sys, json
from PIL import Image
src, out, rows = sys.argv[1], sys.argv[2], int(sys.argv[3])
thr = float(sys.argv[4]) if len(sys.argv) > 4 else 0.30
a = Image.open(src).getchannel('A')
W, H = a.size
pitch = H / rows
stroke = pitch * 0.355            # logo ratio 14/39.4
cols = 220                        # horizontal resolution of the scan
cw = W / cols
small = a.resize((cols, rows), Image.BOX)   # mean ink per (column, row band)
px = small.load()
lines = []
for r in range(rows):
    y = (r + .5) * pitch
    on = [px[c, r] / 255 > thr for c in range(cols)]
    # close tiny gaps, drop tiny runs (logo has clean breaks, not noise)
    runs, c = [], 0
    while c < cols:
        if on[c]:
            s = c
            while c < cols and on[c]: c += 1
            runs.append([s, c])
        else: c += 1
    merged = []
    for run in runs:
        if merged and run[0] - merged[-1][1] <= 2: merged[-1][1] = run[1]
        else: merged.append(run)
    for s, e in merged:
        if e - s < 2: continue
        x1, x2 = s * cw + stroke / 2, e * cw - stroke / 2
        if x2 - x1 < stroke * .9: m = (x1 + x2) / 2; x1, x2 = m - stroke * .45, m + stroke * .45
        lines.append([round(x1, 1), round(x2, 1), round(y, 1)])
svg = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" fill="none"><g stroke="#000" stroke-width="{stroke:.1f}" stroke-linecap="round">']
svg += [f'<line x1="{x1}" y1="{y}" x2="{x2}" y2="{y}"/>' for x1, x2, y in lines]
svg.append('</g></svg>')
open(out + '.svg', 'w').write(''.join(svg))
json.dump({"w": W, "h": H, "stroke": round(stroke, 1), "lines": lines}, open(out + '.json', 'w'))
print(out, rows, len(lines))
