let buffer='';let runId='';
process.stdin.on('data',chunk=>{
 buffer+=chunk;let end;while((end=buffer.indexOf('\n'))>=0){
 const request=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1);
 const reply=JSON.stringify({v:1,id:request.id,ok:true,result:request.method==='devices'?{devices:[{id:'0',name:'fake input',defaultSampleRate:48000}]}:{}});
 if(request.method==='load') continue;
 if(request.method==='devices'){process.stdout.write(reply.slice(0,9));setTimeout(()=>process.stdout.write(reply.slice(9)+'\n'),10);continue;}
 if(request.method==='start'){
 runId=request.params.runId;process.stdout.write(reply+'\n');
 const update=(r,text,id=runId)=>JSON.stringify({v:1,event:'speech',data:{v:1,runId:id,segmentId:'0',revision:r,text,isFinal:false,audioEndMs:100,producedAtMs:120}});
 process.stdout.write(update(1,'HEL')+'\n'+update(2,'HELLO')+'\n'+update(1,'stale')+'\n'+update(3,'wrong','old-run')+'\n');continue;
 }
 process.stdout.write(reply+'\n');
 if(request.method==='shutdown')process.exit(0);
 }
});
