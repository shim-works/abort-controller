<h1 align="center">⬆️<br />@shim-works/abort-controller</h1>

<p align="center"><strong>Cancel requests without feeding the garbage collector.</strong></p>

<p align="center">
  <code>AbortController</code> and <code>AbortSignal</code>, the whole current spec, built for smart TVs, set-top boxes and other hardware that's past its prime.<br />
  Chrome 38+ / Safari 7.1+. No dependencies.
</p>

<p align="center">
  <strong>4.5× faster</strong> than abortcontroller-polyfill on Chrome 38<br />
  <strong>5× less</strong> garbage under stress (Chromium 41)
</p>

<br />

Most apps make a controller for almost every request, and most are never aborted. So what matters is what an unused controller costs, and on old engines that cost is garbage.

`@shim-works/abort-controller` makes two plain objects per controller, with no closures and no per-listener records, and still covers `reason`, `throwIfAborted()`, `AbortSignal.timeout()` and `AbortSignal.any()`.

---

## Install

```sh
npm install @shim-works/abort-controller
```

Import it first in your entry file. Where the engine has no `AbortController`, it installs the pair. Where it has one, it never replaces it; it only adds what's missing:

```js
import '@shim-works/abort-controller';
import App from './App';
```

Rather not touch globals? `import { AbortController, AbortSignal } from '@shim-works/abort-controller/ponyfill'`. No bundler? `dist/index.global.js` drops straight into a `<script>` tag.

### Works great with [@shim-works/fetch](https://github.com/shim-works/fetch)

No `fetch` at all (Chrome below 42)? Add `@shim-works/fetch`: a real abort that cancels the request, with whatwg-fetch's API and far less garbage. Where the engine has its own `fetch`, this package makes it honour your signal, so you only need the one.

```js
import '@shim-works/abort-controller';
import '@shim-works/fetch';
```

Either order works. Tested together on Chromium 41, 43, 49, 56, 61, 66, 73 and 78, and current Chrome (18 Dec 2026).

Every build is already ES5. If your bundler runs Babel over `node_modules`, you can leave `@shim-works` out: there's nothing left to lower, and `useBuiltIns: 'usage'` would only add core-js for what we already feature-detect.

## The numbers

### On a real 2017 LG Smart TV (webOS 3.5 / Chrome 38, 500 passes)

| Workload | abortcontroller-polyfill | abort-controller | @shim-works/abort-controller | vs abortcontroller-polyfill |
|---|---:|---:|---:|---:|
| Churn: a controller per request | 8,932 ms | 2,996 ms | **1,980 ms** | **4.5× faster** |
| `any()`: a page signal plus each request's | 20,198 ms | no `any()` | **2,576 ms** | **7.8× faster** |
| Abort: two listeners, `onabort`, `reason` read | 7,310 ms | **3,022 ms** | 3,048 ms | **2.4× faster** |
| Listeners: ten added and removed | 1,882 ms | **927 ms** | 1,643 ms | **1.1× faster** |

<sub>The TV's own browser, 2026-12-07. abort-controller has no `reason`, `throwIfAborted()`, `AbortSignal.abort()`, `timeout()` or `any()`.</sub>

### Stress test on Chromium 41 (emulator, 2,000 passes)

Controllers made and dropped back to back, to show what each library costs the garbage collector.

| Churn | abortcontroller-polyfill | abort-controller | @shim-works/abort-controller | Result |
|---|---:|---:|---:|---|
| JS garbage allocated | 581 MB | 229 MB | **114 MB** | **5.1× less** than abortcontroller-polyfill, **2× less** than abort-controller |
| GC pause time | 147 ms | 543 ms | **35 ms** | **4.2× less** than abortcontroller-polyfill, **15× less** than abort-controller |

### A TV app session (emulator, Chromium 41–66)

30 screens of 6 rails × 20 tiles. A controller per tile and per rail request; leaving a screen aborts them all. Focus moves every 100 ms, the screen changes every 2 s.

| Chromium | abortcontroller-polyfill | abort-controller | @shim-works/abort-controller | native |
|---|---:|---:|---:|---:|
| 41 | 452 ms | 314 ms | **231 ms** | – |
| 45 | 629 ms | 441 ms | **197 ms** | – |
| 49 | 389 ms | 329 ms | **271 ms** | – |
| 56 | 339 ms | 264 ms | **230 ms** | – |
| 61 | 311 ms | 239 ms | **176 ms** | – |
| 66 | 300 ms | 222 ms | **217 ms** | 224 ms |

GC pause while tearing screens down (controllers made, given a listener and aborted):

| Chromium | abortcontroller-polyfill | abort-controller | @shim-works/abort-controller | native |
|---|---:|---:|---:|---:|
| 41 | 368 ms | 358 ms | **13 ms** | – |
| 45 | 63 ms | 350 ms | **7.5 ms** | – |
| 49 | 208 ms | 439 ms | **7.3 ms** | – |
| 56 | 185 ms | 393 ms | **10 ms** | – |
| 61 | 182 ms | 545 ms | **9.9 ms** | – |
| 66 | 192 ms | 155 ms | 145 ms | **134 ms** |

<sub>Main-thread time per session, then GC pause. Median of 2 runs, 2026-12-06; @shim-works/abort-controller on Chromium 45–61, median of 3 runs later the same day.</sub>

### What you get

| | abortcontroller-polyfill | abort-controller | @shim-works/abort-controller |
|---|:---:|:---:|:---:|
| `abort()`, `aborted`, `onabort`, `abort` event | ✅ | ✅ | ✅ |
| `reason`, `abort(reason)`, `throwIfAborted()` | ✅ | ❌ | ✅ |
| `AbortSignal.abort()` | ❌ | ❌ | ✅ |
| `AbortSignal.timeout()`, `AbortSignal.any()` | ✅ | ❌ | ✅ |
| A duplicate listener added once, `handleEvent` objects | ❌ | ✅ | ✅ |
| `{ signal }` option on `addEventListener`, on the signal | ❌ | ❌ | ✅ |
| `{ signal }` option on `addEventListener`, on elements, `window`, XHR (Chrome < 90) | ❌ | ❌ | ✅ |
| Aborts the native `fetch` on Chrome 42–65 | ✅ | ❌ | ✅ |

## Migrating

One line. Swap it in, and don't load two AbortController polyfills at once:

```diff
- import 'abortcontroller-polyfill/dist/abortcontroller-polyfill-only';
+ import '@shim-works/abort-controller';
```

A duplicate listener now runs once, as the spec says. On Chrome 42–65 an aborted native `fetch` rejects straight away, but the engine can't cancel it, so the download finishes in the background. On Chrome 66–97 the engine's own `fetch` is wrapped so it rejects with the signal's `reason`. Reading the body of a request aborted after its response arrived still rejects with the engine's `AbortError` there.

On Chrome < 90 the global entry patches `EventTarget.prototype.addEventListener` and `removeEventListener` so `{ signal }` works on every target. On Chrome < 49, where the engine reads any options object as `capture: true`, both methods pass its `capture` flag instead. `once` and `passive` are not filled. On Chromium 41, 49, 66 and 78, plain add/remove calls made the same garbage as the engine alone. 100,000 listeners removed by `{ signal }` took the same time as writing that teardown by hand on 41 and 49, and 5% longer on 66 and 78. Medians of 5, emulator, 18 Dec 2026.

## Status

Alpha: the API is the DOM standard's, the internals are still being tuned. [MIT](LICENSE).
