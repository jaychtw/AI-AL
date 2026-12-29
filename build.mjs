// Build a single offline copy without a package install.
import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
const target=resolve(process.argv[2] || 'AL.html');
process.chdir(import.meta.dirname);
const read=p=>readFileSync(p,'utf8');
const assets=Object.fromEntries(readdirSync('assets').filter(n=>n.endsWith('.webp')).map(n=>[n.slice(0,-5),'data:image/webp;base64,'+readFileSync('assets/'+n,'base64')]));
const html=read('index.html')
  .replace(/<link rel="stylesheet" href="(.*?)">/g,(_,p)=>'<style>'+read(p)+'</style>')
  .replace(/<script src="(.*?)"><\/script>/g,(_,p)=>'<script>\n'+(p.endsWith('/game.js')?'window.AL_ART='+JSON.stringify(assets)+';\n':'')+read(p)+'\n</script>');
writeFileSync(target,html);
console.log(Object.keys(assets).length+' assets in '+target);
