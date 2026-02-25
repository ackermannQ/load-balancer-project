# What Building Distributed Systems From Scratch Taught Me

This is a running retrospective across all projects in the series. Not a tutorial, not a summary — just the things that changed how I think about systems.

---

## Project 1: Load Balancer

### What I expected
A load balancer is simple. Receive a request, pick a backend, forward it. Maybe 50 lines of code.

### What actually happened
The happy path was 50 lines. The other 90% of the work was handling what happens when things break. A backend that's down is easy — ECONNREFUSED is instant. A backend that's slow is the real problem: it accepts the connection and just sits there. Without a timeout, the load balancer hangs forever. Silent failures are worse than crashes.

### What stuck with me

**Failure is not an exception. It's a mode.** I kept thinking of failure as an edge case — something that "might" happen. But in a distributed system, failure is happening all the time. A backend is always in the process of going down or coming back up. The system has to work *during* failure, not just before and after.

**The same primitive has different scoping rules depending on context.** `setTimeout` returns a reference. In the timeout handler (one per request), it needs to be a local variable — otherwise concurrent requests overwrite each other's timers. In the health checker (one per instance), it needs to be a class property — otherwise `stop()` can't reach it. Same function, opposite scoping. Context decides.

**Passive checks react. Active checks recover.** I initially thought health checking was one thing. It's two. The passive check marks a backend unhealthy in real-time during the request flow (no waiting for a timer). The active check is the only way to bring it back — polling `GET /health` on an interval. Different timescales, different mechanisms.

**Testability is a design property, not a testing concern.** The code worked perfectly. Then I tried to write tests and realized: the constructor did everything (listen, start health checker, register signal handlers). Couldn't instantiate the class without binding a port. The fix — separating configuration from activation (`constructor` stores, `start()`/`stop()` activate) — wasn't about testing. It was about having a controllable lifecycle. Testing just exposed the bad design.

### Concepts I can now explain to someone else
- L4 vs L7 load balancing
- Round-robin and its limitations (no load awareness, no session affinity)
- Passive vs active health checks
- Why `502` and `503` are different responses
- Graceful shutdown: `server.close()` + connection draining
- Why mutable shared state works in Node (single-threaded event loop) but would break in Go/Java

---

## Project 2: Rate Limiter

_To be written after completion._

---

## Project 3: Mini Redis

_To be written after completion._

---

## Project 4: Job Queue + DLQ

_To be written after completion._

---

## Project 5: Leader Election

_To be written after completion._

---

## Project 6: Saga Workflow

_To be written after completion._

---

## Project 7: Mini Raft

_To be written after completion._

---

## Cross-Project Patterns

_This section will grow as more projects are completed. Looking for recurring themes across different systems._

### Patterns seen so far
- **Failure is a mode, not an event** (LB: backends are always failing and recovering)
- **Separate configuration from activation** (LB: constructor vs start/stop lifecycle)
- **Same primitive, different scoping** (LB: setTimeout as local vs class property)
- **Two mechanisms for different timescales** (LB: passive health checks for real-time, active for recovery)

### Patterns to watch for
- Does "fail open vs fail closed" come up again? (expected in rate limiter)
- Does the "shared mutable state" trap repeat in a new form?
- Does the "silent failure is worse than a crash" principle hold across all projects?
- How does retry logic evolve from simple (LB) to exponential backoff (job queue)?
