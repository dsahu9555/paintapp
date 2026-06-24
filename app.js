const canvas = document.querySelector('#paintCanvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
const toolButtons = [...document.querySelectorAll('[data-tool]')];
const sizeRange = document.querySelector('#sizeRange');
const sizeOutput = document.querySelector('#sizeOutput');
const palette = document.querySelector('#palette');
const currentColor = document.querySelector('#colorPickerButton');
const colorPicker = document.querySelector('#colorPicker');
const toolStatus = document.querySelector('#toolStatus');
const coordinates = document.querySelector('#coordinates');
const undoButton = document.querySelector('#undoButton');
const redoButton = document.querySelector('#redoButton');
const zoomRange = document.querySelector('#zoomRange');
const zoomOutput = document.querySelector('#zoomOutput');
const canvasFrame = document.querySelector('#canvasFrame');

const colors = [
  '#111827', '#4b5563', '#9ca3af', '#ffffff', '#7c3aed', '#2563eb', '#0891b2', '#059669', '#65a30d', '#eab308',
  '#dc2626', '#ea580c', '#f59e0b', '#facc15', '#84cc16', '#10b981', '#22d3ee', '#60a5fa', '#a78bfa', '#ec4899'
];

const toolNames = {
  pencil: 'Pencil', brush: 'Brush', eraser: 'Eraser', fill: 'Fill',
  line: 'Line', rectangle: 'Rectangle', ellipse: 'Ellipse'
};

let tool = 'pencil';
let color = '#1f2937';
let size = 4;
let drawing = false;
let startPoint = null;
let lastPoint = null;
let shapeSnapshot = null;
let undoStack = [];
let redoStack = [];
const HISTORY_LIMIT = 30;

function initializeCanvas() {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  saveState();
}

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: Math.round((event.clientX - rect.left) * canvas.width / rect.width),
    y: Math.round((event.clientY - rect.top) * canvas.height / rect.height)
  };
}

function saveState() {
  undoStack.push(canvas.toDataURL());
  if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
  redoStack = [];
  updateHistoryButtons();
}

function restoreState(dataUrl) {
  const image = new Image();
  image.onload = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0);
  };
  image.src = dataUrl;
}

function undo() {
  if (undoStack.length <= 1) return;
  redoStack.push(undoStack.pop());
  restoreState(undoStack.at(-1));
  updateHistoryButtons();
}

function redo() {
  if (!redoStack.length) return;
  const state = redoStack.pop();
  undoStack.push(state);
  restoreState(state);
  updateHistoryButtons();
}

function updateHistoryButtons() {
  undoButton.disabled = undoStack.length <= 1;
  redoButton.disabled = redoStack.length === 0;
}

function setTool(nextTool) {
  tool = nextTool;
  toolButtons.forEach(button => button.classList.toggle('active', button.dataset.tool === tool));
  toolStatus.textContent = `${toolNames[tool]} tool`;
  canvas.style.cursor = tool === 'fill' ? 'cell' : tool === 'eraser' ? 'grab' : 'crosshair';
}

function setColor(nextColor) {
  color = nextColor;
  currentColor.style.background = color;
  colorPicker.value = color;
  document.querySelectorAll('.swatch').forEach(swatch => {
    swatch.classList.toggle('selected', swatch.dataset.color.toLowerCase() === color.toLowerCase());
  });
}

function strokeSettings() {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = tool === 'pencil' ? Math.max(1, size / 2) : size;
  ctx.strokeStyle = tool === 'eraser' ? '#ffffff' : color;
}

function drawFreehand(from, to) {
  strokeSettings();
  if (tool === 'brush') {
    ctx.globalAlpha = .92;
    ctx.lineWidth = size * 1.4;
  }
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function constrainedPoint(start, point, shiftKey) {
  if (!shiftKey) return point;
  const dx = point.x - start.x;
  const dy = point.y - start.y;
  if (tool === 'line') {
    const angle = Math.atan2(dy, dx);
    const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
    const distance = Math.hypot(dx, dy);
    return { x: start.x + Math.cos(snapped) * distance, y: start.y + Math.sin(snapped) * distance };
  }
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: start.x + Math.sign(dx || 1) * side, y: start.y + Math.sign(dy || 1) * side };
}

function drawShape(start, rawEnd, shiftKey) {
  const end = constrainedPoint(start, rawEnd, shiftKey);
  strokeSettings();
  ctx.beginPath();
  if (tool === 'line') {
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
  } else if (tool === 'rectangle') {
    ctx.rect(start.x, start.y, end.x - start.x, end.y - start.y);
  } else if (tool === 'ellipse') {
    const centerX = (start.x + end.x) / 2;
    const centerY = (start.y + end.y) / 2;
    ctx.ellipse(centerX, centerY, Math.abs(end.x - start.x) / 2, Math.abs(end.y - start.y) / 2, 0, 0, Math.PI * 2);
  }
  ctx.stroke();
}

function hexToRgba(hex) {
  const value = hex.replace('#', '');
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16), 255];
}

function floodFill(point) {
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = image.data;
  const startX = Math.max(0, Math.min(canvas.width - 1, Math.floor(point.x)));
  const startY = Math.max(0, Math.min(canvas.height - 1, Math.floor(point.y)));
  const startIndex = (startY * canvas.width + startX) * 4;
  const target = [pixels[startIndex], pixels[startIndex + 1], pixels[startIndex + 2], pixels[startIndex + 3]];
  const replacement = hexToRgba(color);
  if (target.every((channel, index) => channel === replacement[index])) return false;

  const matches = index => target.every((channel, offset) => pixels[index + offset] === channel);
  const paint = index => replacement.forEach((channel, offset) => { pixels[index + offset] = channel; });
  const stack = [[startX, startY]];

  while (stack.length) {
    const [x, y] = stack.pop();
    let scanY = y;
    let index = (scanY * canvas.width + x) * 4;
    while (scanY >= 0 && matches(index)) { scanY--; index -= canvas.width * 4; }
    scanY++;
    let reachLeft = false;
    let reachRight = false;
    index = (scanY * canvas.width + x) * 4;
    for (; scanY < canvas.height && matches(index); scanY++, index += canvas.width * 4) {
      paint(index);
      if (x > 0) {
        const left = index - 4;
        if (matches(left) && !reachLeft) { stack.push([x - 1, scanY]); reachLeft = true; }
        else if (!matches(left)) reachLeft = false;
      }
      if (x < canvas.width - 1) {
        const right = index + 4;
        if (matches(right) && !reachRight) { stack.push([x + 1, scanY]); reachRight = true; }
        else if (!matches(right)) reachRight = false;
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  return true;
}

canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  const point = canvasPoint(event);
  canvas.setPointerCapture(event.pointerId);
  if (tool === 'fill') {
    if (floodFill(point)) saveState();
    return;
  }
  drawing = true;
  startPoint = point;
  lastPoint = point;
  if (['line', 'rectangle', 'ellipse'].includes(tool)) {
    shapeSnapshot = ctx.getImageData(0, 0, canvas.width, canvas.height);
  } else {
    drawFreehand(point, { x: point.x + .01, y: point.y + .01 });
  }
});

canvas.addEventListener('pointermove', event => {
  const point = canvasPoint(event);
  coordinates.textContent = `${point.x}, ${point.y} px`;
  if (!drawing) return;
  if (['pencil', 'brush', 'eraser'].includes(tool)) {
    drawFreehand(lastPoint, point);
    lastPoint = point;
  } else {
    ctx.putImageData(shapeSnapshot, 0, 0);
    drawShape(startPoint, point, event.shiftKey);
  }
});

function finishDrawing(event) {
  if (!drawing) return;
  if (['line', 'rectangle', 'ellipse'].includes(tool) && event) {
    const point = canvasPoint(event);
    ctx.putImageData(shapeSnapshot, 0, 0);
    drawShape(startPoint, point, event.shiftKey);
  }
  drawing = false;
  shapeSnapshot = null;
  saveState();
}

canvas.addEventListener('pointerup', finishDrawing);
canvas.addEventListener('pointercancel', () => finishDrawing(null));
canvas.addEventListener('pointerleave', () => { if (!drawing) coordinates.textContent = '0, 0 px'; });

toolButtons.forEach(button => button.addEventListener('click', () => setTool(button.dataset.tool)));
sizeRange.addEventListener('input', () => {
  size = Number(sizeRange.value);
  sizeOutput.textContent = `${size} px`;
});

colors.forEach(swatchColor => {
  const button = document.createElement('button');
  button.className = 'swatch';
  button.dataset.color = swatchColor;
  button.style.background = swatchColor;
  button.title = swatchColor;
  button.setAttribute('aria-label', `Use color ${swatchColor}`);
  button.addEventListener('click', () => setColor(swatchColor));
  palette.append(button);
});

currentColor.addEventListener('click', () => colorPicker.click());
colorPicker.addEventListener('input', () => setColor(colorPicker.value));
undoButton.addEventListener('click', undo);
redoButton.addEventListener('click', redo);

document.querySelector('#clearButton').addEventListener('click', () => {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  saveState();
});

document.querySelector('#saveButton').addEventListener('click', () => {
  const link = document.createElement('a');
  link.download = `canvas-paint-${new Date().toISOString().slice(0, 10)}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
});

zoomRange.addEventListener('input', () => {
  const zoom = Number(zoomRange.value);
  canvasFrame.style.width = `${zoom}%`;
  canvasFrame.style.maxWidth = 'none';
  zoomOutput.textContent = `${zoom}%`;
});

document.addEventListener('keydown', event => {
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && key === 'z') {
    event.preventDefault();
    event.shiftKey ? redo() : undo();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && key === 'y') { event.preventDefault(); redo(); return; }
  const shortcuts = { p: 'pencil', b: 'brush', e: 'eraser', f: 'fill', l: 'line', r: 'rectangle', o: 'ellipse' };
  if (!event.ctrlKey && !event.metaKey && shortcuts[key]) setTool(shortcuts[key]);
});

initializeCanvas();
setColor(color);
setTool(tool);
