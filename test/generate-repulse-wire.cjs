const fs=require('node:fs');
const {pairingCode,deriveKeys,seal}=require('../src/sync');
const secret=Array.from({length:32},(_,i)=>i);
const raw=deriveKeys(Uint8Array.from(secret));
const recordId='repulse-example-session';
const at='2026-11-20T15:30:00Z';
const changes=[
 {kind:'workout',id:recordId,updated:1795188600000,deleted:false,body:{id:recordId,day:'2026-11-20',kind:'walk',name:'Outdoor walk',source:'REPULSE',startedAt:'2026-11-20T15:00:00Z',startOffsetSeconds:-18000,endedAt:at,finishedAt:at,minutes:29,activeSeconds:1740,activeCalories:112,totalCalories:151,avgHeartRate:108,maxHeartRate:126,distance:2.42,unit:'km',steps:3125,exercises:[],notes:'',v:1}},
 {kind:'workout',id:recordId,updated:1795188600001,deleted:true,body:null},
 {kind:'health',id:'weight|2026-11-20',updated:1795188600002,deleted:false,body:[{id:'test-weight',type:'weight',value:178.4,unit:'lb',start:at,end:at,day:'2026-11-20',source:'Test',bundle:'example.synthetic'}]},
];
const records=changes.map((change,j)=>{const nonce=Array.from({length:24},(_,i)=>i+32+j*24);return {nonce,change,item:seal(raw,change,Uint8Array.from(nonce))};});
const keys={vault:raw.vault,token:raw.token,enc:Buffer.from(raw.enc).toString('hex'),ids:Buffer.from(raw.ids).toString('hex')};
fs.writeFileSync('test/fixtures/repulse-wire.json',JSON.stringify({secret,code:pairingCode(Uint8Array.from(secret)),keys,records},null,2)+'\n');
