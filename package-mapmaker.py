# Packs the friends' map maker: release-work/PerfectEarth-MapMaker-0.5.1/ and its zip.
#   python package-mapmaker.py          the friends' package
#   python package-mapmaker.py public   the GitHub package, with the public guide (in release-work/public/)
# Holds no ROM and no maps: the map maker needs neither. Node.js comes from this PC's install (node.exe only).
import hashlib
import os
import sys
import shutil
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
PUBLIC = sys.argv[1:] == ['public']
NAME = 'PerfectEarth-MapMaker-0.5.1' + ('-public' if PUBLIC else '')
GUIDE = 'PERFECT_EARTH_MAP_MAKER_GUIDE_PUBLIC_2026-12-19_120708' if PUBLIC else 'PERFECT_EARTH_MAP_MAKER_GUIDE_2026-12-19_103447'
WORK = HERE / 'release-work'
OUT = WORK / 'public' if PUBLIC else WORK
DST = OUT / NAME
ROM = ('.z64', '.n64', '.v64')

node = Path(shutil.which('node')).resolve()
if DST.exists():
    shutil.rmtree(DST)  # only this script's own output
DST.mkdir(parents=True)


def tree(src, dst, skip_dirs=()):
    for b, ds, fs in os.walk(src):
        ds[:] = [d for d in ds if d not in skip_dirs]
        rel = Path(b).relative_to(src)
        (dst / rel).mkdir(parents=True, exist_ok=True)
        for f in fs:
            if f.lower().endswith(ROM):
                raise SystemExit(f'a ROM in {b}: refusing to pack')
            shutil.copy2(Path(b) / f, dst / rel / f)


tree(HERE / 'mapmaker', DST / 'mapmaker', skip_dirs=('out', 'node_modules'))
tree(HERE / 'earth64-main', DST / 'earth64-main', skip_dirs=('out',))  # out/cache holds fetched photos
(DST / 'node').mkdir()
shutil.copy2(node, DST / 'node' / 'node.exe')
shutil.copy2(WORK / 'node-license' / 'LICENSE', DST / 'node' / 'LICENSE')
(DST / 'maps').mkdir()
(DST / 'maps' / 'README.txt').write_text('The maps you build are kept here, one folder each.\r\n'
                                         'Use Save zip in the map maker to get a zip for Add maps.\r\n', encoding='utf-8')
shutil.copy2(WORK / 'Start Map Maker.bat', DST / 'Start Map Maker.bat')
shutil.copy2(OUT / 'CREDITS.txt', DST / 'CREDITS.txt')  # public/ has its own, without "for friends"
for ext in ('md', 'html', 'pdf'):
    shutil.copy2(HERE / f'{GUIDE}.{ext}', DST / f'Map Maker Guide.{ext}')

zpath = OUT / f'{NAME}.zip'
if zpath.exists():
    zpath.unlink()
with zipfile.ZipFile(zpath, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for p in sorted(DST.rglob('*')):
        if p.is_file():
            z.write(p, f'{NAME}/{p.relative_to(DST).as_posix()}')
with zipfile.ZipFile(zpath) as z:
    assert z.testzip() is None
    n = len(z.namelist())
print(f'{zpath}: {n} files, {zpath.stat().st_size / 1048576:.1f} MB, sha256 {hashlib.sha256(zpath.read_bytes()).hexdigest()[:16]}...')
