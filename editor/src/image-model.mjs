export const ASSET=/^[a-f0-9]{64}\.(png|jpg|webp)$/;
export function initialImage(s){return {id:s.id,asset:'original',x:s.x,y:s.y,width:s.width,height:s.height,fit:'contain',zoom:1,panX:0,panY:0,keepRatio:true,order:s.order};}
export function upgradeProject(p,manifest){if(p.source!==manifest.source)throw Error('Referência de imagens incompatível.');if(p.version===2){validateImageCatalog(p,manifest);return p;}const out=structuredClone(p);out.version=2;out.pages.forEach((pg,i)=>pg.images=manifest.pages[i].images.filter(s=>!s.locked).map(initialImage));return out;}
export function validateImages(images,page){
 if(!Array.isArray(images)||images.length>200)throw Error('Configuração de imagens inválida.');const seen=new Set();
 return images.map(i=>{if(!i||!new RegExp(`^guia-p${String(page).padStart(2,'0')}-i\\d{3}$`).test(i.id)||seen.has(i.id)||!(i.asset==='original'||ASSET.test(i.asset))||!['contain','cover'].includes(i.fit)||typeof i.keepRatio!=='boolean')throw Error('Imagem inválida.');seen.add(i.id);
 for(const [k,min,max] of [['x',-1016,1524],['y',-572,857.25],['width',1,1524],['height',1,857.25],['zoom',1,5],['panX',-100,100],['panY',-100,100],['order',0,199]])if(!Number.isFinite(i[k])||i[k]<min||i[k]>max)throw Error('Geometria de imagem inválida.');
 if(!Number.isInteger(i.order))throw Error('Ordem inválida.');return {...i};});
}
export function validateImageCatalog(p,m){if(p.source!==m.source||p.pages.length!==m.pages.length)throw Error('Referência incompatível.');if(p.version!==2)return;for(let n=0;n<p.pages.length;n++){const allowed=m.pages[n].images.filter(i=>!i.locked).map(i=>i.id).sort();const got=p.pages[n].images.map(i=>i.id).sort();if(JSON.stringify(allowed)!==JSON.stringify(got))throw Error('Lista de imagens incompatível com a referência.');}}
export function assetUrl(asset){return './api/assets/'+asset;}
export function imageWarnings(i){return i.x<0||i.y<0||i.x+i.width>508||i.y+i.height>285.75?['Imagem ultrapassa a folha; a área externa não aparecerá.']:[];}
export function slotMarkup(i,s){
 const u=72/25.4;if(i.asset==='original'){
 const sx=i.width/s.width,sy=i.height/s.height;
 const inner=`<g transform="translate(${(i.x-s.x*sx)*u} ${(i.y-s.y*sy)*u}) scale(${sx} ${sy})">${s.originalMarkup}</g>`;
 if(i.zoom===1&&i.panX===0&&i.panY===0)return inner;
 const cx=(i.x+i.width/2)*u,cy=(i.y+i.height/2)*u;
 return `<g><defs><clipPath id="${i.id}-original-crop"><rect x="${i.x*u}" y="${i.y*u}" width="${i.width*u}" height="${i.height*u}"/></clipPath></defs><g clip-path="url(#${i.id}-original-crop)"><g transform="translate(${cx+i.panX*i.width*u/100} ${cy+i.panY*i.height*u/100}) scale(${i.zoom}) translate(${-cx} ${-cy})">${inner}</g></g></g>`;
 }
 const fit=i.fit==='cover'?'slice':'meet';const id=i.id+'-crop';const w=i.width*u,h=i.height*u;
 return `<svg x="${i.x*u}" y="${i.y*u}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" overflow="hidden"><defs><clipPath id="${id}"><rect width="${w}" height="${h}"/></clipPath></defs><g clip-path="url(#${id})" opacity="${s.opacity}"><image href="${assetUrl(i.asset)}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid ${fit}" transform="translate(${i.panX*w/100+(1-i.zoom)*w/2} ${i.panY*h/100+(1-i.zoom)*h/2}) scale(${i.zoom})"/></g></svg>`;
}
export function composeSvg(template,images,slots){let result=template;for(const s of slots.filter(s=>!s.locked)){const i=images.find(i=>i.id===s.id);if(!i)throw Error('Imagem ausente no projeto.');result=result.replace('__SLOT_'+s.id+'__',slotMarkup(i,s));}return result;}
