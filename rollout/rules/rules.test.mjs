// From the project root: node --test rollout/rules/rules.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source = readFileSync(new URL('rules.js', import.meta.url), 'utf8');
function fixture(navigator = {}, time = '2026-12-24T10:00:00+08:00', clock = {}) {
  const window = {navigator};
  class FakeDate extends Date {static now() {return Date.parse(time);}}
  runInNewContext(source, {window, Date:FakeDate, setTimeout, clearTimeout, ...clock});
  return window.MiaoRules;
}
const rules = fixture();
const ch = (platformVersion, architecture = 'x86', bitness = '64') => ({
  userAgentData: {platform:'Windows', mobile:false,
    getHighEntropyValues: async ()=>({platformVersion, architecture, bitness})},
  userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
});
const desk = {sys:'win',win:'11',arch:'x64',checked:true,product:'codex-original',site:'yes'};
const mac = {sys:'mac',mac:'14',chip:'apple',checked:true,product:'codex-original',site:'yes'};
const allProducts = ['codex-cc','claude-cc','codex-original','claude-original'];

test('Only infer the OS family from ambiguous UA strings', async()=>{
  const windows = await fixture({userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'}).detect();
  assert.equal(windows.sys,'win');
  assert.equal(windows.win,'');
  assert.equal(windows.arch,'');
  const apple = await fixture({userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'}).detect();
  assert.equal(apple.sys,'mac');
  assert.equal(apple.arch,'');
  assert.doesNotMatch(apple.message,/Intel|Apple M/);
  assert.equal((await fixture({userAgent:'Mozilla/5.0 (Windows NT 6.1)'}).detect()).win, '7');
  assert.equal((await fixture({userAgent:'Mozilla/5.0 (Windows NT 6.3)'}).detect()).win, '8');
  assert.equal((await fixture({userAgent:'Linux x86_64'}).detect()).sys, '');
});

test('Do not treat a phone or iPad as the target computer', async()=>{
  for(const device of [
    {userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)'},
    {userAgent:'Android 12; mobile; MicroMessenger'},
    {userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',platform:'MacIntel',maxTouchPoints:5},
    {userAgentData:{mobile:true,platform:'Windows'}},
    {userAgentData:{mobile:false,platform:'Android'}}
  ]) {
    const hint = await fixture(device).detect();
    assert.equal(hint.mobile,true);
    assert.equal(hint.sys,'');
    assert.equal(hint.win,'');
    assert.equal(hint.arch,'');
  }
  assert.equal((await fixture({...ch('15.0.0'),maxTouchPoints:10}).detect()).mobile,false);
});

test('UA-CH conservative boundaries, 32-bit browser and architecture', async()=>{
  for (const [v, expected] of [['1.0.0','10'],['10.0.0','10'],['0.0.0',''],['11.0.0',''],['12.0.0',''],['13.0.0',''],['14.0.0','11'],['19.0.0','11'],['bad',''],['15xyz','']]) {
    const hint = await fixture(ch(v)).detect();
    assert.equal(hint.win,expected,v);
    assert.equal(hint.arch,'x64');
  }
  assert.equal((await fixture(ch('15.0.0','arm')).detect()).arch,'arm');
  assert.equal((await fixture(ch('15.0.0','x86','32')).detect()).arch,'');
  assert.equal((await fixture({...ch('15.0.0'),userAgent:'Macintosh; Intel Mac OS X'}).detect()).sys,'');
});

test('Denied and timed-out hints leave manual input usable',async()=>{
  const denied=ch('');
  denied.userAgentData.getHighEntropyValues = async ()=>{throw Error('permission denied')};
  const hint=await fixture(denied).detect();
  assert.equal(hint.sys,'win');
  assert.equal(hint.win,'');
  const blocked=ch('');
  blocked.userAgentData.getHighEntropyValues=()=>new Promise(()=>{});
  const fastClock={setTimeout:(cb,ms)=>{assert.equal(ms,1500);return setTimeout(cb,1)}};
  const timeout=await fixture(blocked,undefined,fastClock).detect();
  assert.equal(timeout.sys,'win');
  assert.equal(timeout.win,'');
});

test('Windows 7, 8 and 8.1 blocked; Windows 10 always reviewed',()=>{
  for (const product of [...allProducts,'']) {
    for (const checked of [true,false]) {
      for (const win of ['7','8','8.1']) assert.equal(rules.assess({...desk,product,checked,win}).key,'no');
      for (const build of ['','22H2 · 19045.5011','1809']) {
        assert.equal(rules.assess({...desk,product,checked,win:'10',build}).key,'review');
      }
    }
  }
});

test('Only known official products with all required checks can proceed',()=>{
  for(const base of [desk,mac]) {
    for (const product of allProducts) {
      const form = Object.freeze({...base,product});
      assert.equal(rules.assess(form).key,product.endsWith('-cc')?'review':'ok');
      for (const site of ['no','maybe','','bogus']) assert.equal(rules.assess({...form,site}).key,'review');
      for (const checked of [false,'true',undefined]) assert.equal(rules.assess({...form,checked}).key,'review');
    }
    for (const product of ['','unknown','toString','__proto__']) assert.equal(rules.assess({...base,product}).key,'review');
    for (const sys of ['other','mobile','']) assert.equal(rules.assess({...base,sys}).key,'review');
  }
  for (const arch of ['arm','x86','unknown','']) assert.equal(rules.assess({...desk,arch}).key,'review');
  for (const chip of ['unknown','']) assert.equal(rules.assess({...mac,chip}).key,'review');
});

test('macOS product-specific OS minimums and Intel sunset in Beijing',()=>{
  assert.equal(rules.assess({...mac,mac:'13'}).key,'no');
  assert.equal(rules.assess({...mac,mac:'13',product:'claude-original'}).key,'ok');
  assert.equal(rules.assess({...mac,mac:'12',product:'claude-original'}).key,'no');
  assert.equal(rules.assess({...mac,mac:'unknown'}).key,'review');
  const before=fixture({},'2027-01-14T15:59:59Z');
  const after=fixture({},'2027-01-14T16:00:00Z');
  for (const product of allProducts) {
    const d={...mac,product,chip:'intel'};
    assert.equal(before.assess(d).key,'review');
    assert.equal(after.assess(d).key,product.startsWith('codex-')?'no':'review');
  }
});

test('Multi-select recommendations preserve combined preferences and needs',()=>{
  const r=rules.recommend({jobs:['write','art','web'],wishes:['trial','gpt','claude']});
  assert.deepEqual([...r.keys], allProducts);
  for(const term of ['写作','项目','剪视频','官方','按用量']) assert.ok(r.why.includes(term));
  assert.deepEqual([...rules.recommend({jobs:['web'],wishes:['claude','gpt']}).keys],['codex-original','claude-original']);
  assert.deepEqual([...rules.recommend({jobs:['web','write'],wishes:['trial']}).keys],['codex-cc','claude-cc']);
  assert.deepEqual([...rules.recommend({jobs:['write'],wishes:['trial']}).keys],[]);
  assert.deepEqual([...rules.recommend({jobs:['web'],wishes:['trial','claude']}).keys],['claude-cc','claude-original']);
  assert.equal(rules.recommend({jobs:['explore'],wishes:['open']}).keys.length,0);
});

test('Validate dates, boundaries, custom ranges and time-zone rollover',()=>{
  const one={when:'2026-12-24',part:'am'};
  assert.equal(rules.expired(one),false);
  for(const [part,hrs] of [['am','12:00'],['pm','18:00'],['eve','23:59']]) {
    const now=fixture({},one.when+'T'+hrs+':00+08:00');
    assert.equal(now.expired({...one,part}),true);
    assert.equal(now.expired({...one,part,when:'2026-12-25'}),false);
  }
  const custom={...one,part:'custom',from:'10:01',to:'11:00'};
  assert.equal(rules.expired(custom),false);
  for(const from of ['','9:00','10:00','11:00','11:30','24:00','11:xx'])assert.equal(rules.expired({...custom,from}),true);
  assert.equal(fixture({},'2026-12-24T16:01:00Z').expired({...one,part:'eve'}),true);
  for (const when of ['','2026-12-23','2027-02-29','2026-13-01','today'])assert.equal(rules.expired({...one,when}),true);
  assert.equal(rules.expired({...one,when:'2028-02-29'}),false);
  assert.equal(rules.expired({...one,part:'toString'}),true);
  assert.equal(rules.expired(),true);
});
