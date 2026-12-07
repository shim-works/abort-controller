# Changelog

## 0.1.0-alpha.3 (2026-12-07)

- The default reason on Chrome < 46 is an Error with no stack trace: capturing one was nearly all its cost, and it pointed inside the polyfill. Abort test, reading `reason` every pass, 3 runs (2026-12-07): Chromium 41 2,734 ms to 2,338 ms, Chromium 45 2,516 ms to 2,002 ms; garbage 146 MB to 115 MB.
- The ESM build's shared chunk is lowered to ES5 and checked like the other files. Up to 0.1.0-alpha.2 it kept `let`, `const` and arrow functions, so a bundler that doesn't transpile `node_modules` shipped syntax Chrome 38–44 can't parse.
- A listener's error is rethrown by a timer that is passed it, not one that closes over it: Babel turned the closure into a function per loop iteration in the dispatch loop.

## 0.1.0-alpha.2 (2026-12-07)

- The abort event is a plain object on every engine, still `instanceof Event`, instead of a real Event pointed at the signal with four `defineProperty` calls (Chrome 42+). Teardown bench, 3 runs (2026-12-06): Chromium 45 2,515 ms to 223 ms, garbage 109 MB to 39 MB; Chromium 61 760 ms to 413 ms, 60 MB to 37 MB.
- The default abort reason is made on its first read, not on every `abort()`. On Chrome < 46 it is an Error with a stack, and most aborts never read it. Chromium 41, a controller made, given a listener and aborted, 2 runs (2026-12-06): 1,661 ms to 662 ms, garbage 96.9 MB to 38.6 MB.

## 0.1.0-alpha.0 (2026-12-04)

First public alpha. Measured on Chromium 41–100 and a 2017 LG webOS 3.5 TV (Chrome 38).

- AbortController and AbortSignal for Chrome 38+ / Safari 7.1+, with the EventTarget side built in: `aborted`, `reason`, `onabort`, `throwIfAborted()`, `AbortSignal.abort()`, `timeout()`, `any()`.
- On engines with a native pair, adds only the missing members.
- Engine features probed once at load, so an abort never throws internally; a plain event object where a real Event can't be pointed at the signal (Chrome 41).
- The listener list never shrinks and never uses splice(); one listener dispatches with no snapshot. On Chromium 41: churn garbage 267 MB to 112 MB, GC pause 117 ms to 28 ms.
- any() dependents are released in O(1) and compacted once per doubling: Chromium 41 any() 4,687 ms to 1,545 ms.
- Installs on `self`, so it works in a Web Worker as on the page.
- The fetch wrapper (Chrome 42–65) rejects an already-aborted signal a microtask later, not synchronously: a promise rejected before it has a handler froze Chromium 41.
- On Chrome 66–97 (a native pair without `reason`), `abort(reason)` keeps the reason and `reason` reads it back; `AbortSignal.any()` accepts any iterable.
- Chrome 42–65 (native `fetch`, no `AbortController`): the engine's `fetch` and `Request` are wrapped so aborting rejects, as abortcontroller-polyfill does. The download itself can't be cancelled there.
- `{ signal }` on `addEventListener` removes the listener when that signal aborts, and lets go of it once removed by hand.
