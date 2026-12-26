import { defineApp } from '@lovable.dev/mcp-js';
import html from './entra-tinyfish/index.html?mcp-app';

export const entraTinyFishApp = defineApp({
  name: 'entra-tinyfish',
  title: 'Entrar a TinyFish',
  description: 'Muestra la respuesta de TinyFish, los pasos de la prueba y Chromium en vivo.',
  html,
  prefersBorder: true,
  csp: { frameDomains: ['https://*.tinyfish.io', 'https://*.tinyfish.ai'] },
});
