import json, subprocess, sys, tempfile, os, cv2, numpy as np
d = tempfile.mkdtemp(); f = os.path.join(d, 'q.json'); subprocess.check_call(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'qr_check.js'), f])
data = json.load(open(f)); det = cv2.QRCodeDetector(); bad = 0
for it in data['items']:
    n = it['size']; sc = 8; q = 4
    img = np.full(((n + 2*q) * sc, (n + 2*q) * sc), 255, np.uint8)
    for y, row in enumerate(it['rows']):
        for x, c in enumerate(row):
            if c == '1': img[(y+q)*sc:(y+q+1)*sc, (x+q)*sc:(x+q+1)*sc] = 0
    val, pts, _ = det.detectAndDecode(img)
    if val != it['t']: bad += 1; print('FAIL len', len(it['t'].encode()), 'v', (n-17)//4, repr(val[:30]))
print(len(data['items']) - bad, 'of', len(data['items']), 'QR codes decoded correctly; too-long rejected:', data['tooLongThrows'])
sys.exit(1 if bad or not data['tooLongThrows'] else 0)
