const {chromium, devices} = require('playwright');
const {createServer} = require('node:http');
const {readFile} = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname,'..');
const serve = createServer(async (req,res) => {
  const url = new URL(req.url,'http://localhost');
  const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  if (!/^[a-z0-9.-]+$/i.test(name)) return res.writeHead(404).end();
  try {
    const body = await readFile(path.join(root,name));
    const mime = name.endsWith('.js') ? 'application/javascript' : name.endsWith('.html') ? 'text/html' : 'application/json';
    res.writeHead(200,{'Content-Type':mime}).end(body);
  } catch {res.writeHead(404).end();}
});

function fixture() {
  const history = {id:'legacy-1',cycleNumber:1,week:1,workout:'A',startedAt:'2026-10-01T10:00:00Z',
    endedAt:'2026-10-01T10:40:00Z',completionReason:'manual',items:[{name:'Back Squat',type:'main',setsTarget:1,repsTarget:8,sets:[{weight:'120',reps:'8'}]}]};
  return {profiles:[{id:'p1',name:'Test Lifter',activeCycle:1,cycles:[],logs:[history],cal:{'Back Squat':{tm:160}},checkins:[],tmHistory:[]},
    {id:'p2',name:'Second Lifter',activeCycle:1,cycles:[],logs:[],cal:{},checkins:[]}],profileId:'p1',tab:'work',week:2,workout:'A'};
}

(async () => {
  await new Promise(resolve => serve.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    const executablePath = process.env.CHROMIUM_PATH || (process.env.CHROMIUM_PACKAGE
      ? await (await import(process.env.CHROMIUM_PACKAGE)).default.executablePath() : undefined);
    browser = await chromium.launch({executablePath,args:['--no-sandbox']});
    const context = await browser.newContext({...devices['iPhone SE']});
    const page = await context.newPage();
    const failures = [];
    const dialogMessages = [];
    page.on('pageerror',error => failures.push(error.message));
    page.on('dialog',dialog => {dialogMessages.push(dialog.message()); return dialog.accept();});
    await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
    const legacy = process.env.CYCLE2_FIXTURE ? JSON.parse(await readFile(process.env.CYCLE2_FIXTURE,'utf8')).state : fixture();
    await context.addInitScript(state => {if (!localStorage.getItem('strength-cycle-v8')) localStorage.setItem('strength-cycle-v8',JSON.stringify(state));}, fixture());
    const url = 'http://127.0.0.1:' + serve.address().port + '/';
    await page.goto(url);
    const tab = key => page.locator('[data-tab="' + key + '"]').click();
    const work = page.locator('#work');
    const input = path => work.locator('[data-entry="' + path + '"]');
    const select = async (week,day) => {
      await work.locator('#cycleWeek').selectOption(String(week));
      await work.locator('#cycleDay').selectOption(day);
    };
    await work.locator('#cycleWeek').waitFor();
    assert.equal(await input('0:sets:0:weight').inputValue(),'');
    assert.equal(await input('0:sets:0:reps').inputValue(),'');
    assert.equal(await input('0:rir').inputValue(),'');
    assert.equal(await input('0:sets:0:done').isChecked(),false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
    await input('0:sets:0:weight').fill('105');
    await input('0:sets:0:reps').fill('8');
    await input('0:sets:0:done').check();
    await input('0:rir').selectOption('0');
    await select(2,'B');
    // Uncalibrated lifts still have warm-up rows on a two-working-set day.
    await select(1,'B');
    assert.equal(await input('0:warmups:0:weight').inputValue(),'');
    assert.equal(await input('0:warmups:1:done').isChecked(),false);
    assert.equal(await input('0:sets:2:weight').count(),0);
    assert.equal(await input('1:warmups:1:reps').inputValue(),'');
    await select(2,'B');
    assert.equal(await input('0:sets:0:reps').inputValue(),'');
    await page.reload();
    // The tab and prior draft still exist after changing sessions and reloading.
    await tab('home');
    await page.locator('[data-resume="2-A"]').click();
    assert.equal(await input('0:sets:0:weight').inputValue(),'105');
    assert.equal(await input('0:rir').inputValue(),'0');
    await work.locator('#finishWorkout').click();
    const getLogs = () => page.evaluate(() => p().logs);
    let logs = await getLogs();
    assert.deepEqual(logs[0],fixture().profiles[0].logs[0]);
    assert.equal(logs[1].completionReason,'partial');
    assert.equal(logs[1].items[0].rir,'0');
    assert.equal(logs[1].items[1].rir,null);
    const id = logs[1].id;
    await page.locator('#progress details').first().locator('summary').click();
    await page.locator('[data-edit="' + id + '"]').click();
    await input('0:sets:0:weight').fill('110');
    await work.locator('#finishWorkout').click();
    logs = await getLogs();
    assert.equal(logs.length,2);
    assert.equal(logs[1].id,id);
    assert.equal(logs[1].items[0].sets[0].weight,'110');
    await tab('home');
    await page.locator('#openNext').click();
    await work.locator('#cycleDate').fill('2099-05-01');
    await work.locator('#moveWorkout').click();
    await tab('home');
    assert.match(await page.locator('#home').innerText(),/Week 1 · Workout C/);
    await page.locator('#openNext').click();
    await work.locator('#skipWorkout').click();
    assert.equal((await getLogs()).at(-1).completionReason,'skipped');
    await tab('stats');
    await page.locator('#archiveCycle').click();
    assert.deepEqual(await page.evaluate(() => p().cycles[0].logs[0]),fixture().profiles[0].logs[0]);
    await work.locator('#confirmMaxes').click();
    assert.equal(await page.evaluate(() => p().cal['Back Squat'].tm),265);
    await page.locator('#who').selectOption('p2');
    assert.equal((await getLogs()).length,0);
    await tab('profile');
    await page.locator('#importFile').setInputFiles({name:'historical.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({type:'full',state:legacy}))});
    await page.waitForFunction(count => p().logs.length === count,legacy.profiles[0].logs.length);
    assert.deepEqual(await getLogs(),legacy.profiles[0].logs);
    assert.equal(await page.evaluate(() => S.profiles.length),2 + legacy.profiles.length);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await context.setOffline(true);
    await page.reload();
    assert.equal((await getLogs()).length,legacy.profiles[0].logs.length);
    await context.setOffline(false);
    assert.deepEqual(failures,[]);
    console.log('Mobile Chromium passed: blank and zero RIR, session isolation, resume, partial, idempotent edit, reschedule, skip, archive, confirmation, lifter isolation, backup import, offline reload.');
    console.log('Historical workout count checked:', legacy.profiles.reduce((total,profile) => total + profile.logs.length,0));

    const cloud = await browser.newContext({...devices['iPhone SE'],serviceWorkers:'block'});
    const cloudPage = await cloud.newPage();
    cloudPage.on('pageerror',error => failures.push(error.message));
    cloudPage.on('dialog',dialog => dialog.accept());
    const remote = new Map();
    let connected = true;
    let loseNextReply = false;
    const mock = `window.StrengthCloud = (() => {
      let auth = null;
      const empty = async () => [];
      return {
        configured:() => true, session:async () => auth,
        signIn:async email => ({data:{session: auth = {user:{id:email,email}}}}),
        signOut:async () => {auth = null;},
        readRebuild:async () => window.fakeRead(auth.user.id),
        writeRebuild:async (state, version) => {
          const result = await window.fakeWrite(auth.user.id,state,version);
          if (result.error) throw Object.assign(new Error(result.error),{code:result.error});
          return result.version;
        },
        pullUserState:async () => null,
        listMyGroups:empty,listJoinableGroups:empty,listOwnedGroupRequests:empty
      };
    })();`;
    await cloudPage.exposeFunction('fakeRead',id => connected ? remote.get(id) ?? null : Promise.reject(new Error('offline')));
    await cloudPage.exposeFunction('fakeWrite',(id,state,version) => {
      if (!connected) return {error:'OFFLINE'};
      const current = remote.get(id)?.version ?? null;
      if (current !== version) return {error:'SYNC_CONFLICT'};
      const row = {state,version:(current ?? 0) + 1};
      remote.set(id,row);
      if (loseNextReply) {loseNextReply = false; return {error:'LOST_RESPONSE'};}
      return {version:row.version};
    });
    await cloudPage.route('https://cdn.jsdelivr.net/**', route => route.abort());
    await cloudPage.route('**/cloud.js', route => route.fulfill({contentType:'application/javascript',body:mock}));
    await cloudPage.goto(url);
    const signIn = async email => {
      await cloudPage.locator('#cloudEmail').fill(email);
      await cloudPage.locator('#cloudPass').fill('test-only');
      await cloudPage.locator('#cloudSignIn').click();
      await cloudPage.waitForFunction(id => p().accountId === id && cloudReady,email);
    };
    const editName = async name => {
      await cloudPage.locator('#nm').fill(name);
      await cloudPage.locator('#saveP').click();
    };
    await signIn('alpha@example.test');
    connected = false;
    await editName('Alpha local');
    await cloudPage.waitForFunction(() => document.querySelector('#headerSync').textContent.includes('cloud unavailable'));
    assert.equal(remote.size,0);
    assert.equal(await cloudPage.evaluate(() => p().pendingSync),true);
    connected = true;
    loseNextReply = true;
    await cloudPage.evaluate(() => window.dispatchEvent(new Event('online')));
    await cloudPage.waitForFunction(() => document.querySelector('#headerSync').textContent === 'Cloud confirmed');
    assert.equal(remote.get('alpha@example.test').state.name,'Alpha local');
    assert.equal(remote.get('alpha@example.test').version,1);
    await cloudPage.locator('#cloudSignOut').click();
    await signIn('beta@example.test');
    assert.equal(await cloudPage.locator('#nm').inputValue(),'Lifter');
    assert.equal(await cloudPage.locator('#who option').filter({hasText:'Alpha local'}).count(),0);
    await cloudPage.locator('#cloudSignOut').click();
    await signIn('alpha@example.test');
    const row = remote.get('alpha@example.test');
    remote.set('alpha@example.test',{version:row.version + 1,state:{...row.state,name:'Alpha remote',syncChangeId:'other-device'}});
    await editName('Alpha unsynced');
    const recover = cloudPage.getByRole('button',{name:'Keep local copy and load cloud'});
    await recover.click();
    await cloudPage.waitForFunction(() => p().name === 'Alpha remote');
    assert.equal(await cloudPage.locator('#who option').filter({hasText:'Alpha unsynced (recovery copy)'}).count(),1);
    assert.equal(remote.get('alpha@example.test').state.name,'Alpha remote');
    assert.deepEqual(failures,[]);
    console.log('Cloud controller passed with a simulated transport: offline outbox, reconnect, lost acknowledgment, account isolation, conflict and local recovery.');

  } finally {await browser?.close();serve.close();}
})().catch(error => {console.error(error);process.exitCode=1;});
