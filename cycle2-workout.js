const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[char]);
const draftKey = () => Cycle2.key(S.week, S.workout);
let editingWorkout = null;

function draftFor(profile) {
  profile.drafts ||= {};
  const old = profile.active;
  if (old) {
    profile.drafts[Cycle2.key(old.week, old.workout)] ??= old;
    profile.active = null;
  }
  return profile.drafts;
}

function workingPlan() {
  return plan(S.week, S.workout).map(item => {
    const history = Cycle2.latest(p().logs, item.name, S.week, S.workout);
    const recommendation = Cycle2.recommend(item, history, p().cal[item.name]?.tm, S.week);
    const load = recommendation.weight;
    const ramps = item.type === 'main' && load > 45
      ? (load >= 225 ? [[.40,8],[.60,4],[.78,2]] : [[.45,8],[.70,3]])
      : [];
    const warmups = ramps.map(([pct, reps]) => ({weight: Math.max(45, round5(load * pct)), reps}))
      .filter((set, i, all) => set.weight < load && all.findIndex(other => other.weight === set.weight) === i);
    return {...item, recommendation, warmups};
  });
}

function workoutDraft() {
  const drafts = draftFor(p());
  const draft = drafts[draftKey()] ||= {
    id: crypto.randomUUID(), week: S.week, workout: S.workout, startedAt: new Date().toISOString(), items: {}
  };
  // Old drafts used numeric exercise positions from the old rotation.
  if (!draft.plan) {
    draft.plan = draft.legacy ? legacyPlan(S.week, S.workout, draft.legacy === 'patched') : workingPlan();
  }
  return draft;
}

function finishWorkout(skip) {
  const profile = p();
  const draft = editingWorkout || workoutDraft();
  const items = draft.plan.map((item, index) => {
    const entry = draft.items[index] || {};
    const {recommendation, warmups: rampPlan, ...target} = item;
    const sets = Array.from({length: item.sets}, (_, i) => entry.sets?.[i] || {});
    const rir = entry.skipped || item.unit === 'throws per side' || !Cycle2.confirmed(sets.at(-1), item, true)
      ? null : Cycle2.effort(entry.rir) === null ? null : entry.rir;
    return {...target, setsTarget: item.sets, repsTarget: item.reps, sets, rir,
      skipped: !!entry.skipped, warmups: Object.values(entry.warmups || {})};
  });
  const status = skip ? 'skipped' : Cycle2.classify(items);
  if (!status) return alert('Confirm at least one working set before finishing, or skip the workout.');
  if (status === 'partial' && !confirm('Save this workout as partial?')) return;
  const now = new Date().toISOString();
  const existing = profile.logs.find(log => log.id === draft.id && log.completionReason !== 'skipped');
  const log = {...existing, id: draft.id, format: 2, cycleNumber: profile.activeCycle, week: draft.week,
    workout: draft.workout, startedAt: draft.startedAt, endedAt: existing?.endedAt || now, updatedAt: now,
    durationMinutes: existing?.durationMinutes ?? Math.max(0, Math.round((Date.parse(now) - Date.parse(draft.startedAt)) / 60000)),
    completionReason: status, items: skip ? [] : items};
  profile.logs = [...profile.logs.filter(entry => entry.id !== log.id), log];
  if (!editingWorkout || profile.skippedDrafts?.[draft.id]) delete draftFor(profile)[draftKey()];
  if (profile.skippedDrafts) delete profile.skippedDrafts[draft.id];
  editingWorkout = null;
  save();
  S.tab = 'progress';
  render();
}

function editWorkout(id) {
  const log = p().logs.find(entry => entry.id === id);
  if (!log || log.completionReason === 'skipped') return;
  editingWorkout = {id, week: log.week, workout: log.workout, startedAt: log.startedAt,
    plan: log.items.map(item => ({name:item.name, type:item.type, sets:item.sets.length,
      reps:item.repsTarget, pct:item.pct, unit:item.unit, warmups: item.warmups || []})),
    items: Object.fromEntries(log.items.map((item, i) => [i, {...structuredClone(item),
      sets:item.sets.map(set => ({...set, done: log.format === 2 ? !!set.done : Cycle2.confirmed(set, item, false)}))}]))};
  S.week = log.week;
  S.workout = log.workout;
  S.tab = 'work';
  render();
}

function setEntry(set, item, suggestion, path, index, warmup = false) {
  const input = (field, title, mode, hint = '') => '<input data-entry="' + path + ':' + field +
    '" aria-label="' + escapeHtml(title + ', set ' + index) + '" inputmode="' + mode + '" value="' +
    escapeHtml(set[field]) + '" placeholder="' + escapeHtml(hint || title) + '">';
  const paired = ['per side', 'seconds per side', 'throws per side'].includes(item.unit);
  const carry = item.unit === 'seconds per side';
  const unit = carry ? 'seconds' : item.unit === 'throws per side' ? 'throws' : 'reps';
  return '<div class="cycle-set"><b>' + (warmup ? 'W' : '') + index + '</b><div class="cycle-fields">' +
    input('weight', 'lb', 'decimal', suggestion.weight !== '' && suggestion.weight != null ? 'Suggested ' + suggestion.weight + ' lb' : '') +
    input('reps', paired ? 'Left ' + unit : unit, 'numeric', warmup ? 'Suggested ' + suggestion.reps : '') +
    (paired ? input('right', 'Right ' + unit, 'numeric') : '') +
    (carry ? input('distance', 'Left feet', 'decimal') + input('rightDistance', 'Right feet', 'decimal') : '') +
    '</div><label class="cycle-check"><input type="checkbox" data-entry="' + path + ':done" ' +
    (set.done ? 'checked' : '') + '> Done</label></div>';
}

function renderCycleWorkout() {
  if (+S.week === 0) {
    renderWeek0();
    renderProvisionalMaxes();
    return;
  }
  const saved = draftFor(p())[draftKey()];
  const draft = editingWorkout || saved;
  const existing = !editingWorkout && p().logs.find(log => +log.week === +S.week && log.workout === S.workout);
  if (existing) {
    work.innerHTML = '<div class="card"><h2>Week ' + S.week + ' · Workout ' + escapeHtml(S.workout) + '</h2>' +
      '<p>' + (Cycle2.statuses[existing.completionReason] || 'Historical') + '</p>' +
      '<button class="btn" id="otherWorkout">Choose another workout</button>' +
      (existing.completionReason === 'skipped' ? '<button class="btn" id="reopenWorkout">Reopen skipped workout</button>' :
        '<button class="btn" id="editCurrentWorkout">Edit saved workout</button>') + '</div>';
    otherWorkout.onclick = () => {
      const next = Cycle2.next(p().logs, p().schedule, localDateKey());
      S.week = next?.week ?? 0;
      S.workout = next?.w ?? 'A';
      render();
    };
    if (existing.completionReason === 'skipped') reopenWorkout.onclick = () => {
      const reopened = p().skippedDrafts?.[existing.id];
      const newDraft = reopened || {id:existing.id,week:S.week,workout:S.workout,startedAt:new Date().toISOString(),items:{}};
      editingWorkout = {...newDraft, plan:newDraft.plan || workingPlan()};
      render();
    };
    else editCurrentWorkout.onclick = () => editWorkout(existing.id);
    return;
  }
  const items = draft?.plan || (saved?.legacy ? legacyPlan(S.week, S.workout, (draft || saved).legacy === 'patched') : workingPlan());
  const date = p().schedule?.[draftKey()] || '';
  work.innerHTML = '<div class="card">' + (editingWorkout ? '<h2>Edit saved workout</h2>' :
    '<div class="grid2"><label>Week<select id="cycleWeek"><option value="0">Week 0 · Calibration</option>' +
    Array.from({length:12}, (_, i) => '<option value="' + (i + 1) + '"' + (S.week === i + 1 ? ' selected' : '') + '>Week ' + (i + 1) + '</option>').join('') +
    '</select></label><label>Workout<select id="cycleDay">' + Cycle2.days.map(day =>
      '<option' + (day === S.workout ? ' selected' : '') + '>' + day + '</option>').join('') + '</select></label></div>' +
    '<p>' + (saved ? 'Draft saved on this device' : 'Enter actuals and check Done for each working set.') + '</p>' +
    '<label>Reschedule to <input id="cycleDate" type="date" value="' + escapeHtml(date) + '"></label>' +
    '<button class="btn" id="moveWorkout">Save date</button>') + '</div>' +
    items.map((item, index) => {
      const entry = draft?.items?.[index] || {};
      const suggestion = item.recommendation || {};
      return '<div class="card"><div class="row"><b>' + escapeHtml(item.name) + '</b><button class="btn" data-tech="' +
        escapeHtml(item.name) + '">Technique</button></div><p>' + item.sets + ' × ' + escapeHtml(item.reps) +
        (item.unit ? ' ' + item.unit : ' reps') + (suggestion.weight != null && suggestion.weight !== '' ? ' · Suggested ' + suggestion.weight + ' lb' : '') +
        '</p><p class="small muted">' + (suggestion.note || '') +
        (item.type === 'main' ? ' · Target ' + (S.week === 12 ? '1–2' : '2–3') + ' RIR' : '') + '</p>' +
        '<label><input type="checkbox" data-entry="' + index + ':skipped" ' + (entry.skipped ? 'checked' : '') + '> Skip exercise</label>' +
        (entry.skipped ? '' : ((item.warmups || []).length ? '<p><b>Warm-ups</b></p>' : '') +
        (item.warmups || []).map((ramp, i) => setEntry(entry.warmups?.[i] || {}, item, ramp, index + ':warmups:' + i, i + 1, true)).join('') +
        '<p><b>Working sets</b></p>' +
        Array.from({length:item.sets}, (_, i) => setEntry(entry.sets?.[i] || {}, item, suggestion, index + ':sets:' + i, i + 1)).join('') +
        (item.unit === 'throws per side' ? '' : '<label>Final working set RIR (optional)<select data-entry="' + index +
          ':rir"><option value="">—</option>' + ['0','1','2','3','4+'].map(value =>
          '<option' + (String(entry.rir) === value ? ' selected' : '') + '>' + value + '</option>').join('') + '</select></label>')) + '</div>';
    }).join('') + '<div class="buttons"><button class="btn primary" id="finishWorkout">Finish workout</button>' +
    (editingWorkout ? '<button class="btn" id="cancelEdit">Cancel edit</button>' :
      '<button class="btn" id="skipWorkout">Skip workout</button>') + '</div>';
  work.querySelectorAll('[data-entry]').forEach(el => el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', () => {
    const active = editingWorkout || workoutDraft();
    const [item, group, index, field] = el.dataset.entry.split(':');
    const entry = active.items[item] ||= {};
    const value = el.type === 'checkbox' ? el.checked : el.value;
    if (field) {
      entry[group] ||= {};
      entry[group][index] ||= {};
      entry[group][index][field] = value;
    } else entry[group] = value;
    if (!editingWorkout) save();
    if (group === 'skipped') renderCycleWorkout();
  }));
  work.querySelectorAll('[data-tech]').forEach(button => button.onclick = () => openTech(button.dataset.tech));
  work.querySelector('#finishWorkout').onclick = () => finishWorkout(false);
  if (editingWorkout) {
    cancelEdit.onclick = () => { editingWorkout = null; S.tab = 'progress'; render(); };
    return;
  }
  const select = () => {S.week = +cycleWeek.value; S.workout = cycleDay.value; persist(); render();};
  cycleWeek.onchange = cycleDay.onchange = select;
  moveWorkout.onclick = () => {
    (p().schedule ||= {})[draftKey()] = cycleDate.value;
    save();
    render();
  };
  skipWorkout.onclick = () => {
    if (confirm('Skip this workout? Any existing draft will remain available separately.')) {
      const prior = draftFor(p())[draftKey()];
      if (prior) (p().skippedDrafts ||= {})[prior.id] = prior;
      finishWorkout(true);
    }
  };
}
