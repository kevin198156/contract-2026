/* Validate generated GAS code against protocol-faithful in-memory Google service doubles. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm'),assert=require('node:assert/strict');
const {PNG}=require('pngjs'),{env,records,file}=require('./local-store');
const files=new Map(),props=new Map();let nextId=0,inject=false,created=0,locked=false;
const signed=b=>Array.from(b,n=>n>127?n-256:n);
const blob=b=>({getBytes:()=>signed(typeof b==='string'?Buffer.from(b):Buffer.from(b.map(n=>n&255)))});
const context=vm.createContext({console,Uint8Array,ArrayBuffer,Date,
 Utilities:{
  newBlob:blob,DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(_,b)=>signed(crypto.createHash('sha256').update(Buffer.from(b.map(n=>n&255))).digest()),
  base64Encode:b=>Buffer.from(b.map(n=>n&255)).toString('base64'),base64Decode:b=>signed(Buffer.from(b,'base64')),
  formatDate:d=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(d).replaceAll('-','/')
 },
 PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)||null,setProperty:(k,v)=>props.set(k,v),getProperties:()=>Object.fromEntries(props)})},
 ScriptApp:{getOAuthToken:()=> 'SIMULATED'},
 UrlFetchApp:{fetch:(url,opt)=>{
  assert.ok(url.startsWith('https://www.googleapis.com/drive/v3/files/'));
  assert.equal(opt.headers.Authorization,'Bearer SIMULATED');
  const id=url.match(/files\/([^?]+)/)[1],f=files.get(id),code=f?200:404;
  return {getResponseCode:()=>code,getContentText:()=>JSON.stringify(f?.metadata),getContent:()=>signed(f?.bytes||[])};
 }},
 Drive:{Files:{generateIds:()=>({ids:['generated-'+(++nextId)]}),create:(metadata,data)=>{
   const fid=metadata.id||('generated-'+(++nextId));
   if(files.has(fid))throw Error('409');
   if(inject&&metadata.name.endsWith('evidence.json')){inject=false;throw Error('simulated outage');}
   files.set(fid,{metadata:{shared:false,...metadata,id:fid,trashed:false},bytes:data?Buffer.from(data.getBytes().map(n=>n&255)):Buffer.alloc(0)});created++;
   return {id:fid};
 }}},
 LockService:{getScriptLock:()=>({tryLock:()=>{if(locked)return false;locked=true;return true;},releaseLock:()=>{locked=false;}})}
});
for(const n of ['PdfLib.gs','Core.gs','Mark.gs','Adapter.gs','TestSeed.gs'])vm.runInContext(fs.readFileSync(path.join(__dirname,'gas-build',n),'utf8'),context,{filename:n});
async function main(){
 for(const year of [116,117])files.set('configured-'+year,{metadata:{id:'configured-'+year,name:'test-'+year,parents:['test-parent'],mimeType:'application/vnd.google-apps.folder',shared:false,trashed:false},bytes:Buffer.alloc(0)});
 props.set('RISIGN_ARCHIVE',JSON.stringify({'NSTC:TEST:116':{id:'configured-116',parent:'test-parent'},'NSTC:TEST:117':{id:'configured-117',parent:'test-parent'}}));
 context.seedRecords_();assert.equal(context.status_().length,3);
 const read=id=>JSON.parse(fs.readFileSync(file('private/'+id+'.json'),'utf8'));
 const {token,code}=read('TEST-116-A'), a={token,code};
 const other=read('TEST-116-B');
 assert.equal((await context.rpc('load',{...a,code:''})).result.state,'code-required');
 assert.equal((await context.rpc('load',{...a,code:other.code})).ok,false);
 const doc=(await context.rpc('load',a)).result;assert.equal(doc.pages.length,5);
 const p=new PNG({width:640,height:200});for(let x=40;x<400;x++){const y=Math.round(94+40*Math.sin(x/29));for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){const idx=((y+i)*p.width+x+j)*4;p.data[idx]=20;p.data[idx+1]=40;p.data[idx+2]=80;p.data[idx+3]=255;}}
 const preview=await context.rpc('preview',{...a,sourceHash:doc.sourceHash,consent:true,signature:'data:image/png;base64,'+PNG.sync.write(p).toString('base64')});
 if(!preview.ok)throw Error(preview.message);
 inject=true;
 const submit={...a,sourceHash:doc.sourceHash,previewHash:preview.result.hash,confirm:true};
 assert.equal((await context.rpc('submit',submit)).ok,false);
 assert.equal((await context.rpc('submit',submit)).ok,true);
 const count=created;
 assert.equal((await context.rpc('submit',submit)).ok,true);
 assert.equal(created,count);
 const record=context.status_().find(r=>r.id==='TEST-116-A');
 assert.equal(record.receipt.storage,'GOOGLE_DRIVE_TEST');
 const pdfFolder=files.get(files.get(record.receipt.pdf).metadata.parents[0]).metadata;
 const auditFolder=files.get(files.get(record.receipt.audit).metadata.parents[0]).metadata;
 assert.equal(pdfFolder.name,'TEST-116-A_'+doc.name);
 assert.equal(pdfFolder.parents[0],'configured-116');
 assert.equal(auditFolder.name,'TEST-116-A');
 assert.equal(files.get(auditFolder.parents[0]).metadata.name,'_簽署佐證與系統紀錄');
 assert.equal(env.hash(files.get(record.receipt.pdf).bytes),preview.result.hash);
 assert.equal(files.get(record.receipt.pdf).metadata.name,doc.name+'_116年度勞動契約_已簽署.pdf');
 assert.throws(()=>context.gasStore_().folder(118),/not configured/);
 assert.equal(context.gasStore_().signedName({id:'TEST-116-A-R2',name:doc.name,year:116,folder:'configured-116'}),doc.name+'_116年度勞動契約_已簽署_補正_TEST-116-A-R2.pdf');
 assert.equal((await context.rpc('status_',{})).ok,false);
 assert.equal((await context.rpc('load',{token:read('TEST-117-A').token,code:read('TEST-117-A').code})).result.year,117);
 const b=context.gasStore_().records().find(r=>r.id==='TEST-116-B');b.codeRequired=false;context.gasStore_().save(b);
 const linkOnly={token:other.token,code:''};const linkDoc=await context.rpc('load',linkOnly);assert.equal(linkDoc.result.name,b.name);
 const linkPreview=await context.rpc('preview',{...linkOnly,sourceHash:linkDoc.result.sourceHash,consent:true,signature:'data:image/png;base64,'+PNG.sync.write(p).toString('base64')});assert.equal(linkPreview.ok,true);
 const linkSubmit={...linkOnly,sourceHash:linkDoc.result.sourceHash,previewHash:linkPreview.result.hash,confirm:true};
 const linkReceipt=await context.rpc('submit',linkSubmit);assert.equal(linkReceipt.ok,true);assert.deepEqual(linkReceipt,await context.rpc('submit',linkSubmit));
 const linkRecord=context.gasStore_().records().find(r=>r.id===b.id);assert.equal(JSON.parse(files.get(linkRecord.receipt.audit).bytes).authorization,'unique-link');
 console.log('PASS GAS bundle: 3 records, private RPC boundary, year folders, PDF suite, preallocated IDs, outage recovery and readback. Google services simulated.');
}
main().catch(e=>{console.error(e);process.exitCode=1});
