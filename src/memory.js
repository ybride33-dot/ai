// FORGE — 세션을 넘어 유지되는 개인 기억(.forge/memory.md)
import fs from 'node:fs';
import path from 'node:path';

export function memoryPath(workspace) {
  const dir = path.join(workspace, '.forge');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'memory.md');
}

export function readMemory(workspace, limit = 4000) {
  try {
    const file = memoryPath(workspace);
    if (!fs.existsSync(file)) return '';
    const text = fs.readFileSync(file, 'utf8').trim();
    if (text.length <= limit) return text;
    return '…(앞부분 생략)\n' + text.slice(-limit);
  } catch {
    return '';
  }
}

export function appendMemory(workspace, note) {
  const clean = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  if (!clean) return false;
  const file = memoryPath(workspace);
  const stamp = new Date().toISOString().slice(0, 10);
  const line = `- (${stamp}) ${clean}\n`;
  if (!fs.existsSync(file)) fs.writeFileSync(file, '# FORGE 메모리\n\n');
  fs.appendFileSync(file, line);
  return true;
}
