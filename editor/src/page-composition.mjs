export const PAGE_WIDTH = 1440, PAGE_HEIGHT = 810, MM = 72 / 25.4;
export function textStyle(field) {
 return {left:field.x*MM,top:field.y*MM,width:field.width*MM,height:field.height*MM,fontFamily:field.fontFamily,fontSize:field.fontSize,color:field.color,fontWeight:field.bold?'bold':field.fontFamily==='Montserrat'&&field.originalFont==='Montserrat-Thin'?100:'normal',fontStyle:field.italic?'italic':'normal',textAlign:field.align,lineHeight:field.lineHeight};
}
export function resolveScene(markup, page, resourceUrl=null) {
 const prefix='page-'+page+'-';
 let result=markup.replace(/\bid="([^"]+)"/g,(_,id)=>`id="${prefix}${id}"`).replace(/url\(#([^)]+)\)/g,(_,id)=>`url(#${prefix}${id})`).replace(/((?:xlink:)?href="#)([^"]+)"/g,(_,lead,id)=>`${lead}${prefix}${id}"`);
 if(resourceUrl)result=result.replace(/((?:xlink:)?href=")\.\/(api\/assets|image-assets)\/([^"]+)"/g,(_,lead,folder,name)=>`${lead}${resourceUrl(folder==='api/assets'?name:'image-assets/'+name)}"`);
 return result;
}
