// Offline checks for the public site. Only a manual deployment selects a release.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');

test('page loads, tab changes and reconnects never check for updates', async () => {
  const calls = [];
  const events = {};
  const document = {
    body: {dataset: {}}, hidden: false,
    querySelector: s => s === '[data-version]' ? {textContent: 'v0.1.2'} : document,
    querySelectorAll: () => [],
    addEventListener(key, handler) { (events[key] ||= []).push(handler); }
  };
  const script = fs.readFileSync('assets/site.js', 'utf8');
  assert.doesNotMatch(script, /pypi[.]org|refreshDownloads|checkRelease|setInterval/);
  vm.runInNewContext(script, {
    document, window: document, URL, AbortController,
    fetch(url) { calls.push(url); return Promise.resolve({ok: false}); },
    setTimeout(fn, delay) { calls.push(delay); }, clearTimeout() {}
  });
  for (const event of ['visibilitychange', 'online', 'pageshow']) {
    for (const handler of events[event] || []) await handler({persisted: true});
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, []);
});

test('homepage and download page contain matching static files', () => {
  const home = fs.readFileSync('index.html', 'utf8');
  const downloads = fs.readFileSync('releases/index.html', 'utf8');
  const version = home.match(/data-version>v([0-9.]+)</)[1];
  assert.ok(downloads.includes('data-version>v' + version + '<'));
  for (const suffix of ['-py3-none-any.whl', '.tar.gz']) {
    const name = 'retrysift-' + version + suffix;
    assert.ok(downloads.includes(name));
    if (suffix.endsWith('whl')) assert.ok(home.includes(name));
  }
});
