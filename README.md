<h1 align="center">⬆️<br />@shim-works/abort-controller</h1>

<p align="center"><strong>An AbortController polyfill for weak hardware.</strong></p>

<p align="center">
  <code>AbortController</code> and <code>AbortSignal</code>, the whole current spec, built for smart TVs, set-top boxes and other resource-constrained devices.
  Chrome 38+ / Safari 7.1+. No dependencies, no other polyfill required.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@shim-works/abort-controller"><strong>npm</strong></a> &nbsp;·&nbsp;
  <a href="https://github.com/shim-works/abort-controller">GitHub</a>
</p>

<p align="center">
  <a href="#-installation">Install</a> &nbsp;·&nbsp;
  <a href="#-hardware-validation">Real TV</a> &nbsp;·&nbsp;
  <a href="#-benchmarks">Benchmarks</a> &nbsp;·&nbsp;
  <a href="#-feature-support">Features</a> &nbsp;·&nbsp;
  <a href="#%EF%B8%8F-migrating">Migrate</a> &nbsp;·&nbsp;
  <a href="#-project-status--notes">Status</a>
</p>

<br />

`AbortController` arrived in Chrome 66 and Safari 12.1. TVs sold up to 2018 run older engines: an LG on webOS 3.5 runs Chrome 38. A TV app makes a controller for almost every request, so a polyfill's per-controller cost is paid constantly.

`@shim-works/abort-controller` gives those engines the full API, including `reason`, `throwIfAborted()`, `AbortSignal.timeout()` and `AbortSignal.any()`, with the `EventTarget` side built in. Where the engine has its own pair, it only adds what's missing.

Compared here with the two common polyfills: **abortcontroller-polyfill** 1.7.8 and **abort-controller** 3.0.0.

<br />

---

## 📺 Hardware Validation

> **2017 LG Smart TV · webOS 3.5 (Chrome 38)**, run from the shimworks test site with a remote, one library per page load, 500 passes per test. Raw data: [`results/device/2026-12-03-lg-webos35-chrome38-run3.json`](results/device/2026-12-03-lg-webos35-chrome38-run3.json).

| Test | abortcontroller-polyfill | abort-controller | @shim-works/abort-controller | Improvement |
|---|---:|---:|---:|---:|
| **Spec checks passed** (of 48) | 30 | 28 | **48** | **all pass** |
| **Churn**: a controller per request, a listener added and removed | 8,400 ms | 2,970 ms | **2,674 ms** | **3.1× faster** |
| **Abort**: two listeners and `onabort`, then `abort()` | 7,530 ms | **2,887 ms** | 3,433 ms | **2.2× faster** |
| **`any()`**: a page signal combined with each request's | 20,182 ms | no `any()` | **2,861 ms** | **7.1× faster** |
| **Listeners**: ten added to one signal and removed | 1,937 ms | **918 ms** | 1,578 ms | **1.2× faster** |
| **Longest frame, churn** | 75 ms | 374 ms | 153 ms | |

<sub>*Improvement is against abortcontroller-polyfill, the most used of the two. abort-controller is faster than ours on `abort` and `listeners`, and passes 20 fewer spec checks (no `reason`, `throwIfAborted()`, `AbortSignal.abort()`, `timeout()` or `any()`).*</sub>

### Garbage collection

The TV can't report garbage, so it's measured on the closest engine we can instrument: Chromium 41, with V8's own GC log (2,000 passes, median of two runs).

| Test | Metric | abortcontroller-polyfill | abort-controller | @shim-works/abort-controller |
|---|---|---:|---:|---:|
| **Churn** | Garbage | 581 MB | 229 MB | **114 MB** |
| | GC pause | 147 ms | 543 ms | **35 ms** |
| **Abort** | Garbage | 341 MB | **71 MB** | 146 MB |
| | GC pause | 313 ms | 252 ms | **45 ms** |
| **Listeners** | Garbage | 150 MB | 119 MB | 120 MB |
| | GC pause | 26 ms | 31 ms | 26 ms |

Churn is the case a TV app pays for on every request: **5.1× less garbage and 4.2× shorter GC pauses** than abortcontroller-polyfill. Aborting is rarer; there abort-controller makes less garbage than ours, because it builds less for each event.

<br />

---

## 🤔 Why @shim-works/abort-controller?

- **abortcontroller-polyfill** covers most of the API, but builds more per controller and per event, misses parts of the event model (duplicate listeners run twice, `handleEvent` objects aren't called, `{ signal }` on `addEventListener` is ignored), and its `any()` is slow on old engines.
- **abort-controller** is lean, but predates `reason`, `throwIfAborted()`, `AbortSignal.abort()`, `timeout()` and `any()`.

What this one does differently:

- **Fields on the object, methods on the prototype.** A controller and its signal are two objects; nothing per instance is a closure.
- **The listener list is a flat array that never shrinks**, walked without a copy when there's one listener, and never `splice()`d. On Chromium 41 that took churn garbage from 267 MB to 112 MB during development.
- **`any()` releases its dependents in O(1)** and compacts only when the list doubles.
- **Engine quirks are probed once at load**: whether a real `Event` can be pointed at the signal (not on Chrome 41, which gets a plain event object), whether `DOMException` is constructible.
- **Chrome 42–65 have `fetch` but no `AbortController`.** There, the engine's `fetch` and `Request` are wrapped so aborting rejects, as abortcontroller-polyfill does. The engine can't cancel its own request, so the download finishes in the background and is discarded.

<br />

---

## 📊 Benchmarks

| | vs abortcontroller-polyfill | vs abort-controller |
|---|---|---|
| **Spec checks** (48) | 48 vs 30–31 | 48 vs 28 |
| **Churn time** (LG) | 3.1× faster | 1.1× faster |
| **Churn garbage** (Chromium 41) | 5.1× less | 2.0× less |
| **Churn GC pause** (Chromium 41) | 4.2× less | 15× less |
| **`any()` time** (LG) | 7.1× faster | no `any()` |
| **Abort time** (LG) | 2.2× faster | 1.2× slower |
| **Listeners time** (LG) | 1.2× faster | 1.7× slower |

### Benchmark methodology

| Setting | Value |
|---|---|
| Real device | 2017 LG webOS 3.5 TV (Chrome 38), 500 passes, one library per page load |
| Emulator | Real Chromium 41, 50, 61 and 100, a fresh browser per job |
| Heap / CPU | 64 MB, 80% of one core |
| Runs | Two per test, library order swapped (medians) |
| GC measurement | V8's own `--trace-gc` log |
| Natives | `AbortController` and `AbortSignal` deleted first, so every engine runs the polyfill |

Raw data: [`results/agentic/`](results/agentic/) and [`results/device/`](results/device/).

<br />

---

## 📥 Installation

```sh
npm install @shim-works/abort-controller
```

Import it once, **first**, in your app's entry file:

```js
import '@shim-works/abort-controller';
import App from './App';
```

On an engine with no `AbortController` it installs `AbortController` and `AbortSignal` on `self` (the page, or a Web Worker). On an engine that has them it never replaces them; it only adds what's missing: `reason` and `abort(reason)` (Chrome < 98), `AbortSignal.abort()` (< 93), `throwIfAborted()` (< 100), `AbortSignal.timeout()` (< 103) and `AbortSignal.any()` (< 116).

Want the classes without touching globals?

```js
import { AbortController, AbortSignal } from '@shim-works/abort-controller/ponyfill';
```

No bundler? `dist/index.global.js` is an ES5 script for a `<script>` tag.

<br />

---

## ⚙️ Migrating

Run one AbortController polyfill, not two: whichever loads last installs its own.

```diff
- import 'abortcontroller-polyfill/dist/abortcontroller-polyfill-only';
+ import '@shim-works/abort-controller';
```

```diff
- import 'abort-controller/polyfill';
+ import '@shim-works/abort-controller';
```

What you might notice, from either:

- A duplicate listener is added once, and `{ signal }` on `addEventListener` removes it, as the spec says. Code that relied on a listener running twice will see it run once.
- `abort()` with no reason sets `reason` to an `AbortError` (a `DOMException` where the engine can construct one).
- `new AbortSignal()` throws `TypeError`, as the spec.

Using it with a fetch polyfill: [`@shim-works/fetch`](https://github.com/shim-works/fetch) and whatwg-fetch both honour its signals. Load the AbortController polyfill first.

<br />

---

## 🧩 Feature support

| | abortcontroller-polyfill | abort-controller | @shim-works/abort-controller |
|---|:---:|:---:|:---:|
| `abort()`, `aborted`, `onabort`, `abort` event | ✅ | ✅ | ✅ |
| `reason`, `abort(reason)` | ✅ | ❌ | ✅ |
| `throwIfAborted()` | ✅ | ❌ | ✅ |
| `AbortSignal.abort()` | ❌ | ❌ | ✅ |
| `AbortSignal.timeout()` | ✅ | ❌ | ✅ |
| `AbortSignal.any()` | ✅ | ❌ | ✅ |
| A duplicate listener added once | ❌ | ✅ | ✅ |
| `handleEvent` objects as listeners | ❌ | ✅ | ✅ |
| `{ signal }` option on `addEventListener` | ❌ | ❌ | ✅ |
| `fetch` abort on Chrome 42–65 (native `fetch`) | ✅ | ❌ | ✅ |
| Spec checks passed (LG webOS 3.5 TV) | 30 | 28 | **48** |

<sub>*From the 48 checks in [`bench/spec.js`](bench/spec.js), ported from web-platform-tests, run on Chromium 41 and 100 in the emulator and on the TV.*</sub>

**Not tested:** Safari 7.0 and older, and real Safari 7.1–12 hardware (WebKit was checked in Playwright only).

<br />

---

## 🧪 How it was tested

- **Unit tests:** `npm test`. Real browsers (Playwright Chromium + WebKit): the 48 spec checks, listener teardown, `any()`, install over a native pair, a Web Worker, and native-`fetch` wrapping.
- **Old engines:** an emulator runs real Chromium builds from 41 up, a fresh browser per job, 64 MB heap, 80% of one core, with V8's GC log lined up with the page's marks.
- **A real TV:** the shimworks test site runs the spec checks and the four benchmarks with a remote (see [Hardware Validation](#-hardware-validation)).

```sh
npm run bench:vendor && npm run bench:serve          # http://localhost:8098/agentic-test
# from the emulator:
node scripts/crawl.js --base http://localhost:8098 \
  --libs ours,abortcontroller-polyfill,abort-controller \
  --tests verify,churn,abort,any,listeners \
  --out <repo>/results/agentic/<date>
```

The built files are checked to load and install with no `Symbol` (as on Safari 7.1/8) by `scripts/check-no-symbol.mjs`.

<br />

---

## 📝 Project Status & Notes

| | |
|---|---|
| **Status** | Alpha. The API is the DOM standard's; internals are still being tuned. |
| **Size** | 3.4 kB min+gzip. |
| **Targets** | Chrome 38+ and Safari 7.1+, including smart-TV and set-top-box webviews. Tested on Chromium 41–100 (emulator), Playwright Chromium and WebKit, and a 2017 LG webOS 3.5 TV. |
| **Known gaps** | Slower than abort-controller on the abort and listeners tests on the TV. On Chrome 42–65 an aborted native `fetch` keeps downloading in the background (the engine can't cancel it). Old Safari has only been checked in Playwright WebKit. |

<br />

---

## 📄 License

[MIT](LICENSE)
