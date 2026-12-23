// Вимірюємо шрифт окремо від гри, без перерахунку верстки під час жесту.
const bindingMeasure = document.createElement('canvas').getContext('2d');
bindingMeasure.font = 'bold 100px "Trebuchet MS", system-ui, sans-serif';

function bindingLength(line) {
  return Math.max(1, bindingMeasure.measureText(line).width / 100);
}

export function bindCover(button, book) {
  const spine = document.createElement('span');
  spine.className = 'binding';
  spine.setAttribute('aria-hidden','true');
  const title = document.createElement('b');
  const suffix = ' · ' + book.volume;
  const name = book.volume && book.title.endsWith(suffix) ? book.title.slice(0,-suffix.length) : book.title;
  const lines = [name];
  // Для широких корінців розділяємо назву за найближчим до середини пробілом.
  if (name.length > 9 && name.includes(' ')) {
    const left = name.lastIndexOf(' ',name.length/2);
    const right = name.indexOf(' ',name.length/2);
    const split = right < 0 || (left >= 0 && name.length/2-left < right-name.length/2) ? left : right;
    lines.splice(0,1,name.slice(0,split),name.slice(split+1));
  }
  const longest = Math.max(...lines.map(bindingLength));
  title.style.setProperty('--length',bindingLength(name));
  title.style.setProperty('--longest',longest);
  if (longest > 5) title.className = 'condensed';
  for (const line of lines) {
    const part = document.createElement('i');
    part.textContent = line;
    if (title.childElementCount) title.append(' ');
    title.append(part);
  }
  spine.append(title);
  if (book.volume) {
    const number = document.createElement('em');
    number.textContent = book.volume;
    spine.append(number);
  }
  if (book.genre) {
    const genre = document.createElement('strong');
    genre.textContent = book.genre;
    genre.style.setProperty('--length',bindingLength(book.genre));
    spine.append(genre);
  }
  button.append(spine);
}
