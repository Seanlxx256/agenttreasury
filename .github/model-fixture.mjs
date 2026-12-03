// Container transport fixture. Does not load weights or evaluate model quality.
import {createServer} from 'node:http';
const http=createServer(async(req,res)=>{
  res.setHeader('content-type','application/json');
  if(req.method==='GET'&&req.url==='/api/version')return res.end(JSON.stringify({version:'ci-transport-fixture'}));
  if(req.method!=='POST'||req.url!=='/api/chat'){res.writeHead(404);return res.end('{}');}
  let raw='';
  for await(const part of req){raw+=part;if(raw.length>65536){res.writeHead(413);return res.end('{}');}}
  try{
    const request=JSON.parse(raw);
    if(request.model!=='ci-pilot-fixture'||!request.format?.properties?.paragraph?.enum?.includes('p1')
      ||!request.format.properties.document.enum.includes('I')){res.writeHead(422);return res.end('{}');}
    const document=process.env.PILOT_FIXTURE_REPLY==='invalid'?'outside-offered-choices':'I';
    res.end(JSON.stringify({done:true,message:{role:'assistant',content:JSON.stringify({paragraph:'p1',document})}}));
  }catch{res.writeHead(400);res.end('{}');}
});
http.listen(11434,'127.0.0.1');
