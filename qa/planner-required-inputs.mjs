import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {parsePlannerInputs}=createRequire(import.meta.url)('../assets/navlog-core.js');
const valid={tas:100,burn:0,windDir:0,windSpeed:0,variation:0};
assert.deepEqual(parsePlannerInputs(valid),{values:valid,issues:[]});
assert.deepEqual(parsePlannerInputs({tas:'100',burn:'0',windDir:'0',windSpeed:'0',variation:'0'}),{values:valid,issues:[]});
for(const key of Object.keys(valid))for(const value of ['', '   ',undefined,null,true,[],{},NaN,Infinity,'bad']){
 const result=parsePlannerInputs({...valid,[key]:value});
 assert.equal(result.values[key],null);assert.equal(result.issues.length,1);
}
for(const [key,value] of [['tas',0],['tas',-5],['burn',-1],['windDir',-1],['windDir',361],['windSpeed',-1]]){
 assert.equal(parsePlannerInputs({...valid,[key]:value}).values[key],null);
}
assert.equal(parsePlannerInputs({...valid,windDir:360,variation:-12}).issues.length,0);
console.log('Explicit planning inputs: numeric zeros, absent, malformed and invalid ranges checked.');
