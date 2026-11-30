const {test} = require('node:test');
const assert = require('node:assert/strict');
const cycle = require('../cycle2-model.js');

const working = {weight:'100', reps:'8', done:true};
const item = {name:'Back Squat', type:'main', setsTarget:2, repsTarget:8, pct:.625};
const prior = {item, sets:[working,working], rir:3, week:1};
const next = {type:'main', reps:8, pct:.65};

test('blank effort remains unknown and zero is actual failure-level effort', () => {
  for (const value of ['', null, undefined, ' ', 'bad']) assert.equal(cycle.effort(value), null);
  assert.equal(cycle.effort('0'), 0);
  assert.equal(cycle.effort('4+'), 4);
});
test('set classification uses actuals, confirmation and per-side data', () => {
  assert.equal(cycle.classify([{...item, sets:[working,working]}]), 'completed');
  assert.equal(cycle.classify([{...item, sets:[working,{...working,done:false}]}]), 'partial');
  assert.equal(cycle.classify([{...item, sets:[{...working,weight:''}]}]), null);
  assert.equal(cycle.classify([{...item, skipped:true, sets:[working,working]}]), null);
  assert.equal(cycle.confirmed({...working, weight:''}, {unit:'throws per side'}, true), false);
  assert.equal(cycle.confirmed({...working, right:'4', weight:''}, {unit:'throws per side'}, true), true);
  assert.equal(cycle.confirmed({...working,right:30,distance:60}, {unit:'seconds per side'}, true), false);
});
test('earned increases, missed confirmed reps, unknown effort and recovery', () => {
  assert.equal(cycle.recommend(next, prior, 160, 2).weight, 110);
  assert.equal(cycle.recommend(next, {...prior,rir:null,sets:[working]}, 160, 2).weight, 105);
  assert.equal(cycle.recommend(next, {...prior,rir:0}, 160, 2).weight, 100);
  assert.equal(cycle.recommend({...next,pct:.60},prior,160,8).weight, 95);
  assert.equal(cycle.recommend(next,prior,0,2).weight, '');
});
test('accessories earn equipment increments only with all planned sets and effort', () => {
  const accessory = {type:'acc', increment:2.5, reps:'8–12', unit:'per side'};
  const reps = {...working,reps:'12',right:'12',weight:'20'};
  const history = {...prior,sets:[reps,reps]};
  assert.equal(cycle.recommend(accessory,history,0,2).weight,22.5);
  assert.equal(cycle.recommend(accessory,{...history,rir:null},0,2).weight,20);
  assert.equal(cycle.recommend(accessory,{...history,sets:[reps]},0,2).weight,20);
  assert.equal(cycle.recommend({...accessory,increment:0},history,0,2).weight,20);
});
test('skip and reschedule advance the due list, and skipped sessions never guide progression', () => {
  const skipped = {week:1,workout:'A',completionReason:'skipped',endedAt:'2026-10-12',items:[{...item,sets:[working]}]};
  const before = {week:0,workout:'Aux',endedAt:'2026-10-01',items:[{...item,sets:[working]}]};
  assert.deepEqual(cycle.next([skipped],{'1-B':'2026-12-01'},'2026-11-30'),{week:1,w:'C',date:undefined});
  assert.equal(cycle.latest([before,skipped],item.name,2,'A').week,0);
});
