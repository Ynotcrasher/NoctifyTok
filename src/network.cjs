'use strict';
const net = require('node:net');
const http = require('node:http');
const dns = require('node:dns/promises');
const { performance } = require('node:perf_hooks');

const CDN_DOMAINS = Object.freeze([
  'tiktokcdn.com','tiktokcdn-us.com','tiktokcdn-eu.com','tiktokcdn.net',
  'tiktokv.com','tiktokv.us','muscdn.com','ibytedtos.com'
]);
const DOH = {
  google: 'https://dns.google/resolve',
  cloudflare: 'https://cloudflare-dns.com/dns-query'
};
const isMediaHost = host => typeof host === 'string' && /^[a-z0-9.-]{1,253}$/i.test(host) &&
  CDN_DOMAINS.some(d => host.toLowerCase() === d || host.toLowerCase().endsWith('.' + d));

function publicIPv4(ip) {
  if (net.isIP(ip) !== 4) return false;
  const [a,b,c] = ip.split('.').map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113));
}
function parseAuthority(authority) {
  const match = /^([a-z0-9.-]{1,253}):443$/i.exec(authority || '');
  if (!match || !isMediaHost(match[1])) return null;
  return match[1].toLowerCase();
}
function pacScript(port) {
  return `function FindProxyForURL(url, host) {
  host = host.toLowerCase();
  if (url.substring(0,6) !== "https:") return "DIRECT";
  var domains = ${JSON.stringify(CDN_DOMAINS)};
  for (var i = 0; i < domains.length; i++) {
    if (host === domains[i] || dnsDomainIs(host, "." + domains[i]))
      return "PROXY 127.0.0.1:${port}; DIRECT";
  }
  return "DIRECT";
}`;
}
async function dohRecords(host, provider) {
  const url = new URL(DOH[provider]);
  url.searchParams.set('name', host); url.searchParams.set('type','A');
  const response = await fetch(url, { headers:{ accept:'application/dns-json' }, signal:AbortSignal.timeout(2400), redirect:'error' });
  if (!response.ok) throw new Error('DNS HTTP ' + response.status);
  const json = await response.json();
  if (json.Status !== 0 || !Array.isArray(json.Answer)) return [];
  return json.Answer.filter(a => a.type === 1).map(a => a.data);
}
async function systemRecords(host) {
  const resolver = new dns.Resolver({timeout:1800, tries:1});
  return resolver.resolve4(host);
}
function makeResolver(mode, options = {}) {
  const lookup = options.system || systemRecords, doh = options.doh || dohRecords;
  const now = options.now || Date.now;
  const cache = new Map(), pending = new Map();
  async function resolve(host) {
    if (!isMediaHost(host)) throw new Error('Host not allowed');
    const saved = cache.get(host);
    if (saved && saved.until > now()) return saved.ips.slice();
    if (pending.has(host)) return (await pending.get(host)).slice();
    const promise = (async () => {
      const tasks = [Promise.resolve().then(() => lookup(host))];
      if (mode === 'auto' || mode === 'google') tasks.push(Promise.resolve().then(() => doh(host,'google')));
      if (mode === 'auto' || mode === 'cloudflare') tasks.push(Promise.resolve().then(() => doh(host,'cloudflare')));
      const results = await Promise.allSettled(tasks);
      // Interleave addresses so a long system list cannot starve the alternatives.
      const lists = results.map(r => r.status === 'fulfilled' && Array.isArray(r.value) ? r.value.filter(publicIPv4) : []);
      const ips = [];
      for (let i=0; i<Math.max(0,...lists.map(l=>l.length)) && ips.length<12; i++)
        for (const list of lists) if (list[i] && !ips.includes(list[i]) && ips.length<12) ips.push(list[i]);
      if (!ips.length) throw new Error('No public IPv4 records');
      if (cache.size >= 256) cache.delete(cache.keys().next().value);
      cache.set(host,{ ips, until:now()+120000 });
      return ips;
    })();
    pending.set(host,promise);
    try { return (await promise).slice(); } finally { pending.delete(host); }
  }
  function prefer(host, ip) {
    const saved=cache.get(host);
    if(saved && saved.ips.includes(ip)) saved.ips=[ip,...saved.ips.filter(x=>x!==ip)];
  }
  return { resolve, prefer };
}
function dial(ip, timeout = 2200) {
  return new Promise((resolve,reject) => {
    const socket=net.createConnection({host:ip,port:443,family:4});
    const start=performance.now();
    const fail=err=>{ socket.destroy(); reject(err); };
    socket.once('error',fail);
    socket.setTimeout(timeout,()=>fail(new Error('TCP timeout')));
    socket.once('connect',()=>{
      socket.removeListener('error',fail);
      socket.setTimeout(0);
      // Avoid an unhandled error before the tunnel attaches its listener.
      socket.on('error',()=>{});
      resolve({socket,ip,ms:Math.round(performance.now()-start)});
    });
  });
}
async function connectBest(ips, connect = dial) {
  // Race at most three public addresses at a time; close all losing sockets.
  const candidates=[...new Set(ips.filter(publicIPv4))].slice(0,12);
  for(let i=0;i<candidates.length;i+=3) {
    let won=false;
    const wave=candidates.slice(i,i+3).map(ip=>Promise.resolve().then(()=>connect(ip)).then(result=>{
      if(won){result.socket.destroy(); throw new Error('Race lost');}
      won=true; return result;
    }));
    try { return await Promise.any(wave); } catch { /* try next wave */ }
  }
  throw new Error('All CDN candidates failed');
}
async function createCdnRelay({mode, log=()=>{}, resolver=makeResolver(mode), connect=connectBest}={}) {
  const sockets = new Set();
  const server = http.createServer((req,res)=>{
    if(req.method === 'GET' && req.url === '/proxy.pac') {
      res.writeHead(200,{'Content-Type':'application/x-ns-proxy-autoconfig','Cache-Control':'no-store'});
      res.end(pacScript(server.address().port));
    } else {res.writeHead(403);res.end();}
  });
  const track = socket=>{ sockets.add(socket); socket.once('close',()=>sockets.delete(socket)); socket.on('error',()=>{}); };
  server.on('connection',track);
  server.on('connect',async(req,client,head)=>{
    const host=parseAuthority(req.url);
    if(!host||sockets.size>256){client.end('HTTP/1.1 403 Forbidden\r\n\r\n');return;}
    client.pause();
    const start=performance.now();
    try {
      const ips=await resolver.resolve(host);
      if(client.destroyed)return;
      const result=await connect(ips);
      if(client.destroyed){result.socket.destroy();return;}
      const upstream=result.socket;
      track(upstream);
      resolver.prefer(host,result.ip);
      log({kind:'cdn',host,ip:result.ip,ms:Math.round(performance.now()-start),status:'TCP OK',candidates:ips.length});
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if(head.length)upstream.write(head);
      upstream.pipe(client);client.pipe(upstream);client.resume();
      client.on('error',()=>upstream.destroy());upstream.on('error',()=>client.destroy());
      client.on('close',()=>upstream.destroy());upstream.on('close',()=>client.destroy());
    } catch {
      log({kind:'cdn',host,status:'TCP/DNS FAIL',ms:Math.round(performance.now()-start)});
      if(!client.destroyed)client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    }
  });
  server.on('clientError',(_,socket)=>socket.destroy());
  await new Promise((res,rej)=>{server.once('error',rej);server.listen(0,'127.0.0.1',()=>{server.removeListener('error',rej);res();});});
  const port=server.address().port;
  return { port, pacUrl:'http://127.0.0.1:'+port+'/proxy.pac', close(){for(const s of sockets)s.destroy();return new Promise(resolve=>server.close(resolve));} };
}
module.exports={ CDN_DOMAINS,isMediaHost,publicIPv4,parseAuthority,pacScript,makeResolver,connectBest,createCdnRelay };
