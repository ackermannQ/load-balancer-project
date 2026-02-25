# Getting Started

## Prerequisites

- Node.js 18+ installed
- Basic understanding of TypeScript
- Terminal/command line access

## Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Verify TypeScript setup**
   ```bash
   npm run build
   ```

## Running the Project

### Option 1: Development Mode (Recommended)

**Terminal 1** - Start backend servers:
```bash
npm run backends
```

This starts 3 backend servers on ports 3001, 3002, 3003.

**Terminal 2** - Start load balancer:
```bash
npm run dev
```

This starts the load balancer on port 8080 with hot reload.

### Option 2: Production Build

```bash
npm run build
npm start
```

## Testing

Once everything is running:

**Test basic routing:**
```bash
curl http://localhost:8080/
```

You should see responses rotating between backends.

**Test multiple requests:**
```bash
for i in {1..10}; do curl http://localhost:8080/test; done
```

**Test health endpoint:**
```bash
curl http://localhost:3001/health
```

## Simulating Failures

**Kill a backend:**
```bash
# Find the process
lsof -i :3001

# Kill it
kill <PID>
```

Watch the load balancer automatically skip the dead backend.

**Restart a backend:**
```bash
node backends/simple-backend.js 3001
```

Watch it come back into rotation after health checks pass.

## Development Workflow

1. Make changes to `src/` files
2. tsx will auto-reload
3. Test with curl
4. Check logs in both terminals
5. Run linter: `npm run lint`
6. Format code: `npm run format`

## Troubleshooting

**Port already in use:**
```bash
lsof -i :8080
kill <PID>
```

**Backends not responding:**
- Check they're actually running: `lsof -i :3001`
- Check logs in the backend terminal

**Load balancer not distributing:**
- Check health check logs
- Verify backend `/health` endpoints work

## Next Steps

Follow the [milestones](./milestones.md) day by day:
- Day 1: Research & understand the code
- Day 2: Implement basic proxy
- Day 3: Add round-robin
- Day 4: Add timeout & retry
- Day 5: Complete health checks

## Useful Commands

```bash
# Lint
npm run lint

# Format
npm run format

# Build
npm run build

# Dev mode
npm run dev

# Start backends
npm run backends

# Start single backend
npm run backend 3001
```

## Folder Structure Reference

```
src/
  core/
    types.ts           # Type definitions
    LoadBalancer.ts    # Main load balancer class
    HealthChecker.ts   # Health checking logic
  utils/               # Helper utilities (add as needed)
  index.ts             # Entry point

backends/
  simple-backend.js    # Test backend server
  start-all.sh         # Helper to start all backends

docs/
  design-doc.md        # Architecture & design
  milestones.md        # Week breakdown
  getting-started.md   # This file
```
