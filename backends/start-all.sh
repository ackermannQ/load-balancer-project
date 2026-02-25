#!/bin/bash

# Start multiple backend servers for testing
# Usage: ./backends/start-all.sh

echo "Starting backend servers..."

npx tsx src/backends/simple-backend.ts 3001 &
PID1=$!
echo "Backend 1 started on port 3001 (PID: $PID1)"

npx tsx src/backends/simple-backend.ts 3002 &
PID2=$!
echo "Backend 2 started on port 3002 (PID: $PID2)"

npx tsx src/backends/simple-backend.ts 3003 &
PID3=$!
echo "Backend 3 started on port 3003 (PID: $PID3)"

echo ""
echo "All backends running. Press Ctrl+C to stop all."
echo ""

# Wait for all background processes
wait
