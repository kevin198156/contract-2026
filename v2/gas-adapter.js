/* Apps Script adapter. Only rpc and doGet are exposed to the signer. */
function doGet(){
  return HtmlService.createHtmlOutputFromFile('index').setTitle('睿思電子簽約').addMetaTag('viewport','width=device-width,initial-scale=1');
}
async function rpc(action,payload){
  if(!['load','preview','submit'].includes(action))return {ok:false,message:'請求格式不正確'};
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(20000))return {ok:false,message:'系統忙碌，請稍後重試'};
  try{return {ok:true,result:await signingService_(gasStore_())[action](payload)};}
  catch(e){const message=String(e.message||'');return {ok:false,message:/[\u3400-\u9fff]/.test(message)?message:'無法完成操作，請稍後重試或聯絡公司'};}
  finally{lock.releaseLock();}
}
function gasStore_(){
  const props=PropertiesService.getScriptProperties();
  const mode=props.getProperty('RISIGN_MODE')==='PRODUCTION'?'PRODUCTION':'TEST';
  const utf8=s=>new Uint8Array(Utilities.newBlob(s).getBytes().map(x=>x&255));
  const signed=b=>Array.from(b,n=>n>127?n-256:n);
  const hash=v=>Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,signed(typeof v==='string'?utf8(v):v)).map(n=>(n&255).toString(16).padStart(2,'0')).join('');
  const equal=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;};
  const request=(id,media)=>{
    if(!/^[a-zA-Z0-9_-]+$/.test(id))throw Error('Invalid file id');
    const query=media?'alt=media':'fields=id,name,parents,mimeType,trashed,shared';
    const response=UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/'+id+'?'+query,{headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true});
    if(response.getResponseCode()===404&&!media)return null;
    if(response.getResponseCode()!==200)throw Error('Drive read failed');
    return media?new Uint8Array(response.getContent().map(x=>x&255)):JSON.parse(response.getContentText());
  };
  const reserve=(key)=>{const prop='file:'+hash(key);let id=props.getProperty(prop);if(!id){id=Drive.Files.generateIds({count:1,space:'drive'}).ids[0];props.setProperty(prop,id);}return id;};
  const records=()=>Object.entries(props.getProperties()).filter(([k])=>k.startsWith('record:')).map(([,v])=>JSON.parse(v));
  const ensureFolder=(parentId,name)=>{
    const key='sub:'+hash(parentId+'/'+name);
    let id=props.getProperty(key);
    if(id){const actual=request(id,false);if(actual&&!actual.trashed&&actual.shared===false&&actual.mimeType==='application/vnd.google-apps.folder'&&actual.parents?.includes(parentId))return id;}
    const created=Drive.Files.create({name,parents:[parentId],mimeType:'application/vnd.google-apps.folder'},null,{fields:'id'});
    props.setProperty(key,created.id);return created.id;
  };
  const routeFolder=(folder,name)=>{
    const m=name.match(/^([A-Z0-9-]+)-(?:preview-[a-f0-9]+\.pdf|evidence\.json)$/);
    if(m)return ensureFolder(ensureFolder(folder,'_簽署佐證與系統紀錄'),m[1]);
    if(!/-original\.pdf$/.test(name)&&!/-page-\d+\.png$/.test(name)&&/\.pdf$/.test(name)){
      const r=records().find(x=>x.pending?.signedName===name||name.startsWith(x.name.trim()+'_'+x.year+'年度勞動契約'));
      if(r){const n=r.id.match(/-(\d+)$/);return ensureFolder(folder,(n?n[1]:r.id)+'_'+r.name.trim());}
    }
    return folder;
  };
  function putOnce(folder,name,bytes,type){
    if(!Object.values(archive()).some(target=>target.id===folder))throw Error('Archive target not configured');
    checkFolder(Object.values(archive()).find(target=>target.id===folder));
    const targetFolder=routeFolder(folder,name);
    const id=reserve(targetFolder+'/'+name), before=request(id,false);
    if(!before){
      try{Drive.Files.create({id,name,parents:[targetFolder],mimeType:type},Utilities.newBlob(signed(bytes),type,name),{fields:'id'});}
      catch(e){if(!request(id,false))throw e;}
    }
    const after=request(id,false);
    if(!after||after.trashed||after.name!==name||after.mimeType!==type||!after.parents.includes(targetFolder)||!equal(hash(request(id,true)),hash(bytes)))throw Error('Drive storage verification failed');
    return id;
  }
  function archive(){return JSON.parse(props.getProperty('RISIGN_ARCHIVE')||'{}');}
  function checkFolder(target){
    if(!target||!target.id||!target.parent)throw Error('Archive target not configured');
    const actual=request(target.id,false);
    if(!actual||actual.trashed||actual.shared!==false||actual.mimeType!=='application/vnd.google-apps.folder'||!actual.parents?.includes(target.parent))throw Error('Archive folder access or location verification failed');
    return target.id;
  }
  function folder(year,project='NSTC'){
    if(!/^\d{3}$/.test(String(year))||!/^[A-Z0-9_-]+$/.test(project))throw Error('Invalid project or year');
    return checkFolder(archive()[project+':'+mode+':'+year]);
  }
  function signedName(r){
    if(typeof r.name!=='string'||!r.name.trim()||/[\\/:*?"<>|\x00-\x1f]/.test(r.name))throw Error('Invalid contract name');
    if(folder(r.year,r.project||'NSTC')!==r.folder)throw Error('Archive mismatch');
    const base=r.name.trim()+'_'+r.year+'年度勞動契約_已簽署';
    const earlier=Object.entries(props.getProperties()).filter(([k])=>k.startsWith('record:')).map(([,v])=>JSON.parse(v)).some(x=>x.id!==r.id&&x.folder===r.folder&&x.name===r.name&&(x.receipt||x.pending?.submittedAt));
    return base+(earlier?'_補正_'+r.id:'')+'.pdf';
  }
  return {mode, storageKind:mode==='TEST'?'GOOGLE_DRIVE_TEST':'GOOGLE_DRIVE', now:()=>Date.now(), date:s=>{
      const parts=Utilities.formatDate(new Date(s),'Asia/Taipei','yyyy/MM/dd').split('/');return (Number(parts[0])-1911)+'/'+parts[1]+'/'+parts[2];
    }, hash,equal,utf8,encode:b=>Utilities.base64Encode(signed(b)),decode:s=>new Uint8Array(Utilities.base64Decode(s).map(x=>x&255)),
    find:key=>{const raw=props.getProperty('record:'+key);return raw?JSON.parse(raw):null;},save:r=>props.setProperty('record:'+r.tokenHash,JSON.stringify(r)),
    read:id=>request(id,true),putOnce,folder,signedName,records,
    mark:(original,signature,slots,date)=>markPdf_(PDFLib,original,signature,slots,date)
  };
}
/* Private editor-only import. Owner must use a separate project for production. */
function importRecord_(seed){
  const env=gasStore_();
  if(seed.synthetic!==(env.mode==='TEST')||(env.mode==='TEST'&&!/^TEST-/.test(seed.id)))throw Error('Import mode mismatch');
  const existing=env.records().find(r=>r.id===seed.id||r.tokenHash===seed.tokenHash);
  if(existing){
    if(existing.id===seed.id&&existing.tokenHash===seed.tokenHash&&existing.sourceHash===seed.sourceHash&&existing.codeHash===seed.codeHash&&existing.version===seed.version)return;
    throw Error('Record already exists');
  }
  const folder=env.folder(seed.year,seed.project||'NSTC'),sourceBytes=env.decode(seed.sourceBase64);
  if(env.hash(sourceBytes)!==seed.sourceHash)throw Error('Source mismatch');
  const source=env.putOnce(folder,seed.id+'-original.pdf',sourceBytes,'application/pdf');
  const pages=seed.pages.map((p,i)=>{
    const bytes=env.decode(p.base64);if(env.hash(bytes)!==p.hash)throw Error('Page mismatch');
    return {file:env.putOnce(folder,seed.id+'-page-'+(i+1)+'.png',bytes,'image/png'),hash:p.hash};});
  const record={id:seed.id,project:seed.project||'NSTC',synthetic:seed.synthetic,year:seed.year,version:seed.version,name:seed.name,expiresAt:seed.expiresAt,tokenHash:seed.tokenHash,
    codeHash:seed.codeHash,codeRequired:seed.codeRequired!==false,sourceHash:seed.sourceHash,slots:seed.slots,folder,source,pages,revoked:false};
  env.save(record);
}
function status_(){const result=gasStore_().records().map(r=>({id:r.id,year:r.year,version:r.version,revoked:r.revoked,receipt:r.receipt||null}));console.log(JSON.stringify(result));return result;}
function revoke_(id){const env=gasStore_();const r=env.records().find(x=>x.id===id);if(!r)throw Error('Unknown record');r.revoked=true;env.save(r);}
