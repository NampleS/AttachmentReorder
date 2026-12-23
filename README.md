# AttachmentReorder

BetterDiscord 플러그인입니다. 두 가지 일을 합니다.

- **첨부 순서 바꾸기**: 메시지 입력칸에 올려 둔 이미지·파일을 마우스로 끌어서 보낼 순서를 바꿉니다. 끄는 중에 Esc를 누르면 취소됩니다.
- **눌러서 말하기 알림 숨기기**: "눌러서 말하기가 활성화되어 있지만 단축키가 설정되지 않았습니다." 상단 알림을 숨깁니다. 디스코드 언어와 상관없이 동작하고, 다른 알림은 그대로 뜹니다.

## 설치

1. [BetterDiscord](https://betterdiscord.app)가 먼저 깔려 있어야 합니다.
2. [Install-AttachmentReorder.cmd](https://github.com/NampleS/AttachmentReorder/releases/latest/download/Install-AttachmentReorder.cmd)를 받아 더블클릭합니다.
3. 디스코드 → 설정 → 플러그인에서 **AttachmentReorder**를 켭니다.

설치 파일은 최신 `AttachmentReorder.plugin.js`를 `%APPDATA%\BetterDiscord\plugins\`에 내려받는 일만 합니다.

## 자동 업데이트

켜진 뒤 12초, 그 다음부터 6시간마다 이 저장소의 `version.json`을 확인합니다. 새 버전이 있으면 제작자의 ed25519 서명을 확인한 뒤에만 설치합니다. 기능별로 켜고 끄기, 지금 업데이트 확인은 플러그인 설정에 있습니다.

## 새 버전 내기 (제작자용)

```
node tools/push-plugin.mjs            # 뒷자리 +1, 서명, 내 디스코드에 복사, GitHub에 올리기
node tools/push-plugin.mjs --minor    # 가운데 자리 +1
node tools/push-plugin.mjs --local    # 내 PC에만
```

서명 열쇠 `keys/attachmentreorder-sign.key`는 제작자 PC에만 있고 저장소에는 올라가지 않습니다.
