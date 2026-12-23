const DB_NAME='gaia-workspace-v01';
let connection;
export async function openStorage() {
 if(connection)return connection;
 connection=await new Promise((resolve,reject)=>{const req=indexedDB.open(DB_NAME,1);req.onupgradeneeded=()=>req.result.createObjectStore('workspace');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
 return connection;
}
export async function load() {const db=await openStorage();return new Promise((resolve,reject)=>{const req=db.transaction('workspace').objectStore('workspace').get('recording-1');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
let queue=Promise.resolve();
export function save(state) {
 const snapshot=structuredClone(state);
 const operation=queue.catch(()=>{}).then(async()=>{const db=await openStorage();await new Promise((resolve,reject)=>{const tx=db.transaction('workspace','readwrite');tx.objectStore('workspace').put(snapshot,'recording-1');tx.oncomplete=resolve;tx.onerror=event=>reject(tx.error??event?.target?.error??new Error('保存に失敗しました'));tx.onabort=()=>reject(tx.error??new Error('保存が中断されました'));});});
 queue=operation;return operation;
}
