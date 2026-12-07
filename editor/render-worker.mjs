import sharp from 'sharp';
/** Isolated renderer: no user profile, no external requests, snapshot resources only. */
import {chromium} from 'playwright';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url));
export async function renderSnapshot(input,resourceDirectory,output,{pdf=true,thumbnails=true}={}) {
 await mkdir(output,{recursive:true});const failures=[];
 const browser=await chromium.launch({headless:true});
 try {
  const context=await browser.newContext({viewport:{width:1920,height:1080},deviceScaleFactor:1,serviceWorkers:'block'});
  const page=await context.newPage();
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!=='http://render.local')return route.abort();
   let relative=decodeURIComponent(url.pathname).slice(1),file;
   if(!relative)relative='index.html';
   if(relative==='index.html'||/^assets\/[A-Za-z0-9_-]+\.(?:js|css)$/.test(relative))file=path.join(root,'dist',relative);
   else if(relative.startsWith('resources/')||relative.startsWith('fonts/')){
    const name=relative.startsWith('resources/')?relative.slice(10):relative;
    if(!input.resources.includes(name))return route.abort();
    file=path.join(resourceDirectory,name);
   }else return route.abort();
   try{const bytes=await readFile(file);const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.ttf':'font/ttf','.txt':'text/plain'}[path.extname(file)]||'application/octet-stream';await route.fulfill({body:bytes,contentType:mime})}catch{failures.push(relative);await route.abort()}
  });
  await page.addInitScript(value=>{globalThis['__DOSSIE_RENDER_INPUT__']=value},input);
  await page.goto('http://render.local/');
  await page.waitForFunction(()=>globalThis['__DOSSIE_RENDER_RESULT__']!==undefined,{},{timeout:120000});
  const result=await page.evaluate(()=>globalThis['__DOSSIE_RENDER_RESULT__']);
  if(!result.ready)throw Error(result.error||'Falha de renderização.');
  result.resourceFailures=failures;result.renderer='dossie-html-v1';
  result.pdfBlockers=[
   ...result.issues.filter(issue=>/ausente|excede|não preenchida/.test(issue.problem)&&issue.required!==false),
   ...failures.map(name=>({page:0,field:name,problem:'Arquivo de renderização ausente'})),
  ];
  const pageNumbers=await page.locator('.print-sheet').evaluateAll(sheets=>sheets.map(sheet=>Number(sheet.getAttribute('data-page'))));
  if(result.pages!==(input.visiblePages?.length??input.project.pages.length)||pageNumbers.length!==result.pages||pageNumbers.some((n,i)=>n!==i+1))
   throw Error('A sequência renderizada não corresponde à revisão.');
  if(thumbnails){for(const n of pageNumbers){const locator=page.locator('[data-page="'+n+'"]');const buffer=await locator.screenshot({scale:'css'});await sharp(buffer).resize({width:960}).png().toFile(path.join(output,'pagina-'+String(n).padStart(2,'0')+'.png'));}}
  if(pdf){const blocked=input.review?failures.some(name=>! /\.(png|jpg|webp)$/.test(name))||result.issues.some(issue=>/Fonte|Texto excede|Capa ausente|Logo ausente|referência/i.test(issue.problem)):result.pdfBlockers.length>0;if(blocked)throw Error('PDF bloqueado: há imagens/fontes ausentes ou textos transbordando. Gere o checklist e ajuste manualmente.');await page.pdf({path:path.join(output,'dossie.pdf'),preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false,margin:{top:0,right:0,bottom:0,left:0}});}
  await writeFile(path.join(output,'render-result.json'),JSON.stringify(result,null,2));return result;
 }finally{await browser.close()}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const [snapshot,resources,output,mode='pdf']=process.argv.slice(2);const pdf=mode==='pdf'||mode==='review-pdf';const result=await renderSnapshot(JSON.parse(await readFile(snapshot,'utf8')),resources,output,{pdf,thumbnails:!pdf});process.stdout.write(JSON.stringify(result));}catch(error){process.stderr.write(error.message);process.exitCode=1}
}
