# Design Doc: Minimal HTTP Load Balancer in Node.js

## Goal

Build a minimal Layer 7 (HTTP) load balancer in Node.js that distributes traffic across multiple backend servers, detects unhealthy nodes, and retries failed requests.

The objective is not production readiness, but to understand core load balancing concepts and failure modes.

## Scope

### Included:
- HTTP reverse proxy
- Round-robin load balancing
- Backend health checks
- Request timeout handling
- Retry on failure

### Excluded:
- TLS termination
- Sticky sessions
- Advanced routing rules
- Distributed coordination
- Metrics dashboard

## Architecture Overview

```
Client
→ Load Balancer (Node.js HTTP server)
  → Backend A
  → Backend B
```

The load balancer:
1. Accepts incoming HTTP requests
2. Selects a backend using round-robin
3. Forwards the request
4. Pipes the response back to the client
5. Retries if the backend fails

A background health checker periodically verifies backend availability.

## Core Components

### 1. Request Router

- Maintains a list of backends
- Tracks current index for round-robin selection
- Skips unhealthy backends

**Why round-robin?**
Round-robin was chosen for simplicity, though it does not account for:
- Backend capacity differences
- Request latency
- Active connection counts

Production systems often use:
- Least connections
- Latency-based routing
- Weighted balancing

### 2. Reverse Proxy Logic

Requests are forwarded using Node's `http.request` and streamed directly.

**Key considerations:**
- Preserve headers
- Avoid buffering full request body
- Properly handle backpressure

Streaming prevents memory blowups under large payloads.

### 3. Timeout and Retry

Each forwarded request has:
- A timeout (e.g., 2000ms)
- A retry mechanism

If a backend:
- Times out
- Refuses connection
- Errors mid-stream

The load balancer retries another backend.

**Important tradeoff:**
Retries improve availability but can amplify traffic during partial outages.

Real systems use:
- Exponential backoff
- Circuit breakers
- Retry budgets

### 4. Health Checking

A background process:
- Periodically sends requests to `/health`
- Marks backend as healthy/unhealthy

Unhealthy backends are removed from rotation.

**Tradeoff:**
Aggressive health checks detect failures faster but increase traffic overhead.

## Failure Scenarios Considered

1. Single backend crash
2. Backend latency spike
3. All backends unavailable
4. Retry storms

If all backends are down:
→ The load balancer returns **503**.

## Key Learnings

1. Load balancing is simple in the happy path, complex under failure.
2. Retries can cause cascading failures.
3. Health checking strategy strongly affects system stability.
4. Node's event loop handles concurrency well, but blocking logic must be avoided.

## What This Does Not Handle

- Distributed load balancers
- Global traffic routing
- Sticky sessions
- Graceful connection draining
- TLS offloading

Production load balancers (NGINX, Envoy, HAProxy) implement:
- Epoll-based I/O
- Advanced load algorithms
- Circuit breakers
- Rate limiting
- Observability

## Conclusion

This project demonstrates the core mechanics of HTTP load balancing:
- Request distribution
- Failure detection
- Retry logic
- Traffic resilience

Even in a minimal implementation, handling failure correctly is significantly harder than routing traffic in the happy path.
