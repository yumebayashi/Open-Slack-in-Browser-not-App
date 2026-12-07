const MAX_ATTEMPTS = 15;
const RETRY_INTERVAL_MS = 1000;
const ISSUE_URL = "https://github.com/yumebayashi/Open-Slack-in-Browser-not-App";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Ignore branding/download links while Slack renders its browser link.
// Use URL parsing so relative links retain the message path and thread query.
const findBrowserUrl = () => {
    for (const anchor of document.querySelectorAll("a[href]")) {
        let url;
        try {
            url = new URL(anchor.href, window.location.href);
        } catch {
            continue;
        }

        const isSlackHost = url.hostname === "slack.com" ||
                            url.hostname.endsWith(".slack.com");
        if (url.protocol !== "https:" || !isSlackHost) continue;
        if (!/^\/(messages|client)\/[^/]+/.test(url.pathname)) continue;
        if (url.href === window.location.href) continue;

        return url.href;
    }
    return null;
};

const waitForBrowserUrl = async () => {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        const url = findBrowserUrl();
        if (url) return url;

        console.info(`Browser link not found. Attempt: ${attempt}/${MAX_ATTEMPTS}.`);
        if (attempt < MAX_ATTEMPTS) await sleep(RETRY_INTERVAL_MS);
    }
    return null;
};

const init = async () => {
    const url = await waitForBrowserUrl();
    if (url) {
        window.location.replace(url);
    } else {
        alert(`An issue has occurred. Please report it by creating an issue on the GitHub repository: ${ISSUE_URL}`);
    }
};

init();
