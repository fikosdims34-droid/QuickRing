import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTranslation, translationCoordinates, translationPrompt, POSITION_NOTICE, FORMAT_NOTICE } from '../src/core/search/translation.js';
import { createDefaultConfig, normalizeConfig } from '../src/core/storage/configSchema.js';
import { AiService } from '../src/main/services/aiService.js';
import { PROVIDER_IDS } from '../src/core/search/providers.js';
const opts = { provider: 'custom', model: 'qwen3-vl:2b-instruct', width: 800, height: 400 };
const block = (bbox = [100, 100, 700, 800], translation = 'Hello') => ({ text: 'Hello', translation, bbox });
const parse = (blocks, o = opts) => parseTranslation(JSON.stringify({ blocks }), o);

test('translation: provider/model coordinate contracts, never inferred from value size', () => {
  assert.equal(translationCoordinates('gemini').field, 'box_2d');
  assert.equal(translationCoordinates('custom','qwen2.5-vl').scale, 'pixels');
  assert.equal(translationCoordinates('custom','qwen3-vl').scale, '1000');
  for (const id of PROVIDER_IDS) assert.match(translationPrompt({ ...opts, provider: id, language: 'ru' }), /Russian/);
  assert.deepEqual(parse([{ text: 'a', translation: 'b', box_2d: [100,200,500,800] }], { ...opts, provider: 'gemini' }).blocks[0].box, { x: 0.2, y: 0.1, width: 0.6, height: 0.4 });
  assert.deepEqual(parse([block([100,40,700,320])], { ...opts, model: 'qwen2.5-vl' }).blocks[0].box, { x: 0.125, y: 0.1, width: 0.75, height: 0.7 });
  assert.equal(parse([block([1,1,2,2])]).positioned, false); // not mistaken for unit coordinates
});

test('translation: fences, vertical boxes, dark-image-independent geometry, image downscaling', () => {
  const r = parseTranslation('```json\n'+JSON.stringify({ blocks: [block([300,50,370,950])] })+'\n```',opts);
  assert.equal(r.positioned, true);
  assert.equal(r.blocks[0].box.height, 0.9);
  assert.deepEqual(parse([block()],{...opts,width:1600,height:800}).blocks,parse([block()]).blocks);
});

test('translation: no text, invalid JSON, invalid shape and unknown coordinate field are explicit', () => {
  assert.match(parse([]).notice,/No readable/);
  assert.equal(parseTranslation('not json',opts).notice,FORMAT_NOTICE);
  assert.equal(parseTranslation('{"blocks":"bad"}',opts).positioned,false);
  assert.equal(parse([{ text:'a',translation:'b',box_2d:[1,2,3,4] }]).notice,POSITION_NOTICE);
  assert.equal(parse([{ translation:'b' }]).text,'b');
});

test('translation: a block with a bad box goes to text, the others stay on the picture', () => {
  for (const bbox of [undefined,[0,0,0,10],[-1,0,50,50],[0,0,1001,20],[20,20,10,10],['1',2,3,4],[1,2,3]]) {
    const r = parse([{ ...block(), bbox },block([750,100,950,500],'Second')]);
    assert.equal(r.positioned,true,JSON.stringify(bbox));
    assert.deepEqual(r.blocks.map((b)=>b.translation),['Second']);
    assert.equal(r.rest,'Hello');
    assert.equal(r.text,'Hello\n\nSecond');
    assert.equal(parse([{ ...block(), bbox }]).positioned,false);
  }
});

test('translation: covering boxes merge without losing text, touching boxes stay separate', () => {
  const r=parse([block([100,100,500,300],'One'),block([100,150,600,400],'Two'),block([700,700,900,900],'Three')]);
  assert.deepEqual(r.blocks.map((b)=>b.translation),['One\nTwo','Three']);
  assert.deepEqual(r.blocks[0].box,{x:0.1,y:0.1,width:0.5,height:0.30000000000000004});
  assert.equal(parse([block([100,100,500,300]),block([100,290,500,490])]).blocks.length,2);
});

test('translation: AI text remains literal and bounded, never stripped into executable markup', () => {
  assert.equal(parse([block(undefined,'<img src=x onerror=alert(1)>')]).text,'<img src=x onerror=alert(1)>');
  assert.equal(parse([block(undefined,'a'.repeat(20000))]).text.length,12000);
  assert.equal(parse(Array.from({length:161},()=>block())).positioned,false);
});

test('translation: old configuration and user settings survive; language defaults to app language', () => {
  const c = createDefaultConfig();
  delete c.circleSearch.translationLanguage;
  c.circleSearch.models.custom='my-model';
  c.general.language='ru';
  const migrated=normalizeConfig(c);
  assert.equal(migrated.circleSearch.translationLanguage,'auto');
  assert.equal(migrated.circleSearch.models.custom,'my-model');
  assert.equal(migrated.general.language,'ru');
  c.circleSearch.translationLanguage='evil';
  assert.equal(normalizeConfig(c).circleSearch.translationLanguage,'auto');
});

for (const id of PROVIDER_IDS) test(`${id}: translation uses existing VPN/network, no web search, one request, documented image envelope`, async () => {
  const cfg=createDefaultConfig();
  cfg.circleSearch.provider=id;
  cfg.circleSearch.proxy='127.0.0.1:10808';
  cfg.circleSearch.models[id]='vision';
  const requests=[];
  let vpn=0, direct=0;
  const output=JSON.stringify({blocks:[id==='gemini'?{...block(),box_2d:[100,100,800,700]}:block()]});
  const event=id==='gemini'?{candidates:[{content:{parts:[{text:output}]}}]}
    :id==='openai'?{type:'response.output_text.delta',delta:output}
    :id==='anthropic'?{type:'content_block_delta',delta:{type:'text_delta',text:output}}
    :{choices:[{delta:{content:output}}]};
  const ses={setProxy:async()=>{},closeAllConnections:async()=>{},fetch:async(url,o)=>{
    const body=JSON.parse(o.body); requests.push({url,body});
    assert.equal(body.tools,undefined);
    assert.ok(!JSON.stringify(body).includes('QR_SEARCH'));
    return new Response(`data: ${JSON.stringify(event)}\n\n`,{headers:{'content-type':'text/event-stream'}});
  }};
  const service=new AiService({configService:{get:()=>cfg},logger:{info(){},warn(){}},dir:'/nonexistent',electron:{
    net:{isOnline:()=>true,fetch:async()=>{direct++;throw Error('direct request');}},
    session:{fromPartition:()=>ses},safeStorage:{isEncryptionAvailable:()=>false},shell:{},
  }});
  service.key=()=> 'test-key';
  service.vpnReady=async()=>{vpn++;};
  const ask=()=>service.ask({image:{mime:'image/png',base64:'UElD'},conversation:[{role:'user',text:'Translate'}],language:'ru',translation:{width:800,height:400},onEvent:()=>{}});
  assert.equal((await ask()).positioned,true);
  assert.equal(vpn,1); assert.equal(direct,0); assert.equal(requests.length,1);
  const body=JSON.stringify(requests[0].body);
  assert.match(body,id==='gemini'?/inlineData/:id==='openai'?/input_image/:id==='anthropic'?/base64/:/image_url/);
  ses.fetch=async()=>{throw Error('net::ERR_SOCKS_CONNECTION_FAILED');};
  await assert.rejects(ask(),e=>e.code==='proxy');
  assert.equal(direct,0);
  service.vpnReady=async()=>{throw Error('VPN failed');};
  await assert.rejects(ask(),/VPN failed/);
  assert.equal(requests.length,1);
});
