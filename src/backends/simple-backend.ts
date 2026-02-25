import http from 'http';

/**
 * Simple Backend Server for Testing
 *
 * Usage: tsx src/backends/simple-backend.ts <port>
 * Or after build: node dist/backends/simple-backend.js <port>
 */

const PORT = parseInt(process.argv[2] || '3001', 10);

const server = http.createServer((req, res) => {
  console.log(`[Backend:${PORT}] ${req.method} ${req.url}`);

  // Health check endpoint
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('OK\n');
    return;
  }

  // Simulate some processing time
  const delay = Math.random() * 100;

  setTimeout(() => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        backend: `Backend ${PORT}`,
        timestamp: new Date().toISOString(),
        path: req.url,
        method: req.method,
      })
    );
  }, delay);
});

server.listen(PORT, () => {
  console.log(`[Backend:${PORT}] Running on http://localhost:${PORT}`);
});

process.on('SIGINT', () => {
  console.log(`\n[Backend:${PORT}] Shutting down...`);
  server.close(() => {
    console.log(`[Backend:${PORT}] Stopped`);
    process.exit(0);
  });
});
