import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, save } from '../storage.js';
import { readWorkspaceBackup } from '../workspace-merge.js';

test('T29/T41: aborted IndexedDB save keeps the previous snapshot, and the queue can save again',async()=>{
 let stored;
 let failNext=false;
 globalThis.indexedDB={
  open(){
   const request={result:{
    transaction(_store,mode){
     if(mode!=='readwrite')return {objectStore(){return {get(){
      const read={result:structuredClone(stored)};
      queueMicrotask(()=>read.onsuccess());
      return read;
     }};}};
     const transaction={error:null,objectStore(){return {put(snapshot){
      queueMicrotask(()=>{
       if(failNext){
        failNext=false;
        transaction.error=new Error('fixture abort');
        transaction.onabort();
       }else{
        stored=structuredClone(snapshot);
        transaction.oncomplete();
       }
      });
     }};}};
     return transaction;
    },
   }};
   queueMicrotask(()=>request.onsuccess());
   return request;
  },
 };
 const original={events:[{id:'kept'}],draft:{id:'draft'},videos:[{id:'video'}]};
 await save(original);
 failNext=true;
 await assert.rejects(save({events:[]}),/fixture abort/);
 assert.deepEqual(await load(),original);
 assert.throws(()=>readWorkspaceBackup({schema_version:'not-supported'}),/バックアップ/);
 assert.deepEqual(await load(),original);
 await save({...original,events:[...original.events,{id:'new'}]});
 assert.equal((await load()).events.length,2);
});
