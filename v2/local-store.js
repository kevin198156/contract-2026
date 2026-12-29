const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const PDFLib=require('pdf-lib');
const mark=require('./mark');
const root=path.resolve(process.env.RISIGN_ROOT || path.join(__dirname,'runtime'));
const state=path.join(root,'state');
const hash=v=>crypto.createHash('sha256').update(typeof v==='string'?v:Buffer.from(v)).digest('hex');
function safe(id){if(!/^[a-zA-Z0-9._-]+$/.test(id)||id==='.'||id==='..')throw Error('Invalid id');return id;}
function file(id){return path.join(root,...id.split('/').map(safe));}
function write(id, value){const target=file(id);fs.mkdirSync(path.dirname(target),{recursive:true});const temp=target+'.tmp-'+crypto.randomUUID();fs.writeFileSync(temp,value);fs.renameSync(temp,target);}
function records(){return fs.existsSync(state)?fs.readdirSync(state).filter(n=>n.endsWith('.json')).map(n=>JSON.parse(fs.readFileSync(path.join(state,n),'utf8'))):[];}
const env={
  storageKind:'LOCAL_TEST', now:()=>Date.now(), date:date=>{const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(date));const m=Object.fromEntries(parts.map(x=>[x.type,x.value]));return (Number(m.year)-1911)+'/'+m.month+'/'+m.day;},
  hash, equal:(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b)),
  find:key=>records().find(r=>r.tokenHash===key),
  save:r=>write('state/'+safe(r.id)+'.json',JSON.stringify(r,null,2)),
  read:id=>fs.readFileSync(file(id)), encode:b=>Buffer.from(b).toString('base64'), decode:b=>Buffer.from(b,'base64'), utf8:s=>Buffer.from(s),
  putOnce:(folder,name,bytes)=>{const id=folder+'/'+name;const target=file(id);if(fs.existsSync(target)){if(hash(fs.readFileSync(target))!==hash(bytes))throw Error('Storage conflict');}else write(id,bytes);return id;},
  mark:(original,signature,slots,date)=>mark(PDFLib,original,signature,slots,date)
};
module.exports={env,root,records,file,write,safe};
