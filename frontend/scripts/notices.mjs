import {readFile,readdir,writeFile} from 'node:fs/promises';
const lock=JSON.parse(await readFile('package-lock.json','utf8'));
const out=['Third-party dependencies distributed with the Runtime Theatre frontend.\n'];
for(const [path,meta] of Object.entries(lock.packages)){
 if(!path||meta.dev)continue;
 const files=(await readdir(path)).filter(name=>/^(licen[cs]e|copying|notice)([._-].*)?$/i.test(name));
 out.push(path.replace(/^node_modules\//,'')+' '+meta.version+' — '+(meta.license||'See package license'));
 for(const name of files){out.push(await readFile(path+'/'+name,'utf8'));}
 out.push('\n'+'='.repeat(72)+'\n');
}
await writeFile('../dashboard/react/THIRD_PARTY_NOTICES.txt',out.join('\n'));
