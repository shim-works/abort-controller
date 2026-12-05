<h1 align="center">⬆️<br />@shim-works/abort-controller</h1>

<p align="center"><strong>Cancel requests without feeding the garbage collector.</strong></p>

<p align="center">
  <code>AbortController</code> and <code>AbortSignal</code>, the whole current spec, built for smart TVs, set-top boxes and other hardware that's past its prime.
  Chrome 38+ / Safari 7.1+. No dependencies.
</p>

<p align="center">
  <strong>3.1× faster</strong> than abortcontroller-polyfill on Chrome 38 &nbsp;·&nbsp; <strong>7.1× faster</strong> <code>any()</code> &nbsp;·&nbsp; <strong>5× less</strong> garbage under stress (Chromium 41)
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

## The numbers

### On a real 2017 LG Smart TV (webOS 3.5 / Chrome 38, 500 passes)

| Workload | abortcontroller-polyfill | abort-controller | @shim-works/abort-controller | vs abortcontroller-polyfill |
|---|---:|---:|---:|---:|
| Churn: a controller per request | 8,400 ms | 2,970 ms | **2,674 ms** | **3.1× faster** |
| `any()`: a page signal plus each request's | 20,182 ms | no `any()` | **2,861 ms** | **7.1× faster** |
| Abort: two listeners and `onabort` | 7,530 ms | **2,887 ms** | 3,433 ms | **2.2× faster** |
| Listeners: ten added and removed | 1,937 ms | **918 ms** | 1,578 ms | **1.2× faster** |

<sub>abort-controller is faster on abort and listeners, and has no `reason`, `throwIfAborted()`, `AbortSignal.abort()`, `timeout()` or `any()`.</sub>

### Stress test on Chromium 41 (emulator, 2,000 passes)

Controllers made and dropped back to back, to show what each library costs the garbage collector.

| Churn | abortcontroller-polyfill | abort-controller | @shim-works/abort-controller | Result |
|---|---:|---:|---:|---|
| JS garbage allocated | 581 MB | 229 MB | **114 MB** | **5.1× less** than abortcontroller-polyfill, **2× less** than abort-controller |
| GC pause time | 147 ms | 543 ms | **35 ms** | **4.2× less** than abortcontroller-polyfill, **15× less** than abort-controller |

### What you get

| | abortcontroller-polyfill | abort-controller | @shim-works/abort-controller |
|---|:---:|:---:|:---:|
| `abort()`, `aborted`, `onabort`, `abort` event | ✅ | ✅ | ✅ |
| `reason`, `abort(reason)`, `throwIfAborted()` | ✅ | ❌ | ✅ |
| `AbortSignal.abort()` | ❌ | ❌ | ✅ |
| `AbortSignal.timeout()`, `AbortSignal.any()` | ✅ | ❌ | ✅ |
| A duplicate listener added once, `handleEvent` objects | ❌ | ✅ | ✅ |
| `{ signal }` option on `addEventListener` | ❌ | ❌ | ✅ |
| Aborts the native `fetch` on Chrome 42–65 | ✅ | ❌ | ✅ |

## Migrating

One line. Swap it in, and don't load two AbortController polyfills at once:

```diff
- import 'abortcontroller-polyfill/dist/abortcontroller-polyfill-only';
+ import '@shim-works/abort-controller';
```

A duplicate listener now runs once, as the spec says. On Chrome 42–65 an aborted native `fetch` rejects straight away, but the engine can't cancel it, so the download finishes in the background.

## Status

Alpha: the API is the DOM standard's, the internals are still being tuned. [MIT](LICENSE).
