# Building a Load Balancer from Scratch in Node.js

## Why a Load Balancer Looks Simple (Until It Breaks)

A load balancer does one thing: receive a request, pick a backend, forward it. In the happy path, it's ~20 lines of code. The complexity comes when things fail — and things always fail.

This post is not a tutorial. It's an analysis of what I learned building one from scratch with Node.js and zero dependencies.

---

## Step 1: The Reverse Proxy

### What It Does

The foundation. A reverse proxy sits between the client and the backend. The client talks to the proxy, the proxy talks to the backend. The client never knows the backend exists.

```
Client  -->  Load Balancer (:8080)  -->  Backend (:3001)
Client  <--  Load Balancer (:8080)  <--  Backend (:3001)
```

### The Key Insight: Streams, Not Buffers

The naive approach would be: receive the full request body, forward it to the backend, receive the full response, send it back. That means buffering everything in memory.

Node.js gives you something better: **streams**. `req` is a Readable stream, `res` is a Writable stream. With `pipe()`, data flows through the proxy chunk by chunk — the load balancer never holds the full body in memory.

Two pipes make a proxy:
1. **Outbound:** `req.pipe(proxyReq)` — client body flows to the backend
2. **Inbound:** `proxyRes.pipe(res)` — backend response flows to the client

`http.request()` vs `fetch()`: I used `http.request()` because it exposes raw streams. `fetch()` abstracts that away and buffers the body in memory. For a proxy handling large payloads, that's the difference between constant memory usage and a memory leak.

### What Surprised Me

- `http.request()` returns a Writable (the outbound request). The response comes through a callback, not a return value. You have to think in two separate channels: the pipe going out, and the callback coming back.
- Forgetting to handle the `error` event on `proxyReq` crashes the entire process. Node's default behavior for unhandled stream errors is to throw, which in a server context means your load balancer dies on the first backend failure.

---

## Step 2: Round Robin

### What It Does

Instead of hitting the same backend every time, rotate through all available backends.

```
Request 1 --> Backend 3001
Request 2 --> Backend 3002
Request 3 --> Backend 3003
Request 4 --> Backend 3001  (wraps around)
```

### The Implementation

An index, a modulo, done:

```
index = 0

getNextBackend():
  backend = backends[index]
  index = (index + 1) % backends.length
  return backend
```

### Why Round Robin and Not Random?

- **Predictable distribution**: guaranteed uniform spread, not probabilistic
- **Debuggable**: you can trace which backend got which request by counting
- **Zero overhead**: one modulo operation vs. a random number generator (marginal, but principle matters)

### The Concurrency Question

Node.js is single-threaded. The event loop processes one callback at a time. So `currentIndex` can never be read and written concurrently — no race condition possible.

But it's still **mutable shared state**. In Go, Java, or Rust with async, the same code would need a mutex. Worth noting because it's the kind of thing that works by accident in Node and breaks silently when you port it.

### Architecture Decision Log

| Decision | Why |
|---|---|
| Round-robin over random | Predictable, debuggable, guaranteed uniform |
| Index with modulo over if/else reset | Cleaner, one-liner, no edge case at boundary |
| Throw on empty backends | Fail fast — no silent degradation with no backends configured |

---

## Step 3: Retry on Failure

### The Problem

With the basic proxy + round-robin, killing one backend kills 1 out of 3 requests. The client gets no response — just a hang or a connection reset. The load balancer doesn't know the difference between a dead backend and a slow one.

I tested it: kill backend 3001, send a request that round-robins to it → the client hangs forever. No error, no fallback, nothing.

### The Design: Recursive Retry

The retry logic needs to be **inside** the request flow, not before it. You can't pre-filter dead backends — you only discover failure when you try.

I went with a recursive approach:

```
tryNextBackend(backendsToTry, req, res):
    if backendsToTry is empty → 502 Bad Gateway

    backend = backendsToTry.shift()
    proxyReq = http.request(backend, ...)

    proxyReq.on('error') → tryNextBackend(rest, req, res)

    req.pipe(proxyReq)
```

Each incoming request gets a **fresh copy** of the backend list, ordered by round-robin starting index. On failure, the function calls itself with one fewer backend. When the list is empty → 502.

### Why Recursive Over Iterative?

With `http.request()` being callback-based, a recursive approach maps naturally: the error handler triggers the next attempt. No need to wrap in Promises or use async/await. The call stack mirrors the retry chain.

### The Shared State Trap

My first attempt used a `Set<Backend>` on the class to track tried backends. Problem: it's shared across all concurrent requests. Two clients hitting the load balancer simultaneously would corrupt each other's retry state.

The fix: pass `backendsToTry` as a parameter. Each request gets its own copy via `[...this._backends]`. No shared mutable state, no concurrency bug.

### Combining Round-Robin with Retry

The backend list isn't just a copy — it's **rotated** to start at the current round-robin index:

```
backends = [3001, 3002, 3003], currentIndex = 1

backendsToTry = [3002, 3003, 3001]  // starts at index 1, wraps around
```

This way, the first attempt follows round-robin distribution, and retries go through the remaining backends in order.

### What Works Now

- Backend down (ECONNREFUSED) → instant retry to next backend, client sees no error
- All backends down → clean 502 response
- Round-robin still distributes evenly across healthy backends

### What's Missing

- **Timeout**: a backend that accepts the connection but never responds will still hang forever. ECONNREFUSED is fast failure — but a slow backend is silent failure. That's next.

### Architecture Decision Log

| Decision | Why |
|---|---|
| Recursive retry over iterative | Natural fit with callback-based `http.request()` |
| Backend list as parameter, not class state | Avoids shared mutable state between concurrent requests |
| Max retries = number of backends | Try each backend exactly once, no more |
| 502 when all retries exhausted | Standard HTTP status for "gateway got no valid response" |

---

## Step 4: Timeout

### The Problem

ECONNREFUSED is the easy case — the backend is dead, the error is instant, retry kicks in immediately. But what about a backend that **accepts the connection and never responds**?

Without a timeout, the load balancer hangs forever. The client waits. The proxy waits. Nobody times out. This is worse than a crash — it's a silent failure.

### Two Types of Backend Failure

| Failure type | Symptom | Detection speed |
|---|---|---|
| Backend down | ECONNREFUSED | Instant (ms) |
| Backend slow/stuck | Connection open, no response | Never (without timeout) |

The retry logic from Step 3 handles the first case. The timeout handles the second.

### The Implementation

```
timeout = setTimeout(() => {
    proxyReq.destroy()    // kills the connection
}, 2000)                  // 2 seconds max

// On success: cancel the timer
backendRes callback → clearTimeout(timeout)

// On error (including destroy): cancel and retry
proxyReq.on('error') → clearTimeout(timeout) + retry
```

The key insight: `proxyReq.destroy()` triggers the `error` event. So the timeout doesn't need its own retry logic — it just kills the connection, and the existing error handler does the rest. One retry path, not two.

### The Double-Retry Trap

My first attempt called `_tryNextBackend()` both in the `setTimeout` and in the `error` handler. But `destroy()` triggers `error`, so the retry ran **twice** — skipping a backend. The fix: only `destroy()` in the timeout, let the error handler be the single retry entry point.

### The Class State Trap (Again)

Same mistake as the `Set<Backend>`: I initially stored the timer as a class property (`this._timeout`). But with concurrent requests, one request's timer would overwrite another's. The fix: `let timeout` as a local variable in the function. Each request gets its own timer.

### Real Test Results

Setup: 3001 = slow backend (5s delay), 3002 + 3003 = normal, timeout = 2s

```
Request 1 → hits 3002 (normal)    → 0.1s  ✓
Request 2 → hits 3003 (normal)    → 0.1s  ✓
Request 3 → hits 3001 (slow)      → 2.0s timeout → retry → 3002 → 0.1s
            Total: ~2.1s  ✓ (would have been 5s+ without timeout)
```

The client never waits more than timeout + one normal response. The slow backend gets cut off, the next one picks up.

### Architecture Decision Log

| Decision | Why |
|---|---|
| Timeout = 2000ms | Short enough to fail fast, long enough for legitimate slow responses |
| `destroy()` triggers error handler | Single retry path — no duplicate logic |
| Timer as local variable, not class property | Avoid shared state between concurrent requests |
| `clearTimeout` in both success and error paths | No orphaned timers leaking memory |

---

## Step 5: Health Checks

### The Problem

Retry works — but it's reactive. Every time a backend is down, the first request that hits it pays the cost: a timeout (2s) or a connection error before retrying. With 3 backends and 1 down, a third of all requests eat a 2-second penalty before getting a real response.

The fix: stop routing traffic to backends we already know are broken.

### Two Mechanisms, Two Purposes

Health checking isn't one thing — it's two, and they solve different problems.

| Type | When it runs | What it does |
|---|---|---|
| **Passive** | During the request flow | Marks a backend unhealthy immediately on failure |
| **Active** | Background timer (`setInterval`) | Probes backends with `GET /health` to detect recovery |

The passive check is the fast path: a backend times out or returns ECONNREFUSED → mark it `unhealthy` right there in the error handler. No delay, no interval to wait for. The next request skips it immediately.

The active check is the recovery path: a `HealthChecker` class sends `GET /health` to every backend on an interval (5s). If a backend responds 200, it's marked `healthy` again and re-enters the rotation.

**Critical rule: the active health check is the only way back.** A backend marked unhealthy by the passive check stays unhealthy until the active checker confirms it's back. No automatic forgiveness, no retry counter — you have to prove you're alive.

### The `getNextBackend` Filter

The request handler builds a rotated backend list (for round-robin), then filters:

```
backendsToTry = [...backends.slice(idx), ...backends.slice(0, idx)]
                .filter(b => b.healthy)
```

If the filtered list is empty → `503 Service Unavailable`. Not `502`. The distinction matters:
- **502 Bad Gateway**: I tried a backend and it gave me garbage
- **503 Service Unavailable**: I have no backend to try at all

### Trap #1: Killing the Health Checker on Error

My first version of the active health checker called `this._stop()` inside the `http.get` error handler. One backend down → the entire health checker stops. No more probes, no recovery detection. Every unhealthy backend stays unhealthy forever.

The health checker must keep running *especially* when backends are failing. That's its entire purpose — polling until something comes back.

### Trap #2: The Timer Reference

`setInterval()` returns a `NodeJS.Timeout` reference. You need it to call `clearInterval()` later. My first version stored it in a local variable inside the `start()` method — invisible to `stop()`.

The fix: store it as a class property (`private _timeout: NodeJS.Timeout | null`). The `stop()` method checks for null, clears the interval, done.

This is the inverse of the Step 4 trap: there, the timer had to be local (one per request). Here, it has to be a class property (one per health checker instance). Same primitive, opposite scoping — context decides.

### Trap #3: Unhandled Errors on `http.get`

`http.get()` to a dead backend emits an `error` event. No listener → Node throws → process crashes. The health checker, whose job is to *detect* dead backends, kills the entire load balancer when it finds one.

The fix: chain `.on('error', ...)` on the `http.get()` call. Mark the backend unhealthy, log it, move on.

### YAGNI: Keeping `stop()` Private

The `stop()` method exists for graceful shutdown — the load balancer needs to stop the health checker before exiting. But graceful shutdown isn't implemented yet. Exposing `stop()` as public now would be designing for a requirement that doesn't exist.

Keep it private. When graceful shutdown lands, change the visibility then. One decision at a time.

### Architecture Decision Log

| Decision | Why |
|---|---|
| Passive + active over active-only | Passive reacts in real-time; active handles recovery. Different failure timescales need different mechanisms |
| Active check = only recovery path | Prevents flapping — a backend must prove it's healthy, not just stop failing |
| 503 over 502 for empty backend list | Semantically correct: no backend available vs. bad backend response |
| Health check interval = 5s | Frequent enough to detect recovery quickly, infrequent enough to not flood failing backends |
| `stop()` stays private | YAGNI — expose when graceful shutdown requires it, not before |

---

## Step 6: Graceful Shutdown

### The Problem

`process.exit()` kills everything instantly. In-flight requests get dropped mid-response. The client sees a connection reset. If this happens during a deploy — where you stop the old process and start a new one — users get errors during every release.

The goal: stop accepting new work, finish what's in progress, then exit cleanly.

### The Shutdown Sequence

Four things need to happen, in order:

```
SIGTERM/SIGINT received
  1. server.close()         → stop accepting new connections
  2. healthChecker.stop()   → stop polling backends
  3. wait for active connections to drain (res.on('finish'))
  4. process.exit(0)        → clean exit
```

`server.close()` is the key primitive. It tells Node to stop accepting new TCP connections on the listening socket, but existing connections stay alive. The callback fires when the last connection closes.

### Tracking Active Connections

`server.close()` knows when all *TCP connections* are done, but HTTP keep-alive means a TCP connection can outlive the request. To track actual request lifecycle:

```
createServer callback → activeConnections++
res.on('finish')      → activeConnections--
```

The `finish` event fires when the last byte of the response has been flushed to the OS. Not when the client receives it — when the server is done writing. That's the right boundary for "this request is complete."

### Trap: Decrementing Too Early

My first version decremented `activeConnections` right after calling `_tryNextBackend()`:

```
_tryNextBackend(backendsToTry, req, res)
this._activeConnections--    // WRONG: runs immediately
```

`_tryNextBackend` is async — it starts an `http.request` and returns. The decrement runs before the backend even responds. The counter would go to 0 while requests are still in-flight.

The fix: `res.on('finish', ...)`. The event-driven decrement fires at the right time regardless of how many retries or timeouts happen during the request lifecycle.

### The Safety Net: Shutdown Timeout

What if a request never finishes? A stuck backend, a client that never reads the response, a keep-alive connection that stays open. `server.close()` would wait forever.

```
setTimeout(() => {
    process.exit(1)
}, 10000)
```

10 seconds after shutdown starts, force exit with code 1 (error). This is the safety net — it should never trigger in normal operation, but it guarantees the process eventually dies. Exit code 1 signals to the process manager that this wasn't a clean shutdown.

### DRY: Extracting `_shutdown()`

Both `SIGTERM` and `SIGINT` need the exact same shutdown logic. Instead of duplicating the handler, extract it into a `_shutdown()` method called from both.

`SIGTERM` is what process managers (systemd, Docker, Kubernetes) send. `SIGINT` is what you get from Ctrl+C in the terminal. Same behavior for both — the distinction is who sends it, not what should happen.

### The Logger

Replaced all raw `console.log` / `console.error` calls with a `log(level, message)` helper. Format: `[ISO timestamp] [LEVEL] message`. Not a library — just a function. The formatting is consistent, the call sites are descriptive, and you can grep logs by level.

### Architecture Decision Log

| Decision | Why |
|---|---|
| `server.close()` over `process.exit()` | Let in-flight requests finish instead of dropping them |
| `res.on('finish')` over synchronous counter | Tracks actual response completion, not function call completion |
| Shutdown timeout = 10s | Long enough for legitimate slow requests, short enough to not block deploys |
| `process.exit(1)` on forced shutdown | Signals to process manager that this was not a clean exit |
| `_shutdown()` method over inline handlers | DRY — same logic for SIGTERM and SIGINT |
| Simple `log()` function over library | Format consistency without dependency — `[timestamp] [level] message` |
