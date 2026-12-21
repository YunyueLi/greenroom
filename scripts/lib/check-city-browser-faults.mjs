// Faults are real responses from the isolated test server, so local CUA and CI
// exercise the same fetch failure/retry path without browser fault interception.
export function cityBrowserFaults() {
  let mode = null;
  let release;
  let blockObserver;
  const requests = [];
  return {
    requests,
    failNext() { mode = "fail"; },
    blockNext() { mode = "block"; },
    waitUntilBlocked() {
      if (release) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          blockObserver = undefined;
          reject(new Error("The city request did not reach the test server"));
        }, 20_000);
        blockObserver = () => { clearTimeout(timer); blockObserver = undefined; resolve(); };
      });
    },
    release() { release?.(); },
    get blocked() { return typeof release === "function"; },
    middleware(req, res, next) {
      if (!req.url?.startsWith("/job-cities/")) return next();
      const action = mode;
      mode = null;
      requests.push({ path: req.url, action });
      if (action === "fail") {
        res.statusCode = 503;
        res.setHeader("Cache-Control", "no-store");
        return res.end("Fixture unavailable");
      }
      if (action === "block") {
        release = () => { release = undefined; next(); };
        blockObserver?.();
        return;
      }
      next();
    },
  };
}
