"""Reproduce synthetic play fixtures using a private checkout of each genuine game serializer.
Run after npm ci with a full Git clone. Never opens browser profiles or reads player data.
"""
import io
import json
from pathlib import Path
import subprocess as sp
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[2]
DEST = ROOT / 'tests/fixtures/archived-saves'
ESBUILD = ROOT / 'node_modules/.bin/esbuild'
SOURCES = {
    'v01': 'eb000f0', 'v02': 'a83e095', 'v03': '0ecc41b', 'v04': '6042931',
    'v05': 'c906bf2', 'v06': '5d413e1', 'v07': '3c67356', 'v08': 'b7e0dcb',
    'v09': 'd4fee84', 'v10': 'a60a596', 'v11': 'da4c23a', 'v12-calendar': '0166257',
    'v12-army': 'db21663', 'v13-army-calendar': '6eab46b', 'v13-research': '31e0eb5',
    'v14': '762edd6',
}
def git(*args):
    return sp.check_output(['git', *args], cwd=ROOT)
def capture(label, sha, tmp):
    commit = git('rev-parse', sha).decode().strip()
    # Read only actual tracked src/tests over each immutable tree.
    with tarfile.open(fileobj=io.BytesIO(git('archive', commit, 'src', 'tests'))) as tar:
        tar.extractall(tmp, filter='data')
    folder = tmp / 'tests/game'
    sample = folder / 'saveFixtures.ts'
    if sample.exists():
        entry = "import { played } from './saveFixtures';\nimport { serializeGame, parseGame } from '../../src/game/save';\n"
    else:
        source = (folder / 'save.test.ts').read_text()
        entry = source[:source.index("describe(")]
        entry = '\n'.join(line for line in entry.splitlines() if "from 'vitest'" not in line)+'\n'
    entry += """const bytes = serializeGame(played());
if (!parseGame(bytes)) throw Error('The original serializer rejected its own fixture');
process.stdout.write(bytes);"""
    (folder / 'capture.ts').write_text(entry)
    sp.run([ESBUILD, str(folder / 'capture.ts'), '--bundle', '--platform=node', '--format=cjs', '--log-level=error', '--outfile='+str(tmp/'capture.cjs')], check=True)
    data = sp.check_output(['node', str(tmp/'capture.cjs')])
    assert json.loads(data)['version'] == int(label[1:3])
    (DEST / (label+'.json')).write_bytes(data+b'\n')
    return commit

if __name__ == '__main__':
    DEST.mkdir(parents=True, exist_ok=True)
    for label, sha in SOURCES.items():
        with tempfile.TemporaryDirectory() as td:
            print(label, capture(label, sha, Path(td)))
