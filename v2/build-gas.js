const fs=require('node:fs'), path=require('node:path'),{createRequire}=require('node:module');
const {env,records,root}=require('./local-store');
const production=process.env.RISIGN_MODE==='PRODUCTION';
if(production&&!process.env.RISIGN_ROOT)throw Error('Production requires a separate controlled root.');
const output=path.join(production?root:__dirname,'gas-build');fs.mkdirSync(output,{recursive:true});
const clean=s=>s.replace(/^\uFEFF/,'');
const read=name=>clean(fs.readFileSync(path.join(__dirname,name),'utf8'));
const write=(name,content)=>fs.writeFileSync(path.join(output,name),content);
const modules=[],seen=new Map();
function bundle(filename){
 if(seen.has(filename))return seen.get(filename);
 const id=modules.length;seen.set(filename,id);modules.push('');
 let source=clean(fs.readFileSync(filename,'utf8'));
 if(filename.endsWith('.json'))source='module.exports='+source;
 else source=source.replace(/\brequire\((['"])([^'"]+)\1\)/g,(_,quote,request)=>{
   const resolved=createRequire(filename).resolve(request);
   if(!path.isAbsolute(resolved))throw Error('Unsupported dependency: '+request);
   return 'require('+bundle(resolved)+')';
 });
 modules[id]='function(module,exports,require){\n'+source+'\n}';return id;
}
const entry=bundle(require.resolve('pdf-lib'));
const lib='// PDF-lib and dependencies; generated from node packages. See THIRD_PARTY.txt.\n'+
 'var setTimeout = function(callback){callback();};\n'+
 'var clearTimeout = function(){};\n'+
 'var PDFLib=(function(){const modules=['+modules.join(',\n')+'];const cache={};function require(id){if(cache[id])return cache[id].exports;const m={exports:{}};cache[id]=m;modules[id](m,m.exports,require);return m.exports;}return require('+entry+');})();\n';
write('PdfLib.gs',lib);
write('Core.gs',read('core.js').replace('function signingService(', 'function signingService_(').split("if (typeof module")[0]);
write('Mark.gs',read('mark.js').replace('function markPdf(', 'function markPdf_(').split("if (typeof module")[0]);
write('Adapter.gs',read('gas-adapter.js'));
write('index.html',read('index.html'));
write('appsscript.json',read('appsscript.json'));
const notices=new Set();
for(const filename of seen.keys()){
 let directory=path.dirname(filename);
 while(!fs.existsSync(path.join(directory,'package.json'))&&directory!==path.dirname(directory))directory=path.dirname(directory);
 for(const name of fs.existsSync(directory)?fs.readdirSync(directory):[]){if(/^licen[sc]e|^copying/i.test(name)){const notice=path.join(directory,name);if(fs.statSync(notice).isFile())notices.add(notice);}}
}
write('THIRD_PARTY.txt',[...notices].map(p=>fs.readFileSync(p,'utf8')).join('\n\n'));
const seed=records().filter(r=>(r.synthetic ?? r.id.startsWith('TEST-'))===!production).map(r=>({
  synthetic:!production,id:r.id,project:r.project||'NSTC',year:r.year,version:r.version,name:r.name,
  expiresAt:r.expiresAt,tokenHash:r.tokenHash,codeHash:r.codeHash,codeRequired:r.codeRequired!==false,
  slots:r.slots,sourceHash:r.sourceHash,sourceBase64:env.encode(env.read(r.source)),
  pages:r.pages.map(p=>({hash:p.hash,base64:env.encode(env.read(p.file))}))
}));
write(production?'RecordSeed.gs':'TestSeed.gs','// Owner-only generated data, never commit.\nfunction seedRecords_(){\nconst seeds='+JSON.stringify(seed)+';\nseeds.forEach(importRecord_);\n}\n');
console.log('Apps Script bundle prepared: '+modules.length+' dependency modules, '+Math.round(lib.length/1024)+' KiB. Mode '+(production?'PRODUCTION':'TEST')+'.');
