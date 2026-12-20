'use strict';
const fs = require('node:fs');
const path = require('node:path');
const PROFILES = Object.freeze({
  system: { name: 'Системный', timezone: null },
  NL: { name: 'Нидерланды', timezone: 'Europe/Amsterdam' },
  DE: { name: 'Германия', timezone: 'Europe/Berlin' },
  US: { name: 'США', timezone: 'America/New_York' },
  KZ: { name: 'Казахстан', timezone: 'Asia/Almaty' }
});
const LANGUAGES = Object.freeze(['ru-RU', 'en-US', 'en-GB', 'de-DE', 'nl-NL']);
const DEFAULTS = Object.freeze({ dns: 'auto', smartCdn: true, disableQuic: true, profile: 'NL', language: 'ru-RU' });
function normalize(input = {}) {
  input = input && typeof input === 'object' ? input : {};
  return {
    dns: ['system','auto','google','cloudflare'].includes(input.dns) ? input.dns : DEFAULTS.dns,
    smartCdn: typeof input.smartCdn === 'boolean' ? input.smartCdn : DEFAULTS.smartCdn,
    disableQuic: typeof input.disableQuic === 'boolean' ? input.disableQuic : DEFAULTS.disableQuic,
    profile: Object.hasOwn(PROFILES, input.profile) ? input.profile : DEFAULTS.profile,
    language: LANGUAGES.includes(input.language) ? input.language : DEFAULTS.language
  };
}
function readConfig(file) {
  try { return normalize(JSON.parse(fs.readFileSync(file, 'utf8'))); }
  catch { return { ...DEFAULTS }; }
}
function writeConfig(file, cfg) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(normalize(cfg), null, 2), { mode: 0o600 });
  fs.renameSync(temp, file);
}
function chromiumDns(cfg) {
  if (cfg.dns === 'system') return { secureDnsMode:'off', enableBuiltInResolver:false };
  const servers = {
    auto: ['https://dns.google/dns-query', 'https://cloudflare-dns.com/dns-query'],
    google: ['https://dns.google/dns-query'],
    cloudflare: ['https://cloudflare-dns.com/dns-query']
  };
  return { secureDnsMode: 'automatic', enableBuiltInResolver:true, secureDnsServers: servers[cfg.dns] };
}
module.exports = { DEFAULTS, PROFILES, LANGUAGES, normalize, readConfig, writeConfig, chromiumDns };
