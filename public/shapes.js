// shapes.js
// Gera o SVG de cada forma usada como "marca" das 4 alternativas.
// A mesma forma sempre representa o mesmo índice de opção (0-3),
// tanto na tela do professor quanto nos botões do aluno.
function shapeSVG(shape, size = 28) {
  const common = `width="${size}" height="${size}" viewBox="0 0 24 24" fill="white" xmlns="http://www.w3.org/2000/svg" class="shape-icon"`;
  switch (shape) {
    case 'triangle':
      return `<svg ${common}><polygon points="12,3 22,20 2,20"/></svg>`;
    case 'diamond':
      return `<svg ${common}><polygon points="12,2 22,12 12,22 2,12"/></svg>`;
    case 'circle':
      return `<svg ${common}><circle cx="12" cy="12" r="10"/></svg>`;
    case 'square':
      return `<svg ${common}><rect x="3" y="3" width="18" height="18" rx="3"/></svg>`;
    default:
      return '';
  }
}
