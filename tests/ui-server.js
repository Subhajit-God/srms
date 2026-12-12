// Local test harness: serves ../frontend and routes POST /api to the real backend code running on the Apps Script mock.
const http = require('http'), fs = require('fs'), path = require('path');
const { makeEnv } = require('./gas-mock');
const CLIENT = 'cid.apps.googleusercontent.com';
const env = makeEnv({ tokenInfo: { 'tok-admin': { iss: 'accounts.google.com', aud: CLIENT, email: 'admin@school.org', email_verified: 'true', exp: String(Math.floor(Date.now() / 1000) + 36000) } } });
env.run('setupDatabase()');
Object.assign(env.store.props, { GOOGLE_CLIENT_ID: CLIENT, ADMIN_SECRET_KEY: 'K-secret-key-0123456789-abcdef', FRONTEND_URL: 'http://localhost:8765' });
const root = path.join(__dirname, '..', 'frontend'), types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/api') {
    let b = ''; req.on('data', d => b += d); req.on('end', () => { const out = env.sandbox.doPost({ postData: { contents: b } }).text; res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(out); }); return;
  }
  if (req.method === 'POST' && req.url === '/__test/seed') {   // test harness only: gives one student complete marks and publishes evaluation 1
    const out = env.run(`(function(){var e=dbAll_('Evaluations').filter(function(x){return Number(x.sequence)===1})[0],cl=dbAll_('Classes').filter(function(c){return c.className==='5'})[0],c=marksCtx_({evaluationId:e.EvaluationId,classId:cl.ClassId},false),s=c.students[c.students.length-1],old={};
      dbAll_('Marks').forEach(function(m){if(m.studentId===s.StudentId&&m.evaluationId===e.EvaluationId)old[m.MarkId]=true});dbDeleteMany_('Marks',old);
      c.columns.forEach(function(col){dbInsert_('Marks',{studentId:s.StudentId,evaluationId:e.EvaluationId,subjectId:col.subjectId,theoryMarks:col.componentType==='PRACTICAL'?'':col.fullTheory,practicalMarks:col.componentType==='THEORY'?'':col.fullPractical,state:'DRAFT',updatedAt:'x',updatedBy:'x'},'mrk')});
      snapshotPublishInternal_(e.EvaluationId,'test');return {id:s.StudentId,dob:s.dob,name:s.fullName,token:dbAll_('Published_Results').filter(function(r){return r.studentId===s.StudentId})[0].verificationToken}})()`);
    res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(out));
  }
  if (req.url === '/js/config.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(`window.SRMS_CONFIG={API_URL:"/api",GOOGLE_CLIENT_ID:"${CLIENT}"};`); }
  const f = path.join(root, req.url.split('?')[0].replace(/\/$/, '/index.html'));
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
}).listen(8765, () => console.log('ready'));
