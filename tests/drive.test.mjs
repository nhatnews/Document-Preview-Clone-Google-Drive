import assert from 'node:assert/strict';
import test from 'node:test';
import { Drive, classify, classifyPreview, childPaths, diff, folderId, observation } from '../extension/drive.mjs';
import {driveURL, locationFor, pool, limit} from '../extension/folders.mjs';
import { baseName, ppi, validateSize, PDF } from '../extension/format.mjs';

const dir = 'application/vnd.google-apps.folder';
const doc = {id:'a',name:'Bài 1.pdf',mimeType:'application/pdf',capabilities:{canDownload:true},
  path:['Khóa học','Bài 1'],version:'3',md5Checksum:'abc',modifiedTime:'2026-02-10'};
test('Drive preview and original downloads have separate inputs',()=>{
  const item={...doc,capabilities:{canDownload:false}};
  assert.equal(classifyPreview(item),'');
  assert.match(classify(item),/Không có quyền tải/);
  assert.ok(classifyPreview({...item,shortcut:true}));
  assert.ok(classifyPreview({name:'Bài 1.mp4'}));
  const link=locationFor('https://drive.google.com/drive/u/2/folders/abcDEfgH-1234?resourcekey=test');
  assert.equal(driveURL(link,true),'https://drive.google.com/drive/folders/abcDEfgH-1234?authuser=2&resourcekey=test');
  assert.throws(()=>driveURL({id:'../example'}));
  const entries=childPaths(['root'],[doc,{...doc,id:'b'},{...doc,id:'c'}]);
  assert.equal(new Set(entries.map(item=>item.path.join('/'))).size,3);
});
test('missing timestamps never claim a Drive listing is up to date',()=>{
  const old={...doc,stamp:'1'};
  assert.match(diff({...doc,fromList:true,modifiedTime:''},old,'1'),/Thiếu ngày/);
  assert.match(diff({...doc,fromList:true,modifiedTime:'new'},old,'1'),/thay đổi/);
});
test('tab limit, ordered checkpoint writes and stop before the next job',async()=>{
  const controller=new AbortController(), commit=limit(1);
  const running=new Set(),written=[];
  let peak=0,writing=0;
  await pool([0,1,2,3,4,5],3,controller.signal,async item=>{
    running.add(item);
    peak=Math.max(peak,running.size);
    await commit(async()=>{
      assert.equal(++writing,1);
      await new Promise(resolve=>setTimeout(resolve,5));
      written.push(item);
      writing--;
    });
    running.delete(item);
  });
  assert.equal(peak,3);
  assert.deepEqual(written,[0,1,2,3,4,5]);
  const started=[];
  await assert.rejects(pool([1,2,3],1,controller.signal,async n=>{
    started.push(n);
    controller.abort();
  }),{name:'AbortError'});
  assert.deepEqual(started,[1]);
});
test('folder links and safe file names',()=>{
  assert.equal(folderId('https://drive.google.com/drive/u/0/folders/abcDEfgH-1234?usp=sharing'),'abcDEfgH-1234');
  assert.throws(()=>folderId('https://example.com/drive/folders/abcdefgh'));
  assert.equal(baseName('Bài 1 / 2.pdf'),'Bài 1 _ 2');
  assert.equal(baseName('..'),'Tai-lieu');
  assert.throws(()=>validateSize(9000,9000));
  assert.equal(ppi(3200,4526),387);
  assert.throws(()=>new PDF().finish());
});
test('incremental sync preserves edited or missing destinations',()=>{
  assert.equal(observation(doc,null),'Mới thấy');
  assert.equal(observation(doc,doc),'Không đổi');
  assert.equal(observation({...doc,md5Checksum:'b'},doc),'Nội dung đã đổi');
  const prev = {...doc,stamp:'17'};
  assert.equal(diff(doc,null,null),'Mới');
  assert.equal(diff(doc,prev,'17'),'Đã lưu');
  assert.equal(diff(doc,prev,null),'Thiếu bản đã lưu');
  assert.equal(diff(doc,prev,'18'),'Bản đã lưu đã thay đổi');
  assert.equal(diff({...doc,path:['Mới','Bài 1']},prev,'17'),'Đổi tên hoặc vị trí');
  assert.equal(diff({...doc,version:'4'},prev,'17'),'Đã lưu');
  assert.equal(diff({...doc,version:'4',md5Checksum:null},prev,'17'),'Cần kiểm tra');
  assert.equal(diff({...doc,md5Checksum:'def'},prev,'17'),'Có bản mới');
});
test('cannot download files without an affirmative Drive capability', async()=>{
  const drive = new Drive();
  let requests=0;
  drive.request=async()=>{requests++;return new Response('')};
  for (const capabilities of [null,{}, {canDownload:false}]) {
    const f = {...doc,capabilities};
    assert.ok(classify(f));
    await assert.rejects(drive.download(f), /Không có quyền tải/);
  }
  assert.equal(requests,0);
  await assert.rejects(drive.download(doc),/PDF hợp lệ/);
});
test('traversal follows page tokens, skips its own output and avoids name collisions',async()=>{
  const drive = new Drive();
  const root = {id:'root_id0',name:'Khóa học',mimeType:dir};
  const sub = {id:'nested',name:'Thư mục',mimeType:dir};
  drive.info=async()=>root;
  drive.json=async path=>{
    const q=new URL(path,'https://www.googleapis.com').searchParams;
    if (q.get('q').includes('nested')) return {files:[{...doc,id:'b'},root]};
    if (q.has('pageToken')) return {files:[sub,{...doc,id:'d'}, {...doc,id:'e',appProperties:{netOutput:'1'}}]};
    return {files:[doc],nextPageToken:'2'};
  };
  const files=await drive.scan(root.id,null,()=>{});
  assert.equal(files.length,3);
  assert.equal(new Set(files.map(f=>f.path.join('/'))).size,3);
  assert.deepEqual(files.find(f=>f.id==='b').path,['Khóa học','Thư mục','Bài 1']);
  drive.json=async()=>({incompleteSearch:true});
  await assert.rejects(drive.scan(root.id,null,()=>{}),/chưa đủ/);
});
test('upload session stays on Google APIs and update uses the selected destination',async()=>{
  const drive = new Drive();
  await assert.rejects(drive.request('https://example.com/'),/không hợp lệ/);
  const calls=[];
  drive.request=async (path,signal,init)=>{
    calls.push({path,init});
    return init.method==='PUT' ? Response.json({id:'dest',version:'22'}) :
      new Response(null,{headers:{Location:'https://www.googleapis.com/upload/test'}});
  };
  const blob=new Blob(['%PDF-1.7'],{type:'application/pdf'});
  await drive.upload(null,doc.name,blob,'dest');
  assert.equal(calls[0].init.method,'PATCH');
  assert.match(calls[0].path,/files\/dest\?/);
  assert.equal(calls[1].init.method,'PUT');
  assert.equal(calls[1].init.body,blob);
});
