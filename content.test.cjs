const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');

const source = readFileSync(`${__dirname}/content.js`, 'utf8');
const earlySource = readFileSync(`${__dirname}/early-redirect.js`, 'utf8');
const page = 'https://example.slack.com/archives/C123/p1796606161895509';

function runEarlyScript(href) {
    const redirects = [];
    vm.runInNewContext(earlySource, {
        URL,
        window: { location: { href, replace: (url) => redirects.push(url) } },
    });
    return redirects;
}

test('rewrites workspace archives before inspecting the page, preserving thread links', () => {
    const suffix = '?thread_ts=1796520125.192439&cid=C123#message';
    const destination = `https://example.slack.com/messages/C123/p1796606161895509${suffix}`;
    assert.deepEqual(runEarlyScript(page + suffix), [destination]);
    assert.deepEqual(runEarlyScript(page.replace('/archives/', '/intl/ja-jp/archives/') + suffix),
        [destination]);
});

test('rewrites docs to the fixed app host and preserves the path, query and fragment', () => {
    const path = '/docs/E123/F456?via=a%2Fb&via=c#section';
    for (const workspace of ['example.slack.com', 'example.enterprise.slack.com']) {
        assert.deepEqual(runEarlyScript('https://' + workspace + path), ['https://app.slack.com' + path]);
    }
});

test('leaves unsupported paths, non-workspace hosts and nonstandard origins alone', () => {
    const urls = [
        'https://app.slack.com/docs/E123/F456',
        'https://slack.com/docs/E123/F456',
        'https://example.slack.com.invalid/docs/E123/F456',
        'https://example.slack.com:8443/docs/E123/F456',
        'https://user:pass@example.slack.com/docs/E123/F456',
        'http://example.slack.com/docs/E123/F456',
        'https://example.slack.com/docs/E123',
        'https://example.slack.com/archives/unsupported',
        'https://example.slack.com/app_redirect?channel=C123',
        'https://example.slack.com/ssb/redirect?team=T123',
    ];
    for (const url of urls) assert.deepEqual(runEarlyScript(url), [], url);
});

async function runScript(frames, href = page, cancelledAttempts = 0) {
    const redirects = [];
    const alerts = [];
    const redirectTimes = [];
    let elapsed = 0;
    let frame = 0;
    const location = {
        href,
        replace(url) {
            redirects.push(url);
            redirectTimes.push(elapsed);
            if (redirects.length > cancelledAttempts) this.href = url;
        },
    };
    const context = vm.createContext({
        URL,
        location,
        document: {
            querySelectorAll: () => frames[Math.min(frame, frames.length - 1)]
                .map((href) => ({ href })),
        },
        window: { location },
        console: { info() {} },
        setTimeout: (callback, delay) => {
            elapsed += delay;
            if (delay === 1000) frame++;
            callback();
        },
        alert: (message) => alerts.push(message),
    });
    // The script invokes init() itself; await that invocation's result.
    await vm.runInContext(source, context);
    return { redirects, alerts, retries: frame, redirectTimes };
}

test('retries cancelled redirects at the bounded cumulative intervals', async () => {
    const target = 'https://example.slack.com/messages/C123';
    const result = await runScript([[target]], page, Infinity);
    assert.deepEqual(result.redirects, Array(4).fill(target));
    assert.deepEqual(result.redirectTimes, [0, 1500, 4500, 9500]);
});

test('stops retrying once a later navigation succeeds', async () => {
    const target = 'https://example.slack.com/messages/C123';
    for (const cancelledAttempts of [0, 1, 2]) {
        const result = await runScript([[target]], page, cancelledAttempts);
        assert.equal(result.redirects.length, cancelledAttempts + 1);
    }
});

test('waits for the browser link instead of following branding or download links', async () => {
    const target = 'https://example.slack.com/messages/C123/p1796606161895509?thread_ts=1796520125.192439&skip_today=1';
    const result = await runScript([
        ['https://slack.com', 'https://example.slack.com/', '/get'],
        ['https://slack.com', target],
    ]);
    assert.deepEqual(result.redirects, [target]);
    assert.equal(result.retries, 1);
    assert.deepEqual(result.alerts, []);
});

test('preserves the relative message link and thread query from the supplied HTML', async () => {
    const target = '/messages/C02KANNFEDC/p1796606161895509?thread_ts=1796520125.192439&skip_today=1';
    const result = await runScript([['https://slack.com', '/get', target]],
        'https://example.slack.com/intl/ja-jp/archives/C02KANNFEDC/p1796606161895509');
    assert.deepEqual(result.redirects, [`https://example.slack.com${target}`]);
});

test('supports app.slack.com client links', async () => {
    const target = 'https://app.slack.com/client/T123/C123?thread_ts=123.456';
    assert.deepEqual((await runScript([[target]])).redirects, [target]);
});

test('follows the browser link for the same Canvas and carries the docs query and fragment', async () => {
    const docs = 'https://app.slack.com/docs/E123/F456?via=a%2Fb&via=c#section';
    const result = await runScript([[
        '/messages/C123',
        '/messages/C123/files/F999',
        'https://example.slack.com/messages/C123/files/F456',
        '/messages/C123/files/F456?web=1',
    ]], docs);
    assert.deepEqual(result.redirects, [
        'https://app.slack.com/messages/C123/files/F456?web=1&via=a%2Fb&via=c#section',
    ]);
    assert.deepEqual(result.alerts, []);
});

test('leaves a docs page with no matching Canvas browser link alone', async () => {
    const result = await runScript([['/messages/C123/files/F999']], 'https://app.slack.com/docs/E123/F456');
    assert.deepEqual(result.redirects, []);
    assert.deepEqual(result.alerts, []);
});

test('ignores unrelated, unsafe, malformed and redirect-page links', async () => {
    const target = 'https://example.slack.com/messages/C123';
    const result = await runScript([[
        page,
        'https://example.slack.com/app_redirect?channel=C123',
        'https://example.slack.com/ssb/redirect',
        'https://example.slack.com.evil.example/messages/C123',
        'https://evil.example/?next=https://example.slack.com/messages/C123',
        'http://example.slack.com/messages/C123',
        'javascript:alert("/messages/C123")',
        'https://[',
        target,
    ]]);
    assert.deepEqual(result.redirects, [target]);
});

test('reports missing browser links after the bounded retries', async () => {
    const result = await runScript([['https://slack.com', '/get']]);
    assert.deepEqual(result.redirects, []);
    assert.equal(result.retries, 14);
    assert.equal(result.alerts.length, 1);
});

test('manifest covers both regular and localized redirect routes', () => {
    const manifest = JSON.parse(readFileSync(`${__dirname}/manifest.json`, 'utf8'));
    const patterns = manifest.content_scripts[0].matches;
    // These patterns only use Chrome's wildcard host and path match syntax.
    function matches(pattern, value) {
        const url = new URL(value);
        const [, scheme, host, path] = pattern.match(/^(https?):\/\/([^/]+)(\/.*)$/);
        const domain = host.startsWith('*.') ? host.slice(2) : host;
        const pathRegex = new RegExp(`^${path.split('*')
            .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
        return url.protocol === `${scheme}:` &&
            (url.hostname === domain || (host.startsWith('*.') && url.hostname.endsWith(`.${domain}`))) &&
            pathRegex.test(url.pathname + url.search);
    }
    for (const host of ['slack.com', 'example.slack.com']) {
        for (const prefix of ['', '/intl/ja-jp', '/intl/en-us']) {
            for (const route of ['/archives/C123/p123', '/ssb/redirect?team=T123', '/app_redirect?channel=C123']) {
                const url = `https://${host}${prefix}${route}`;
                assert.ok(patterns.some((pattern) => matches(pattern, url)), url);
            }
        }
    }
    assert.ok(!patterns.some((pattern) => matches(pattern, 'https://example.slack.com/messages/C123')));
    assert.ok(patterns.some((pattern) => matches(pattern, 'https://app.slack.com/docs/E123/F456')));
});
