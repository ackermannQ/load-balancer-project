# Week 1 – Load Balancer Milestones

**Total time:** ~11 hours
**Schedule:** ~1h weekdays + ~3h Sat + ~3h Sun

## Scope

✅ HTTP reverse proxy
✅ Round-robin load balancing
✅ Health checks
✅ Timeout + retry
✅ Basic logging

❌ No TLS
❌ No sticky sessions
❌ No advanced metrics

---

## Day 1 – Research + Design (1h)

### Goal
Understand how Node handles HTTP proxying.

### Research Topics
- Node `http` module vs `http-proxy` library
- How request streams work
- How to forward headers
- How to handle timeouts
- How to cancel a request

### Output
- [ ] Short design doc draft
- [ ] List of edge cases:
  - Backend timeout
  - Backend returns 500
  - Backend unreachable

**Do not code yet.**

---

## Day 2 – Minimal Reverse Proxy (1h)

### Goal
Forward traffic to a single backend.

### Tasks
- [ ] Create HTTP server
- [ ] Forward incoming request to backend using `http.request`
- [ ] Pipe response back to client

### Test
- [ ] `curl` requests work
- [ ] Headers are preserved

### Deliverable
✅ Working proxy for one backend

---

## Day 3 – Round Robin (1h)

### Tasks
- [ ] Add array of backend servers
- [ ] Add index pointer
- [ ] Rotate per request

### Edge Cases
- Empty backend list
- What if backend is down?

### Deliverable
✅ Traffic evenly distributed

---

## Day 4 – Timeout + Retry (1h)

### Tasks
- [ ] Add request timeout (e.g., 2 seconds)
- [ ] If timeout → retry next backend
- [ ] Max retry count = number of backends

### Important
Avoid infinite loops.

### Document
- Why retries can amplify traffic
- Why exponential backoff matters in real systems

---

## Day 5 – Health Checks (1h)

### Tasks
- [ ] Add background health checker
- [ ] Every 5 seconds:
  - Send lightweight request to `/health`
  - Mark backend as healthy/unhealthy
- [ ] Load balancer:
  - Skip unhealthy nodes

### Important
Do not block main thread.

---

## Weekend (6h total)

### 1) Refactor (2h)
- [ ] Extract `LoadBalancer` class
- [ ] Extract `HealthChecker` class
- [ ] Improve logs
- [ ] Clean types

### 2) Failure Simulation (2h)
- [ ] Simulate:
  - Kill backend
  - Slow backend
  - All backends down
- [ ] Observe behavior
- [ ] Write notes

### 3) Write Blog Post (2h)
Turn design doc + findings into:
**"Building a Minimal Load Balancer in Node.js"**

Focus on:
- What breaks
- What surprised you
- How real LBs differ

---

## Checklist

- [ ] Day 1: Research complete
- [ ] Day 2: Basic proxy works
- [ ] Day 3: Round-robin works
- [ ] Day 4: Timeout + retry works
- [ ] Day 5: Health checks work
- [ ] Weekend: Refactored + tested + documented
