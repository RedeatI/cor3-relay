import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const ctx=vm.createContext({});
vm.runInContext(readFileSync(new URL('../extension/sai-markers.js',import.meta.url),'utf8'),ctx);
const {entry,update,index,kind}=ctx.Cor3FileMarkers;
test('visible game rows require unique names or matching ids, regardless of order',()=>{
 const files=update([],'COR3_AUTOJOB_SAI_FILES',{files:[{id:'p',name:'A'},{fileId:'q',name:'A'},{fileId:'r',name:'B'},null]});
 const lookup=index(files);
 assert.equal(files.length,3);
 assert.equal(lookup('','A'),null);
 assert.equal(lookup('','B').id,'r');
 assert.equal(lookup('p','A').id,'p');
 assert.equal(lookup('z','B'),undefined);
});
test('value hints merge only known hits by id and never override an explicit origin',()=>{
 const files=[entry({id:'1',source:'job',basePrice:'60',detectRate:'4',tags:['known',{label:'tag'}]}),entry({id:'2'})];
 const found=update(files,'COR3_VALUABLE_FILE_SEARCH',{found:[{fileId:'1',basePrice:1},{id:'2',basePrice:7},{id:'absent'}]});
 assert.deepEqual([kind(found[0]),found[0].price,found[0].risk,found[0].tags.length],['job',60,4,2]);
 assert.equal(kind(found[1]),'valuable');
 assert.equal(found.length,2);
 assert.equal(update(found,'COR3_AUTOJOB_SAI_FILE_UPLOAD',{file:{id:'2'}}).length,2);
 assert.equal(update(found,'COR3_AUTOJOB_SAI_FILE_DELETE',{deletedFileId:'2'}).length,1);
});
