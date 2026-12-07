// Apply incoming documents without reporting a user edit back to React.
// setEditable emits an update by default in Tiptap, even without a text edit.
export function syncEditable(editor,selected){
 if(editor&&editor.isEditable!==selected)editor.setEditable(selected,false);
}
export function syncDocument(editor,content){
 if(!editor)return;
 const incoming=editor.schema.nodeFromJSON(content);
 if(!editor.state.doc.eq(incoming))editor.chain().setMeta('addToHistory',false).setContent(content,{emitUpdate:false,errorOnInvalidContent:true}).run();
}
export function userDocumentChanged(editor,transaction,current){
 return !!transaction?.docChanged&&!editor.state.doc.eq(editor.schema.nodeFromJSON(current));
}

