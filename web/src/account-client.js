import {createClient as createSupabaseClient} from '@supabase/supabase-js';

export function createClient(url,key,options){
  const saveUrl=new URL(url.replace(/\/$/,'')+'/rest/v1/rpc/rl_save_workspace').href;
  const send=options?.global?.fetch || globalThis.fetch.bind(globalThis);
  function workspaceFetch(input,init){
    // Fetch limits in-flight keepalive bodies to 64 KiB per fetch group. Larger
    // workspaces use normal fetch and retain their unsynced local recovery copy.
    if(init?.method==='POST' && String(input)===saveUrl && typeof init.body==='string' &&
       init.body.length<65536 && new Blob([init.body]).size<65536){
      return send(input,{...init,keepalive:true});
    }
    return send(input,init);
  }
  return createSupabaseClient(url,key,{...options,global:{...options?.global,fetch:workspaceFetch}});
}
