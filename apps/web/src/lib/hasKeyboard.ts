/** Computador (mouse): dá para pôr o cursor num campo sozinho. No celular isso abriria o teclado por cima da tela. */
export const hasKeyboard = () => window.matchMedia("(hover: hover) and (pointer: fine)").matches;
