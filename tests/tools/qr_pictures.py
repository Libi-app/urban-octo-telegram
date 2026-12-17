"""Makes camera-like pictures of QR codes (rotated, in perspective, unevenly lit, blurred, noisy, JPEG-compressed, on a busy
background) for the QR reader test. Usage: qr_pictures.py DIR (DIR/m.json holds the codes)."""
import json, numpy as np, cv2, random, sys
random.seed(7); np.random.seed(7)
import os; D = sys.argv[1]; cases = json.load(open(os.path.join(D, 'm.json'))); out = []
k = 0
for ci, c in enumerate(cases):
    M = np.array([[1 if ch == '1' else 0 for ch in r] for r in c['rows']], np.uint8)
    for rep in range(7):
        n = M.shape[0]; px = random.choice([4, 5, 6, 8, 10]); q = 4
        img = np.full(((n + 2 * q) * px,) * 2, 255, np.uint8)
        img[q * px:(q + n) * px, q * px:(q + n) * px] = np.kron(1 - M, np.ones((px, px), np.uint8)) * 255
        W, H = 640, 480
        bg = (np.random.rand(H, W) * 60 + 120).astype(np.uint8); bg = cv2.GaussianBlur(bg, (0, 0), 6)
        for _ in range(6): cv2.rectangle(bg, (random.randint(0, W), random.randint(0, H)), (random.randint(0, W), random.randint(0, H)), random.randint(0, 255), random.randint(1, 4))
        s = img.shape[0]; side = random.uniform(min(H, W) * 0.45, min(H, W) * 0.85)
        if side / (n + 8) < 2.2: side = (n + 8) * 2.4
        cx, cy = W / 2 + random.uniform(-60, 60), H / 2 + random.uniform(-40, 40); ang = np.radians(random.uniform(0, 360))
        tilt = random.uniform(0, 0.22) if rep else 0
        pts = []
        for (u, v) in [(-1, -1), (1, -1), (1, 1), (-1, 1)]:
            sx = side / 2 * u * (1 + tilt * v * 0.8); sy = side / 2 * v * (1 - tilt * 0.3 * u)
            pts.append([cx + sx * np.cos(ang) - sy * np.sin(ang), cy + sx * np.sin(ang) + sy * np.cos(ang)])
        Hm = cv2.getPerspectiveTransform(np.float32([[0, 0], [s, 0], [s, s], [0, s]]), np.float32(pts))
        warped = cv2.warpPerspective(img, Hm, (W, H), flags=cv2.INTER_LINEAR, borderValue=0)
        mask = cv2.warpPerspective(np.full_like(img, 255), Hm, (W, H), borderValue=0)
        frame = np.where(mask > 0, warped, bg).astype(np.float32)
        grad = np.linspace(random.uniform(0.55, 1.0), random.uniform(0.75, 1.1), W)[None, :] * np.linspace(random.uniform(0.7, 1), 1, H)[:, None]
        frame = frame * grad + random.uniform(-20, 20)
        if rep % 3 == 2: frame = cv2.GaussianBlur(frame, (0, 0), random.uniform(0.6, 1.3))
        frame += np.random.normal(0, random.choice([2, 5, 9]), frame.shape)
        frame = np.clip(frame, 0, 255).astype(np.uint8)
        ok_, enc = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, random.choice([55, 75, 90])]); frame = cv2.imdecode(enc, 0)
        fn = os.path.join(D, f'f{k:04d}.pgm'); cv2.imwrite(fn, frame); out.append({'f': fn, 't': c['t'], 'v': c['v'], 'px': round(side / (n + 8), 1), 'tilt': round(tilt, 2)}); k += 1
json.dump(out, open(os.path.join(D, 'cases.json'), 'w')); print(len(out), 'pictures')
