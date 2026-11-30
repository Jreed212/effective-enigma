const functionalExercises = {
  'Cable Woodchop': ['Cable at shoulder height', 'Turn hips and shoulders together as you guide the handle across', 'Return slowly', 'Yanking with the arms or twisting through a fixed lower back', '8–12', 'per side', 5],
  'Suitcase Carry': ['One dumbbell or kettlebell', 'Walk tall with the load on one side and use short, even steps', 'Repeat on the other side', 'Leaning toward the weight or holding your breath', '20–40', 'seconds per side', 5],
  'Single-Arm Landmine Press': ['Landmine and barbell', 'Half-kneel with the sleeve by your shoulder and ribs stacked over hips', 'Press up and forward, then lower under control', 'Arching your low back or twisting at lockout', '8–12', 'per side', 2.5],
  'Single-Leg RDL': ['Dumbbell', 'Balance over a soft knee and hinge at the hip', 'Keep the pelvis square as the free leg travels back', 'Opening the hip or reaching by rounding your back', '8–12', 'per side', 5],
  'Landmine Rotation': ['Landmine and barbell', 'Hold the end with both hands in front of you', 'Pivot through hips and feet while guiding the bar across a comfortable arc', 'Forcing range or pulling through your lower back', '6–10', 'per side', 2.5],
  'Medicine Ball Rotational Throw': ['Throwing ball and suitable wall', 'Stand side-on and pivot through the feet and hips', 'Throw sharply, reset between attempts and repeat on both sides', 'Chasing fatigue or increasing load when throws slow', '3–5', 'throws per side', 0]
};
function installTechniqueLibrary() {
  for (const [name, [eq, first, second, mistake]] of Object.entries(functionalExercises)) {
    ex[name] = {cat:'Functional strength', eq, c:[first, second], m:[mistake],
      mus: name === 'Single-Leg RDL' ? 'Glutes · Hamstrings · Balance' : 'Trunk · Hips · Shoulders', sub:'Choose a controlled variation for the same movement pattern'};
  }
  ex['Face Pull'] = {cat:'Shoulders',eq:'Cable and rope',c:['Set the pulley near eye level','Pull the rope toward your face','Keep the ribs stacked as you return'],m:['Leaning back','Shrugging'],mus:'Rear delts · Upper back',sub:'Chest-Supported Dumbbell Row'};
  ex['Incline Barbell Bench Press'] = {cat:'Chest',eq:'Incline bench and barbell',c:['Plant feet and set upper back','Lower to upper chest under control','Press up without bouncing'],m:['Excessive incline','Losing upper-back position'],mus:'Chest · Triceps · Shoulders',sub:'Incline DB Bench'};
  ex['Overhead Rope Triceps Extension'] = {cat:'Arms',eq:'Cable and rope',c:['Face away from the cable','Extend through the elbows and control the return'],m:['Flaring elbows','Arching your back'],mus:'Triceps',sub:'Rope Triceps'};
}
const techniqueDemos = {
  'Face Pull':'https://www.nasm.org/resource-center/exercise-library/face-pull',
  'Cable Woodchop':'https://macrosinc.net/exercises/core/standing-cable-wood-chop/',
  'Suitcase Carry':'https://www.acefitness.org/resources/everyone/exercise-library/358/suitcase-carry/',
  'Single-Arm Landmine Press':'https://theprehabguys.com/vimeo-video/half-kneeling-single-arm-shoulder-press-landmine/',
  'Landmine Rotation':'https://www.dvidshub.net/video/640981/landmine-rotation',
  'Trap-Bar Deadlift':'https://www.roguefitness.com/theindex/movement-library/movement-demo-low-handle-trap-bar-deadlift',
  'Leg Press':'https://www.muscleandstrength.com/exercises/45-degree-leg-press.html',
  'Hammer Curl':'https://www.erikakehrwaldfitness.com/exercise-library/dumbbell-hammer-curl',
  'DB Romanian Deadlift':'https://www.nasm.org/resource-center/exercise-library/dumbbell-romanian-deadlift',
  'Hip Thrust':'https://www.notbroken.io/videos/hip-thrust-technique/',
  'Chest-Supported Dumbbell Row':'https://www.youtube.com/watch?v=DGEXRUUfiRs',
  'Cable Crunch':'https://weighttraining.guide/exercises/kneeling-cable-crunch/',
  'Incline Barbell Bench Press':'https://www.youtube.com/watch?v=BjGLs6KGWUc',
  'Overhead Rope Triceps Extension':'https://www.muscleandstrength.com/node/4118',

  'Single-Leg RDL':'https://www.acefitness.org/resources/everyone/exercise-library/127/single-arm-single-leg-romanian-dead-lift/',
  'Medicine Ball Rotational Throw':'https://www.acefitness.org/certifiednews/images/article/pdfs/Dynamic.pdf#page=4'
};
function demoLink(name) {
  const url = techniqueDemos[name] || (exerciseMedia[name]?.file ?
    'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(exerciseMedia[name].file.replaceAll(' ', '_')) : '');
  return url ? '<p><a href="' + url + '" target="_blank" rel="noopener noreferrer">Open technique reference</a></p>' : '';
}
function cycleAccessory(name, week, day) {
  const functional = functionalExercises[name];
  return {name, type:'acc', sets: week === 8 || functional ? 2 : day === 'C' ? 3 : 2,
    reps: functional?.[4] || '8–12', unit: functional?.[5] || (name === 'Bulgarian Split Squat' ? 'per side' : ''),
    increment: functional?.[6] ?? (['Leg Press','Hack Squat','Hip Thrust'].includes(name) ? 10 : name === 'Lateral Raise' ? 2.5 : 5)};
}
function renderProvisionalMaxes() {
  if (p().activeCycle !== 2 || p().provisionalConfirmed || Object.keys(p().cal).length) return;
  work.insertAdjacentHTML('afterbegin','<div class="card"><h3>Confirm provisional Cycle 2 training maxes</h3><p>Squat 265 lb · Bench 245 lb · Trap bar 330 lb · Overhead press 140 lb</p><button class="btn" id="confirmMaxes">Use these training maxes</button></div>');
  document.querySelector('#confirmMaxes').onclick = () => {
    if (!confirm('Use these provisional training maxes for this lifter?')) return;
    mainLifts.forEach((lift, i) => p().cal[lift] = {tm:[265,245,330,140][i], provisional:true});
    p().provisionalConfirmed = true;
    save();
    render();
  };
}
