const MAX_ATTEMPTS = 15;
const RETRY_INTERVAL_MS = 1000;
// Intervals between re-navigations while we are still on the redirect page
// (retries at 1.5s, 4.5s and 9.5s after the first attempt).
const REDIRECT_RETRY_DELAYS_MS = [1500, 3000, 5000];
const ISSUE_URL = "https://github.com/yumebayashi/Open-Slack-in-Browser-not-App";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Ignore branding/download links while Slack renders its browser link.
// Use URL parsing so relative links retain the message path and thread query.
const findBrowserUrl = (source, documentId) => {
    for (const anchor of document.querySelectorAll("a[href]")) {
        let url;
        try {
            url = new URL(anchor.href, source.href);
        } catch {
            continue;
        }

        const isSlackHost = url.hostname === "slack.com" ||
                            url.hostname.endsWith(".slack.com");
        if (url.protocol !== "https:" || !isSlackHost) continue;
        if (!/^\/(messages|client)\/[^/]+/.test(url.pathname)) continue;
        if (url.href === source.href) continue;

        if (documentId) {
            // The docs landing page supplies the channel ID in its browser link.
            const filePath = url.pathname.match(/^\/messages\/[^/]+\/files\/([^/]+)\/?$/);
            if (url.origin !== source.origin || url.username || url.password ||
                filePath?.[1] !== documentId) continue;
            if (source.search) {
                url.search = url.search ? url.search + "&" + source.search.slice(1) : source.search;
            }
            if (source.hash) url.hash = source.hash;
        }

        return url.href;
    }
    return null;
};

const waitForBrowserUrl = async (source, documentId) => {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        const url = findBrowserUrl(source, documentId);
        if (url) return url;

        console.info(`Browser link not found. Attempt: ${attempt}/${MAX_ATTEMPTS}.`);
        if (attempt < MAX_ATTEMPTS) await sleep(RETRY_INTERVAL_MS);
    }
    return null;
};

// Slack's redirect page also navigates to slack://... by itself. When that
// happens after our location.replace(), it appears to cancel our pending
// navigation and the tab stays on the redirect page, so navigate again while
// we are still here. A successful navigation discards this page, which stops
// the retries.
const redirectTo = async (url) => {
    const startHref = location.href;
    window.location.replace(url);
    for (const [i, delayMs] of REDIRECT_RETRY_DELAYS_MS.entries()) {
        await sleep(delayMs);
        if (location.href !== startHref) return;
        console.info(`Still on the redirect page. Retry: ${i + 1}/${REDIRECT_RETRY_DELAYS_MS.length}.`);
        window.location.replace(url);
    }
};

const init = async () => {
    const source = new URL(window.location.href);
    const isDocsPage = source.origin === "https://app.slack.com" && source.pathname.startsWith("/docs/");
    const documentId = isDocsPage
        ? source.pathname.match(/^\/docs\/[A-Za-z0-9_-]+\/([A-Za-z0-9_-]+)\/?$/)?.[1]
        : undefined;
    if (isDocsPage && !documentId) return;

    const url = await waitForBrowserUrl(source, documentId);
    if (url) {
        await redirectTo(url);
    } else if (!isDocsPage) {
        alert(`An issue has occurred. Please report it by creating an issue on the GitHub repository: ${ISSUE_URL}`);
    }
};

init();
