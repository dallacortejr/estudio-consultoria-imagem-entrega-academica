export const BUNDLED_FONTS=['Montserrat','Tenor Sans','Fahkwang','Fahkwang Medium'];
export const FONT_SAMPLE='ÁÉÍÓÚ ÀÂÊÔ ÃÕ Ç áéíóú àâêô ãõ ç Imagem & Estilo 123';
export async function ensureFontAvailable(family,_style={},fontSet=globalThis.document?.fonts){
 void _style; // Argumento posicional reservado para compatibilidade.
 if(!BUNDLED_FONTS.includes(family))return;
 if(!fontSet?.load)throw Error('Este navegador não permite verificar as fontes locais. A fonte anterior foi mantida.');
 const variants=family==='Tenor Sans'?['normal 400']:['normal 400','normal 700','italic 400','italic 700'];
 let timer;try{const results=await Promise.race([Promise.all(variants.map(v=>fontSet.load(v+' 18px "'+family+'"',FONT_SAMPLE))),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Tempo excedido ao carregar a fonte.')),8000)})]);if(results.some(faces=>!faces.length||faces.some(f=>f.status!=='loaded')))throw Error('Arquivo da fonte indisponível.');}catch{throw Error('Não foi possível carregar '+family+'. Confira os arquivos locais de fontes. Nenhuma troca foi aplicada.');}finally{clearTimeout(timer)}
}
export function fontNotice(family){if(family==='Tenor Sans')return 'Fonte local regular. Tenor Sans não possui arquivos de negrito ou itálico nesta família; esses estilos são simulados pelo navegador.';if(family==='Fahkwang Medium')return 'Fonte local no peso médio. O botão Negrito usa a variante Bold; o itálico usa Medium Italic.';return BUNDLED_FONTS.includes(family)?'Fonte incluída no projeto; carregamento local e uso offline.':'Fonte do seu computador; a aparência pode diferir da referência.';}
