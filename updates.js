// Installed only in built releases. No workspace information leaves the tab.
;(()=>{
 const release=document.querySelector('meta[name="release"]')?.content
 if(!release||location.protocol==='file:')return
 const notice=$('updateNotice'),warning=$('updateWarning')
 let checking=false,pending='',dismissed='',last=-Infinity
 const blocked=()=>busy||document.querySelector('dialog[open]')
 function display(){
  notice.hidden=!pending||pending===dismissed||!!blocked()
 }
 new MutationObserver(display).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open','inert']})
 async function check(){
  if(checking||document.hidden||performance.now()-last<30000)return
  last=performance.now()
  checking=true
  try{
   const response=await fetch('./version.json',{cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)})
   if(!response.ok)return
   const {version}=await response.json()
   if(/^[a-f0-9]{40}$/.test(version)){
    pending=version===release?'':version
    display()
   }
  }catch{/* Offline work continues. */}finally{checking=false}
 }
 $('updateLater').onclick=()=>{dismissed=pending;display()}
 $('updateNow').onclick=()=>{
  if(blocked())return
  if(!$('loaded').hidden)warning.showModal()
  else location.reload()
 }
 $('updateCancel').onclick=()=>warning.close()
 $('updateExport').onclick=()=>{
  warning.close()
  if(!busy)$('exportBtn').click()
 }
 $('updateReload').onclick=()=>{if(!busy)location.reload()}
 document.addEventListener('visibilitychange',check)
 window.addEventListener('focus',check)
 setInterval(check,300000)
 check()
})()
