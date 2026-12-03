/* Runs in a Web Worker: no window. Deletes the natives, installs ours, aborts. */
const scope: any = self;
for (const name of ['AbortController', 'AbortSignal']) {
  delete scope[name];
  if (scope[name] !== undefined) {
    scope[name] = undefined;
  }
}
import('../src/index')
  .then(() => {
    const controller = new scope.AbortController();
    let fired = 0;
    controller.signal.addEventListener('abort', () => fired++);
    controller.abort('why');
    scope.postMessage({ installed: scope.AbortController.__polyfilled === true, fired, reason: controller.signal.reason });
  })
  .catch((error: any) => scope.postMessage({ error: String(error && error.stack ? error.stack : error) }));
