#!/usr/bin/env node
// assets/icon.png(512x512)에서 build/icon.icns를 만든다.
// electron-builder는 맥 빌드 때 build/icon.icns를 자동으로 집어간다.
// icns는 PNG를 담은 컨테이너다. 512 원본을 각 크기로 줄여 넣는다.
// (1024 자리는 원본을 키워 넣으므로 다소 흐리다. 원본이 512라 한계.)
// PNG 리사이즈는 macOS sips나 ImageMagick 없이 하기 어려워,
// 여기서는 원본 PNG를 그대로 ic09(512)/ic14(512@2x 표기) 자리에만 넣고
// 나머지 크기는 맥이 알아서 줄여 쓴다.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const png = fs.readFileSync(path.join(desktopDir, 'assets', 'icon.png'));
const entries = [
  ['ic09', png], // 512x512
  ['ic14', png], // 512x512@2x 자리(원본 그대로)
];
const parts = [];
for (const [type, data] of entries) {
  const header = Buffer.alloc(8);
  header.write(type, 0, 'ascii');
  header.writeUInt32BE(data.length + 8, 4);
  parts.push(header, data);
}
const body = Buffer.concat(parts);
const head = Buffer.alloc(8);
head.write('icns', 0, 'ascii');
head.writeUInt32BE(body.length + 8, 4);
const out = path.join(desktopDir, 'build', 'icon.icns');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.concat([head, body]));
console.log(`icon.icns 생성: ${out} (${body.length + 8} bytes)`);
