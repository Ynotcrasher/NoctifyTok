const fs=require('node:fs'), path=require('node:path'), cp=require('node:child_process');
for(const dir of ['src','tests','scripts']) for(const f of fs.readdirSync(dir)) if(/\.(cjs|js)$/.test(f)) cp.execFileSync(process.execPath,['--check',path.join(dir,f)],{stdio:'inherit'});
