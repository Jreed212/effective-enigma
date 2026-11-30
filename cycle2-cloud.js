let cloudReady = false;
let cloudTimer;
let cloudVersion;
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
const ownsProfile = () => cloudSession && p().id === 'cloud-' + cloudSession.user.id;

function showSync(message) {
  cloudMessage = message;
  const status = document.querySelector('#syncStatus');
  if (status) status.textContent = message;
}
function save() {
  const profile = p();
  profile.selection = {week:S.week,workout:S.workout};
  if (ownsProfile()) {
    profile.pendingSync = true;
    profile.revision = (profile.revision || 0) + 1;
  }
  if (persist()) scheduleCloudSync();
}
function scheduleCloudSync() {
  if (!ownsProfile() || !p().pendingSync) return;
  showSync('Saved on this device · cloud pending');
  if (!cloudReady || cloudBusy) return;
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(runCloudSync, 600);
}
async function runCloudSync() {
  if (!cloudReady || !ownsProfile() || cloudBusy || !p().pendingSync) return;
  const profile = p();
  const snapshot = structuredClone(profile);
  delete snapshot.cloudVersion;
  delete snapshot.pendingSync;
  cloudBusy = true;
  try {
    cloudVersion = await StrengthCloud.writeRebuild(snapshot, cloudVersion);
    profile.cloudVersion = cloudVersion;
    if (profile.revision === snapshot.revision) delete profile.pendingSync;
    persist();
    showSync(profile.pendingSync ? 'Saved on this device · cloud pending' : 'Cloud confirmed');
  } catch (error) {
    if (error.code === 'SYNC_CONFLICT') cloudReady = false;
    showSync(error.code === 'SYNC_CONFLICT'
      ? 'Cloud changed on another device · local edits saved. Export a backup and reconcile before retrying.'
      : 'Saved on this device · cloud unavailable. Retry from Profile.');
  } finally {
    cloudBusy = false;
    if (cloudReady && profile.revision !== snapshot.revision) scheduleCloudSync();
  }
}
async function openCloudAccount() {
  cloudReady = false;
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
    if (profile.pendingSync && (row?.version ?? null) !== (profile.cloudVersion ?? null)) {
      showSync('Cloud changed on another device · local edits saved. Export a backup and reconcile before retrying.');
      return;
    }
    cloudVersion = row?.version ?? null;
    if (!profile.pendingSync) {
      if (row) profile = row.state;
      else {
        const legacy = await StrengthCloud.pullUserState();
        if (legacy?.profile) profile = StrengthCloud.toLocal(legacy, profile).profile;
      }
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
    cloudSession = null;
    groupHub = {mine:[],available:[],requests:[],loaded:false,error:''};
    groupStatsState = {groupId:'',rows:[],loading:false,error:''};
    S.profileId = signedOutProfile || S.profiles.find(profile => !profile.id.startsWith('cloud-'))?.id;
    persist();
    showSync('Signed out');
  } catch (error) {
    showSync(error.message || 'Sign-out failed');
  } finally {
    cloudBusy = false;
    render();
  }
}
window.addEventListener('online', () => scheduleCloudSync());
