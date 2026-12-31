// Install a reviewed copy in .git/datapolish-sync.cjs on this Windows PC.
const fs=require('fs'),path=require('path'),{execFileSync}=require('child_process')
process.chdir(path.dirname(__dirname))
const local=f=>path.resolve('.git',f)
const log=msg=>fs.writeFileSync(local('sync.log'),new Date().toISOString()+' '+msg)
const git=(...args)=>execFileSync('C:/Program Files/Git/cmd/git.exe',['-c','credential.interactive=false',...args],{encoding:'utf8',timeout:90000,env:{...process.env,GIT_TERMINAL_PROMPT:'0'},stdio:['ignore','pipe','pipe']}).trim()
const remote='https://github.com/SomnathDas2004/DataPolish.git'
function safe(){
 if(git('branch','--show-current')!=='main'||git('remote','get-url','--push','--all','origin')!==remote||git('remote','get-url','origin')!==remote)throw Error('Check branch or remote')
 if(['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply','index.lock'].some(x=>fs.existsSync(local(x)))||git('diff','--cached','--name-only')||git('ls-files','-u'))throw Error('Git operation pending')
}
function snapshot(){
 git('status','--porcelain')
 const names=[git('diff','--name-only','-z'),git('ls-files','-o','--exclude-standard','-z')].join('\0').split('\0').filter(Boolean).sort()
 const hash=require('crypto').createHash('sha256')
 for(const f of names){
  if(!/^[a-z0-9_-]+(?:\.test)?\.(js|cjs|css|html|svg|md)$|^(package(-lock)?|vercel)\.json$/i.test(f)||/credent|secret|private|password|token/i.test(f))throw Error('Unreviewed file type or path')
  hash.update(f+'\0')
  if(!fs.existsSync(f)){hash.update('deleted');continue}
  if(!fs.lstatSync(f).isFile())throw Error('Unexpected link')
  const body=fs.readFileSync(f,'utf8')
  if(/-{5}BEGIN .*PRIVATE KEY|gh[pousr]_[a-zA-Z0-9]{30}|AKIA[A-Z0-9]{16}|(?:password|secret|api_?key|token)\s*[:=]\s*["'][^"']{12}/i.test(body))throw Error('Review possible secret in '+f)
  hash.update('file'+body)
 }
 return {names,id:hash.digest('hex')}
}
function sync(){
 safe()
 const head=git('rev-parse','HEAD')
 git('fetch','origin','main')
 if(head!==git('rev-parse','origin/main'))throw Error('Remote differs. Review before sync.')
 if(!git('status','--porcelain'))return log('Synced '+head)
 const initial=snapshot()
 if(!initial.names.length)return log('Synced '+head)
 const pending=local('sync-pending')
 if(!fs.existsSync(pending)||fs.readFileSync(pending,'utf8')!==initial.id){
  fs.writeFileSync(pending,initial.id)
  return log('Waiting for stable changes')
 }
 const fd=fs.openSync(local('sync-tests.log'),'w')
 try{
  log('Running regression tests')
  for(const cmd of ['npm.cmd test','npm.cmd run build'])
   execFileSync('cmd.exe',['/d','/c',cmd],{stdio:['ignore',fd,fd],timeout:1800000})
 }finally{fs.closeSync(fd)}
 safe()
 if(head!==git('rev-parse','HEAD')||snapshot().id!==initial.id)throw Error('Changed during tests. Retry next run.')
 git('add','-A','--',...initial.names)
 git('diff','--cached','--check')
 git('commit','-m','Update DataPolish: '+initial.names.slice(0,5).join(', '))
 const sha=git('rev-parse','HEAD')
 fs.writeFileSync(local('sync-approved'),sha)
 push(sha)
}
function push(sha){
 safe()
 if(git('rev-parse','HEAD')!==sha)throw Error('Review pending commit')
 git('push','origin',sha+':refs/heads/main')
 fs.unlinkSync(local('sync-approved'))
 log('Synced '+sha)
}
try{
 if(fs.existsSync(local('sync-approved')))push(fs.readFileSync(local('sync-approved'),'utf8'))
 else sync()
}catch(e){log(e.status!=null?'Command failed. Check sync-tests.log and Git status.':e.message);process.exitCode=1}
