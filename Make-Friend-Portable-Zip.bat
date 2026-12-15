@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo [1/2] 내 개인 데이터(userdata)를 제외한 순정 배포 폴더를 구성합니다...
node scripts\build-web-dist.cjs
echo [2/2] 친구 전달용 WorldStudio-PC-Portable.zip 압축 파일을 생성합니다...
tar.exe -a -c -f "dist\WorldStudio-PC-Portable.zip" -C "dist\WorldStudio-PC-Portable" .
echo.
echo [완료] dist\WorldStudio-PC-Portable.zip 파일이 생성되었습니다!
explorer.exe "%~dp0dist"
pause
