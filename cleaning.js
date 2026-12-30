// Column IDs always refer to the original file, even after deletion or renaming.
const groups={
 'Text':{trim:'Trim whitespace',title:'Title case',upper:'UPPERCASE',lower:'lowercase',replace:'Find & replace'},
 'Missing values':{normalize:'Normalize missing markers',custom:'Fill with custom value',median:'Fill with median',mean:'Fill with mean',mode:'Fill with mode',forward:'Forward fill',backward:'Backward fill',emptyRows:'Remove completely blank rows',emptyCols:'Remove empty columns',remove:'Remove rows with blanks'},
 'Rows':{duplicates:'Remove duplicate rows',keyDuplicates:'Duplicates by selected columns'},
 'Data type':{number:'Convert to number',integer:'Convert to integer',percent:'Convert to percentage',datetime:'Convert to datetime',text:'Convert to text',date:'Convert to date'},
 'Columns':{rename:'Rename column',delete:'Delete column'}
}
const titles=Object.assign({},...Object.values(groups))
const sources=new WeakMap()
const blank=v=>v==null||typeof v==='string'&&!v.trim()
const dateStyles=new WeakMap(),dateTimes=new WeakSet()
const fullMonths='january february march april may june july august september october november december'.split(' ')
const monthNames='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
const excelDates={YMD:'yyyy-mm-dd',DMY:'dd"/"mm"/"yyyy',MDY:'mm"/"dd"/"yyyy',named:'dd-mmm-yyyy'}
function timePart(v){
 return v.toISOString().slice(11,-1).replace(/^00:00:00\.000$/,'').replace(/\.000$/,'')
}
function display(v){
 if(v instanceof Number)return amountText(v)
 if(!(v instanceof Date))return String(v??'')
 const [y,m,d]=v.toISOString().slice(0,10).split('-')
 const day=({DMY:d+'/'+m+'/'+y,MDY:m+'/'+d+'/'+y,named:d+'-'+monthNames[+m-1]+'-'+y})[dateStyles.get(v)]||[y,m,d].join('-')
 return [day,timePart(v)||(dateTimes.has(v)?'00:00:00':'')].filter(Boolean).join(' ')
}
function ensure(test,message){if(!test)throw Error(message)}
function numeric(v){
 if(v instanceof Number)return +v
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
  if(dateTimes.has(v))dateTimes.add(copy)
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
 if(match[4]!==undefined)dateTimes.add(dt)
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
 const units=new Set(values.map(v=>JSON.stringify([v.symbol||'',!!v.percent])))
 ensure(units.size===1,'Separate different currencies and percentages before averaging.')
 const nums=values.map(numeric),mid=Math.floor(nums.length/2)
 const wrap=n=>formatted(n,values[0].symbol,values[0].percent)
 if(op==='mean')return wrap(nums.reduce((a,b)=>a+b,0)/nums.length)
 nums.sort((a,b)=>a-b)
 return wrap(nums.length%2?nums[mid]:(nums[mid-1]+nums[mid])/2)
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
 const skipped=[]
 const rows=[]
 state.rows.forEach((row,r)=>{
  let copy=row,drop=false
  for(const i of indexes){
   if(blank(row[i]))continue
   let next
   try{
    next=dateValue(row[i],step.format,step.output,step.preference)
    if(step.op==='datetime'&&!dateTimes.has(next)){
     if(next===row[i])next=new Date(+next)
     dateStyles.set(next,step.output)
     dateTimes.add(next)
    }
   }
   catch(error){
    invalid++
    skipped.push({source:sources.get(row)||row,id:state.cols[i].id,v:row[i],op:step.op})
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
 return {...state,rows,skipped:(state.skipped||[]).concat(skipped),count:count+removed,warning,target:indexes.map(i=>state.cols[i].name).join(', ')}
}
function applyStep(state,step){
 state={...state,warning:''}
 if(['duplicates','keyDuplicates'].includes(step.op))return deduplicate(state,step)
 if(numericOps.includes(step.op))return convertNumbers(state,step)
 if(['date','datetime'].includes(step.op))return convertDates(state,step)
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
 if(!ids)return applyColumn(state,step)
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
 const tokens=markersOf(step.marker)
 const missing=v=>blank(v)||marked(v,tokens)
 const {cols,rows}=state
 const c=cols.findIndex(col=>col.id===id)
 ensure(c>=0,'This column is unavailable.')
 const result={...state,target:cols[c]?.name??'All columns',count:0}
 if(op==='rename'){
  const name=arg.trim()
  ensure(name&&name.length<=255&&!cols.some((col,i)=>i!==c&&col.name.toLowerCase()===name.toLowerCase()),'Enter a unique name of 1–255 characters.')
  result.cols=cols.map((col,i)=>i===c?{id,name}:col)
  result.count=Number(name!==cols[c].name)
  return result
 }
 if(op==='remove'){
  result.rows=rows.filter(row=>!missing(row[c]))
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
  else if(op==='normalize'&&marked(v,tokens))next=null
  else if(convert[op]&&typeof v==='string')next=convert[op](v)
  else if(missing(v)&&['mean','median','mode','custom'].includes(op))next=fill
  else if(!blank(v)){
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
  details.push({target:state.target,count:state.count,warning:state.warning||''})
 }
 return {...state,details}
}

const markerList='NULL, N/A, NA, NaN, None'
function markersOf(text=''){
 return new Set(text.split(/[,;\n]/).map(s=>s.trim().toLowerCase()).filter(Boolean))
}
const defaultMarkers=markersOf(markerList)
const marked=(v,set)=>typeof v==='string'&&set.has(v.trim().toLowerCase())
const identifier=name=>/(?:^|[^a-z])(?:id|code|zip|pin|sku|postal|account|phone|mobile|tel|identifier)(?:$|[^a-z])|phone|mobile/i.test(name.replace(/([a-z])([A-Z])/g,'$1 $2'))
function exactKey(row){
 return JSON.stringify(row.map(v=>v instanceof Number?['amount',+v,v.symbol,v.percent]:[typeof v,v]))
}
function normalized(v){
 if(blank(v))return null
 if(v instanceof Date)return ['date',+v]
 if(typeof v==='boolean')return v
 const s=String(v).trim().replace(/\s+/g,' ').toLowerCase()
 if(/^\d{4}-\d\d-\d\d/.test(s)){
  try{return ['date',+dateValue(s.replace('t','T').replace(/z$/,'Z'),'auto')]}catch{}
 }
 if(v instanceof Number||/^[-+]?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)){
  try{return ['number',numeric(v),v.symbol||'',!!v.percent]}catch{}
 }
 return s
}
function scanDuplicates(state,step){
 const {rows,cols}=state
 const indexes=step.op==='keyDuplicates'?step.ids.map(id=>cols.findIndex(c=>c.id===id)):cols.map((_,i)=>i)
 ensure(indexes.length&&indexes.every(i=>i>=0),'Select available key columns.')
 const groups=new Map(),drop=new Set(),matched=new Set(),conflicts=new Set()
 for(let i=0;i<rows.length;i++){
  const values=indexes.map(j=>rows[i][j])
  if(step.op==='keyDuplicates'&&values.some(blank))continue
  const key=step.normalized?JSON.stringify(values.map(normalized)):exactKey(values)
  const group=groups.get(key)
  if(!group){groups.set(key,{first:i,last:i});continue}
  const {first,last}=group
  matched.add(first);matched.add(i)
  if(conflicts.has(first)||exactKey(rows[first])!==exactKey(rows[i])){
   conflicts.add(first);conflicts.add(i)
  }
  drop.add(step.keep==='last'?last:i)
  group.last=i
 }
 // Include earlier identical copies in groups that later proved inconsistent.
 if(conflicts.size)for(const i of matched){
  const values=indexes.map(j=>rows[i][j])
  if(conflicts.has(groups.get(step.normalized?JSON.stringify(values.map(normalized)):exactKey(values)).first))conflicts.add(i)
 }
 return {drop,matched,conflicts,target:indexes.map(i=>cols[i].name).join(', ')}
}
function deduplicate(state,step){
 const {drop,conflicts,target}=scanDuplicates(state,step)
 return {...state,target,count:drop.size,rows:state.rows.filter((_,i)=>!drop.has(i)),
  warning:drop.size+' extra → 0 · Keep '+(step.keep||'first')+(step.normalized?' · Normalized':'')+(conflicts.size?' · '+conflicts.size+' conflicting rows':'')}
}
const currencyToken=/[$€£¥₹৳₩₽₱]|(?:USD|EUR|GBP|INR|BDT|JPY|CAD|AUD|CHF|CNY)/i
const numericOps=['number','integer','percent']
function formatted(value,symbol='',percent=false,places=null){
 if(!symbol&&!percent&&places==null)return value
 return Object.assign(new Number(value),{symbol,percent,places})
}
function amountText(n){
 const value=n.percent?shift(+n,2):+n
 const digits=n.places==null?String(Math.abs(value)):Math.abs(value).toFixed(n.places)
 return (value<0?'-':'')+n.symbol+digits+(n.percent?'%':'')
}
function shift(value,places){
 const [n,e=0]=String(value).split('e')
 return Number(n+'e'+(+e+places))
}
function readNumber(v,step){
 const region=step.region||'dot'
 let symbol=v.symbol||'',percent=!!v.percent,n
 if(typeof v==='number'||v instanceof Number)n=numeric(+v)
 else{
  ensure(typeof v==='string','Not numeric')
  let s=v.trim()
  const brackets=/^\(.+\)$/.test(s)
  if(brackets)s=s.slice(1,-1).trim()
  const tokens=s.match(new RegExp(currencyToken.source,'gi'))||[]
  if(tokens.length){
   symbol=tokens[0]
   ensure(tokens.length===1&&(s.startsWith(symbol)||s.endsWith(symbol)||/^[+-]$/.test(s.slice(0,s.indexOf(symbol)).trim())),'Invalid currency')
   s=s.replace(symbol,'').trim()
  }
  if(s.endsWith('%')){percent=true;s=s.slice(0,-1).trim()}
  ensure(!(symbol&&percent)&&!(brackets&&/^[+-]/.test(s)),'Conflicting notation')
  const sign=brackets||s.startsWith('-')?'-':''
  s=s.replace(/^[+-]/,'')
  const exp=s.match(/[eE][+-]?\d+$/)?.[0]||''
  if(exp)s=s.slice(0,-exp.length)
  const decimal=region==='comma'?',':'.'
  const parts=s.split(decimal)
  ensure(parts.length<=2&&(parts.length===1||/^\d+$/.test(parts[1])),'Invalid decimal')
  let whole=parts[0].replace(/[\u00a0\u202f]/g,' ')
  const separator=region==='comma'?'.':','
  if(whole.includes(separator)||whole.includes(' ')){
   ensure(!(whole.includes(separator)&&whole.includes(' ')),'Mixed separators')
   const chunks=whole.split(whole.includes(' ')?' ':separator)
   ensure(/^\d{3}$/.test(chunks.pop())&&(/^\d{1,3}$/.test(chunks[0])&&chunks.slice(1).every(x=>/^\d{3}$/.test(x))||/^\d{1,2}$/.test(chunks[0])&&chunks.slice(1).every(x=>/^\d{2}$/.test(x))),'Invalid grouping')
   whole=whole.replaceAll(separator,'').replaceAll(' ','')
  }
  ensure(/^\d*$/.test(whole)&&!/^0\d/.test(whole),'Possible identifier')
  n=numeric(sign+whole+(parts.length===2?'.'+parts[1]:'')+exp)
  if(percent){
   const fraction=shift(n,-2)
   ensure(shift(fraction,2)===n,'Precision loss')
   n=fraction
  }
 }
 if(step.op==='percent'&&!percent){
  ensure(!symbol,'Currency is not a percentage')
  if(step.scale!=='fraction'){
   const scaled=shift(n,-2)
   ensure(shift(scaled,2)===n,'Precision loss')
   n=scaled
  }
  percent=true
 }
 if(step.op==='integer')ensure(Number.isSafeInteger(n)&&!percent,'Not an integer')
 const places=step.places??v.places??null
 if(places!==null){
  ensure(Number.isInteger(places)&&places>=0&&places<=12,'Choose 0–12 decimals')
  const power=places+(percent?2:0)
  const scaled=shift(Math.abs(n),power)
  if(!Number.isInteger(scaled)&&Number.isFinite(scaled))n=Math.sign(n)*shift(Math.round(scaled),-power)
 }
 ensure(Number.isFinite(n)&&(n===0||Math.abs(n)>=2.2250738585072014e-308),'Outside Excel range')
 if(v instanceof Number&&+v===n&&percent===v.percent&&places===v.places)return v
 return formatted(n,symbol,percent,places)
}
function convertNumbers(state,step){
 const indexes=step.ids.map(id=>state.cols.findIndex(c=>c.id===id))
 ensure(indexes.length&&indexes.every(i=>i>=0),'Choose available columns.')
 let count=0,invalid=0,first=''
 const skipped=[]
 const rows=state.rows.map((row,r)=>{
  let copy=row
  for(const i of indexes){
   if(blank(row[i]))continue
   try{
    if(typeof row[i]==='string'&&/^\+\d{7,}$/.test(row[i].trim()))throw Error('Possible phone number')
    const next=readNumber(row[i],step)
    if(next===row[i])continue
    if(copy===row)copy=row.slice()
    copy[i]=next
    count++
   }catch(error){
    invalid++
    skipped.push({source:sources.get(row)||row,id:state.cols[i].id,v:row[i],op:step.op})
    first||='Row '+(r+1)+' · '+state.cols[i].name+' · '+error.message
   }
  }
  if(copy!==row)sources.set(copy,sources.get(row)||row)
  return copy
 })
 return {...state,rows,count,skipped:(state.skipped||[]).concat(skipped),target:indexes.map(i=>state.cols[i].name).join(', '),
  warning:invalid?invalid+' invalid or protected value(s) kept · '+first:''}
}
function isAmbiguous(s){
 const m=s.match(/^(\d{1,2})[./\s-](\d{1,2})[./\s-]\d{4}/)
 return !!m&&+m[1]>0&&+m[2]>0&&+m[1]<=12&&+m[2]<=12&&+m[1]!==+m[2]
}
