(() => {
    const url = new URL(window.location.href);
    const isWorkspace = /^[a-z0-9-]+\.slack\.com$/.test(url.hostname) &&
                        url.hostname !== "app.slack.com";
    if (!isWorkspace || url.protocol !== "https:" || url.port || url.username || url.password) return;

    // Only rewrite archive URLs whose browser destination can be derived locally.
    const archivePath = /^\/(?:intl\/[a-z]{2}(?:-[a-z]{2})?\/)?archives\/([CDG][A-Z0-9]+(?:\/p\d+)?\/?)$/i;
    const archive = url.pathname.match(archivePath);
    if (archive) {
        url.pathname = `/messages/${archive[1]}`;
    } else if (/^\/docs\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) {
        url.hostname = "app.slack.com";
    } else {
        return;
    }

    window.location.replace(url.href);
})();
