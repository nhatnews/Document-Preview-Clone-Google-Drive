import {driveURL} from './folders.mjs';

export function installDrivePicker({$,drive,run,progress,reset}) {
  let path=[],selectedName;
  const input=$('driveFolder');
  function hint() {
    $('driveHint').textContent=input.value.trim()
      ? 'Lưu trực tiếp vào '+(selectedName || 'thư mục đã nhập')+'.'
      : 'Để trống để lưu vào Drive của tôi / Nét PDF / tên thư mục nguồn.';
  }
  function close() {
    path=[];
    $('picker').hidden=true;
    $('browse').hidden=input.hidden=$('scan').hidden=false;
  }
  function open(next) {
    return run(async signal=>{
      reset();
      progress('Đang đọc thư mục trên Drive…',0);
      if (!next) {
        await drive.connect('both',signal);
        const root=await drive.info('root',signal);
        next=[{...root,name:'Drive của tôi'}];
      }
      const parent=next.at(-1);
      const children=await drive.folders(parent.id,signal);
      signal.throwIfAborted();
      path=next;
      $('picker').hidden=false;
      $('browse').hidden=input.hidden=$('scan').hidden=true;
      $('up').disabled=path.length===1;
      $('breadcrumb').textContent=path.map(f=>f.name).join(' / ');
      $('chooseFolder').disabled=!parent.capabilities?.canAddChildren || !parent.capabilities.canListChildren;
      $('folderList').replaceChildren();
      for (const folder of children) {
        const button=document.createElement('button');
        button.textContent=folder.name;
        button.title=folder.name+' · '+folder.id;
        button.onclick=()=>open([...path,folder]);
        $('folderList').append(button);
      }
      if (!children.length) {
        const empty=document.createElement('p');
        empty.textContent='Không có thư mục con.';
        $('folderList').append(empty);
      }
      $('folderList').scrollTop=0;
      $('driveHint').textContent=$('chooseFolder').disabled ? 'Bạn không có quyền thêm tệp tại đây.' : drive.email || '';
      $('picker').scrollIntoView({block:'nearest'});
      progress('',0);
    });
  }
  $('browse').onclick=()=>open();
  $('up').onclick=()=>open(path.slice(0,-1));
  $('cancelPicker').onclick=()=>{close();hint();reset();};
  $('chooseFolder').onclick=()=>{
    input.value=driveURL(path.at(-1),true);
    selectedName=$('breadcrumb').textContent;
    hint();
    close();
    reset();
  };
  input.oninput=()=>{selectedName=undefined;hint();reset();};
  hint();
  return ()=>{if (path.length) {close();hint();}};
}
