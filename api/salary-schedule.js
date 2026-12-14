const { openPostgres } = require('../postgres.cjs');
const { parseScheduleEvent, ScheduleEventParseError } = require('@vercel/schedules');

// This function has only a private schedule trigger, not an HTTP trigger.
module.exports = async (req, res) => {
 let db, demo;
 try {
  const event = await parseScheduleEvent(new Request('https://scheduler.internal', { method:'POST',headers:req.headers }));
  db = await openPostgres(process.env.DATABASE_URL);
  const privateChanged = await db.applyDue();
  if (process.env.PAYLANE_DEMO_ENABLED !== '0') demo = await db.openDemo();
  const changed = (await demo?.applyDue()) || privateChanged;
  console.log('Salary schedule completed:',event.executionId,changed ? 'changes applied' : 'no changes due');
  res.writeHead(200, { 'Content-Type':'application/json' });
  res.end(JSON.stringify({ ok:true,changed }));
 } catch (error) {
  if (error instanceof ScheduleEventParseError) {
   res.writeHead(400, { 'Content-Type':'application/json' });
   return res.end(JSON.stringify({error:'Invalid scheduled run'}));
  }
  console.error('Scheduled salary processing failed:',error.code || error.name);
  throw error;
 } finally { await Promise.all([db?.close(), demo?.close()]); }
};
