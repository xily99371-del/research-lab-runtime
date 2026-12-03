import pkg from '../package.json' with {type:'json'};

export default function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  res.status(200).json({
    version:pkg.version,
    supabaseUrl:process.env.SUPABASE_URL||null,
    supabaseKey:process.env.SUPABASE_ANON_KEY||null,
    runnerConfigured:Boolean(process.env.SANDBOX_SNAPSHOT_ID && process.env.GRADER_SIGNING_KEY)
  });
}
