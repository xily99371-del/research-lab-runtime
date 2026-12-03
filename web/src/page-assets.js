// The build supplies same-origin URLs for independently bundled, versioned modules.
const urls=__PAGE_ASSETS__;
const requests=new Map();
const failures=new Map();
export const loadedAssets=new Map();
export function repeatedlyFailed(name) {return (failures.get(name) || 0)>1;}

function loadStylesheet(url) {
  return new Promise((resolve,reject)=>{
    const link=document.createElement('link');
    link.rel='stylesheet';
    link.href=url;
    link.onload=()=>resolve(link);
    link.onerror=()=>{link.remove();reject(new Error('公式样式加载失败'));};
    document.head.append(link);
  });
}
export function loadAsset(name) {
  if (requests.has(name)) return requests.get(name);
  const attempt=failures.get(name) || 0;
  // Browsers remember failed ESM fetches by URL for the life of this document.
  const url=urls[name]+(attempt?'?retry='+attempt:'');
  const request=(name==='math-style' ? loadStylesheet(url) : import(url)).then(value=>{
    loadedAssets.set(name,value);
    failures.delete(name);
    return value;
  }).catch(error=>{
    requests.delete(name);
    failures.set(name,attempt+1);
    throw error;
  });
  requests.set(name,request);
  return request;
}
