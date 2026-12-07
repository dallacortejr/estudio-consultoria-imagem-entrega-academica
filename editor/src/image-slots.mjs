export function validateSlot(slot){
 if(!slot||Object.keys(slot).sort().join()!=='kind,required,role,scope,state'||!['foto_cliente','material_padrao','referencia_sugerida'].includes(slot.role)||!['image','graphic'].includes(slot.kind)||!['empty','filled','unused','excluded'].includes(slot.state)||typeof slot.required!=='boolean'||slot.scope!=='same_account')throw Error('Classificação de imagem inválida.');
 return structuredClone(slot);
}
export function slotIssue(item,missing=[]){
 if(!item.slot||['unused','excluded'].includes(item.slot.state))return null;
 if(item.slot.role==='foto_cliente'&&item.asset==='original'||item.slot.state==='empty'&&item.asset==='original')return 'Imagem não preenchida';
 if(missing.includes(item.asset)||missing.includes(item.id))return 'Arquivo de imagem ausente';
 return null;
}
export function slotIssues(page,missing=[]){return [...page.images,...page.graphics].flatMap(i=>{const problem=slotIssue(i,missing);return problem?[{page:page.number,field:i.id,problem,name:i.name,required:i.slot.required}]:[]});}
export const isImageSlot=i=>!('kind'in i)||i.slot?.kind==='image';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function placeholderSvg(page,missing=[]){
 const u=72/25.4;let body='';
 for(const i of [...page.images,...page.graphics]){if(!slotIssue(i,missing))continue;const x=i.x*u,y=i.y*u,w=i.width*u,h=i.height*u,limit=Math.max(10,Math.floor(w/7)),lines=[];let current='';for(const word of i.name.split(/\s+/)){if(current&&(current+' '+word).length>limit){lines.push(current);current=word}else current+=(current?' ':'')+word}if(current)lines.push(current);body+=`<g transform="rotate(${i.rotation} ${x+w/2} ${y+h/2})"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#b7791f" stroke-width="1.5" stroke-dasharray="7 5"/><text x="${x+w/2}" y="${y+h/2-(lines.length-1)*8}" text-anchor="middle" font-family="Arial" font-size="13" fill="#80551a">${lines.map((line,k)=>`<tspan x="${x+w/2}" dy="${k?16:0}">${esc(line)}</tspan>`).join('')}</text></g>`;}
 return body?`<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="810" viewBox="0 0 1440 810" style="position:absolute;inset:0;pointer-events:none" aria-label="Campos de imagem pendentes">${body}</svg>`:'';
}
