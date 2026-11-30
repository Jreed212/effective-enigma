const {PGlite} = require('@electric-sql/pglite');
const {pgcrypto} = require("@electric-sql/pglite/contrib/pgcrypto");
const {readFileSync} = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const alice = '00000000-0000-4000-8000-000000000001';
const bob = '00000000-0000-4000-8000-000000000002';
const stranger = '00000000-0000-4000-8000-000000000003';
const group = '00000000-0000-4000-8000-000000000010';
const sql = file => readFileSync(path.join(__dirname,'..',file),'utf8');
(async () => {
  const db = new PGlite({extensions:{pgcrypto}});
  try {
    await db.exec(`
      create role authenticated;
      create role anon;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to public;
      insert into auth.users values ('${alice}'),('${bob}'),('${stranger}');
    `);
    for (const migration of ['SUPABASE_SETUP.sql','SUPABASE_GRANTS.sql','SUPABASE_CYCLES.sql','SUPABASE_STATS.sql','SUPABASE_GROUP_REQUESTS.sql','SUPABASE_CYCLE_2.sql']) await db.exec(sql(migration));
    await db.exec(`
      insert into public.profiles(id,display_name) values ('${alice}','Test lifter A'),('${bob}','Test lifter B');
      insert into public.training_groups(id, name, join_code, owner_id) values ('${group}', 'Tests','TEST0','${alice}');
      insert into public.group_members(group_id,user_id,role) values ('${group}','${alice}','owner'), ('${group}','${bob}','member');
      insert into public.workout_logs(id,user_id,week,workout,started_at,ended_at,items) values
        ('old-1','${alice}',1,'A',now(),now(),'[{"name":"Back Squat","sets":[{"weight":100,"reps":6}]}]');
    `);
    const cycle1 = (await db.query('select * from public.workout_logs')).rows;
    const login = async id => {
      await db.exec('reset role; set role authenticated;');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
    };
    await login(alice);
    const snapshot = {name:'Test lifter A',logs:[
      {id:'part',week:2,format:2,completionReason:'partial',items:[{name:'Back Squat',sets:[{weight:110,reps:6,done:true},{weight:999,reps:8,done:false}]}]},
      {id:'skip',week:2,format:2,completionReason:'skipped',items:[]},
      {id:'done',week:3,format:2,completionReason:'completed',items:[]}
    ],cycles:[{number:1,logs:[{id:'old-1',week:1,completionReason:'manual',items:[{name:'Back Squat',sets:[{weight:100,reps:6}]}]}]}]};
    await db.query('insert into public.cycle2_account_state(user_id,state) values ($1,$2)',[alice,snapshot]);
    const update = version => db.query('update public.cycle2_account_state set state=$1, version=version+1 where user_id=$2 and version=$3 returning version',[snapshot,alice,version]);
    assert.equal((await update(1)).rows.length,1);
    assert.equal((await update(1)).rows.length,0);
    await login(bob);
    assert.equal((await db.query('select * from public.cycle2_account_state')).rows.length,0);
    await assert.rejects(db.query("insert into public.cycle2_account_state(user_id,state) values ($1,'{}')",[stranger]));
    assert.equal((await update(2)).rows.length,0);
    const rows = (await db.query('select * from public.cycle2_group_results($1)',[group])).rows;
    assert.equal(rows.length,2);
    const stats = rows.find(row => row.member_id === alice);
    assert.equal(Number(stats.workouts_completed),2);
    assert.equal(Number(stats.workouts_partial),1);
    assert.equal(Number(stats.workouts_skipped),1);
    assert.equal(Number(stats.lifts['Back Squat']),132);
    await login(stranger);
    assert.equal((await db.query('select * from public.cycle2_group_results($1)',[group])).rows.length,0);
    await db.exec('reset role');
    assert.deepEqual((await db.query('select * from public.workout_logs')).rows,cycle1);
    console.log('PostgreSQL regression passed: additive schema, ownership RLS, stale-write rejection, aggregate group permissions, excluded unconfirmed sets, immutable legacy rows.');
  } finally {await db.close();}
})().catch(error => {console.error(error);process.exitCode=1;});
