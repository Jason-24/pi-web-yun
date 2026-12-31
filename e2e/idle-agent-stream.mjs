// A finite route.fulfill() body drops the stream immediately. On reconnect
// the client would reload the fixture's initial session during UI interactions.
export function installIdleAgentStream(context) {
  return context.addInitScript(() => {
    // Keep the session on this page's mock. A SharedWorker opens /api/streams
    // outside the page and bypasses the EventSource below.
    Object.defineProperty(window, "SharedWorker", { value: undefined, configurable: true });
    const NativeEventSource = window.EventSource;
    window.EventSource = class extends EventTarget {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSED = 2;
      readyState = NativeEventSource.CONNECTING;

      constructor(url, options) {
        super();
        const target = new URL(url, location.href);
        if (!/^\/api\/agent\/[^/]+\/events$/.test(target.pathname)) return new NativeEventSource(url, options);
        this.url = target.href;
        window.idleAgentHolder = target.searchParams.get("holder");
        const send = data => this.onmessage?.(new MessageEvent("message", { data: JSON.stringify(data) }));
        this.openTimer = setTimeout(() => {
          this.readyState = NativeEventSource.OPEN;
          this.dispatchEvent(new Event("open"));
          this.heartbeat = setInterval(() => send({ type: "heartbeat" }), 10_000);
          send({ type: "connected", isStreaming: false });
        }, 0);
      }

      close() {
        clearTimeout(this.openTimer);
        clearInterval(this.heartbeat);
        this.readyState = NativeEventSource.CLOSED;
      }
    };
  });
}
