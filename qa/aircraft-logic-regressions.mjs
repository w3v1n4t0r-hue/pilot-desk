import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

// Exercise the browser's real functions with small DOM/storage seams, as in formula-tests.
function functions(file, names) {
  const lines = fs.readFileSync(new URL(`../assets/${file}`, import.meta.url), 'utf8').split(/\r?\n/);
  return names.map(name => {
    const start = lines.findIndex(line => line.startsWith(`function ${name}(`));
    assert.ok(start>=0,`Missing function ${name}`);
    if(lines[start].endsWith('}'))return lines[start];
    const end=lines.findIndex((line,i)=>i>start&&line==='}');
    assert.ok(end>start,`Missing function end ${name}`);return lines.slice(start,end+1).join('\n');
  }).join('\n');
}
function run(context, source) { return vm.runInContext(source, context); }
function wb() {
  const hint = {};
  const c = {rows: [], rowsHost: {}, envelope: [], envelopeInput: {value: ''},
    scenarioName: {}, profileSelect: {}, KEY_SCEN: 'scenarios',
    qs: s => s === '#wbScenarioDialog' ? {close() {}} : hint, calculate() {}, toast() {}};
  vm.createContext(c);
  run(c, functions('weight-balance.js', ['readDOM', 'validateEnvelope', 'parseEnvelope', 'ensureSavedProfileBasics', 'openScenario', 'pointInPolygon', 'envelopeState']));
  return {c, hint};
}

test('The worker never serves retired Chart Studio from an old cache', async () => {
  const origin = 'https://www.pilot-desk.com';
  const handlers = new Map();
  const context = vm.createContext({
    URL, Response, importScripts() {},
    self: {location: {origin}, addEventListener(name, handler) { handlers.set(name, handler); }}
  });
  run(context, fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8'));
  for (const path of ['/poh-chart-studio.html?aircraft=fixture', '/poh-chart-studio/', '/assets/poh-chart-studio.abcdef123456.js', '/metar-decoder.html']) {
    let response;
    handlers.get('fetch')({request: {method: 'GET', url: origin + path}, respondWith(promise) { response = promise; }});
    assert.ok(response, path);
    const retired = await response;
    assert.equal(retired.status, 404, path);
    assert.equal(retired.headers.get('Cache-Control'), 'no-store', path);
  }
});

test('W&B rejects the entire malformed envelope, including missing and extra columns', () => {
  const {c, hint} = wb();
  const valid = '35,1500\n35,2400\n40,2400\n40,2000\n47,2000\n47,1500';
  c.envelopeInput.value = valid;
  run(c, 'parseEnvelope(false)');
  assert.equal(c.envelope.length, 6);
  assert.equal(run(c, 'pointInPolygon(42,2200,envelope)'), false);
  for (const bad of ['40,invalid', ',2000', '40,', '40', '40,2000,extra']) {
    c.envelopeInput.value = valid.replace('40,2000', bad);
    run(c, 'parseEnvelope(false)');
    assert.equal(c.envelope.length, 0, `must not use partial boundary for ${bad}`);
    assert.match(hint.textContent, /not applied/i);
    c.status = {dataset: {}};
    run(c, 'envelopeState({ok:true,cg:42,W:2200},status)');
    assert.notEqual(c.status.dataset.state, 'inside');
  }
  c.envelopeInput.value = '\n' + valid + '\n';
  run(c, 'parseEnvelope(false)');
  assert.equal(c.envelope.length, 6, 'blank separator lines are harmless');
  c.envelopeInput.value = '';
  run(c, 'parseEnvelope(false)');
  assert.equal(c.envelope.length, 0);
});

test('W&B opening a saved scenario renders saved weights before any DOM read or autosave', () => {
  const {c} = wb();
  const saved = {id:'saved', name:'Saved', rows:[{id:'fuel',name:'Fuel',dep:'240',ldg:'120',arm:'48'}],envelopeText:''};
  let fields = Object.entries({...saved.rows[0],dep:'300',ldg:'180'}).filter(([k]) => k !== 'id')
    .map(([k,value]) => ({dataset:{k},value}));
  c.loadJSON = () => [saved];
  c.uid = () => 'new';
  c.qsa = selector => selector === '.wb-row' ? [{dataset:{id:'fuel'}}] : fields;
  c.calculate = () => run(c, 'readDOM()');
  c.renderRows = () => {
    fields = Object.entries(c.rows[0]).filter(([k]) => k !== 'id').map(([k,value]) => ({dataset:{k},value}));
    c.calculate();
  };
  c.scheduleSave = () => { run(c, 'readDOM()'); c.autosaved = JSON.parse(JSON.stringify(c.rows)); };
  run(c, "openScenario('saved')");
  assert.equal(c.rows[0].dep, '240');
  assert.equal(c.rows[0].ldg, '120');
  assert.equal(c.autosaved[0].dep, '240');
  assert.equal(fields.find(f => f.dataset.k === 'dep').value, '240');
});

test('W&B accepts a simple concave boundary and optional explicit closure, rejects invalid geometry',()=>{
  const {c,hint}=wb();
  const valid='35,1500\n35,2400\n40,2400\n40,2000\n47,2000\n47,1500';
  for(const text of [valid,valid+'\n35,1500',valid.split('\n').reverse().join('\n'),'35,1500\n35,2000\n35,2400\n47,2400\n47,1500']){
    c.envelopeInput.value=text;run(c,'parseEnvelope(false)');
    assert.ok(c.envelope.length>=3,text);
  }
  for(const text of [
    '80,1200\n80,1200\n80,1200', // repeated point
    '30,1000\n40,1200\n50,1400', // collinear
    '30,1000\n50,1500\n30,1500\n50,1000', // self-crossing
    '30,1000\n50,1000\n40,1000\n50,1500\n30,1500', // backtrack
    '30,1000\n50,1000\n50,1500\n30,1500\n50,1000', // repeated vertex
    '30,1000\n50,1000\n50,1500\n40,1000\n30,1500', // touches non-adjacent edge
    '30,0\n50,1000\n50,1500', // nonpositive weight
    '30,1000\n10001,1000\n50,1500'
  ]){
    c.envelopeInput.value=text;run(c,'parseEnvelope(false)');
    assert.equal(c.envelope.length,0,text);assert.match(hint.textContent,/not applied/i);
    c.status={dataset:{}};run(c,'envelopeState({ok:true,cg:80,W:1200},status)');
    assert.equal(c.status.textContent,'Unable to evaluate entered envelope');
    assert.notEqual(c.status.dataset.state,'inside');
  }
});
