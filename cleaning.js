// Column IDs always refer to the original file, even after deletion or renaming.
const groups={
 'Text':{trim:'Trim whitespace',title:'Title case',upper:'UPPERCASE',lower:'lowercase',replace:'Find & replace'},
 'Missing values':{custom:'Fill with custom value',median:'Fill with median',mean:'Fill with mean',mode:'Fill with mode',forward:'Forward fill',backward:'Backward fill',emptyRows:'Remove completely blank rows',emptyCols:'Remove empty columns',remove:'Remove rows with blanks'},
 'Rows':{duplicates:'Remove duplicate rows'},
 'Data type':{number:'Convert to number',text:'Convert to text',date:'Convert to date'},
 'Columns':{rename:'Rename column',delete:'Delete column'}
}
const titles=Object.assign({},...Object.values(groups))
const sources=new WeakMap()
const blank=v=>v==null||typeof v==='string'&&!v.trim()
const dateStyles=new WeakMap()
const fullMonths='january february march april may june july august september october november december'.split(' ')
const monthNames='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
const excelDates={YMD:'yyyy-mm-dd',DMY:'dd"/"mm"/"yyyy',MDY:'mm"/"dd"/"yyyy',named:'dd-mmm-yyyy'}
function timePart(v){
 return v.toISOString().slice(11,-1).replace(/^00:00:00\.000$/,'').replace(/\.000$/,'')
}
function display(v){
 if(!(v instanceof Date))return String(v??'')
 const [y,m,d]=v.toISOString().slice(0,10).split('-')
 const day=({DMY:d+'/'+m+'/'+y,MDY:m+'/'+d+'/'+y,named:d+'-'+monthNames[+m-1]+'-'+y})[dateStyles.get(v)]||[y,m,d].join('-')
 return [day,timePart(v)].filter(Boolean).join(' ')
}
function ensure(test,message){if(!test)throw Error(message)}
function numeric(v){
 if(typeof v==='number'&&Number.isFinite(v))return v
 const str=String(v).trim()
 ensure(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(str)&&Number.isFinite(Number(str)),'Choose a numeric column. Check “'+str.slice(0,40)+'”.')
 ensure(str.split(/[eE]/)[0].replace(/\D/g,'').replace(/^0+/,'').length<=15&&Math.abs(Number(str))<=Number.MAX_SAFE_INTEGER&&!(Number(str)===0&&/[1-9]/.test(str.split(/[eE]/)[0])),'Number may lose precision. Keep this column as text.')
 return Number(str)
}
function dateValue(v,format,output='YMD',preference='DMY'){
 if(v instanceof Date){
  if(dateStyles.get(v)===output)return v
  const copy=new Date(v.getTime())
  dateStyles.set(copy,output)
  return copy
 }
 let text=String(v).trim()
 if(format==='auto'){
  text=text.replace(/^([a-z]+)\s+(\d{1,2}),?\s+(\d{4})\b/i,'$2-$1-$3')
  text=text.replace(/^(\d{1,2})[.\s/-]([a-z]+)[.\s/-](\d{4})\b/i,(_,day,name,year)=>{
   const month=monthNames[fullMonths.indexOf(name.toLowerCase())]
   return day+'-'+(month||name)+'-'+year
  })
 }
 const error='Invalid date “'+text.slice(0,35)+'”. Check Read as and the calendar date.'
 const match=text.match(/^(\d{1,4})[.\s/-]([A-Za-z]+|\d{1,2})[.\s/-](\d{1,4})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?Z?)?$/)
 ensure(match,error)
 const [,a,b,c,h='0',min='0',sec='0',ms='0']=match
 let y,m,d
 if(/^[a-z]/i.test(b)){
  const month=monthNames.findIndex(name=>name.toLowerCase()===b.toLowerCase())
  ensure(month>=0,error)
  y=c;m=month+1;d=a
 }else if(format==='YMD'||(format==='auto'&&a.length===4)){
  y=a;m=b;d=c
 }else{
  const us=format==='MDY'||(format==='auto'&&(+b>12||(+a<=12&&+b<=12&&preference==='MDY')))
  y=c;m=us?a:b;d=us?b:a
 }
 const dt=new Date(Date.UTC(+y,+m-1,+d,+h,+min,+sec,+ms.padEnd(3,'0')))
 ensure(y.length===4&&+y>=1900&&String(d).length<=2&&String(m).length<=2&&+h<24&&+min<60&&+sec<60&&dt.getUTCFullYear()===+y&&dt.getUTCMonth()===+m-1&&dt.getUTCDate()===+d,error)
 dateStyles.set(dt,output)
 return dt
}
function fillValue(values,op){
 ensure(values.length,'There are no nonblank values. Choose custom text instead.')
 if(op==='mode'){
  const counts=new Map()
  for(const v of values){
   const key=typeof v+':'+display(v)
   if(!counts.has(key))counts.set(key,{v,n:0})
   counts.get(key).n++
  }
  let best={n:0}
  for(const item of counts.values())if(item.n>best.n)best=item
  return best.v
 }
 const nums=values.map(numeric),mid=Math.floor(nums.length/2)
 if(op==='mean')return nums.reduce((a,b)=>a+b,0)/nums.length
 nums.sort((a,b)=>a-b)
 return nums.length%2?nums[mid]:(nums[mid-1]+nums[mid])/2
}
function customValue(arg,type){
 ensure(!blank(arg),'Enter a fill value.')
 if(type==='number')return numeric(arg)
 if(type==='date')return dateValue(arg,'YMD')
 if(type==='auto'){
  if(/^\d{4}-\d{2}-\d{2}$/.test(arg))return dateValue(arg,'YMD')
  if(/^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(arg))return numeric(arg)
 }
 return arg
}
function convertDates(state,step){
 const indexes=step.ids.map(id=>state.cols.findIndex(col=>col.id===id))
 ensure(indexes.length&&indexes.every(i=>i>=0),'Select an available column.')
 let invalid=0,removed=0,count=0,first=''
 const rows=[]
 state.rows.forEach((row,r)=>{
  let copy=row,drop=false
  for(const i of indexes){
   if(blank(row[i]))continue
   let next
   try{next=dateValue(row[i],step.format,step.output,step.preference)}
   catch(error){
    invalid++
    if(!first)first='Data row '+(r+1)+' · '+state.cols[i].name+' · '+display(row[i]).slice(0,40)
    if(step.invalid==='remove')drop=true
    if(step.invalid!=='blank')continue
    next=null
   }
   if(next===row[i])continue
   if(copy===row)copy=row.slice()
   copy[i]=next
  }
  if(drop){removed++;return}
  if(copy!==row){
   sources.set(copy,sources.get(row)||row)
   count+=indexes.filter(i=>copy[i]!==row[i]).length
  }
  rows.push(copy)
 })
 ensure(rows.length,'This would remove every row. Choose Keep original instead.')
 const action=removed?removed+' rows removed':step.invalid==='blank'?'replaced with blanks':'kept unchanged'
 const warning=invalid?invalid+' invalid date(s) · '+action+' · '+first:''
 return {...state,rows,count:count+removed,warning,target:indexes.map(i=>state.cols[i].name).join(', ')}
}
function applyStep(state,step){
 if(step.op==='date')return convertDates(state,step)
 if(step.op==='emptyRows'){
  const rows=state.rows.filter(row=>!row.every(blank))
  ensure(rows.length,'This would remove every row.')
  return {...state,rows,target:'All columns',count:state.rows.length-rows.length}
 }
 if(step.op==='emptyCols'){
  const selected=new Set(step.ids)
  const empty=state.cols.filter((col,i)=>selected.has(col.id)&&state.rows.every(row=>blank(row[i])))
  if(!empty.length)return {...state,target:'No empty columns',count:0}
  const result=applyStep(state,{op:'delete',ids:empty.map(col=>col.id)})
  return {...result,count:empty.length}
 }
 const ids=step.ids
 if(!ids||step.op==='duplicates')return applyColumn(state,step)
 ensure(ids.length>0,'Select at least one column.')
 ensure(step.op!=='rename'||ids.length===1,'Rename one column at a time.')
 let result=state,count=0
 const names=[]
 for(const id of ids){
  const name=state.cols.find(col=>col.id===id)?.name
  try{
   result=applyColumn(result,{...step,id})
  }catch(error){
   throw Error((name?name+': ':'')+error.message)
  }
  count+=result.count
  names.push(name)
 }
 return {...result,count,target:names.join(', ')}
}
function applyColumn(state,step){
 const {op,id,arg,find,format}=step
 const missing=v=>blank(v)||Boolean(step.marker&&v===step.marker)
 const {cols,rows}=state
 const c=cols.findIndex(col=>col.id===id)
 ensure(c>=0||op==='duplicates','This column is unavailable.')
 const result={...state,target:cols[c]?.name??'All columns',count:0}
 if(op==='rename'){
  const name=arg.trim()
  ensure(name&&name.length<=255&&!cols.some((col,i)=>i!==c&&col.name.toLowerCase()===name.toLowerCase()),'Enter a unique name of 1–255 characters.')
  result.cols=cols.map((col,i)=>i===c?{id,name}:col)
  result.count=Number(name!==cols[c].name)
  return result
 }
 if(op==='duplicates'||op==='remove'){
  const seen=new Set()
  result.rows=rows.filter(row=>{
   if(op==='remove')return !missing(row[c])
   const key=JSON.stringify(row.map(v=>[typeof v,v]))
   if(seen.has(key))return false
   seen.add(key)
   return true
  })
  result.count=rows.length-result.rows.length
  ensure(result.rows.length,'This would remove every row.')
  return result
 }
 if(op==='delete'){
  ensure(cols.length>1,'Keep at least one column.')
  result.cols=cols.filter((_,i)=>i!==c)
 }
 if(op==='forward'||op==='backward'){
  const direction=op==='forward'?1:-1
  let source
  result.rows=rows.slice()
  for(let i=direction===1?0:rows.length-1;i>=0&&i<rows.length;i+=direction){
   const row=rows[i]
   if(!missing(row[c])){source=row[c];continue}
   if(source===undefined)continue
   const copy=row.slice()
   copy[c]=source
   sources.set(copy,sources.get(row)||row)
   result.rows[i]=copy
   result.count++
  }
  return result
 }
 if(op==='replace')ensure(find,'Enter text to find.')
 const fill=['mean','median','mode'].includes(op)?fillValue(rows.map(r=>r[c]).filter(v=>!missing(v)),op):op==='custom'?customValue(arg,step.valueType):arg
 const convert={
  trim:v=>v.trim(),upper:v=>v.toUpperCase(),lower:v=>v.toLowerCase(),
  title:v=>v.toLowerCase().replace(/(^|\s)\p{L}/gu,m=>m.toUpperCase()),
  replace:v=>v.split(find).join(arg)
 }
 result.rows=rows.map((row,index)=>{
  const v=row[c]
  let next=v
  if(op==='delete')next=undefined
  else if(convert[op]&&typeof v==='string')next=convert[op](v)
  else if(missing(v)&&['mean','median','mode','custom'].includes(op))next=fill
  else if(!blank(v)){
   if(op==='number')next=numeric(v)
   if(op==='text')next=display(v)
  }
  if(next===v&&op!=='delete')return row
  result.count++
  const copy=row.slice()
  if(op==='delete')copy.splice(c,1)
  else copy[c]=next
  sources.set(copy,sources.get(row)||row)
  return copy
 })
 return result
}
function pipeline(h,rows,list){
 let state={cols:h.map((name,id)=>({name,id})),rows}
 const details=[]
 for(const step of list){
  state=applyStep(state,step)
  details.push({target:state.target,count:state.count,warning:step.op==='date'?state.warning:''})
 }
 return {...state,details}
}
