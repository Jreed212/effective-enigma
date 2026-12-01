/* Shared workout rules. Historical records are read in their original format. */
const Cycle2 = (() => {
  const days = ['A', 'B', 'C'];
  const key = (week, day) => week + '-' + day;
  const statuses = {manual: 'Historical', timeout: 'Historical', completed: 'Completed', partial: 'Partial', skipped: 'Skipped'};
  const number = value => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value));
  const positive = value => number(value) && Number(value) > 0;
  const reps = value => positive(value) && Number.isInteger(Number(value));
  const confirmed = (set, item, strict) =>
    !!set && (!strict || set.done === true) && (item.unit === 'seconds per side' ? positive(set.reps) : reps(set.reps)) &&
    (!['per side','throws per side'].includes(item.unit) || reps(set.right)) &&
    (item.unit !== 'seconds per side' || (positive(set.right) && positive(set.distance) && positive(set.rightDistance))) &&
    (item.unit === 'throws per side' || (number(set.weight) && Number(set.weight) >= 0));
  const targets = value => String(value).match(/\d+/g)?.map(Number) || [];
  const effort = value => value === '4+' ? 4 : number(value) && /^[0-4]$/.test(String(value)) ? Number(value) : null;
  function latest(logs, name, week, day) {
    const slot = week * 3 + days.indexOf(day);
    for (const log of [...logs].sort((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt))) {
      if (log.week * 3 + days.indexOf(log.workout) >= slot || log.completionReason === 'skipped') continue;
      const item = log.items?.find(entry => entry.name === name);
      if (!item || item.skipped) continue;
      const sets = (item.sets || []).filter(set => confirmed(set, item, log.format === 2) && number(set.weight));
      if (sets.length) return {item, sets, rir: effort(item.rir), week: log.week};
    }
    return null;
  }
  function archivedAccessory(item, cycles) {
    if (item.type === 'main' || item.unit === 'throws per side') return null;
    const logs = (cycles || []).flatMap(cycle => cycle.logs || []);
    for (const log of logs.sort((a,b) => Date.parse(b.endedAt) - Date.parse(a.endedAt))) {
      if (log.completionReason === 'skipped') continue;
      const prior = log.items?.find(entry => entry.name === item.name && !entry.skipped);
      if (!prior) continue;
      const sets = (prior.sets || []).filter(set => set.done !== false && confirmed(set,item,log.format === 2) && positive(set.weight));
      if (sets.length) return {weight:Math.min(...sets.map(set => Number(set.weight))),note:'Last confirmed load from your previous cycle'};
    }
    return null;
  }
  function recommend(item, history, tm, week) {
    const recovery = week === 8;
    const round = value => Math.round(value / 5) * 5;
    const [min, max = min] = targets(item.reps);
    if (item.type === 'main') {
      if (!(tm > 0)) return {weight: '', note: 'Confirm a training max in Week 0'};
      const base = round(tm * item.pct);
      if (!history || recovery || history.week === 8) return {weight: base, note: recovery ? 'Planned recovery load' : 'Planned load'};
      const {sets, item: prior, rir} = history;
      const loaded = sets.filter(set => Number(set.weight) > 0);
      if (!loaded.length) return {weight: base, note: 'Planned load'};
      const previous = Math.min(...loaded.map(set => Number(set.weight)));
      const [priorMin] = targets(prior.repsTarget);
      const complete = prior.setsTarget > 0 && loaded.length >= prior.setsTarget && priorMin > 0;
      const missed = complete && loaded.some(set => Number(set.reps) < priorMin);
      const projected = prior.pct > 0 ? round(previous * item.pct / prior.pct) : base;
      if (missed || rir === 0) return {weight: Math.max(5, Math.min(base, projected - 5)), note: 'Adjusted after the last confirmed effort'};
      if (complete && rir >= 3) return {weight: Math.min(base + 10, projected + 5), note: 'Earned increase from confirmed sets'};
      return {weight: Math.min(base, projected), note: 'Based on the last confirmed load and this week’s intensity'};
    }
    if (!history) return {weight: '', note: item.unit === 'throws per side' ? 'Choose a light ball and keep each throw quick' : 'Choose a comfortable starting load'};
    const {sets, item: prior, rir} = history;
    const weight = Math.min(...sets.map(set => Number(set.weight)));
    if (item.unit === 'throws per side') return {weight,note:'Keep the ball light and each throw quick'};
    if (item.unit === 'seconds per side') {
      const duration = Math.floor(Math.min(...sets.map(set => Math.min(+set.reps,+set.right))) / 5) * 5;
      const ready = !recovery && rir >= 2 && prior.setsTarget > 0 && sets.length >= prior.setsTarget;
      if (ready && duration >= max) return {weight:weight + item.increment,note:'Earned +' + item.increment + ' lb. Restart at ' + min + ' seconds per side.'};
      const seconds = Math.min(max,Math.max(min,duration + (ready ? 5 : 0)));
      return {weight,note:'Aim for ' + seconds + ' seconds per side at this load'};
    }
    const earned = !recovery && item.increment && prior.setsTarget > 0 && sets.length >= prior.setsTarget && rir >= 2 &&
      sets.every(set => Number(set.reps) >= max && (item.unit !== 'per side' || Number(set.right) >= max));
    return {weight: earned ? weight + item.increment : weight, note: earned ? 'Earned +' + item.increment + ' lb. Start at ' + min + ' reps.' : 'Last confirmed load'};
  }
  function classify(items) {
    const count = items.reduce((sum, item) => sum + (item.skipped ? 0 : item.sets.filter(set => confirmed(set, item, true)).length), 0);
    if (!count) return null;
    return items.every(item => !item.skipped && item.sets.length === item.setsTarget &&
      item.sets.every(set => confirmed(set, item, true))) ? 'completed' : 'partial';
  }
  function next(logs, schedule, today) {
    const resolved = new Set(logs.map(log => key(log.week, log.workout)));
    for (let week = 1; week <= 12; week++) {
      for (const w of days) {
        const date = schedule?.[key(week, w)];
        if (!resolved.has(key(week, w)) && (!date || date <= today)) return {week, w, date};
      }
    }
    return null;
  }
  return {days, key, statuses, confirmed, effort, latest, archivedAccessory, recommend, classify, next};
})();
if (typeof module !== 'undefined') module.exports = Cycle2;
