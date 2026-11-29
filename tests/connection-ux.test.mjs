import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {create,act} from 'react-test-renderer';
import {StravaPanel} from '../src/strava/StravaPanel.tsx';
import {ConnectTrainerPopUp} from '../src/tiles/ConnectTrainerPopUp.tsx';
const button=(r,name)=>r.root.findAllByType('button').find(b=>b.children.includes(name));
test('trainer dialog can be dismissed without connecting',async()=>{
  let closed=false,r;await act(async()=>{r=create(React.createElement(ConnectTrainerPopUp,{trainer:{connected:false},heartRate:null,heartRateConnected:false,heartRateMonitor:{},onClose:()=>closed=true}));});
  assert.equal(button(r,'Done').props.disabled,undefined);await act(async()=>button(r,'Done').props.onClick());assert.equal(closed,true);await act(async()=>r.unmount());
});
test('OAuth opens synchronously in another tab and refreshes status on returning, without navigating original tab',async()=>{
  const events=new Map();let destination,opened=false,calls=0,r;
  const popup={opener:{},location:{replace:url=>destination=url},close(){}};
  globalThis.window={open:()=>{opened=true;return popup;},addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name),setInterval:()=>1,clearInterval(){},location:{assign:()=>assert.fail('must preserve workout page')}};
  const client={status:async()=>{calls++;return {connected:calls>1};},authorize:async()=>{assert.equal(opened,true);return 'https://www.strava.com/oauth/authorize?fixture=true';}};
  const queue={items:[],auto:false};
  await act(async()=>{r=create(React.createElement(StravaPanel,{client,queue}));});
  await act(async()=>button(r,'Connect with Strava').props.onClick());assert.equal(popup.opener,null);assert.match(destination,/strava.com\/oauth\/authorize/);
  await act(async()=>events.get('focus')());assert.match(JSON.stringify(r.toJSON()),/Connected to Strava/);
  await act(async()=>r.unmount());assert.equal(events.size,0);
});
