# Load Balancer Project

A minimal HTTP load balancer built in TypeScript/Node.js to understand distributed systems fundamentals.

## 🎯 Learning Goals

- Traffic distribution (round-robin)
- Failure detection (health checks)
- Retry logic
- Request timeout handling
- Networking & concurrency patterns

## 📁 Project Structure

```
load-balancer-project/
├── src/
│   ├── core/           # Core load balancing logic
│   ├── utils/          # Helper utilities
│   └── index.ts        # Entry point
├── backends/           # Mock backend servers for testing
├── docs/               # Design docs & milestones
├── package.json
├── tsconfig.json
└── eslint.config.mjs
```

## 🚀 Quick Start

### Install dependencies
```bash
npm install
```

### Run in development mode
```bash
npm run dev
```

### Build for production
```bash
npm build
npm start
```

### Lint & format
```bash
npm run lint
npm run format
```

## 📚 Documentation

- [Design Doc](./docs/design-doc.md) - Architecture & design decisions
- [Milestones](./docs/milestones.md) - Week-by-week breakdown

## 🛠️ Tech Stack

- **Runtime:** Node.js
- **Language:** TypeScript
- **Linting:** ESLint + Prettier
- **Dev Tools:** tsx (hot reload)

## 🔬 Testing Locally

Start mock backends:
```bash
npm run backend:start
```

Then test the load balancer with:
```bash
curl http://localhost:8080
```

## 📝 Progress Tracking

- [ ] Day 1: Research + Design
- [ ] Day 2: Basic reverse proxy
- [ ] Day 3: Round-robin distribution
- [ ] Day 4: Timeout + Retry
- [ ] Day 5: Health checks
- [ ] Weekend: Refactoring + Testing + Blog post

## 🎓 What This Teaches

This is **NOT** production-ready. This is a learning project focused on:

✅ Understanding load balancing mechanics
✅ Handling failure scenarios
✅ Streaming request/response data
✅ Background health checking
✅ Retry strategies

❌ Not covered: TLS, sticky sessions, metrics, distributed coordination

## 🔗 Resources

- [Node.js HTTP Module Docs](https://nodejs.org/api/http.html)
- Production LBs: NGINX, HAProxy, Envoy
- Related topics: Circuit breakers, exponential backoff, retry budgets

---

**Part of a 4-week Infrastructure Fundamentals series:**
1. **Week 1:** Load Balancer (you are here)
2. Week 2: Rate Limiter
3. Week 3: Mini Redis
4. Week 4: Job Queue
