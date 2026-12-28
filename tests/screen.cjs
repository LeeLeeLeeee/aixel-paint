const {_electron}=require('playwright'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const output=process.argv[2],tmp=fs.mkdtempSync(path.join(output,'paint-')),lib=path.join(tmp,'book')
for(const d of ['book','user','book/paintings','book/exports','book/profiles'])fs.mkdirSync(path.join(tmp,d))
fs.writeFileSync(path.join(lib,'library.json'),JSON.stringify({schemaVersion:1,name:'그림 보관함',libraryId:crypto.randomUUID(),createdAt:new Date().toISOString()}))
console.log(tmp)
async function main(){
 const app=await _electron.launch({args:['.','--force-color-profile=srgb'],env:{...process.env,PAINT_LIBRARY:lib,PAINT_USER_DATA:path.join(tmp,'user')}})
 try{
 const p=await app.firstWindow()
 p.on('pageerror',e=>console.error(e))
 p.setDefaultTimeout(5000)
 const shot=async name=>p.screenshot({path:path.join(output,name+'.png'),scale:'css'})
 const open=async file=>{
  await p.locator('input[type=file]').setInputFiles(path.join(output,file+'.png'))
  await p.getByText('저장됨',{exact:true}).waitFor()
  await p.waitForTimeout(150)
 }
 await open('우편배달부 보리')
 await shot('01-draw')
 const assert=require('node:assert/strict')
 const dir=path.join(lib,'paintings',fs.readdirSync(path.join(lib,'paintings'))[0])
 const doc=require(path.join(dir,'work.json'))
 assert.deepEqual(fs.readFileSync(path.join(dir,doc.original+'.png')),fs.readFileSync(path.join(output,'우편배달부 보리.png')))
 assert.equal(await p.locator('aside').first().evaluate(e=>e.scrollHeight-e.clientHeight),0)
 }finally{await app.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
