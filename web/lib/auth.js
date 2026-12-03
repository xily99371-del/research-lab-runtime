function serviceError(status, message) {
  return Object.assign(new Error(message), {status});
}

async function readService(url, options) {
  try {
    const response = await fetch(url, options);
    const data = await response.json().catch(()=>null);
    return {response,data};
  } catch {
    throw serviceError(503,'暂时无法连接账户或评测数据库，请稍后重试。');
  }
}

export async function authenticate(req) {
  const token = String(req.headers.authorization || '');
  if (!token.startsWith('Bearer ') || token.length > 12000) throw serviceError(401,'请先登录邮箱账户');
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) throw serviceError(503,'账户服务配置未完成');
  const {response,data:user} = await readService(url+'/auth/v1/user',{
    headers:{apikey:key,Authorization:token}, signal:AbortSignal.timeout(12000)
  });
  if (!response.ok) {
    if ([400,401,403].includes(response.status)) throw serviceError(401,'登录已过期，请重新登录');
    throw serviceError(503,'账户服务暂时不可用，请稍后重试。');
  }
  if (typeof user?.id!=='string' || !user.id) throw serviceError(503,'账户服务暂时不可用，请稍后重试。');
  if (user.is_anonymous) throw serviceError(401,'需要邮箱账户');
  return {token,user};
}

const quotaMessages = new Map([
  ['A submission is already running','已有一次运行正在进行，结束后可以再试。'],
  ['Runner busy; retry shortly','运行器当前已满，请稍后重试。'],
  ['Hourly submission limit reached','已达到每小时运行额度，请稍后重试。'],
  ['Please slow down','本分钟运行次数已达上限，请稍后再试。']
]);

export async function rpc(token,name,body) {
  const {response,data} = await readService(process.env.SUPABASE_URL+'/rest/v1/rpc/'+name,{
    method:'POST', headers:{apikey:process.env.SUPABASE_ANON_KEY,Authorization:token,'Content-Type':'application/json'},
    body:JSON.stringify(body), signal:AbortSignal.timeout(15000)
  });
  if (response.ok && data !== null) return data;
  const code = data?.code, message = data?.message;
  if (response.status===401 || message==='Authentication required') throw serviceError(401,'登录已过期，请重新登录');
  if (response.status===403 || code==='42501') throw serviceError(403,'当前账户没有使用此评测操作的权限。');
  if (code==='PGR01' || response.status===429 || (code==='P0001' && quotaMessages.has(message))) {
    throw serviceError(429,quotaMessages.get(message) || '运行额度暂时用完，请稍后重试。');
  }
  if (code==='22023' || (code==='P0001' && ['Unsupported task','Task and language do not match','Invalid source'].includes(message))) {
    throw serviceError(400,'请检查题目、语言和提交内容。');
  }
  throw serviceError(503,'评测数据库暂时不可用，请稍后重试。');
}
