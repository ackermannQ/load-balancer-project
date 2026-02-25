# Load Balancer - Backlog

> Goal: understand failure handling, not rebuild HAProxy.
> Constraint: ~1h/day weekdays, ~6h weekend.

---

## Scope

### Required
- Reverse proxy
- Round robin
- Timeout
- Simple retry
- Active + passive health checks
- Proper logging
- Graceful shutdown
- Basic load test (autocannon)

### Optional
- Metrics counter per backend (req/sec, errors)
- Nothing else.

---

## Day 1 - Understand the Basics & Design (~1h)

### Research (30min)
- [x] Understand `http.createServer()`: how Node receives a request
- [x] Understand `http.request()`: how Node forwards a request
- [x] Test a bare-bones proxy in ~10 lines (just forward, nothing else)

### Design (30min)
- [x] Write simplified architecture (diagram or text)
- [x] List the edge cases to handle:
  - Backend timeout
  - Backend returns 5xx
  - Backend unreachable (ECONNREFUSED)
  - Slow backend
  - All backends down

> Don't over-research. The rest is learned by coding.

**Deliverable:** Working mini proxy + documented architecture

**Decision Log:**
- _Why Node? →_
- _Why no HTTP framework? →_

---

## Day 2 - Clean Reverse Proxy (~1h)

### Implementation
- [x] Create the `LoadBalancer` class with `http.createServer()`
- [x] Listen on configured port
- [x] Forward request to a single backend via `http.request()`
- [x] Copy headers client → backend
- [x] Pipe body client → backend
- [x] Pipe response backend → client
- [x] Add basic logging (method, path, status, duration)

### Manual Tests
- [x] Start a backend on port 3001
- [x] `curl http://localhost:8080/` → verify backend response
- [x] `curl -X POST -d '{"test":true}' http://localhost:8080/` → verify body
- [x] Verify headers are preserved

**Deliverable:** Working proxy to a single backend with logs

**Decision Log:**
- _Why `pipe()` and not `await` the body? →_

---

## Day 3 - Round Robin (~1h)

### Implementation
- [x] Add the backends array
- [x] Add the current index
- [x] Implement `getNextBackend()` with modulo
- [x] Handle the case: empty backends list → 503

### Manual Tests
- [x] Start 3 backends (3001, 3002, 3003)
- [x] `for i in {1..10}; do curl http://localhost:8080/; echo; done`
- [x] Verify uniform distribution in logs
- [x] Test with 0 configured backends → 503

**Deliverable:** Traffic distributed evenly

**Decision Log:**
- _Why round-robin and not random? →_
- _Can the round-robin index cause issues under high concurrency? → No, because JS event loop is single-threaded, but it's mutable state — document this_

---

## Day 4 - Timeout & Simple Retry (~1h)

### Implementation
- [x] Add timeout on `http.request()` with `setTimeout` + `req.destroy()`
- [x] Implement retry:
  - Max retries = `backends.length` (try each backend once)
  - Skip already-tried backend
  - If all fail → return 502
- [x] Logging: log each retry with reason (timeout, error, 5xx)

### V1 Rules (keep it simple)
- No exponential backoff
- No retry budget
- No retry on the same backends
- Timeout = fixed value (e.g. 2000ms)

### Manual Tests
- [x] Kill a backend mid-request → verify retry to another
- [x] Add a `setTimeout(5000)` in a backend → verify timeout
- [x] Kill all backends → verify clean 502
- [x] Verify the same backend is never retried twice

**Deliverable:** Automatic retry on failure, 502 when all down

**Decision Log:**
- _Why 2s timeout? →_
- _Why max retry = number of backends? →_

---

## Day 5 - Health Checks: Active + Passive (~1h)

### Passive Health Checks (in the request flow)
- [x] If a backend returns timeout → mark unhealthy immediately
- [x] If a backend returns ECONNREFUSED → mark unhealthy immediately
- [x] `getNextBackend()` skips unhealthy backends
- [x] If no healthy backend → return 503

> This is the senior distinction: passive health checks react in real-time,
> no need to wait for the next timer tick.

### Active Health Checks (background timer)
- [x] Create `HealthChecker` with `setInterval`
- [x] Send GET `/health` to each backend
- [x] If status 200 → mark healthy (even if it was unhealthy)
- [x] If error/timeout → mark unhealthy
- [x] The health checker is the only way to bring a backend back to healthy

### Manual Tests
- [x] Start all backends → all healthy
- [x] Kill a backend → verify it's marked unhealthy immediately (passive)
- [x] Verify traffic no longer goes to that backend
- [x] Restart the backend → wait for health check interval
- [x] Verify it comes back into rotation (active)
- [x] Kill all backends → verify 503

**Deliverable:** Complete health checking (active + passive)

**Decision Log:**
- _Why health check interval = 5s? →_
- _Why separate active and passive? →_

---

## Day 6 - Graceful Shutdown + Proper Logging (~1h)

### Graceful Shutdown
- [x] Intercept `SIGTERM` and `SIGINT`
- [x] Stop accepting new connections (`server.close()`)
- [x] Let in-flight requests finish (track active connections)
- [x] Shutdown timeout (e.g. 10s) → force exit if requests still pending
- [x] Stop the health checker
- [x] Clean log: "Shutting down gracefully..."

### Proper Logging
- [x] Consistent format: `[timestamp] [level] message`
- [x] Log each request: method, path, chosen backend, status, duration
- [x] Log important events: backend unhealthy, retry, shutdown
- [x] No scattered `console.log`

### Manual Tests
- [x] Send a slow request + `kill -SIGTERM <pid>` in parallel
- [x] Verify the in-flight request finishes
- [x] Verify new requests are refused
- [x] Verify the process exits cleanly

**Deliverable:** Clean shutdown + usable logs

**Decision Log:**
- _Why shutdown timeout 10s? →_

---

## Weekend - Refactor, Load Test, Blog (~6h)

### Refactoring (1.5h)
- [x] Clean up classes: `LoadBalancer`, `HealthChecker`
- [x] Proper TypeScript types everywhere
- [x] Extract constants (timeouts, intervals) into config
- [x] Clean up dead code
- [x] Verify error handling everywhere

### Load Test with autocannon (1.5h)
- [x] Install: `npx autocannon http://localhost:8080`
- [x] Measure directly on a backend:
  - req/sec
  - latency (p50, p99)
- [x] Measure through the load balancer:
  - req/sec
  - latency (p50, p99)
- [x] Compare both results
- [x] Measure CPU usage during the test
- [x] Test with a backend down during load test
- [x] Document results

### Full Failure Simulation (1h)
- [x] Kill a backend during traffic → verify recovery
- [x] Kill all backends → verify 503 + recovery when they come back
- [x] Backend responding very slowly (5s) → verify timeout + retry
- [x] Backend returning 500 → document behavior
- [x] Send 1000 concurrent requests → verify stability
- [x] SIGTERM during traffic → verify graceful shutdown

### Blog post (2h)
- [x] Blog structure:
  1. Why a load balancer is simple in the happy path
  2. Why it gets complicated when things break
  3. What surprised me
  4. The limits of my implementation
  5. What NGINX/Envoy do on top of this
- [x] Include load test results (concrete numbers)
- [x] Include architecture decisions and the "why"
- [x] Not a tutorial. An analysis.

**Deliverable:** Clean code + benchmarks + blog post

---

## Next Projects — Distributed Systems

> Each project targets a different fundamental concept.
> Same approach: understand the failure mode, not just the happy path.

---

### Project 2 — Rate Limiter (LB extension)

> Concept: **backpressure and service protection**
> Dependency: Redis

The rate limiter is a natural feature of an L7 load balancer. Before forwarding the request to the backend, check if the client has exceeded their limit.

#### Research
- [ ] Understand the algorithms: token bucket vs sliding window vs fixed window
- [ ] Understand why in-memory rate limiting doesn't work with multiple LB instances
- [ ] Understand atomic Redis commands (`INCR`, `EXPIRE`, `EVAL` for Lua scripts)

#### Implementation
- [ ] Setup Redis (local Docker)
- [ ] Implement token bucket with Redis (`MULTI`/`EXEC` or Lua script for atomicity)
- [ ] Integrate as middleware in the LB: check rate limit → forward or 429
- [ ] Configurable per route and/or per client IP
- [ ] Rate limit headers in the response (`X-RateLimit-Remaining`, `X-RateLimit-Reset`)

#### Edge cases
- [ ] Redis down → fail open (let through) or fail closed (block)? Decision to document
- [ ] Race condition between INCR and EXPIRE → atomic Lua script
- [ ] Burst handling: token bucket allows bursts, fixed window doesn't
- [ ] Clock drift between Redis cluster instances

#### Tests
- [ ] 100 rapid requests → verify only N pass through
- [ ] Wait for reset → verify requests pass again
- [ ] Redis down → verify chosen behavior (open/closed)

**Deliverable:** Working rate limiting on the LB + blog post

---

### Project 3 — Mini Redis

> Concept: **data structures, protocol parsing, persistence, expiration**
> No external dependency

After using Redis as a client (rate limiter), build Redis from scratch. Parse the RESP protocol, implement data structures, handle key expiration and persistence.

#### Research
- [ ] Understand the RESP protocol (Redis Serialization Protocol) — it's text, not binary
- [ ] Understand how Redis handles expiration (lazy deletion vs active expiry)
- [ ] Understand Redis' single-threaded model (same pattern as Node)
- [ ] Study persistence: RDB snapshots vs AOF (Append-Only File)

#### Implementation
- [ ] TCP server that parses the RESP protocol
- [ ] String commands: `GET`, `SET`, `DEL`, `EXISTS`
- [ ] `SET` with `EX` (expiration in seconds) and `NX` (set if not exists)
- [ ] List commands: `LPUSH`, `RPUSH`, `LPOP`, `RPOP`, `LLEN`
- [ ] `INCR` / `DECR` (atomic, like Redis)
- [ ] Expiration: background timer that cleans expired keys
- [ ] Basic persistence: dump state to JSON on SIGTERM, reload on startup

#### Out of scope (V1)
- No pub/sub
- No cluster / replication
- No Lua scripting
- No sorted sets / hashes (unless time permits)

#### Tests
- [ ] Connect with `redis-cli` and verify commands work
- [ ] SET with EX → wait → GET returns nil
- [ ] INCR on a non-existent key → creates the key with value 1
- [ ] Kill the server → restart → verify data persisted
- [ ] Benchmark: compare with real Redis on the same commands

**Deliverable:** Working Mini Redis, compatible with redis-cli + blog post

---

### Project 4 — Distributed Job Queue

> Concept: **reliable delivery, retry semantics, dead letter queue**
> Dependency: Redis (or the Mini Redis from project 3)

A system that accepts jobs, distributes them to workers, handles failures and retries. When a job fails too many times → dead letter queue for manual inspection.

#### Research
- [ ] Understand the producer/consumer pattern with acknowledgment
- [ ] Understand at-least-once vs at-most-once vs exactly-once delivery
- [ ] Study how Redis Streams or `BRPOPLPUSH` implement reliable queues
- [ ] Understand the concept of visibility timeout (SQS-style)

#### Implementation
- [ ] Basic queue: enqueue job → worker dequeue → ack/nack
- [ ] Retry with exponential backoff (what was intentionally skipped in the LB)
- [ ] Dead letter queue: after N retries, job goes to a separate queue
- [ ] Visibility timeout: if a worker crashes without ack, the job becomes available again
- [ ] Multiple concurrent workers on the same queue

#### Edge cases
- [ ] Worker crash mid-job → timeout → re-delivery (at-least-once)
- [ ] Job idempotency: what happens if the same job runs twice?
- [ ] Poison pill: a job that systematically crashes all workers
- [ ] Queue ordering vs parallelism (strict FIFO or not?)

**Deliverable:** Job queue with retries, DLQ, and multiple workers + blog post

---

### Project 5 — Leader Election

> Concept: **distributed coordination, fencing, split-brain**
> Dependency: Redis or Postgres

When running multiple instances of a service, sometimes only one should be "the leader" (e.g. the only one executing a cron job, the only one writing to a file). Leader election solves this.

#### Research
- [ ] Understand the problem: why a simple `if (isLeader)` doesn't work in distributed systems
- [ ] Understand distributed locks: `SET NX EX` in Redis, `SELECT FOR UPDATE` in Postgres
- [ ] Understand the fencing token: why a lock alone isn't enough
- [ ] Study the split-brain problem: two simultaneous leaders

#### Implementation
- [ ] Lock acquisition with TTL (Redis `SET key value NX EX 30`)
- [ ] Heartbeat: the leader renews its lock periodically
- [ ] Failover: if the leader crashes (TTL expires), another takes over
- [ ] Fencing token: incremental sequence number to detect stale leaders
- [ ] Observer pattern: followers detect leader changes

#### Edge cases
- [ ] GC pause or network partition → the leader thinks it's leader but its lock expired
- [ ] Two simultaneous leaders (split-brain) → fencing token protects
- [ ] Redis/Postgres down → no leader, what then?
- [ ] Clock skew between nodes

**Deliverable:** Leader election with fencing + failover simulation + blog post

---

### Project 6 — Multi-Service Saga

> Concept: **distributed transactions, compensation, eventual consistency**
> No external dependency required (HTTP between services)

A saga coordinates a transaction spanning multiple services. Each step has a compensating action on failure. E.g.: book a flight + book a hotel + charge the card. If the card fails → cancel the hotel → cancel the flight.

#### Research
- [ ] Understand why ACID transactions don't work across services
- [ ] Understand orchestration (central coordinator) vs choreography (events between services)
- [ ] Understand the compensating transaction pattern
- [ ] Study failure modes: what happens if the compensation fails?

#### Implementation
- [ ] 3 mini HTTP services (e.g. OrderService, PaymentService, InventoryService)
- [ ] Saga orchestrator: execute steps in sequence
- [ ] Each step has an `execute()` and a `compensate()`
- [ ] On failure: rollback in reverse order (compensate already-executed steps)
- [ ] Saga log: persist saga state for recovery after crash

#### Edge cases
- [ ] Service down during execution → retry or compensate?
- [ ] Compensation that fails → manual intervention (dead letter pattern)
- [ ] Step idempotency: the same step executed twice must be safe
- [ ] Orchestrator crash mid-saga → resume from the log

**Deliverable:** Saga orchestrator with compensation + failure simulation + blog post

---

### Project 7 — Mini Raft (simplified)

> Concept: **distributed consensus, replicated state machine, log replication**
> No external dependency (inter-node communication via TCP or HTTP)

Raft is the "understandable" consensus algorithm (vs Paxos). It allows a cluster of nodes to agree on a shared state, even when some nodes crash.

#### Research
- [ ] Read the Raft paper (the extended version with figures)
- [ ] Understand the 3 roles: leader, follower, candidate
- [ ] Understand leader election in Raft (terms, votes, timeouts)
- [ ] Understand log replication (AppendEntries RPC, commit index)
- [ ] Understand why the safety property guarantees only one leader per term

#### Implementation (simplified)
- [ ] 3 nodes communicating with each other (HTTP or TCP)
- [ ] Leader election: election timeout → candidate → RequestVote → leader
- [ ] Log replication: leader receives commands → AppendEntries to followers
- [ ] Commit: an entry is committed when the majority has replicated it
- [ ] State machine: apply committed entries (e.g. a simple key-value store)

#### Out of scope (V1)
- No membership changes (fixed 3-node cluster)
- No log compaction / snapshotting
- No persistence (in-memory only)

#### Failure simulation
- [ ] Kill the leader → a follower becomes leader
- [ ] Kill a follower → the cluster continues (majority = 2/3)
- [ ] Kill 2 nodes → the cluster stops (no majority)
- [ ] Network partition → split vote → re-election
- [ ] Leader comes back after partition → resynchronizes as follower

**Deliverable:** Mini Raft 3 nodes + key-value store + failure demo + blog post

---

## Recommended Order

| # | Project | Key Concept | Difficulty |
|---|---------|-------------|------------|
| 1 | Load Balancer (current) | Failure handling, retry, health checks | ★★☆ |
| 2 | Rate Limiter | Backpressure, Redis atomicity, protection | ★★☆ |
| 3 | Mini Redis | Data structures, protocol parsing, persistence | ★★★ |
| 4 | Job Queue + DLQ | Reliable delivery, retry semantics | ★★★ |
| 5 | Leader Election | Distributed locks, fencing, split-brain | ★★★ |
| 6 | Saga Workflow | Distributed transactions, compensation | ★★★★ |
| 7 | Mini Raft | Consensus, log replication | ★★★★★ |

> The rate limiter extends the LB and introduces Redis. Mini Redis teaches how Redis works from the inside. The job queue reuses Redis patterns. Leader election adds coordination. The saga combines everything. Raft is the final boss.

---

## Concurrency Model (to document in the blog)

Key points:

- Node is **single-threaded**
- But I/O is **non-blocking**
- Each request is handled **async**
- No concurrent shared state except the `backends` array and the round-robin index
- **Key question**: can the round-robin index cause issues under high concurrency?
- **Answer**: No, because the JS event loop guarantees only one callback runs at a time. But it's mutable state — in another language (Go, Java), a mutex would be needed.

> Documenting this = senior thinking.

---

## Architecture Decisions Log

> This log is more important than the code.
> Each day, add decisions and their reasons.

| Day | Decision | Why |
|-----|----------|-----|
| Day 1 | ... | ... |
| Day 2 | ... | ... |
| Day 3 | ... | ... |
| Day 4 | ... | ... |
| Day 5 | ... | ... |
| Day 6 | ... | ... |

---

## Quick Reference: Commands

```bash
# Start backends
npm run backends

# Start the load balancer
npm run dev

# Basic test
curl http://localhost:8080/

# Test round-robin (10 requests)
for i in {1..10}; do curl http://localhost:8080/test; echo; done

# Kill a backend
lsof -i :3001
kill <PID>

# Restart a backend
npx tsx src/backends/simple-backend.ts 3001

# Direct health check
curl http://localhost:3001/health

# Load test
npx autocannon -c 10 -d 10 http://localhost:8080

# Graceful shutdown test
kill -SIGTERM <lb-pid>
```
