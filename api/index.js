const { openPostgres } = require('../postgres.cjs');
const accounts = require('../accounts.cjs');

module.exports = async (req, res) => {
 let handler;
 try {
  const url = new URL(req.url, 'https://localhost');
  const endpoint = req.query?.endpoint || url.searchParams.get('endpoint');
  if (endpoint) req.url = `/api/${String(endpoint).replace(/^\/+/, '')}`;
  const db = await openPostgres(process.env.DATABASE_URL, { setupToken: process.env.PAYLANE_SETUP_TOKEN });
  handler = accounts(null, { db, scheduler: false, setupTokenRequired: true, secureCookie: true,
   // Vercel supplies x-real-ip at its trusted ingress; ignore client x-forwarded-for.
   clientAddress: request => request.headers['x-real-ip'] || request.socket.remoteAddress || 'unknown'
  });
  await handler(req,res);
 } catch (error) {
  console.error('Production API failed:', error.code || error.name);
  if (!res.headersSent) {
   res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
   res.end(JSON.stringify({ error: 'The workspace is temporarily unavailable. Please try again.' }));
  }
 } finally { if (handler) await handler.close(); }
};
