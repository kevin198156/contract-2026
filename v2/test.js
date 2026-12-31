const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),{spawnSync,spawn}=require('node:child_process');
const {PNG}=require('pngjs');
const temp=fs.mkdtempSync(path.join(__dirname,'runtime','test-run-'));
process.env.RISIGN_ROOT=temp;
const {env,records,file,write}=require('./local-store');
const service=require('./core')(env);
const run=()=>{const c=spawnSync(process.execPath,[path.join(__dirname,'admin.js'),'demo'],{env:process.env,encoding:'utf8'});if(c.status!==0)throw Error(c.stderr);};
const creds=id=>{const p=JSON.parse(fs.readFileSync(file('private/'+id+'.json'),'utf8'));return {token:p.token,code:p.code};};
function image(variant=0){
 const p=new PNG({width:640,height:200});for(let x=40;x<460;x++){const y=Math.round(94+40*Math.sin(x/29+variant));for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){const idx=((y+i)*p.width+x+j)*4;p.data[idx]=20;p.data[idx+1]=40;p.data[idx+2]=80;p.data[idx+3]=255;}}
 return 'data:image/png;base64,'+PNG.sync.write(p).toString('base64');
}
const results=[];
function pass(s){results.push(s);console.log('PASS '+s);}
async function main(){
 run();const a=creds('TEST-116-A'),b=creds('TEST-116-B'),c=creds('TEST-117-A');
 const aData=service.load(a),bData=service.load(b),cData=service.load(c);
 assert.equal(aData.pages.length,5);assert.notEqual(aData.sourceHash,bData.sourceHash);assert.equal(cData.year,117);pass('116 and 117 configuration, distinct source PDFs and five pages');
 assert.throws(()=>service.load({...a,code:b.code}));assert.throws(()=>service.load({...a,id:'TEST-116-B'}));assert.throws(()=>service.load({token:'bad',code:'bad'}));
 assert.deepEqual(service.load({...a,code:''}),{state:'code-required'});
 await assert.rejects(service.preview({...a,sourceHash:bData.sourceHash,consent:true,signature:image()}));pass('authorization, forged fields and cross-person document hash rejected');
 await assert.rejects(service.preview({...a,sourceHash:aData.sourceHash,consent:false,signature:image()}));
 await assert.rejects(service.preview({...a,sourceHash:aData.sourceHash,consent:true,signature:'data:image/png;base64,AAAA'}));
 await assert.rejects(service.preview({...a,sourceHash:aData.sourceHash,consent:true,signature:'data:image/png;base64,'+PNG.sync.write(new PNG({width:640,height:200})).toString('base64')}));pass('consent and valid, nonblank signature enforced');
 const aPreview=await service.preview({...a,sourceHash:aData.sourceHash,consent:true,signature:image()});
 assert.equal(aPreview.hash,env.hash(env.decode(aPreview.pdf)));
 assert.equal((await service.preview({...a,sourceHash:aData.sourceHash,consent:true,signature:image()})).hash,aPreview.hash);
 assert.throws(()=>service.submit({...b,sourceHash:bData.sourceHash,previewHash:aPreview.hash,confirm:true}));
 assert.throws(()=>service.submit({...a,sourceHash:aData.sourceHash,previewHash:aPreview.hash,confirm:false}));
 pass('stable server preview, false confirmation and cross-person submission rejected');
 const request={...a,sourceHash:aData.sourceHash,previewHash:aPreview.hash,confirm:true};
 const originalPut=env.putOnce;let injected=false;
 env.putOnce=(folder,name,bytes,type)=>{if(name.endsWith('evidence.json')&&!injected){injected=true;throw Error('INJECTED FAILURE');}return originalPut(folder,name,bytes,type);};
 assert.throws(()=>service.submit(request),/INJECTED/);assert.equal(records().find(r=>r.id==='TEST-116-A').receipt,undefined);
 await assert.rejects(service.preview({...a,sourceHash:aData.sourceHash,consent:true,signature:image(1)}));
 env.putOnce=originalPut;
 const receipt=service.submit(request);assert.equal(receipt.state,'signed');assert.deepEqual(service.submit(request),receipt);
 const r=records().find(r=>r.id==='TEST-116-A');
 assert.equal(env.hash(env.read(r.receipt.pdf)),aPreview.hash);
 assert.equal(env.hash(env.read(r.receipt.audit)),r.receipt.auditHash);
 assert.equal(fs.readdirSync(file(r.folder)).filter(n=>n.endsWith('signed.pdf')).length,1);
 pass('storage partial failure, recovery, duplicate submission and actual local readback');
 const aPdf=file(r.receipt.pdf),aOrig=file(r.source);
 const compare=spawnSync('python',['-c','import sys,fitz\na,b=map(fitz.open,sys.argv[1:3])\nassert len(a)==len(b)==5\nfor i in range(5):\n x,y=a[i],b[i]\n if i<3: assert x.get_pixmap().samples==y.get_pixmap().samples\n else:\n  assert len(y.get_images())>len(x.get_images())\n  assert all(t in y.get_text() for t in ["Company signature","Employee signature","Company date"])\n  assert sys.argv[3] in y.get_text()\n  y.get_pixmap(matrix=fitz.Matrix(1.5,1.5)).save(sys.argv[4]+str(i+1)+".png")',aOrig,aPdf,aPreview.date, path.join(temp,'signed-page-')],{encoding:'utf8'});
 assert.equal(compare.status,0,compare.stderr);
 pass('five-page original preserved visually on pages 1–3; both signature images and dates present on pages 4–5');
 const old=env.read(records().find(x=>x.id==='TEST-116-B').source);
 const rb=records().find(x=>x.id==='TEST-116-B');write(rb.source,Buffer.from('tampered'));assert.throws(()=>service.load(b),/完整性/);write(rb.source,old);
 const oldest=rb.expiresAt;rb.expiresAt=new Date(Date.now()-1000).toISOString();env.save(rb);assert.throws(()=>service.load(b));rb.expiresAt=oldest;rb.revoked=true;env.save(rb);assert.throws(()=>service.load(b));rb.revoked=false;env.save(rb);
 for(let i=0;i<5;i++)assert.throws(()=>service.load({...b,code:'000000000000'}));assert.throws(()=>service.load(b),/暫停/);
 pass('tampered source, expiration, revocation, persistent verification lockout');
 rb.lockedUntil=0;rb.codeRequired=false;env.save(rb);
 const linkOnly={token:b.token,code:''};assert.equal(service.load(linkOnly).sourceHash,bData.sourceHash);
 await assert.rejects(service.preview({...linkOnly,sourceHash:cData.sourceHash,consent:true,signature:image()}));
 rb.revoked=true;env.save(rb);assert.throws(()=>service.load(linkOnly));rb.revoked=false;env.save(rb);
 const linkPreview=await service.preview({...linkOnly,sourceHash:bData.sourceHash,consent:true,signature:image()});
 const linkSubmit={...linkOnly,sourceHash:bData.sourceHash,previewHash:linkPreview.hash,confirm:true};
 const linkReceipt=service.submit(linkSubmit);assert.deepEqual(service.submit(linkSubmit),linkReceipt);
 const linkRecord=records().find(x=>x.id===rb.id);assert.equal(JSON.parse(env.read(linkRecord.receipt.audit)).authorization,'unique-link');
 pass('optional code, token-only isolation, revocation, signing and accurate evidence');
 const server=spawn(process.execPath,[path.join(__dirname,'server.js')],{env:{...process.env,PORT:'8766'},stdio:'pipe'});
 try{
  await new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('error',reject);server.once('exit',()=>reject(Error('server exit')));});
  const {chromium}=require('playwright');
  let browser;try{browser=await chromium.launch({headless:true});}catch{browser=await chromium.launch({channel:'chrome',headless:true});}
  try{
   const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0 Mobile Safari/537.36 Line/14.21.1'});
   const page=await context.newPage();await page.goto('http://127.0.0.1:8766/#token='+c.token);
   await page.locator('#code').waitFor({state:'visible'});
   await page.locator('#code').fill(c.code);await page.locator('#open').click();
   await page.locator('#sign').waitFor({state:'visible'});assert.equal(await page.locator('#pages .page').count(),5);
   await page.locator('#consent').check();await page.locator('#pad').scrollIntoViewIfNeeded();
   const box=await page.locator('#pad').boundingBox();
   const cdp=await context.newCDPSession(page);
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:Math.round(box.x+20),y:Math.round(box.y+20),id:0}]});
   for(let s=1;s<=6;s++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:Math.round(box.x+20+s*22),y:Math.round(box.y+20+s*8),id:0}]});
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   assert.ok(await page.evaluate(()=>[...document.getElementById('pad').getContext('2d').getImageData(0,0,640,200).data].some((v,i)=>i%4===3&&v>0)));
   await page.locator('#clear').click();
   assert.equal(await page.evaluate(()=>[...document.getElementById('pad').getContext('2d').getImageData(0,0,640,200).data].some((v,i)=>i%4===3&&v>0)),false);
   await page.mouse.move(box.x+20,box.y+50);await page.mouse.down();for(let x=21;x<box.width-20;x+=4)await page.mouse.move(box.x+x,box.y+50+20*Math.sin(x/12));await page.mouse.up();
   await page.locator('#preview').click();await page.locator('#review').waitFor({state:'visible'});
   assert.equal(await page.locator('#markedPages .overlay').count(),2);assert.equal(await page.locator('#markedPages .date').count(),6);
   await page.screenshot({path:path.join(temp,'mobile-review.png'),fullPage:true});
   await page.locator('#confirm').check();await page.locator('#submit').click();await page.locator('#done').waitFor({state:'visible'});
   assert.match(await page.locator('#receipt').innerText(),/LOCAL_TEST/);
   assert.match(await page.locator('#signedDownload').getAttribute('href'),/^blob:/);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
   pass('mobile viewport and LINE-like user agent browser flow, actual receipt shown (emulation only)');
   const linkPage=await context.newPage();await linkPage.goto('http://127.0.0.1:8766/#token='+b.token);
   await linkPage.locator('#done').waitFor({state:'visible'});assert.match(await linkPage.locator('#receipt').innerText(),/LOCAL_TEST/);assert.match(await linkPage.locator('#signedDownload').getAttribute('href'),/^blob:/);assert.equal(await linkPage.locator('#login').isVisible(),false);
   pass('token-only mobile URL opens automatically and recovers signed receipt');
   const embedded=await browser.newPage({viewport:{width:488,height:844}});
   await embedded.addInitScript(()=>{window.google={script:{url:{getLocation:cb=>cb({hash:location.hash})}}};});
   await embedded.goto('http://127.0.0.1:8766/');
   const main=await embedded.locator('main').boundingBox();
   assert.ok(main.width<=360&&main.x+main.width<=390);
   assert.ok((await embedded.locator('#code').boundingBox()).x+(await embedded.locator('#code').boundingBox()).width<=390);
   pass('oversized Apps Script inner frame keeps the complete form within a narrow visible viewport');
   await browser.close();
  }finally{await browser.close();}
 }finally{server.kill();}
 fs.writeFileSync(path.join(temp,'test-results.json'),JSON.stringify({results,root:temp},null,2));
 console.log('Evidence directory: '+temp);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
