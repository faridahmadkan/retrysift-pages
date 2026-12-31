"""Render verified PyPI downloads into a temporary GitHub Pages artifact."""

import hashlib
import html
import json
import os
import re
from pathlib import Path
from urllib.request import Request, urlopen

PYPI = 'https://pypi.org/pypi/retrysift/{version}/json'
OUT = Path('_site')
VERSION = r'[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}'
SUFFIX = {'wheel': '-py3-none-any.whl', 'source': '.tar.gz'}


def fetch(url):
    req = Request(url, headers={'User-Agent': 'RetrySift-Pages/1.0', 'Cache-Control': 'no-cache'})
    with urlopen(req, timeout=30) as response:
        if response.url != url:
            raise ValueError('Unexpected redirect')
        return response.read()


def version_key(version):
    if not re.fullmatch(VERSION, version):
        raise ValueError('Expected a stable release')
    return tuple(map(int, version.split('.')))


def page_version(page):
    return re.search(r'"softwareVersion"\s*:\s*"(' + VERSION + r')"', page).group(1)


def packages(data):
    info = data['info']
    if info['name'].lower() != 'retrysift' or info['yanked'] is not False:
        raise ValueError('Unexpected or yanked package')
    version = info['version']
    version_key(version)
    files = {}
    for kind, suffix in SUFFIX.items():
        name = 'retrysift-' + version + suffix
        matches = [f for f in data['urls'] if f['filename'] == name and f['yanked'] is False]
        if len(matches) != 1:
            raise ValueError('Missing or ambiguous file: ' + name)
        f = matches[0]
        if not re.fullmatch(r'https://files\.pythonhosted\.org/packages/[a-f0-9/]+/' + re.escape(name), f['url']):
            raise ValueError('Unexpected file URL')
        if not re.fullmatch('[a-f0-9]{64}', f['digests']['sha256']) or f['size'] <= 0:
            raise ValueError('Invalid download metadata')
        files[kind] = f
    return files


def render(text, version, files, requirement):
    # Match only download fields, never rewrite the historical release notes.
    text = re.sub(r'data-version>v' + VERSION, 'data-version>v' + version, text)
    text = re.sub(r'"softwareVersion": "' + VERSION + '"', '"softwareVersion": "' + version + '"', text)
    text = re.sub(r'(Documentation <span>·</span> v)' + VERSION, lambda m: m[1] + version, text)
    text = re.sub(r'data-requirement>[^<]+', lambda _: 'data-requirement>' + html.escape(requirement), text)
    for kind, suffix in SUFFIX.items():
        f = files[kind]
        name = 'retrysift-' + VERSION + re.escape(suffix)
        text = re.sub(r'https://files\.pythonhosted\.org/packages/[a-f0-9/]+/' + name, f['url'], text)
        text = re.sub(name, f['filename'], text)
        for field, value in [('sha', f['digests']['sha256']), ('size', f"{f['size'] / 1024:.1f} KiB")]:
            prefix = f'data-{field}="{kind}">'
            text = re.sub(prefix + '[^<]+', prefix + value, text)
    return text


def build():
    version = os.environ['RELEASE_VERSION'].strip()
    version_key(version)
    data = json.loads(fetch(PYPI.format(version=version)))
    if data['info']['version'] != version:
        raise ValueError('PyPI returned a different version')
    files = packages(data)
    requirement = data['info']['requires_python'] or 'See PyPI'
    current = page_version((OUT / 'index.html').read_text())
    if version_key(version) < version_key(current):
        raise ValueError('PyPI is older than the committed fallback')
    for f in files.values():
        raw = fetch(f['url'])
        if len(raw) != f['size'] or hashlib.sha256(raw).hexdigest() != f['digests']['sha256']:
            raise ValueError('Download verification failed: ' + f['filename'])
        print('Verified', f['filename'], f['digests']['sha256'])
    script_id = hashlib.sha256((OUT / 'assets/site.js').read_bytes()).hexdigest()[:12]
    for path in [*OUT.rglob('*.html'), OUT / 'assets/search.json']:
        text = render(path.read_text(), version, files, requirement)
        if path.suffix == '.html':
            text = text.replace('assets/site.js"', f'assets/site.js?v={script_id}"')
        path.write_text(text)
    home = (OUT / 'index.html').read_text()
    downloads = (OUT / 'releases/index.html').read_text()
    if page_version(home) != version or files['wheel']['url'] not in home or f'data-version>v{version}<' not in home:
        raise ValueError('Homepage download mismatch')
    for f in files.values():
        if not all(item in downloads for item in [f['url'], f['digests']['sha256'], f['filename']]):
            raise ValueError('Release page mismatch')
    json.loads((OUT / 'assets/search.json').read_text())
    with open(os.environ['GITHUB_OUTPUT'], 'a') as output:
        print('ready=true', file=output)


if __name__ == '__main__':
    build()
