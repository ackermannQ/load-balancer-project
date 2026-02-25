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

*Next: Adding timeouts for slow backends, then health checks to stop sending traffic to known-dead backends.*
