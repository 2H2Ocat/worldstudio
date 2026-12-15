# WorldStudio + MapBuilder Suite — 기기 연동 & 친구 앱 배포 가이드

이 폴더(`세계관\`)는 **WorldStudio**(세계관 구축 스튜디오)와 **MapBuilder**(대륙·타운 지도 제작실)가 하나로 묶인 통합 패키지입니다.
처음 실행하면 항상 **[만든 세계관 목록]** 메인 화면으로 시작하며, 친구 기기에서는 내 데이터 없이 깨끗한 **[새 세계관 만들기]** 화면부터 나타납니다.

---

## 1. 집에서 쓸 때 (같은 Wi-Fi 실시간 자동 동기화: PC + 안드로이드 폰 + 아이패드)

1. **PC에서 `WorldStudio.exe` 더블클릭** (또는 터미널에서 `node server.cjs` 실행)
   - 자동으로 전용 앱 창이 열리며, 런처 창에 **내 집 Wi-Fi 접속 주소**(`http://192.168.x.x:8780`)가 표시됩니다.
2. **아이패드 / 안드로이드 폰 연결**
   - 같은 와이파이에 연결된 상태에서 런처에 적힌 주소(`http://192.168.x.x:8780`)로 접속하거나, 안드로이드 앱(`.apk`)의 상단 `[Wi-Fi 동기화]`에 해당 주소를 1회 입력합니다.
   - `/api/ping`을 자동 감지하여 **별도 설정 없이 양방향 자동 동기화**가 켜집니다:
     - 텍스트/핀/인물/사전/연표/복선 데이터는 변경된 항목만 수정 시각(`updatedAt`) 기준으로 **자동 스마트 병합**됩니다.
     - 고해상도 지도·초상화·도판 이미지(`WorldStudioAssetDB`)는 **기기에 없는 새 이미지 ID만 증분 전송**되어 모바일에서도 매우 빠릅니다.
   - **아이패드에서 MapBuilder ↔ WorldStudio 번갈아 쓰기**:
     - 앱 안의 `[MapBuilder]` 버튼으로 바로 열거나, MapBuilder에서 내보낸 `.wsmap.json`이 PC `userdata/exports/`에 자동 저장되므로 WorldStudio `[지도·스케일]` 또는 `[파일·백업]` 창에서 **`[로컬 서버(exports/)에서 최신 MapBuilder 지도 바로 가져오기]`** 버튼 한 번으로 파일 선택 없이 즉시 합칠 수 있습니다.

---

## 2. 밖에서 쓸 때 (오프라인 단독 구동 + `.wstudio` 파일 이동)

- 외출 시에는 `/api/ping`이 자동으로 타임아웃(`1.2초`) 처리되어 지연 없이 **기기 내부 저장소(`IndexedDB` / `localStorage`) 오프라인 모드**로 즉시 동작합니다.
- 밖에서 폰이나 아이패드로 작성한 내용은 세계관 카드(또는 상단 `[파일·백업]`)에서 **`.wstudio 저장`** 또는 **`기기 공유`**(카톡 · AirDrop · 파일 앱)로 내보낸 뒤, 다른 기기에서 **`파일 불러오기` → `항목별 최신 수정본 스마트 병합(추천)`**을 누르면 양쪽에서 수정한 내용이 모두 보존된 채 합쳐집니다.

---

## 3. GitHub 업로드 & 앱 파일(`.exe` / `.apk` / `.ipa` / 오프라인 앱) 자동 빌드 및 친구 배포

개인 작업 데이터(`userdata/`)는 `.gitignore`와 빌드 스크립트에서 **100% 자동 제외**되므로 내 세계관이 유출되지 않습니다.

### 방법 A. 지금 바로 PC에서 친구용 `.zip` 만들기 (GitHub 없이 3초 완성)
- 폴더 안의 **`Make-Friend-Portable-Zip.bat`**을 더블클릭하면 `dist\WorldStudio-PC-Portable.zip`이 생성됩니다.
- 이 `.zip` 파일을 친구에게 보내면, 친구는 압축만 풀고 `WorldStudio.exe`를 더블클릭해 자기 PC에서 독립 앱으로 바로 쓸 수 있습니다.

### 방법 B. GitHub에 올려서 Android `.apk` · PC `.zip` · 아이패드 오프라인 앱까지 한 번에 만들기
1. GitHub에서 새 저장소(예: `worldstudio`)를 만든 뒤, 이 폴더(`c:\Users\1004j\Desktop\세계관`)에서 아래 명령어를 실행합니다:
   ```powershell
   git init
   git add .
   git commit -m "Initial WorldStudio + MapBuilder Suite"
   git branch -M main
   git remote add origin https://github.com/<내_깃허브_아이디>/<저장소_이름>.git
   git push -u origin main
   ```
2. GitHub 저장소 **Settings → Pages → Build and deployment → Source**를 **`GitHub Actions`**로 선택합니다.
3. 저장소 상단 **Actions** 탭에서 자동으로 아래 파일들이 빌드됩니다:
   - **`WorldStudio-Android.apk`**: 내 안드로이드 폰이나 안드로이드 쓰는 친구에게 카톡/디스코드로 파일째 보내서 진짜 앱으로 바로 설치!
   - **`WorldStudio-PC-Portable.zip`**: PC 쓰는 친구에게 전달!
   - **`WorldStudio-iPad-Unsigned.ipa`**: SideStore / AltStore 쓰는 아이패드용!
   - **GitHub Pages 주소 (`https://<아이디>.github.io/<저장소>/`)**:
     - **아이패드** Safari 접속 → **공유 → 홈 화면에 추가** (주소창 없는 풀스크린 독립 오프라인 앱으로 설치됨)
     - **안드로이드** Chrome 접속 → 상단 **`[앱 설치]`** 버튼 클릭 (자기 기기 저장소에서만 도는 독립 오프라인 앱으로 설치됨)
4. 버전을 묶어 배포 파일 링크를 예쁘게 만들고 싶을 때는 태그를 푸시하면 **Releases** 탭에 파일 3종이 자동 등록됩니다:
   ```powershell
   git tag v1.0.0
   git push origin v1.0.0
   ```
