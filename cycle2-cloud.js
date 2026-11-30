let cloudReady = false;
let cloudTimer;
let cloudVersion;
let cloudConflict = false;
let signedOutProfile;

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(S));
    return true;
  } catch {
    alert('Device storage is full or unavailable. Export a backup before closing this page.');
    return false;
  }
}
const accountProfile = () => cloudSession && S.profiles.find(profile => profile.id === 'cloud-' + cloudSession.user.id);
const ownsProfile = () => cloudSession && p().id === 'cloud-' + cloudSession.user.id;

function showSync(message) {
  cloudMessage = message;
  const status = document.querySelector('#syncStatus');
  if (status) status.textContent = message;
  if (cloudSession) document.querySelector('#headerSync').textContent = message;
}
function save() {
  const profile = p();
  profile.selection = {week:S.week,workout:S.workout};
  if (ownsProfile()) {
    profile.pendingSync = true;
    profile.syncChangeId = sessionId();
    profile.revision = (profile.revision || 0) + 1;
  }
  if (persist()) scheduleCloudSync();
}
function scheduleCloudSync() {
  if (cloudConflict || !accountProfile()?.pendingSync) return;
  showSync('Saved on this device · cloud pending');
  if (!cloudReady || cloudBusy) return;
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(runCloudSync, 600);
}
async function runCloudSync() {
  const profile = accountProfile();
  if (!cloudReady || cloudBusy || !profile?.pendingSync) return;
  const snapshot = structuredClone(profile);
  delete snapshot.cloudVersion;
  delete snapshot.pendingSync;
  cloudBusy = true;
  try {
    try {
      cloudVersion = await StrengthCloud.writeRebuild(snapshot, cloudVersion);
    } catch (error) {
      const remote = await StrengthCloud.readRebuild().catch(() => null);
      if (!snapshot.syncChangeId || remote?.state?.syncChangeId !== snapshot.syncChangeId) throw error;
      cloudVersion = remote.version;
    }
    profile.cloudVersion = cloudVersion;
    if (profile.revision === snapshot.revision) delete profile.pendingSync;
    persist();
    showSync(profile.pendingSync ? 'Saved on this device · cloud pending' : 'Cloud confirmed');
  } catch (error) {
    if (error.code === 'SYNC_CONFLICT') {cloudReady = false; cloudConflict = true;}
    showSync(error.code === 'SYNC_CONFLICT'
      ? 'Cloud changed on another device · local edits saved. Open Profile to resolve.'
      : 'Saved on this device · cloud unavailable. Retry from Profile.');
  } finally {
    cloudBusy = false;
    if (cloudConflict) renderProfile();
    if (cloudReady && profile.revision !== snapshot.revision) scheduleCloudSync();
  }
}
async function openCloudAccount() {
  cloudReady = false;
  cloudConflict = false;
  editingWorkout = null;
  const uid = cloudSession.user.id;
  const id = 'cloud-' + uid;
  const cached = S.profiles.find(profile => profile.id === id);
  signedOutProfile = S.profiles.find(profile => profile.id === S.profileId && !profile.id.startsWith('cloud-'))?.id ||
    S.profiles.find(profile => !profile.id.startsWith('cloud-'))?.id;
  let profile = cached || baseProfile(id, 'Lifter');
  if (!cached) S.profiles.push(profile);
  S.profileId = id;
  try {
    const row = await StrengthCloud.readRebuild();
    if (profile.pendingSync && profile.syncChangeId && row?.state?.syncChangeId === profile.syncChangeId) delete profile.pendingSync;
    if (profile.pendingSync && (row?.version ?? null) !== (profile.cloudVersion ?? null)) {
      cloudConflict = true;
      showSync('Cloud changed on another device · local edits saved. Open Profile to resolve.');
      return;
    }
    cloudVersion = row?.version ?? null;
    if (!profile.pendingSync) {
      const loaded = row?.state || await StrengthCloud.pullUserState().then(legacy =>
        legacy?.profile ? StrengthCloud.toLocal(legacy, profile).profile : profile);
      if (!profile.pendingSync) profile = loaded;
      profile.id = id;
      profile.accountId = uid;
      S.profiles[S.profiles.findIndex(entry => entry.id === id)] = profile;
    }
    profile.cloudVersion = cloudVersion;
    cloudReady = true;
    showSync(profile.pendingSync ? 'Saved on this device · cloud pending' : 'Cloud connected');
    scheduleCloudSync();
    await loadGroupHub(false);
  } catch {
    showSync('Cloud data unavailable · device copy available');
  } finally {
    S.week = profile.selection?.week ?? (profile.activeCycle > 1 ? 0 : 1);
    S.workout = profile.selection?.workout ?? 'A';
    persist();
  }
}
async function cloudLogin(email, password, mode) {
  if (cloudBusy) return;
  cloudBusy = true;
  try {
    const result = mode === 'signup' ? await StrengthCloud.signUp(email, password) : await StrengthCloud.signIn(email, password);
    if (result.error) throw result.error;
    cloudSession = result.data.session;
    if (cloudSession) await openCloudAccount();
    else showSync('Check your email to confirm your account, then sign in.');
  } catch (error) {
    showSync(error.message || 'Sign-in failed');
  } finally {
    cloudBusy = false;
    scheduleCloudSync();
    render();
  }
}
async function initCloudAuth() {
  if (!StrengthCloud.configured()) return;
  try {
    cloudSession = await StrengthCloud.session();
    if (cloudSession) await openCloudAccount();
  } catch {
    showSync('Cloud connection needs attention');
  }
  render();
}
async function cloudLogout() {
  if (cloudBusy) return;
  cloudBusy = true;
  try {
    const result = await StrengthCloud.signOut();
    if (result?.error) throw result.error;
    clearTimeout(cloudTimer);
    cloudReady = false;
    cloudConflict = false;
    cloudSession = null;
    groupHub = {mine:[],available:[],requests:[],loaded:false,error:''};
    groupStatsState = {groupId:'',rows:[],loading:false,error:''};
    S.profileId = signedOutProfile || S.profiles.find(profile => !profile.id.startsWith('cloud-'))?.id;
    S.week = p().selection?.week ?? 1;
    S.workout = p().selection?.workout ?? 'A';
    editingWorkout = null;
    persist();
    showSync('Signed out');
  } catch (error) {
    showSync(error.message || 'Sign-out failed');
  } finally {
    cloudBusy = false;
    render();
  }
}
async function resolveCloudConflict() {
  if (cloudBusy || !cloudConflict || !confirm('Keep a separate local recovery copy, then load the current cloud copy?')) return;
  const profile = accountProfile();
  if (!profile) return;
  const id = 'local-' + sessionId();
  const backup = {...structuredClone(profile), id, accountId:id, name:profile.name + ' (recovery copy)'};
  delete backup.pendingSync;
  delete backup.cloudVersion;
  S.profiles.push(backup);
  if (!persist()) {S.profiles.pop(); return;}
  delete profile.pendingSync;
  cloudBusy = true;
  try {
    await openCloudAccount();
    if (!cloudReady) {
      profile.pendingSync = true;
      persist();
    }
  } finally {
    cloudBusy = false;
    render();
  }
}
window.addEventListener('online', async () => {
  if (cloudSession && !cloudReady && !cloudConflict && !cloudBusy) {
    cloudBusy = true;
    try {await openCloudAccount();} finally {cloudBusy = false; render();}
  }
  scheduleCloudSync();
});
