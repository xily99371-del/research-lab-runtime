import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState, merge3, normalize, readBackup, workspaceBytes, WORKSPACE_BYTES_LIMIT} from '../src/state.js';

test('resolving a stale workspace version chooses only conflicting fields',()=>{
  const base = emptyState();
  base.drafts.editor = 'baseline';
  base.papers = [{id:'p',title:'paper',note:'before'}];
  const local = structuredClone(base), cloud = structuredClone(base);
  local.drafts.editor = 'local draft'; cloud.drafts.editor = 'remote draft';
  local.progress.u39 = {learning:{observed:'radius 4.2',review:'local'}};
  cloud.progress.u39 = {learning:{limitations:'centre fixed',review:'remote'}};
  local.papers[0].note = 'local note'; cloud.papers[0].venue = 'conference';
  cloud.weeks.push({id:'w',title:'new from another device'});
  for (const side of ['local','remote']) {
    const {value,conflicts} = merge3(base,local,cloud,side);
    assert.deepEqual(new Set(conflicts),new Set(['workspace.progress.u39.learning.review','workspace.drafts.editor']));
    assert.equal(value.drafts.editor,side==='local'?'local draft':'remote draft');
    assert.deepEqual(value.progress.u39.learning,{observed:'radius 4.2',limitations:'centre fixed',review:side});
    assert.deepEqual(value.papers,[{id:'p',title:'paper',note:'local note',venue:'conference'}]);
    assert.deepEqual(value.weeks,cloud.weeks);
  }
});

test('a deletion conflict honors the selected side and preserves unrelated additions',()=>{
  const base={papers:[{id:'p',note:'baseline'}]}, local={papers:[]};
  const cloud={papers:[{id:'p',note:'revised'},{id:'q',note:'new'}]};
  assert.deepEqual(merge3(base,local,cloud).value.papers,[cloud.papers[1]]);
  assert.deepEqual(merge3(base,local,cloud,'remote').value,cloud);
  // Ambiguous duplicate legacy IDs must not be collapsed by building a map.
  const duplicated={papers:[{id:'p',note:1},{id:'p',note:2}]};
  assert.deepEqual(merge3(base,duplicated,cloud).value,duplicated);
});

test('legacy raw and wrapped backups preserve large record counts and extra workspace sections',()=>{
  const workspace={progress:{u1:{note:'旧笔记'}},papers:Array.from({length:2040},(_,i)=>({id:String(i)})),archive:{entry:'旧格式'}};
  for (const input of [workspace,{version:4,data:workspace}]) {
    const loaded=readBackup(JSON.stringify(input));
    assert.equal(loaded.papers.length,2040);
    assert.equal(normalize(loaded).papers.at(-1).id,'2039');
    assert.deepEqual(loaded.archive,workspace.archive);
    assert.deepEqual(loaded.progress,workspace.progress);
  }
  assert.throws(()=>readBackup(JSON.stringify({...workspace,papers:[{id:'ok'},'invalid']})),/papers/);
});

test('capacity is measured on the normalized payload using PostgreSQL JSONB UTF-8 formatting',()=>{
  const value={a:['研究,:"',1e-7,2e21],b:{}};
  const pgText='{"a": ["研究,:\\"", 0.0000001, 2000000000000000000000], "b": {}}';
  assert.equal(workspaceBytes(value),Buffer.byteLength(pgText));
  const payload=emptyState();
  payload.drafts.x='';
  payload.drafts.x='a'.repeat(WORKSPACE_BYTES_LIMIT-workspaceBytes(payload));
  assert.equal(workspaceBytes(payload),WORKSPACE_BYTES_LIMIT);
  assert.equal(readBackup(JSON.stringify({version:4,data:payload})).drafts.x.length,payload.drafts.x.length);
  payload.drafts.x+='研';
  assert.throws(()=>readBackup(JSON.stringify(payload)),/2,000,000/);
});
