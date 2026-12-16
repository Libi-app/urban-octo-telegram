"""Builds every test file the suites need into one folder (LIBI_FIX, default ./.fixtures).

- Three real models come from the official three.js r187 release (downloaded, never stored in this repository) and are
  checked against their SHA-256 before use.
- Libi's own simple models are in tests/own.
- Every broken, oversized or hostile file is generated here, so the exact attack each test uses is readable in one place.

Usage:  python3 tests/fixtures.py [target-folder]      (needs git and network the first time; later runs reuse the download)
"""
import os, sys, json, struct, zlib, base64, zipfile, random, shutil, subprocess, hashlib

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.environ.get('LIBI_FIX', os.path.join(HERE, '..', '.fixtures')))
THREE_TAG, THREE_COMMIT = 'r187', '456a78fd22f4ce11d929fd62c8579b83be06008a'
THREE_FILES = {   # path in the three.js repository -> SHA-256
    'examples/models/gltf/Stork.glb': '60ca9355daaddeab33d93d6856d99c12b7ed086f989bf1a1ba288f7e96e1559b',
    'examples/models/gltf/duck.glb': '76c62e63a0aec09cd66f2e2c9452a6dcee428f2464dd2c6d845958a8f7f7cdd1',
    'examples/models/fbx/morph-translation.fbx': '73e25274d6e28713da60dbf110fd90cb49cefb891fd3c86b6e9127daaeb96bb2',
}
sha = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()

def three_models():
    cache = os.path.join(OUT, '_three')
    if all(os.path.exists(os.path.join(cache, f)) and sha(os.path.join(cache, f)) == h for f, h in THREE_FILES.items()): return cache
    shutil.rmtree(cache, ignore_errors=True); os.makedirs(cache)
    run = lambda *a: subprocess.run(['git', *a], cwd=cache, check=True, capture_output=True)
    run('init', '-q'); run('remote', 'add', 'o', 'https://github.com/mrdoob/three.js')
    run('fetch', '-q', '--depth', '1', '--filter=blob:none', 'o', f'refs/tags/{THREE_TAG}')
    head = subprocess.run(['git', 'rev-parse', 'FETCH_HEAD'], cwd=cache, capture_output=True, text=True).stdout.strip()
    if head != THREE_COMMIT: sys.exit(f'three.js {THREE_TAG} points at {head}, expected {THREE_COMMIT} — refusing to use it')
    run('checkout', '-q', 'FETCH_HEAD', '--', *THREE_FILES)
    for f, h in THREE_FILES.items():
        if sha(os.path.join(cache, f)) != h: sys.exit(f'{f} does not match its recorded SHA-256 — refusing to use it')
    return cache

def png(w, h, rgb=(200, 80, 40)):   # a solid-colour PNG without any image library
    row = b'\0' + bytes(rgb) * w
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(row * h, 9)) + chunk(b'IEND', b'')

def quad_gltf(image_uri, extra_images=None, names=None):
    pos = struct.pack('<12f', 0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0); uv = struct.pack('<8f', 0, 0, 1, 0, 1, 1, 0, 1); idx = struct.pack('<6H', 0, 1, 2, 0, 2, 3); buf = pos + uv + idx
    g = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0}],
         'meshes': [{'primitives': [{'attributes': {'POSITION': 0, 'TEXCOORD_0': 1}, 'indices': 2, 'material': 0}]}],
         'materials': [{'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}}}], 'textures': [{'source': 0}], 'images': [{'uri': image_uri}],
         'accessors': [{'bufferView': 0, 'componentType': 5126, 'count': 4, 'type': 'VEC3', 'min': [0, 0, 0], 'max': [1, 1, 0]}, {'bufferView': 1, 'componentType': 5126, 'count': 4, 'type': 'VEC2'}, {'bufferView': 2, 'componentType': 5123, 'count': 6, 'type': 'SCALAR'}],
         'bufferViews': [{'buffer': 0, 'byteOffset': 0, 'byteLength': 48}, {'buffer': 0, 'byteOffset': 48, 'byteLength': 32}, {'buffer': 0, 'byteOffset': 80, 'byteLength': 12}],
         'buffers': [{'byteLength': len(buf), 'uri': 'data:application/octet-stream;base64,' + base64.b64encode(buf).decode()}]}
    if extra_images:
        for u in extra_images: g['images'].append({'uri': u}); g['textures'].append({'source': len(g['images']) - 1})
        g['materials'][0]['normalTexture'] = {'index': 1}
    if names:
        g['nodes'][0]['name'], g['meshes'][0]['name'], g['materials'][0]['name'] = names
    return json.dumps(g)

def main():
    random.seed(187)
    tm = three_models(); T = lambda f: os.path.join(tm, f)
    d = {k: os.path.join(OUT, k) for k in ['bad', 'fmt', 'imp', 'smoke', 'sweep']}
    for p in d.values(): os.makedirs(p, exist_ok=True)
    cp = lambda a, b: shutil.copyfile(a, b)
    stork, duck, morph = T('examples/models/gltf/Stork.glb'), T('examples/models/gltf/duck.glb'), T('examples/models/fbx/morph-translation.fbx')
    # real models
    for f in os.listdir(os.path.join(HERE, 'own')): cp(os.path.join(HERE, 'own', f), os.path.join(d['fmt'], f))
    cp(morph, os.path.join(d['fmt'], 'morph-translation.fbx')); cp(stork, os.path.join(d['fmt'], 'Stork.glb'))
    cp(stork, os.path.join(d['bad'], 'Stork.glb')); cp(duck, os.path.join(d['bad'], 'duck.glb'))
    cp(duck, os.path.join(d['smoke'], 'duck.glb')); cp(duck, os.path.join(d['smoke'], 'duck copy.glb')); cp(stork, os.path.join(d['smoke'], 'helicopter_mug.glb'))
    cp(morph, os.path.join(d['sweep'], 'morph-translation.fbx'))
    # broken model files
    B = lambda n: os.path.join(d['bad'], n)
    open(B('garbage.glb'), 'wb').write(bytes(random.getrandbits(8) for _ in range(4096)))
    open(B('empty.obj'), 'wb').write(b'')
    open(B('junk.obj'), 'w').write('v 1 2\nf 1 2 99999999\nv nan inf -inf\nf a b c\n' * 50)
    fbx = open(morph, 'rb').read(); open(B('cut.fbx'), 'wb').write(fbx[:len(fbx) // 3])
    open(B('bad.gltf'), 'w').write('{"asset":{"version":"2.0"},"buffers":[{"uri":"missing.bin","byteLength":99999999}],"meshes":[')
    open(B('lies.gltf'), 'w').write('{"asset":{"version":"2.0"},"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],"meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],"accessors":[{"bufferView":0,"componentType":5126,"count":100000000,"type":"VEC3"}],"bufferViews":[{"buffer":0,"byteLength":12}],"buffers":[{"byteLength":12,"uri":"data:application/octet-stream;base64,AAAAAAAAAAAAAAAA"}]}')
    g = bytearray(open(duck, 'rb').read()); g[20:60] = b'\xff' * 40; open(B('broken_duck.glb'), 'wb').write(g)
    open(B('lies.stl'), 'wb').write(b'\0' * 80 + struct.pack('<I', 50000000) + b'\0' * 100)
    open(B('bad.ply'), 'wb').write(b'ply\nformat binary_little_endian 1.0\nelement vertex 100000000\nproperty float x\nproperty float y\nproperty float z\nelement face 5\nproperty list uchar int vertex_indices\nend_header\n' + b'\x01' * 300)
    # oversized, hostile and disguised files
    I = lambda n: os.path.join(d['imp'], n)
    with zipfile.ZipFile(I('bomb.3mf'), 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', '<Types/>')
        with z.open('3D/3dmodel.model', 'w') as f:
            for _ in range(150): f.write(b'\0' * (1 << 20))
    with zipfile.ZipFile(I('many.3mf'), 'w', zipfile.ZIP_STORED) as z:
        for i in range(21000): z.writestr(f'x/{i}.txt', '')
    open(I('notzip.3mf'), 'wb').write(b'PK\x03\x04' + bytes(random.getrandbits(8) for _ in range(2000)))
    n = 1500; open(I('deep.gltf'), 'w').write(json.dumps({'asset': {'version': '2.0'}, 'scenes': [{'nodes': [0]}], 'scene': 0, 'nodes': [{'children': [i + 1]} for i in range(n - 1)] + [{}]}))
    big = 'data:image/png;base64,' + base64.b64encode(png(10000, 64)).decode()
    open(I('bigtex.gltf'), 'w').write(quad_gltf(big))
    open(I('netref.gltf'), 'w').write(quad_gltf('https://example.com/evil.png', extra_images=['missing_local.png']))
    open(I('hostile_names.gltf'), 'w').write(quad_gltf(big, names=['<img src=x onerror="window.__xss=1">Part<script>window.__xss=2</script>', '<b onmouseover=alert(1)>mesh</b>', '<svg onload="window.__xss=3">mat']))
    cp(duck, I('duck_renamed.stl'))
    open(I('text_as.glb'), 'w').write('hello this is not a model\n' * 20)
    open(I('png_as.fbx'), 'wb').write(png(16, 16))
    with open(I('big.obj'), 'w') as f:
        for i in range(700000): f.write(f'v {random.random():.6f} {random.random():.6f} {random.random():.6f}\n')
        for i in range(1, 700000 - 2, 3): f.write(f'f {i} {i + 1} {i + 2}\n')
    print('fixtures ready in', OUT)

if __name__ == '__main__': main()
