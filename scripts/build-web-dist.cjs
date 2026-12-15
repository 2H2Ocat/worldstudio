/* ==========================================================================
   WorldStudio + MapBuilder Suite — 클린 배포 패키지 빌더 (scripts/build-web-dist.cjs)
   - userdata/(내 개인 세계관/지도 데이터)를 100% 제외하고 순수 앱 코드만 추출합니다.
   - 산출물:
     1) dist/web/ : GitHub Pages(PWA) 및 Android(.apk) / iPad(.ipa) 내장 웹 번들
     2) dist/WorldStudio-PC-Portable/ : 친구 전달용 Windows 독립 실행 폴더 (WorldStudio.exe 포함)
   ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST_ROOT = path.join(ROOT, 'dist');
const DIST_WEB = path.join(DIST_ROOT, 'web');
const DIST_PC = path.join(DIST_ROOT, 'WorldStudio-PC-Portable');

const EXCLUDE_NAMES = new Set([
  'userdata',
  'node_modules',
  'dist',
  '.git',
  '.github',
  'MapBuilder.exe'
]);

function cleanDir(dir) {
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  fs.mkdirSync(dir, { recursive: true });
}

function copyTreeFiltered(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (EXCLUDE_NAMES.has(entry.name)) continue;
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyTreeFiltered(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

cleanDir(DIST_WEB);
cleanDir(DIST_PC);

/* 1. dist/web 생성 (GitHub Pages PWA & Capacitor .apk / .ipa 용) */
for (const rootFile of ['index.html', 'sw.js', '.nojekyll']) {
  const sp = path.join(ROOT, rootFile);
  if (fs.existsSync(sp)) {
    fs.copyFileSync(sp, path.join(DIST_WEB, rootFile));
  }
}
copyTreeFiltered(path.join(ROOT, 'WorldStudio'), path.join(DIST_WEB, 'WorldStudio'));
copyTreeFiltered(path.join(ROOT, 'mapbuilder'), path.join(DIST_WEB, 'mapbuilder'));

/* 2. dist/WorldStudio-PC-Portable 생성 (친구 PC 전달용 무설치 패키지 — userdata 완전 제외!) */
copyTreeFiltered(DIST_WEB, DIST_PC);
for (const extra of ['WorldStudio.exe', 'server.cjs']) {
  const sp = path.join(ROOT, extra);
  if (fs.existsSync(sp)) {
    fs.copyFileSync(sp, path.join(DIST_PC, extra));
  }
}

console.log('[OK] Clean web bundle ready     :', DIST_WEB);
console.log('[OK] Clean PC portable folder   :', DIST_PC);
