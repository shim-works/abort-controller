# Changelog

## 0.1.0-alpha.0 (2026-12-04)

First public alpha. Tested on Chromium 41–100 (emulator), Playwright Chromium and WebKit, and a 2017 LG webOS 3.5 TV (Chrome 38).

- AbortController and AbortSignal for Chrome 38+ / Safari 7.1+, with the EventTarget side built in: `aborted`, `reason`, `onabort`, `throwIfAborted()`, `AbortSignal.abort()`, `timeout()`, `any()`.
- On engines with a native pair, adds only the missing members.
- 48 spec checks (bench/spec.js, from web-platform-tests): all pass on Playwright Chromium and WebKit, the emulator's Chromium 41, and a 2017 LG webOS 3.5 TV (Chrome 38).
- Engine features probed once at load, so an abort never throws internally; a plain event object where a real Event can't be pointed at the signal (Chrome 41).
- The listener list never shrinks and never uses splice(); one listener dispatches with no snapshot. On Chromium 41: churn garbage 267 MB to 112 MB, GC pause 117 ms to 28 ms.
- any() dependents are released in O(1) and compacted once per doubling: Chromium 41 any() 4,687 ms to 1,545 ms.
- Spackle's island rule: no module-level helpers but the three listed (with measurements) in scripts/check-source.mjs; lint and a no-Symbol floor check run on every build.
- Installs on `self`, so it works in a Web Worker as on the page.
- The fetch wrapper (Chrome 42–65) rejects an already-aborted signal a microtask later, not synchronously: a promise rejected before it has a handler froze Chromium 41.
- On Chrome 66–97 (a native pair without `reason`), `abort(reason)` keeps the reason and `reason` reads it back; `AbortSignal.any()` accepts any iterable.
- Chrome 42–65 (native `fetch`, no `AbortController`): the engine's `fetch` and `Request` are wrapped so aborting rejects, as abortcontroller-polyfill does. The download itself can't be cancelled there.
- `{ signal }` on `addEventListener` removes the listener when that signal aborts, and lets go of it once removed by hand.
