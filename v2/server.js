const http=require('node:http'), fs=require('node:fs'),path=require('node:path');
if(process.env.RISIGN_MODE==='PRODUCTION')throw Error('The local web server is for synthetic testing only.');
const service=require('./core')(require('./local-store').env);
const port=Number(process.env.PORT||8765);
let queue=Promise.resolve();
const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; frame-src blob:; connect-src 'self'; base-uri 'none'; form-action 'none'");
  if(req.method==='GET'&&req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(fs.readFileSync(path.join(__dirname,'index.html')));}
  const action=req.url.slice(5);
  if(req.method!=='POST'||!req.url.startsWith('/api/')||!['load','preview','submit'].includes(action)){res.statusCode=404;return res.end();}
  res.setHeader('Content-Type','application/json; charset=utf-8');
  try{
    if(!String(req.headers['content-type']).startsWith('application/json'))throw Error('請求格式不正確');
    let body='',length=0;for await(const chunk of req){length+=chunk.length;if(length>1000000)throw Error('請求過大');body+=chunk;}
    const payload=JSON.parse(body);
    const operation=queue.then(()=>service[action](payload));
    queue=operation.catch(()=>{});
    const result=await operation;
    res.end(JSON.stringify({ok:true,result}));
  }catch(e){res.statusCode=400;const message=String(e.message||'');res.end(JSON.stringify({ok:false,message:/[\u3400-\u9fff]/.test(message)?message:'無法完成操作，請稍後重試或聯絡公司'}));}
});
server.listen(port,'127.0.0.1',()=>console.log('Test server http://127.0.0.1:'+port));
