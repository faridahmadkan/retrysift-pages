// Exercise the shipped script with a fake clock, PyPI response and download controls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');

function release(version) {
  const urls = ['-py3-none-any.whl', '.tar.gz'].map((suffix, i) => {
    const filename = 'retrysift-' + version + suffix;
    return {filename, url: 'https://files.pythonhosted.org/packages/ab/' + filename,
      digests: {sha256: String(i).repeat(64)}, size: 1024, yanked: false};
  });
  return {info: {name: 'retrysift', version, yanked: false, requires_python: '>=3.11'}, urls};
}

test('only complete, current PyPI files replace a verified pair', async () => {
  const version = {textContent: 'v0.1.2'};
  const wheel = {href: 'baseline.whl'}, source = {href: 'baseline.tar.gz'}, hash = {};
  const fields = {'[data-version]': version, '[data-package="wheel"]': wheel,
    '[data-package="source"]': source, '[data-sha="wheel"]': hash};
  const events = {};
  const document = {
    body: {dataset: {}}, hidden: false,
    querySelector: s => fields[s] || document,
    querySelectorAll: s => fields[s] ? [fields[s]] : [],
    addEventListener: (key, handler) => { events[key] = handler; }
  };
  let now = 0, timer, calls = 0, payload = release('0.1.3');
  payload.urls.pop(); // The second upload has not completed.
  vm.runInNewContext(fs.readFileSync('assets/site.js', 'utf8'), {
    document, window: document, URL, AbortController, Date: {now: () => now},
    setTimeout(fn, delay) { timer = {fn, delay}; return timer; },
    clearTimeout() { timer = undefined; },
    async fetch(url, options) {
      calls++;
      assert.equal(url, 'https://pypi.org/pypi/retrysift/json');
      assert.equal(options.cache, 'no-store');
      if (!payload) throw Error('offline');
      return {ok: true, json: async () => payload};
    }
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(wheel.href, 'baseline.whl');
  assert.equal(source.href, 'baseline.tar.gz');
  assert.equal(timer.delay, 15000);
  payload = release('0.1.3');
  now += timer.delay;
  await timer.fn();
  assert.equal(version.textContent, 'v0.1.3');
  assert.equal(wheel.href, payload.urls[0].url);
  assert.equal(source.href, payload.urls[1].url);
  assert.equal(hash.textContent, payload.urls[0].digests.sha256);
  assert.equal(timer.delay, 300000);
  document.hidden = true;
  await events.visibilitychange();
  assert.equal(timer, undefined);
  assert.equal(calls, 2);
  now += 300001;
  payload = release('0.1.10');
  document.hidden = false;
  await events.visibilitychange();
  assert.equal(version.textContent, 'v0.1.10');
  const snapshot = JSON.stringify(fields);
  const yanked = release('0.2.0'), bad = release('0.3.0'), invalid = release('0.4.0');
  yanked.urls[1].yanked = true;
  bad.urls[0].url = 'https://example.org/packages/' + bad.urls[0].filename;
  invalid.urls[1].digests.sha256 = 'bad';
  for (const item of [null, release('0.1.9'), release('0.2.0rc1'), yanked, bad, invalid]) {
    payload = item;
    now += timer.delay;
    await timer.fn();
    assert.equal(JSON.stringify(fields), snapshot);
  }
  payload = release('1.0.0');
  events.online();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(version.textContent, 'v1.0.0');
  assert.equal(source.href, payload.urls[1].url);
});
