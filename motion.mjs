// Координати й орієнтація вже остаточні. Анімуємо тільки перехід між центрами.
export function turnOrigin(element) {
  if (!element?.isConnected || matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  const rect = element.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
  return {x:rect.x+rect.width/2,y:rect.y+rect.height/2,angle:Math.atan2(matrix.b,matrix.a)*180/Math.PI};
}

export function animateTurn(element,origin,direction) {
  if (!origin || !element) return;
  // Повторний жест підхоплює поточний кут без черги відкладених ходів.
  for (const animation of element.getAnimations()) if (animation.id==='book-turn') animation.cancel();
  const rect = element.getBoundingClientRect();
  const dx = origin.x-rect.x-rect.width/2;
  const dy = origin.y-rect.y-rect.height/2;
  const angle = origin.angle-direction*90;
  element.animate([
    {transform:'translate('+dx+'px,'+dy+'px) rotate('+angle+'deg)'},
    {transform:'translate(0px,0px) rotate(0deg)'}
  ],{id:'book-turn',duration:250,easing:'ease-in-out'});
}
