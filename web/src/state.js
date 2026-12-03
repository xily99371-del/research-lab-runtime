export function emptyState() {
  return {progress:{}, drafts:{}, research:[], papers:[], weeks:[], attempts:[], mentors:[], projects:[]};
}

const maps = ['progress','drafts'];
const lists = ['research','papers','weeks','attempts','mentors','projects'];
const safeKey = key => !['__proto__','constructor','prototype'].includes(key);
const isRecord = value => value !== null && typeof value==='object' && !Array.isArray(value);

export function normalize(value) {
  const out = emptyState();
  if (!isRecord(value)) return out;
  for (const [key, section] of Object.entries(value)) {
    if (!safeKey(key)) continue;
    if (maps.includes(key)) {
      if (isRecord(section)) out[key] = Object.fromEntries(Object.entries(section).filter(([id])=>safeKey(id)));
    } else if (lists.includes(key)) {
      if (Array.isArray(section)) out[key] = section.filter(isRecord);
    } else {
      out[key] = section;
    }
  }
  return out;
}

// rl_save_workspace checks octet_length(payload::text). PostgreSQL inserts a
// space after separators and spells exponential JSON numbers out in decimal.
export const WORKSPACE_BYTES_LIMIT = 2_000_000;

export function workspaceBytes(value) {
  let extra = 0;
  const json = JSON.stringify(value, (_key, part)=>{
    if (Array.isArray(part)) extra += Math.max(0,part.length-1);
    else if (isRecord(part)) {
      const count = Object.keys(part).filter(key=>part[key]!==undefined).length;
      extra += count + Math.max(0,count-1);
    } else if (typeof part==='number') {
      const number = String(Math.abs(part));
      if (number.includes('e')) {
        const [coefficient, exponent] = number.split('e');
        const digits = coefficient.replace('.','').length;
        const decimalAt = 1 + Number(exponent);
        // JS uses exponent notation below 1e-6 or at/above 1e21.
        const length = decimalAt<=0 ? 2-decimalAt+digits : decimalAt;
        extra += length-number.length;
      }
    }
    return part;
  });
  return new TextEncoder().encode(json).length + extra;
}

export function assertWorkspaceFits(value) {
  const bytes = workspaceBytes(value);
  if (bytes>WORKSPACE_BYTES_LIMIT) {
    throw Error('工作区需要 '+bytes.toLocaleString('zh-CN')+' 字节，超过云端 2,000,000 字节上限。可先导出工作区，再缩短草稿或记录。');
  }
}

export function readBackup(text) {
  const parsed = JSON.parse(text, (key,value)=>{
    if (!safeKey(key) || (typeof value==='number' && !Number.isFinite(value))) {
      throw Error('备份含有无法保存的字段或数值。');
    }
    return value;
  });
  const value = parsed?.data ?? parsed;
  if (!isRecord(value) || !isRecord(value.progress) || !Array.isArray(value.papers)) {
    throw Error('无法识别此学习工作区备份。');
  }
  for (const key of maps) {
    if (Object.hasOwn(value,key) && !isRecord(value[key])) throw Error('备份中的 '+key+' 应为对象。');
  }
  for (const key of lists) {
    if (Object.hasOwn(value,key) && !(Array.isArray(value[key]) && value[key].every(isRecord))) {
      throw Error('备份中的 '+key+' 应为记录列表。');
    }
  }
  const workspace = normalize(value);
  assertWorkspaceFits(workspace);
  return workspace;
}

const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
const own = (record,key) => record && Object.hasOwn(record,key) ? record[key] : undefined;

function keyedList(value) {
  if (!Array.isArray(value)) return false;
  const ids = new Set();
  for (const item of value) {
    if (!isRecord(item) || typeof item.id!=='string' || !safeKey(item.id) || ids.has(item.id)) return false;
    ids.add(item.id);
  }
  return true;
}

export function merge3(base,local,remote,prefer='local') {
  const conflicts = [];
  function merge(b,l,r,path) {
    if (same(l,b)) return structuredClone(r);
    if (same(r,b) || same(l,r)) return structuredClone(l);
    if ((b===undefined || isRecord(b)) && isRecord(l) && isRecord(r)) {
      const out = {};
      for (const key of new Set([...Object.keys(b || {}),...Object.keys(l),...Object.keys(r)])) {
        if (!safeKey(key)) continue;
        const value = merge(own(b,key),own(l,key),own(r,key),path+'.'+key);
        if (value!==undefined) out[key] = value;
      }
      return out;
    }
    if ((b===undefined || keyedList(b)) && keyedList(l) && keyedList(r)) {
      const toMap = items=>Object.fromEntries(items.map(item=>[item.id,item]));
      return Object.values(merge(toMap(b || []),toMap(l),toMap(r),path));
    }
    conflicts.push(path);
    return structuredClone(prefer==='remote' ? r : l);
  }
  return {value:merge(base,local,remote,'workspace'),conflicts};
}
