# Recolours Joe's navy suit (and tie) to the plum of the portrait photo.
# Only navy pixels of the body texture change; skin, shirt and shoes stay as they are.
#   python scripts/recolor-suit.py model-source/joe-navy.glb public/models/presenter/joe.glb preview.png
# Needs Pillow and NumPy. Tweak the target hue (308) and the S/V lines to adjust.
import sys, io, json, struct
import numpy as np
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
b = open(src, 'rb').read()
jlen = struct.unpack_from('<I', b, 12)[0]
j = json.loads(b[20:20 + jlen])
bin_start = 20 + jlen + 8
bin_len = struct.unpack_from('<I', b, 20 + jlen)[0]
binbuf = bytearray(b[bin_start:bin_start + bin_len])

def view(i):
    bv = j['bufferViews'][i]; o = bv.get('byteOffset', 0)
    return bytes(binbuf[o:o + bv['byteLength']])

img_idx = j['textures'][0]['source']           # the body diffuse
im = Image.open(io.BytesIO(view(j['images'][img_idx]['bufferView']))).convert('RGB')
t = np.asarray(im).astype(np.float32) / 255
mx, mn = t.max(2), t.min(2)
v = mx; d = mx - mn
s = np.where(mx > 0, d / np.maximum(mx, 1e-6), 0)
r, g, bb = t[..., 0], t[..., 1], t[..., 2]
h = np.zeros_like(v)
m = d > 1e-6
hr = ((g - bb) / np.maximum(d, 1e-6)) % 6; hg = (bb - r) / np.maximum(d, 1e-6) + 2; hb = (r - g) / np.maximum(d, 1e-6) + 4
h = np.where(mx == r, hr, np.where(mx == g, hg, hb)) * 60
h = np.where(m, h, 0)
def smooth(e0, e1, x):
    k = np.clip((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k)
# Navy: hue 195-255, some saturation. Soft edges so seams don't show.
w = smooth(175, 200, h) * (1 - smooth(250, 275, h)) * smooth(0.06, 0.16, s)
H = 308 / 60
S = np.clip(s * 1.8, 0, 0.9)
V = np.clip(v * 0.92, 0, 1)
# HSV -> RGB
i = np.floor(H); f = H - i
p = V * (1 - S); q = V * (1 - S * f); tt = V * (1 - S * (1 - f))
# H in sector 5 (300-360): r=V, g=p, b=q
new = np.stack([V, p, q], -1)
out = t * (1 - w[..., None]) + new * w[..., None]
img = Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8))
img.save(sys.argv[3])
buf = io.BytesIO(); img.save(buf, 'JPEG', quality=90); data = buf.getvalue()

# Rebuild the BIN chunk with the new image in place of the old one.
target = j['images'][img_idx]['bufferView']
order = sorted(range(len(j['bufferViews'])), key=lambda k: j['bufferViews'][k].get('byteOffset', 0))
newbin = bytearray()
for k in order:
    chunk = data if k == target else view(k)
    while len(newbin) % 4: newbin.append(0)
    j['bufferViews'][k]['byteOffset'] = len(newbin)
    j['bufferViews'][k]['byteLength'] = len(chunk)
    newbin += chunk
while len(newbin) % 4: newbin.append(0)
j['buffers'][0]['byteLength'] = len(newbin)
js = json.dumps(j, separators=(',', ':')).encode()
while len(js) % 4: js += b' '
total = 12 + 8 + len(js) + 8 + len(newbin)
out = struct.pack('<III', 0x46546C67, 2, total) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(newbin), 0x004E4942) + newbin
open(dst, 'wb').write(out)
print('done', len(b), '->', len(out), 'recoloured', round(float((w > 0.5).mean()), 3))
