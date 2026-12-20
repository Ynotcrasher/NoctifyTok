'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const net=require('node:net');
const {setTimeout:delay}=require('node:timers/promises');
const {publicIPv4,isMediaHost,parseAuthority,pacScript,makeResolver,connectBest,createCdnRelay}=require('../src/network.cjs');
const {normalize,DEFAULTS,chromiumDns}=require('../src/config.cjs');

test('only allow actual CDN host suffixes and HTTPS CONNECT',()=>{
  assert.equal(isMediaHost('v16.tiktokcdn.com'),true);
  assert.equal(isMediaHost('tiktokcdn.com.evil.example'),false);
  assert.equal(isMediaHost('eviltiktokcdn.com'),false);
  assert.equal(parseAuthority('v16.tiktokcdn.com:443'),'v16.tiktokcdn.com');
  for(const a of ['v16.tiktokcdn.com:80','v16.tiktokcdn.com','127.0.0.1:443','v16.tiktokcdn.com:443/path','www.tiktok.com:443'])assert.equal(parseAuthority(a),null);
});
test('reject private, reserved and IPv6 destinations',()=>{
  for(const ip of ['127.0.0.1','192.168.10.2','10.0.0.1','172.31.0.1','169.254.169.254','100.64.1.1','0.0.0.0','224.0.0.1','192.0.2.1','198.51.100.1','203.0.113.1','::1','bad'])assert.equal(publicIPv4(ip),false,ip);
  assert.equal(publicIPv4('8.8.8.8'),true);
  assert.equal(publicIPv4('1.1.1.1'),true);
});
test('PAC directs only HTTPS media traffic to loopback',()=>{
  const vm=require('node:vm');const ctx={dnsDomainIs:(host,suffix)=>host.endsWith(suffix)};vm.createContext(ctx);vm.runInContext(pacScript(3344),ctx);
  assert.equal(ctx.FindProxyForURL('https://v16.tiktokcdn.com/a','v16.tiktokcdn.com'),'PROXY 127.0.0.1:3344; DIRECT');
  assert.equal(ctx.FindProxyForURL('https://www.tiktok.com/','www.tiktok.com'),'DIRECT');
  assert.equal(ctx.FindProxyForURL('https://nottiktokcdn.com/','nottiktokcdn.com'),'DIRECT');
  assert.equal(ctx.FindProxyForURL('http://v16.tiktokcdn.com/','v16.tiktokcdn.com'),'DIRECT');
});
test('resolver merges, validates, caches, prioritizes, expires and deduplicates concurrent DNS lookups',async()=>{
  let t=0,calls=0;
  const r=makeResolver('auto',{now:()=>t,system:async()=>{calls++;return ['127.0.0.1','8.8.8.8','8.8.4.4'];},doh:async(_,p)=>p==='google'?['1.1.1.1','8.8.8.8']:['9.9.9.9']});
  const host='v16.tiktokcdn.com';
  const [ips,b]=await Promise.all([r.resolve(host),r.resolve(host)]);
  assert.deepEqual(ips,['8.8.8.8','1.1.1.1','9.9.9.9','8.8.4.4']);assert.deepEqual(ips,b);assert.equal(calls,1);
  r.prefer(host,'9.9.9.9');assert.equal((await r.resolve(host))[0],'9.9.9.9');
  t=120001;assert.equal((await r.resolve(host))[0],'8.8.8.8');assert.equal(calls,2);
  await assert.rejects(r.resolve('evil.example'));
});
test('system DNS mode never sends names to external resolvers',async()=>{
  const r=makeResolver('system',{system:async()=>['8.8.8.8'],doh:async()=>{throw new Error('unexpected');}});
  assert.deepEqual(await r.resolve('a.tiktokcdn.com'),['8.8.8.8']);
});
test('TCP racing chooses a reachable IP and disposes losers',async()=>{
  const dead=[];
  const result=await connectBest(['127.0.0.1','8.8.8.8','1.1.1.1','9.9.9.9'],async ip=>{
    if(ip==='8.8.8.8')throw Error('offline');
    await delay(ip==='1.1.1.1'?4:12);
    return {ip,ms:4,socket:{destroy:()=>dead.push(ip)}};
  });
  assert.equal(result.ip,'1.1.1.1');await delay(25);assert.deepEqual(dead,['9.9.9.9']);
  await assert.rejects(connectBest(['127.0.0.1']));
});
test('relay serves PAC and denies non-CDN CONNECT on loopback',async()=>{
  const relay=await createCdnRelay({mode:'system'});
  try{
    assert.match(await (await fetch(relay.pacUrl)).text(),/FindProxyForURL/);
    const response=await new Promise((resolve,reject)=>{
      const s=net.createConnection(relay.port,'127.0.0.1',()=>s.write('CONNECT 127.0.0.1:443 HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n'));
      s.once('error',reject);s.once('data',data=>{s.destroy();resolve(data.toString());});
    });
    assert.match(response,/403 Forbidden/);
  }finally{await relay.close();}
});
test('relay transfers opaque CONNECT bytes without TLS interception',async()=>{
  const upstream=net.createServer(s=>s.pipe(s));
  await new Promise(resolve=>upstream.listen(0,'127.0.0.1',resolve));
  let seenHost;
  const relay=await createCdnRelay({resolver:{resolve:async host=>{seenHost=host;return ['8.8.8.8'];},prefer:()=>{}},
    connect:async ips=>{
      assert.deepEqual(ips,['8.8.8.8']);
      const socket=net.createConnection(upstream.address().port,'127.0.0.1');
      await new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('error',reject);});
      return {socket,ip:'8.8.8.8',ms:1};
    }});
  try {
    const response=await new Promise((resolve,reject)=>{
      const client=net.createConnection(relay.port,'127.0.0.1',()=>client.write('CONNECT v16.tiktokcdn.com:443 HTTP/1.1\r\nHost: v16.tiktokcdn.com:443\r\n\r\n'));
      let buffer='';client.setTimeout(1500,()=>{client.destroy();reject(Error('timeout'));});
      client.on('error',reject);
      client.on('data',chunk=>{
        buffer+=chunk.toString();
        if(buffer.includes('opaque-test')){client.destroy();resolve(buffer);}
        else if(buffer.includes('200 Connection Established'))client.write('opaque-test');
      });
    });
    assert.equal(seenHost,'v16.tiktokcdn.com');assert.match(response,/200 Connection Established/);assert.match(response,/opaque-test/);
  } finally {await relay.close();await new Promise(resolve=>upstream.close(resolve));}
});
test('configuration allowlists malformed preferences and builds DNS options',()=>{
  assert.deepEqual(normalize(null),DEFAULTS);
  assert.deepEqual(normalize({dns:'evil',profile:'__proto__',language:'xx',smartCdn:'yes'}),DEFAULTS);
  assert.equal(chromiumDns(normalize({dns:'system'})).secureDnsMode,'off');
  assert.equal(chromiumDns(normalize({dns:'google'})).secureDnsServers.length,1);
});
