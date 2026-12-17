// Run with node review-fixes-checks.cjs from the project root after installing
// the repo's Playwright dependency and Chromium. No network server or writes.
// Tests use the stock sample. Adjust text selectors to match deliberate copy changes.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(require.resolve('playwright',{paths:[process.cwd()]}));
const site=path.resolve('site'), H=require(path.join(site,'decide.js'));
const data=JSON.parse(fs.readFileSync(path.join(site,'data.json'),'utf8'));
const origin='https://staffing.test/';
let failed=0, total=0;
function check(label,ok,detail=''){
  total++;
  if(!ok)failed++;
  console.log(ok?'PASS':'FAIL', label, detail);
}
async function run(){
 const browser=await chromium.launch();
 try{
  const p=await browser.newPage({viewport:{width:390,height:844}});
  const exceptions=[];
  p.on('pageerror', e=>exceptions.push(e.message));
  let reject=false;
  await p.route('**/*',async route=>{
   const u=new URL(route.request().url());
   const name=u.pathname.substring(1);
   if(u.origin+'/'!==origin || !/^(?:fonts\/)?[\w.-]+$/.test(name)) return route.abort();
   if(name==='data.json' && reject){
    const fixture=structuredClone(data);
    fixture.door_check.good.passed=false;
    fixture.door_check.good.findings=[fixture.door_check.broken.findings[0]];
    return route.fulfill({json:fixture});
   }
   const f=path.join(site,name);
   return fs.existsSync(f)?route.fulfill({path:f}):route.fulfill({status:404,body:"Missing"});
  });
  async function load(uri='index.html'){
   await p.goto(new URL(uri,origin).href);
   if(uri.startsWith('report')) await p.waitForSelector('body[data-ready]');
   else await p.waitForFunction(()=>document.querySelector('#lab-lead, #lab strong, #hero .block, [role="alert"]:not(#blocked-bar)') || document.querySelector('#errors')?.innerText.trim(),null,{timeout:12000});
   await p.evaluate(()=>document.fonts.ready);
  }
  const copy=async sel=>p.locator(sel).allInnerTexts().then(t=>t.join(' '));
  const printUrl=async()=>p.getAttribute('#print-live','href');
  await load();
  check('Opening comparison starts with Personal Banker as New Accounts Clerks',
    await p.inputValue('#lab-job')==='J003' && await p.inputValue('#lab-alt')==='43-4141.00' &&
    (await copy('#lab-lead')).includes('2 out · 2 in'));
  check('Opening hint identifies the advisor comparison', (await copy('#alt-hint')).includes('Personal Financial Advisors'));
  const box=await p.locator('a[href="#lab-section"]').first().boundingBox();
  check('Title jump fits the first mobile screen',box && box.y+box.height<=844,box ? 'y='+Math.round(box.y):'missing');
  await p.selectOption('#lab-alt','13-2052.00');
  await p.waitForFunction(()=>document.querySelector('#lab-lead')?.textContent.includes('21 out'));
  check('Advisor reading replaces the hint with the result', (await copy('#alt-hint'))==='42 shortlist changes');
  check('Advisor comparison changes 42 names but keeps the reviewed plan',
    (await copy('#lab-lead')).includes('21 out · 21 in') && (await copy('#lab')).includes('686,500') &&
    (await copy('.covered')).includes('33 open'));
  await load(await printUrl());
  check('Print retains the advisor comparison with the bank settings',
    (await copy('.kind')).includes('bank defaults with your title comparison') &&
    (await copy('#rpt')).includes('Personal Financial Advisors') && (await copy('#rpt')).includes('686,500'));
  await load('report.html');
  check('Sample report matches the opening comparison',
    (await copy('#rpt')).includes('New Accounts Clerks') && (await copy('#rpt')).includes('2 out · 2 in'));
  await load('index.html?job=J003&alt=13-2072.00');
  check('An explicit Loan Officers link still wins',await p.inputValue('#lab-alt')==='13-2072.00');
  await load('index.html#lab-section');
  const top=await p.locator('#lab-section').boundingBox();
  console.log('INFO cold mobile link, section top relative to viewport:',Math.round(top.y));
  await load('index.html?job=J019&alt=13-2061.00');
  const option=await copy('#lab-job option:checked');
  check('Compliance Analyst shows the $85,000 effect', (await copy('#lab')).includes('85,000'));
  check('No blanket no-change claims on screen', !/\bno change\b|jobs change nothing|jobs show no change under/i.test(option+' '+await copy('#lab p, #nerds')));
  await load(await printUrl());
  check('No blanket no-change claims in print', !/jobs change nothing|jobs show no change under/i.test(await copy('#rpt')));
  await load('index.html?job=J007&alt=13-2071.00');
  const b=H.decide(data,{}),a=H.decide(data,{}, {J007:'13-2071.00'});
  const alloc=r=>new Map(r.backfill.flatMap(x=>x.ids.map(id=>[id,x.job_id])));
  const after=alloc(a), moved=[...alloc(b)].filter(([id,j])=>after.has(id)&&after.get(id)!==j);
  const lab=await copy('#lab');
  check('Changed replacement destinations are acknowledged',moved.length===5 && !/nothing else changes|replacements are identical|not worth more review time/i.test(lab) && /\b5\b.{0,55}(reassign|replac|backfill|destination|switch|different|redirect|role)/i.test(lab),'reassigned='+moved.length);
  await load('index.html?release_cap_pct=5&ready_min=15&job=J003&alt=13-2052.00');
  const alt=H.decide(data,{release_cap_pct:5,ready_min:15},{J003:'13-2052.00'});
  check('Model allows 8 entrants',alt.answer.move===1 && alt.answer.train===7 && alt.answer.shortfall===90);
  const showsAlt=t=>/\b90\b/.test(t) && /\b8\b/.test(t) && !/no reading of a job title/i.test(t);
  check('Empty baseline still shows 8 entrants and gap 90',showsAlt(await copy('#lab')));
  await load(await printUrl());
  check('Print shows 8 entrants and gap 90',showsAlt(await copy('#rpt')));
  await load('index.html?hires_per_month=10');
  const hero=await copy('#hero');
  check('55 planned hires distinct from capacity of 180',/\b55\b/.test(hero) && (!/\b180\b/.test(hero) || /capacity|up to|could hire|at most/i.test(hero)));
  await load('index.html?seats=100&months=invalid');
  check('Invalid URL warns and avoids mixed settings',await p.locator('#errors,[role=alert]').evaluateAll(xs=>xs.some(x=>x.offsetHeight>0&&x.innerText.trim())) && !/100 more/.test(await copy('#hero')));
  reject=true;
  await load();
  check('Failed primary input hides results and disables print',!await p.locator('#hero .answer').isVisible() && !(await p.locator('#print-live').isVisible() && await p.getAttribute('#print-live','aria-disabled')!=='true'));
  const hireOnly=H.scenarios(data,{seats:11,months:5}).find(x=>x.release_cap_pct===0&&x.hire===11);
  check('11 hires over five months requires 2.20 per month',hireOnly?.hires_per_month===2.2,'shown='+hireOnly?.hires_per_month);
  check('No browser exceptions',exceptions.length===0,exceptions.join(' | '));
  console.log(total+' checks, '+failed+' failed');
  process.exitCode=failed?1:0;
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=2});
