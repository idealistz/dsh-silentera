# 代码签名：他们怎么做的，我们怎么做

## 一、事实

现值桌面端的安装包 DSH NEXT.exe **未签名**（实测 Get-AuthenticodeSignature → NotSigned），
更新通道走自家域名（https://www.dshdesktop.cn/api/desktop/version），app-update.yml 零读者。

也就是说：**他们没有做代码签名。** 这不是少一项能力，而是发布链路不可信 ——
Windows SmartScreen 会警告，用户无法验证来源，自动更新等于在没有身份的前提下推送可执行文件。

## 二、我们的立场

1. **不签名，就不自动更新**（electron-builder.yml 已写明）；更新器只做「检查 → 提示 → 下载并校验 → 打开安装包」，**永不静默安装**。
2. **有签名才开自动安装**。签名是发布方身份，不是装饰。

## 三、拿到证书后怎么签（零代码改动）

```bash
# Windows（EV/OV 证书导出为 PFX）
set CSC_LINK=C:\secrets\silentera.pfx
set CSC_KEY_PASSWORD=<pfx 密码>
npm run dist
```

macOS 需要 Developer ID + 公证：

```bash
export CSC_LINK=<Developer ID Application .p12>
export CSC_KEY_PASSWORD=<密码>
export APPLE_ID=<apple id>
export APPLE_APP_SPECIFIC_PASSWORD=<app 专用密码>
export APPLE_TEAM_ID=<team id>
npm run dist
```

Linux 无需签名（AppImage 可选 GPG）。

## 四、开了签名后要补的三件事

1. 更新 feed 增加 sha256（已支持）与可选 Ed25519 签名文件；
2. 校验通过才允许真正安装（quitAndInstall）；
3. 安装失败可回滚到上一版本（可复用快照机制）。

## 五、现在就能做的

- npm run dist 产出未签名安装包（可用，但会触发 SmartScreen）；
- 更新器可检查 + 下载 + 校验和 + 打开安装包（不静默安装）。