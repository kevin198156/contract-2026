const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const {PDFDocument,StandardFonts,rgb}=require('pdf-lib');
const {env,root,records,file,write,safe}=require('./local-store');
const newToken=()=>crypto.randomBytes(32).toString('base64url');
const newCode=()=>crypto.randomBytes(8).toString('hex').slice(0,12).toUpperCase();
const demoSlots=[{page:4,pageSize:[595.32,841.92],signature:[340,320,110,30],date:[410,287,90,14]},{page:5,pageSize:[595.32,841.92],signature:[340,286,110,30],date:[410,253,90,14]}];
const segmentedSlots=demoSlots.map(s=>({...s,dateFields:[[410,s.date[1],20,14],[440,s.date[1],20,14],[470,s.date[1],20,14]]}));
async function synthetic(year,name,rate,slots){
 const d=await PDFDocument.create(),font=await d.embedFont(StandardFonts.Helvetica);
 for(let i=1;i<=5;i++){
  const p=d.addPage([595.32,841.92]);const line=(text,x,y,size=14)=>p.drawText(text,{x,y,font,size,color:rgb(.1,.15,.13)});
  line('SYNTHETIC TEST CONTRACT - NOT FOR SIGNATURE',50,785,12);line('Year '+year+' | '+name+' | Test version',50,745,20);line('Page '+i+' / 5',50,700);
  line(i===5?'TEST SALARY APPENDIX: 300 + '+(rate-300)+' = '+rate:'TEST MAIN CONTRACT - fictional content only',50,650);
  for(let j=0;j<7;j++)line('Sample readable text for electronic signing acceptance testing.',50,610-j*26,12);
  if(i>=4){const s=slots[i-4];const y=s.signature[1];line('Company signature',60,y+24);line('Employee signature',310,y+38);p.drawLine({start:{x:60,y},end:{x:245,y}});p.drawLine({start:{x:340,y},end:{x:450,y}});line('Company date: __________',60,s.date[1]);line('Employee date:',310,s.date[1]);if(s.dateFields){line('-',432,s.date[1],12);line('-',462,s.date[1],12);}}
 }
 return Buffer.from(await d.save());
}
function render(pdf, dest){
 fs.mkdirSync(dest,{recursive:true});
 const result=spawnSync('python',['-c','import fitz,sys,pathlib\nd=fitz.open(sys.argv[1])\nfor i,p in enumerate(d):\n p.get_pixmap(matrix=fitz.Matrix(1.45,1.45),alpha=False).save(str(pathlib.Path(sys.argv[2])/f"page-{i+1}.png"))',pdf,dest],{encoding:'utf8'});
 if(result.status!==0)throw Error('Render failed: '+result.stderr);
}
async function add(c){
 if(!/^\d{3}$/.test(String(c.year))||!c.name||!c.version||!Number.isFinite(Date.parse(c.expiresAt))||Date.parse(c.expiresAt)<=Date.now())throw Error('Invalid annual settings');
 const production = process.env.RISIGN_MODE === 'PRODUCTION';
 if(c.synthetic!==!production || (production&&!process.env.RISIGN_ROOT))throw Error('Import mode mismatch. Production requires a separate controlled root and explicit approval.');
 const id=safe(c.id), folder='annual-'+safe(String(c.year)), source='source/'+id+'/original.pdf';
 if(records().some(r=>r.id===id))throw Error('Record already exists');
 const bytes=fs.readFileSync(c.pdf), doc=await PDFDocument.load(bytes);
 if(c.slots.length!==2||new Set(c.slots.map(s=>s.page)).size!==2)throw Error('Invalid signing slots');
 for(const s of c.slots){
  if(!Number.isInteger(s.page)||s.page<1||s.page>doc.getPageCount()||!s.pageSize)throw Error('Invalid signing page');
  const page=doc.getPage(s.page-1),{width,height}=page.getSize(),dates=s.dateFields||[s.date];
  if(page.getRotation().angle!==0||Math.abs(width-s.pageSize[0])>1||Math.abs(height-s.pageSize[1])>1||![1,3].includes(dates.length))throw Error('PDF layout mismatch');
  for(const b of [s.signature,...dates])if(!Array.isArray(b)||b.length!==4||b.some(x=>!Number.isFinite(x)||x<0)||b[2]<=0||b[3]<=0||b[0]+b[2]>width||b[1]+b[3]>height)throw Error('Invalid signing box');
 }
 write(source,bytes);render(file(source),file('source/'+id));
 const pages=Array.from({length:doc.getPageCount()},(_,i)=>{const f='source/'+id+'/page-'+(i+1)+'.png';return {file:f,hash:env.hash(env.read(f))};});
 const token=newToken(),code=newCode();
 const r={id,project:c.project||'NSTC',synthetic:c.synthetic,year:c.year,name:c.name,version:c.version,expiresAt:c.expiresAt,revoked:false,tokenHash:env.hash(token),codeHash:env.hash(token+':'+code),codeRequired:c.codeRequired!==false,folder,source,sourceHash:env.hash(bytes),pages,slots:c.slots};
 env.save(r);
 write('private/'+id+'.json',JSON.stringify({id,url:'http://127.0.0.1:8765/#token='+token,token,code},null,2));
 return id;
}
async function main(){
 const [action,arg]=process.argv.slice(2);
 if(action==='demo'){
  for(const c of [{year:116,id:'TEST-116-A',name:'TEST Teacher A',rate:625},{year:116,id:'TEST-116-B',name:'TEST Teacher B',rate:650},{year:117,id:'TEST-117-A',name:'TEST Teacher C',rate:675}]){
   if(records().some(r=>r.id===c.id))continue;
   const slots=c.year===117?segmentedSlots:demoSlots;
   const pdf='fixtures/'+c.id+'.pdf';write(pdf,await synthetic(c.year,c.name,c.rate,slots));
   await add({...c,pdf:file(pdf),version:'TEST-V'+c.year,expiresAt:new Date(Date.now()+72*3600000).toISOString(),slots,synthetic:true});
  }
  console.log('Synthetic records prepared. Open runtime/private/*.json locally for test links and codes.');
 }else if(action==='add'){console.log(await add(JSON.parse(fs.readFileSync(arg,'utf8'))));}
 else if(action==='status')console.table(records().map(r=>({id:r.id,year:r.year,version:r.version,expires:r.expiresAt,state:r.receipt?'signed':r.revoked?'revoked':r.pending?.submittedAt?'retry pending':r.pending?'preview':'ready',pdf:r.receipt?.pdf||''})));
 else if(action==='revoke'){const r=records().find(r=>r.id===arg);if(!r)throw Error('Unknown record');r.revoked=true;env.save(r);}
 else throw Error('Use demo, add CONFIG, status, or revoke ID');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
