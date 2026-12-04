/*
 * Spec checks for AbortController / AbortSignal, ported from web-platform-tests
 * dom/abort/ (event.any.js, abort-signal-any.any.js, AbortSignal.any.js,
 * timeout.any.js) and dom/events/ (EventTarget basics an AbortSignal relies on).
 *
 *   ABORT_SPEC(AbortController, AbortSignal, function (rows) { ... })
 *
 * rows: [name, detail, 1 pass | 0 fail]. ES5 by hand, Chrome 38 floor: the
 * same file runs in the unit tests (Playwright) and on old engines (bench).
 */
(function (root) {
  function checks(AC, AS) {
    var list = [];
    function check(name, fn) { list.push([name, fn]); }
    function sync(name, fn) {
      check(name, function (done) {
        var r = fn();
        done(r === true, r === true ? '' : String(r));
      });
    }

    /* ---- AbortController ---- */
    sync('controller.signal is an AbortSignal', function () {
      return new AC().signal instanceof AS || 'not instanceof AbortSignal';
    });
    sync('controller.signal is the same object every read', function () {
      var c = new AC();
      return c.signal === c.signal || 'different objects';
    });
    sync('a new signal is not aborted, reason undefined', function () {
      var s = new AC().signal;
      return (s.aborted === false && s.reason === undefined) || 'aborted=' + s.aborted + ' reason=' + s.reason;
    });
    sync('abort() aborts the signal', function () {
      var c = new AC();
      c.abort();
      return c.signal.aborted === true || 'aborted=' + c.signal.aborted;
    });
    sync('abort() without a reason: reason is an AbortError', function () {
      var c = new AC();
      c.abort();
      var r = c.signal.reason;
      return (r instanceof Error || (typeof DOMException === 'function' && r instanceof DOMException)) && r.name === 'AbortError' || 'reason=' + r;
    });
    sync('abort(reason) keeps the reason', function () {
      var c = new AC();
      var reason = { why: 1 };
      c.abort(reason);
      return c.signal.reason === reason || 'reason=' + c.signal.reason;
    });
    sync('abort(null) keeps null as the reason', function () {
      var c = new AC();
      c.abort(null);
      return (c.signal.aborted === true && c.signal.reason === null) || 'aborted=' + c.signal.aborted + ' reason=' + c.signal.reason;
    });
    sync('the abort event fires synchronously, once', function () {
      var c = new AC();
      var n = 0;
      c.signal.addEventListener('abort', function () { n++; });
      c.abort();
      var first = n;
      c.abort();
      return (first === 1 && n === 1) || 'fired ' + first + ' then ' + n;
    });
    sync('a second abort() keeps the first reason', function () {
      var c = new AC();
      c.abort('first');
      c.abort('second');
      return c.signal.reason === 'first' || 'reason=' + c.signal.reason;
    });
    sync('the reason is set before listeners run', function () {
      var c = new AC();
      var seen = null;
      c.signal.addEventListener('abort', function () { seen = [c.signal.aborted, c.signal.reason]; });
      c.abort('why');
      return (seen && seen[0] === true && seen[1] === 'why') || 'seen=' + seen;
    });

    /* ---- the abort event ---- */
    sync('the event: type abort, target the signal', function () {
      var c = new AC();
      var seen = null;
      c.signal.addEventListener('abort', function (ev) { seen = [ev.type, ev.target === c.signal, ev.currentTarget === c.signal]; });
      c.abort();
      return (seen && seen[0] === 'abort' && seen[1] && seen[2]) || 'seen ' + seen;
    });
    sync('the event does not bubble and is not cancelable', function () {
      var c = new AC();
      var e = null;
      c.signal.addEventListener('abort', function (ev) { e = ev; });
      c.abort();
      return (e && e.bubbles === false && e.cancelable === false) || 'bubbles=' + (e && e.bubbles) + ' cancelable=' + (e && e.cancelable);
    });
    sync('the event is an Event', function () {
      var c = new AC();
      var e = null;
      c.signal.addEventListener('abort', function (ev) { e = ev; });
      c.abort();
      return e instanceof Event || 'not instanceof Event';
    });
    sync('listeners are called with the signal as this', function () {
      var c = new AC();
      var self = null;
      c.signal.addEventListener('abort', function () { self = this; });
      c.abort();
      return self === c.signal || 'this was something else';
    });
    sync('onabort is called with the event', function () {
      var c = new AC();
      var e = null;
      c.signal.onabort = function (ev) { e = ev; };
      c.abort();
      return (e && e.type === 'abort') || 'not called';
    });
    sync('onabort defaults to null and reads back', function () {
      var s = new AC().signal;
      var before = s.onabort;
      var fn = function () {};
      s.onabort = fn;
      return (before === null && s.onabort === fn) || 'before=' + before;
    });
    sync('onabort runs in the order it was first set', function () {
      var c = new AC();
      var order = [];
      c.signal.addEventListener('abort', function () { order.push('a'); });
      c.signal.onabort = function () { order.push('x'); };
      c.signal.addEventListener('abort', function () { order.push('b'); });
      c.signal.onabort = function () { order.push('h'); };
      c.abort();
      return order.join('') === 'ahb' || 'order ' + order.join('');
    });
    sync('onabort = null stops the handler', function () {
      var c = new AC();
      var n = 0;
      c.signal.onabort = function () { n++; };
      c.signal.onabort = null;
      c.abort();
      return n === 0 || 'called';
    });

    /* ---- AbortSignal ---- */
    sync('new AbortSignal() throws TypeError', function () {
      try { new AS(); } catch (e) { return e instanceof TypeError || 'threw ' + e; }
      return 'did not throw';
    });
    sync('aborted and reason are prototype getters', function () {
      var s = new AC().signal;
      var own = Object.prototype.hasOwnProperty;
      return (!own.call(s, 'aborted') && !own.call(s, 'reason') && 'aborted' in s) || 'own properties';
    });
    sync('Object.keys(signal) is empty', function () {
      var k = Object.keys(new AC().signal);
      return k.length === 0 || 'keys ' + k.join(',');
    });
    sync('Object.keys(controller) is empty', function () {
      var k = Object.keys(new AC());
      return k.length === 0 || 'keys ' + k.join(',');
    });
    sync('throwIfAborted() does nothing before abort', function () {
      var s = new AC().signal;
      if (typeof s.throwIfAborted !== 'function') return 'no throwIfAborted';
      s.throwIfAborted();
      return true;
    });
    sync('throwIfAborted() throws the reason', function () {
      var c = new AC();
      if (typeof c.signal.throwIfAborted !== 'function') return 'no throwIfAborted';
      var reason = { why: 1 };
      c.abort(reason);
      try { c.signal.throwIfAborted(); } catch (e) { return e === reason || 'threw ' + e; }
      return 'did not throw';
    });
    sync('AbortSignal.abort() is aborted with an AbortError', function () {
      if (typeof AS.abort !== 'function') return 'no AbortSignal.abort';
      var s = AS.abort();
      return (s.aborted === true && s.reason && s.reason.name === 'AbortError') || 'aborted=' + s.aborted;
    });
    sync('AbortSignal.abort(reason) keeps the reason', function () {
      if (typeof AS.abort !== 'function') return 'no AbortSignal.abort';
      return AS.abort('why').reason === 'why' || 'wrong reason';
    });
    check('AbortSignal.timeout(0) aborts later with a TimeoutError', function (done) {
      if (typeof AS.timeout !== 'function') return done(false, 'no AbortSignal.timeout');
      var s = AS.timeout(0);
      if (s.aborted) return done(false, 'aborted synchronously');
      var fired = false;
      s.addEventListener('abort', function () { fired = true; });
      setTimeout(function () {
        done(fired && s.aborted && s.reason && s.reason.name === 'TimeoutError', 'fired=' + fired + ' reason=' + (s.reason && s.reason.name));
      }, 50);
    });
    sync('AbortSignal.timeout(-1) throws TypeError', function () {
      if (typeof AS.timeout !== 'function') return 'no AbortSignal.timeout';
      try { AS.timeout(-1); } catch (e) { return e instanceof TypeError || 'threw ' + e; }
      return 'did not throw';
    });

    /* ---- AbortSignal.any ---- */
    sync('any([]) is not aborted', function () {
      if (typeof AS.any !== 'function') return 'no AbortSignal.any';
      var s = AS.any([]);
      return (s instanceof AS && s.aborted === false) || 'aborted';
    });
    sync('any() of an aborted signal is aborted with its reason', function () {
      if (typeof AS.any !== 'function') return 'no AbortSignal.any';
      var c = new AC();
      c.abort('why');
      var s = AS.any([new AC().signal, c.signal]);
      return (s.aborted === true && s.reason === 'why') || 'aborted=' + s.aborted + ' reason=' + s.reason;
    });
    sync('any() aborts when a source aborts, with its reason', function () {
      if (typeof AS.any !== 'function') return 'no AbortSignal.any';
      var a = new AC();
      var b = new AC();
      var s = AS.any([a.signal, b.signal]);
      var n = 0;
      s.addEventListener('abort', function () { n++; });
      b.abort('b');
      a.abort('a');
      return (s.aborted && s.reason === 'b' && n === 1) || 'reason=' + s.reason + ' fired ' + n;
    });
    sync('any(): dependents are aborted before the source event fires', function () {
      if (typeof AS.any !== 'function') return 'no AbortSignal.any';
      var c = new AC();
      var s = AS.any([c.signal]);
      var seen = null;
      c.signal.addEventListener('abort', function () { seen = s.aborted; });
      c.abort();
      return seen === true || 'dependent aborted=' + seen;
    });
    sync('any(): the source event fires before the dependent event', function () {
      if (typeof AS.any !== 'function') return 'no AbortSignal.any';
      var c = new AC();
      var s = AS.any([c.signal]);
      var order = [];
      s.addEventListener('abort', function () { order.push('dependent'); });
      c.signal.addEventListener('abort', function () { order.push('source'); });
      c.abort();
      return order.join(',') === 'source,dependent' || order.join(',');
    });
    sync('any(any(x)) follows x', function () {
      if (typeof AS.any !== 'function') return 'no AbortSignal.any';
      var c = new AC();
      var s = AS.any([AS.any([c.signal])]);
      c.abort('why');
      return (s.aborted && s.reason === 'why') || 'aborted=' + s.aborted;
    });

    /* ---- EventTarget ---- */
    sync('a duplicate listener is added once', function () {
      var c = new AC();
      var n = 0;
      var fn = function () { n++; };
      c.signal.addEventListener('abort', fn);
      c.signal.addEventListener('abort', fn);
      c.abort();
      return n === 1 || 'called ' + n;
    });
    sync('the same listener with capture is a second listener', function () {
      var c = new AC();
      var n = 0;
      var fn = function () { n++; };
      c.signal.addEventListener('abort', fn);
      c.signal.addEventListener('abort', fn, true);
      c.abort();
      return n === 2 || 'called ' + n;
    });
    sync('removeEventListener removes', function () {
      var c = new AC();
      var n = 0;
      var fn = function () { n++; };
      c.signal.addEventListener('abort', fn);
      c.signal.removeEventListener('abort', fn);
      c.abort();
      return n === 0 || 'called';
    });
    sync('removeEventListener matches capture', function () {
      var c = new AC();
      var n = 0;
      var fn = function () { n++; };
      c.signal.addEventListener('abort', fn, true);
      c.signal.removeEventListener('abort', fn);
      c.abort();
      return n === 1 || 'called ' + n;
    });
    sync('once: true runs once and removes itself', function () {
      var s = new AC().signal;
      var n = 0;
      s.addEventListener('ping', function () { n++; }, { once: true });
      s.dispatchEvent(new Event('ping'));
      s.dispatchEvent(new Event('ping'));
      return n === 1 || 'called ' + n;
    });
    sync('a listener removed mid-dispatch does not run', function () {
      var c = new AC();
      var ran = false;
      var second = function () { ran = true; };
      c.signal.addEventListener('abort', function () { c.signal.removeEventListener('abort', second); });
      c.signal.addEventListener('abort', second);
      c.abort();
      return ran === false || 'ran';
    });
    sync('a listener added mid-dispatch does not run', function () {
      var c = new AC();
      var ran = false;
      c.signal.addEventListener('abort', function () {
        c.signal.addEventListener('abort', function () { ran = true; });
      });
      c.abort();
      return ran === false || 'ran';
    });
    sync('an object with handleEvent is a listener', function () {
      var c = new AC();
      var e = null;
      c.signal.addEventListener('abort', { handleEvent: function (ev) { e = ev; } });
      c.abort();
      return (e && e.type === 'abort') || 'not called';
    });
    sync('a null listener is ignored', function () {
      var s = new AC().signal;
      s.addEventListener('abort', null);
      s.removeEventListener('abort', null);
      return true;
    });
    sync('stopImmediatePropagation() stops the rest', function () {
      var c = new AC();
      var ran = false;
      c.signal.addEventListener('abort', function (e) { e.stopImmediatePropagation(); });
      c.signal.addEventListener('abort', function () { ran = true; });
      c.abort();
      return ran === false || 'ran';
    });
    sync('listeners of another type are not called', function () {
      var c = new AC();
      var ran = false;
      c.signal.addEventListener('other', function () { ran = true; });
      c.abort();
      return ran === false || 'ran';
    });
    sync('dispatchEvent of a custom event reaches its listeners', function () {
      var s = new AC().signal;
      var e = null;
      s.addEventListener('ping', function (ev) { e = ev; });
      var ok = s.dispatchEvent(new Event('ping'));
      return (ok === true && e && e.type === 'ping') || 'returned ' + ok;
    });
    sync('addEventListener signal option removes the listener', function () {
      var c = new AC();
      var remover = new AC();
      var n = 0;
      c.signal.addEventListener('abort', function () { n++; }, { signal: remover.signal });
      remover.abort();
      c.abort();
      return n === 0 || 'called ' + n;
    });
    check('a throwing listener does not stop the next one', function (done) {
      // The unit tests' runner fails on any reported error, so they skip this one.
      if (root.ABORT_SPEC_NO_THROW) return done(true, '');
      var c = new AC();
      var ran = false;
      var prev = root.onerror;
      root.onerror = function () { return true; };
      c.signal.addEventListener('abort', function () { throw new Error('listener error (expected)'); });
      c.signal.addEventListener('abort', function () { ran = true; });
      c.abort();
      setTimeout(function () {
        root.onerror = prev;
        done(ran, ran ? '' : 'second listener skipped');
      }, 20);
    });
    return list;
  }

  root.ABORT_SPEC = function (AC, AS, done) {
    var list = checks(AC, AS);
    var rows = [];
    (function next(i) {
      if (i >= list.length) return done(rows);
      var finished = false;
      function finish(pass, detail) {
        if (finished) return;
        finished = true;
        rows.push([list[i][0], pass ? '' : detail || 'failed', pass ? 1 : 0]);
        next(i + 1);
      }
      try { list[i][1](finish); } catch (e) { finish(false, 'threw ' + (e && e.message ? e.message : e)); }
    })(0);
  };
})(typeof window !== 'undefined' ? window : this);
