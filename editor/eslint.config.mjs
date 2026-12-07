import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import hooks from 'eslint-plugin-react-hooks';
export default [
 {ignores:['node_modules/**','dist/**','backups/**','public/**','Projetos_Salvos/**','src/ImageEditor.jsx' /* V2 sem imports ativos: preservado, substituído por LayerEditor. */]}, // Dependências, builds, backups e referência imutável; fontes ativas abaixo.
 js.configs.recommended,
 {files:['**/*.{js,jsx,mjs}'],languageOptions:{ecmaVersion:'latest',sourceType:'module',globals:{...globals.browser,...globals.node},parserOptions:{ecmaFeatures:{jsx:true}}}},
 {files:['src/**/*.jsx'],plugins:{react,'react-hooks':hooks},rules:{'react/jsx-uses-react':'error','react/jsx-uses-vars':'error',...hooks.configs.recommended.rules}}
];
