// Strength Cycle cloud adapter
// This file is inactive until CLOUD_CONFIG is populated.
window.CLOUD_CONFIG = window.CLOUD_CONFIG || {
  supabaseUrl: '',
  supabaseAnonKey: ''
};

window.StrengthCloud = (() => {
  let client = null;
  const configured = () => Boolean(window.CLOUD_CONFIG.supabaseUrl && window.CLOUD_CONFIG.supabaseAnonKey);
  function init(){
    if (client) return client;
    if(!configured() || !window.supabase) return null;
    client = window.supabase.createClient(window.CLOUD_CONFIG.supabaseUrl, window.CLOUD_CONFIG.supabaseAnonKey, {
      auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}
    });
    return client;
  }
  async function session(){
    if(!client) init();
    if (!client) return null;
    const {data,error} = await client.auth.getSession();
    if (error) throw error;
    return data.session;
  }
  async function signUp(email,password){ if(!client) init(); return client.auth.signUp({email,password}); }
  async function signIn(email,password){ if(!client) init(); return client.auth.signInWithPassword({email,password}); }
  async function signOut(){ if(!client) init(); return client?.auth.signOut(); }

  async function allRows(table, uid, order) {
    const rows = [];
    for (let offset = 0; ; offset += 500) {
      let query = client.from(table).select('*').eq('user_id', uid);
      for (const column of order) query = query.order(column);
      const page = await query.range(offset, offset + 499);
      if (page.error) throw page.error;
      rows.push(...page.data);
      if (page.data.length < 500) return rows;
    }
  }
  async function pullUserState(){
    const s = await session();
    if (!s) return null;
    const uid = s.user.id;
    const [profile, calibrations, checkins, logs, tmHistory, cycles, member] = await Promise.all([
      client.from('profiles').select('*').eq('id',uid).maybeSingle(),
      allRows('calibrations', uid, ['cycle_number','lift']),
      allRows('checkins', uid, ['checkin_date','id']),
      allRows('workout_logs', uid, ['started_at','id']),
      allRows('tm_history', uid, ['created_at','id']),
      allRows('program_cycles', uid, ['cycle_number']),
      client.from('group_members').select('group_id,role,training_groups(id,name,join_code,owner_id)').eq('user_id',uid)
    ]);
    if (profile.error) throw profile.error;
    if (member.error) throw member.error;
    return {user:s.user,profile:profile.data,calibrations,checkins,logs,tmHistory,cycles,memberships:member.data || []};
  }

async function groupStats(groupId){
    const s=await session(); if(!s) throw new Error('Not signed in');
    const [legacy, cycle] = await Promise.all([
      client.rpc('group_stats', {p_group_id:groupId}),
      client.rpc('cycle2_group_results', {p_group_id:groupId})
    ]);
    if (legacy.error) throw legacy.error;
    if (cycle.error) throw cycle.error;
    const old = new Map((legacy.data || []).map(row => [row.member_id,row]));
    return (cycle.data || []).map(row => ({...old.get(row.member_id), ...row}));
  }
  async function createGroup(name,joinCode){
    const s=await session(); if(!s) throw new Error('Not signed in');
    const {data,error}=await client.rpc('create_training_group',{p_name:name,p_join_code:joinCode});
    if(error) throw error;
    return {id:data,name,join_code:String(joinCode).toUpperCase(),owner_id:s.user.id};
  }
  async function joinGroup(joinCode){
    const s=await session(); if(!s) throw new Error('Not signed in');
    const {data:gid,error}=await client.rpc('join_training_group',{p_code:joinCode});
    if(error) throw error;
    return {id:gid,join_code:String(joinCode).toUpperCase()};
  }
  async function leaveGroup(groupId){
    const s=await session(); if(!s) throw new Error('Not signed in'); const uid=s.user.id;
    const {error}=await client.from('group_members').delete().eq('group_id',groupId).eq('user_id',uid);
    if(error) throw error;
  }
async function listMyGroups(){
    const s=await session(); if(!s) throw new Error('Not signed in');
    const {data,error}=await client.rpc('list_my_groups'); if(error) throw error; return data||[];
  }
  async function listJoinableGroups(){
    const s=await session(); if(!s) throw new Error('Not signed in');
    const {data,error}=await client.rpc('list_joinable_groups'); if(error) throw error; return data||[];
  }
  async function requestGroupJoin(groupId){
    const s=await session(); if(!s) throw new Error('Not signed in');
    const {error}=await client.rpc('request_group_join',{p_group_id:groupId}); if(error) throw error;
  }
  async function listOwnedGroupRequests(){
    const s=await session(); if(!s) throw new Error('Not signed in');
    const {data,error}=await client.rpc('list_owned_group_requests'); if(error) throw error; return data||[];
  }
  async function respondGroupJoinRequest(requestId,approve){
    const s=await session(); if(!s) throw new Error('Not signed in');
    const {error}=await client.rpc('respond_group_join_request',{p_request_id:requestId,p_approve:!!approve}); if(error) throw error;
  }
  
  async function readRebuild() {
    const auth = await session();
    if (!auth) throw new Error('Sign in required');
    const result = await client.from('cycle2_account_state').select('version,state').eq('user_id', auth.user.id).maybeSingle();
    if (result.error) throw result.error;
    return result.data;
  }

  async function writeRebuild(state, version) {
    const auth = await session();
    if (!auth || state.accountId !== auth.user.id) throw new Error('Account changed');
    const table = client.from('cycle2_account_state');
    const request = version == null
      ? table.insert({user_id: auth.user.id, state})
      : table.update({state, version: version + 1}).eq('user_id', auth.user.id).eq('version', version);
    const result = await request.select('version').maybeSingle();
    if (result.error && result.error.code !== '23505') throw result.error;
    if (!result.data) throw Object.assign(new Error('Cloud revision conflict'), {code:'SYNC_CONFLICT'});
    return result.data.version;
  }

  function toLocal(cloud,base){
    const cp=cloud.profile||{}, p=Object.assign({},base,{id:'cloud-'+cloud.user.id,accountId:cloud.user.id,name:cp.display_name||base.name||'Lifter',start:cp.program_start||'',weight:cp.body_weight??'',waist:cp.waist??'',height:cp.height||'',goal:cp.goal||'Strength',activeCycle:+cp.active_cycle||1,cycles:[],cal:{},logs:[],checkins:[],tmHistory:[]});
    const mapLog=l=>({id:l.id,week:l.week,workout:l.workout,startedAt:l.started_at,endedAt:l.ended_at,durationMinutes:l.duration_minutes,completionReason:l.completion_reason,items:l.items||[],cycleNumber:+l.cycle_number||1});
    const mapCal=x=>({weight:x.weight,reps:x.reps,rir:x.rir,e1rm:x.e1rm,tm:x.training_max,targetGuess:x.target_guess||'',ramp:x.ramp_sets||[]});
    for(const x of (cloud.calibrations||[]).filter(x=>(+x.cycle_number||1)===(+p.activeCycle||1)))p.cal[x.lift]=mapCal(x);
    p.logs=(cloud.logs||[]).filter(l=>(+l.cycle_number||1)===(+p.activeCycle||1)).map(mapLog);
    p.cycles=(cloud.cycles||[]).map(cy=>{
      const n=+cy.cycle_number||1,cal={};
      for(const x of (cloud.calibrations||[]).filter(x=>(+x.cycle_number||1)===n))cal[x.lift]=mapCal(x);
      return{number:n,name:cy.name,startDate:cy.started_on||'',endDate:cy.ended_on||'',summary:cy.summary||{},cal,logs:(cloud.logs||[]).filter(l=>(+l.cycle_number||1)===n).map(mapLog),tmHistory:(cloud.tmHistory||[]).filter(x=>(+x.cycle_number||1)===n).map(x=>({date:x.created_at,afterWeek:x.after_week,changes:x.changes||[]}))};
    });
    p.checkins=(cloud.checkins||[]).map(x=>({date:x.checkin_date,weight:x.body_weight??'',waist:x.waist??'',note:x.note||''}));
    p.tmHistory=(cloud.tmHistory||[]).filter(x=>(+x.cycle_number||1)===(+p.activeCycle||1)).map(x=>({date:x.created_at,afterWeek:x.after_week,changes:x.changes||[]}));
    if(cloud.memberships?.length){const m=cloud.memberships[0],g=m.training_groups;if(g)p.group={id:g.id,name:g.name,code:g.join_code,role:m.role||'member'}}
    const cycleNumbers = new Set([...p.cycles.map(c => c.number), p.activeCycle]);
    for (const log of cloud.logs || []) {
      const number = +log.cycle_number || 1;
      if (cycleNumbers.has(number)) continue;
      cycleNumbers.add(number);
      p.cycles.push({number, logs:cloud.logs.filter(row => (+row.cycle_number || 1) === number).map(mapLog)});
    }
    p.selection = {week:+cp.current_week||0,workout:cp.current_workout||'A'};
    return {profile:p,...p.selection};
  }
  return {configured,init,session,signUp,signIn,signOut,pullUserState,createGroup,joinGroup,leaveGroup,listMyGroups,listJoinableGroups,requestGroupJoin,listOwnedGroupRequests,respondGroupJoinRequest,groupStats,toLocal,readRebuild,writeRebuild};
})();
