// Local guest preview of the built site, with the same public sample handler as Vercel.
import {createServer} from 'node:http';
import {access,readFile,realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {extname,resolve,sep} from 'node:path';
import samples from './api/samples.js';
import deployment from './vercel.json' with {type:'json'};

const root=await realpath(fileURLToPath(new URL('./public/',import.meta.url)));
await access(resolve(root,'app.js'));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.md':'text/plain; charset=utf-8','.txt':'text/plain; charset=utf-8','.py':'text/plain; charset=utf-8'};
const port=Number(process.env.PORT ?? 4173);
const globalHeaders=deployment.headers.filter(rule=>rule.source==='/(.*)').flatMap(rule=>rule.headers);

const server=createServer(async(req,res)=>{
  for (const {key,value} of globalHeaders) res.setHeader(key,value);
  if (req.method!=='GET' && req.method!=='HEAD') {res.writeHead(405,{Allow:'GET, HEAD'});res.end();return;}
  try {
    const url=new URL(req.url,'http://localhost');
    if (url.pathname==='/api/config') {
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify({supabaseUrl:null,supabaseKey:null,runnerConfigured:false}));
      return;
    }
    if (url.pathname==='/api/samples') {
      req.query=Object.fromEntries(url.searchParams);
      res.status=code=>{res.statusCode=code;return res;};
      res.json=value=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value));};
      return samples(req,res);
    }
    const path=await realpath(resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname)));
    if (!path.startsWith(root+sep)) {res.writeHead(404);res.end();return;}
    const content=await readFile(path);
    res.writeHead(200,{'Content-Type':types[extname(path)]||'application/octet-stream','Cache-Control':'no-cache'});
    res.end(content);
  } catch {
    res.writeHead(404);res.end();
  }
});
server.listen(port,'127.0.0.1',()=>console.log('Research Lab 本机试学 http://127.0.0.1:'+server.address().port));
