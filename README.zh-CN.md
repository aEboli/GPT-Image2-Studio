# GPT-Image2-Studio

[English](./README.md) · **简体中文**

**把一组商品照片做成主图、场景图和多语言 Listing。** 你可以先检查每张图的构图、文案和参考素材，再批量生成。已有想沿用的版式时，也可以按参考页逐张替换商品。工作台支持 Windows 桌面和浏览器，还能用来修图、画文章插图和制作 PPT。

当前版本：`v0.2.170`

[![发行版](https://img.shields.io/badge/version-v0.2.170-2563eb.svg)](https://github.com/aEboli/GPT-Image2-Studio/releases/latest) [![CI](https://github.com/aEboli/GPT-Image2-Studio/actions/workflows/ci.yml/badge.svg)](https://github.com/aEboli/GPT-Image2-Studio/actions/workflows/ci.yml)

**[下载 Windows 安装包](https://github.com/aEboli/GPT-Image2-Studio/releases/latest/download/GPT-Image2-Studio-Desktop-Setup-v0.2.170-x64.exe)** · [便携 ZIP](https://github.com/aEboli/GPT-Image2-Studio/releases/latest/download/GPT-Image2-Studio-Portable-v0.2.170-x64.zip) · [源码启动](#源码启动) · [Linux 服务器](#linux-服务器) · [快速开始](#快速开始)

> **使用前请准备自己的 API 地址、密钥和模型权限。** 应用在本机或自建服务器上运行。生成时，所需的提示词、图片和文档内容会发送给你配置的服务商，费用由服务商收取。

## 快速开始

Windows x64 的两个版本都自带运行环境。日常使用可下载安装包，从开始菜单启动。便携版请完整解压到新文件夹，再运行根目录的 `GPT-Image2-Studio.exe`。两个版本共用当前用户的配置。安装包未做商业代码签名，可在[发行页](https://github.com/aEboli/GPT-Image2-Studio/releases/latest)核对 SHA-256。

### 配置 API

1. 打开 **配置 → 配置 API**，根据下表选择通道。界面语言可通过 **CN / EN** 切换。
2. 填写地址、API Key 和模型名，点击 **测试连接**，然后 **保存**。准备做套图分析或写 Listing 时，也要配置可用的文字／视觉模型。
3. 进入 **创作 → 提示词生图**，先用默认尺寸生成一张。可以试试下面的提示词。

> 一只哑光蓝色陶瓷杯放在浅色木桌上，杯把朝右。左侧窗光照亮杯沿，杯底有柔和的接触阴影。方形构图，完整展示杯子，背景留白，不加文字。

| 已有服务 | 选择的通道 |
| --- | --- |
| 支持图像生成工具的 Responses 接口 | GPT · 路由模式 |
| 生图与文字／视觉接口分开配置，可来自不同服务商 | GPT · 直接调用模式 |
| 兼容工作台所用图像生成协议的 Gemini 服务 | Gemini |
| 支持 Grok 图像生成或编辑的服务 | Grok |

连接测试只检查模型列表。若测试通过但生图失败，打开 **配置 → 生成日志**，对照 [API 配置教程](./docs/configuration.zh-CN.md)检查模型权限、接口路径和输出格式。

若上游显示成功但 4K 图片回传中断，请先核对上游用量记录，重新生成可能再次扣费。如果工作台服务和自建生图网关运行在同一台机器上，可在 **GPT · 直接调用模式** 中将生图地址设为网关的本机回环地址，避免大图绕行公网。

## 做一套商品图

假设你有一只杯子的正面图、侧面图和杯沿细节图。先决定是让工作台规划画面，还是沿用现有设计。

| 你的素材和目标 | 从哪里开始 |
| --- | --- |
| 有商品实拍，想设计一套新图 | **套图模式**。上传实拍图，填写确认过的款式、尺寸和件数，选择输出语言和 6–20 张轮播图。独立 SKU 图和参考图重构另计。 |
| 有一组版式，想把里面的杯子换成自己的款式 | **参考图生图**。分开上传参考页和同一商品的多角度照片。默认保留原文，也可以选择输出语言。生成后在对应记录中逐张对照原图。 |

在 **套图模式** 中开启 **AI 营销提示词** 后，按以下步骤操作。

1. **选择轮播文字**。默认的「场景带字」会要求模型在允许配字的场景图上写短标题和一句说明，自动主图不加字。选「不加字」时，预览仍显示场景说明，出图指令只保留实物原有标记。
2. **生成套图方案**。逐张检查参考图和文案。比如，杯沿特写可以展示形状，保温时长则需要有资料支持。改动文字选项后重新生成方案。批量规划时，每套会分别调用文字模型。
3. **确认后生成**。在「任务」里跟踪进度。模型漏排的画面会根据本次商品资料补上提示词。若旧套图保留了缺图记录，打开「套图记录」并选择「补齐未完成项」，已完成的图片会保留。补图会发起新的生图请求。
4. **复核和导出**。核对实物、文字和目标站点的要求，再生成多语言 Listing 草稿。需要 Temu 表格时，可从套图记录进入工作台，导入记录、补齐 SKU 字段并导出 `.xlsx`。商品发布由你在店铺端完成。

本版改动与升级说明见 [v0.2.170](./docs/releases/v0.2.170.md) · [格式、张数和导出限制](./docs/reference.zh-CN.md) · [Chrome / Edge 商品图采集插件](./extensions/product-image-collector/README.md)

## 其他工作流

| 想做什么 | 可用工具 |
| --- | --- |
| 修改已有图片 | 图片编辑支持整图或局部修改。风格迁移、快速溶图和图片拆解可分别处理风格、素材组合和商品结构。 |
| 从一张图继续创作 | 用图片转提示词提取主体、构图和风格，编辑后回到提示词生图。 |
| 做系列内容 | 用写真模式组合人物、服装和姿态。文章插图按段落规划画面，PPT 生成可从主题或文档开始并导出 PPTX。 |
| 找回作品 | 在资产区按类型查看记录，预览、下载或回看生成参数。 |

<details>
<summary>查看工作台截图（早期版本）</summary>

| 提示词生图 | 套图模式 |
| --- | --- |
| ![提示词生图](./docs/images/studio-prompt.jpg) | ![套图模式](./docs/images/creation-suite.jpg) |
| **图片编辑** | **风格迁移** |
| ![图片编辑](./docs/images/image-edit.jpg) | ![风格迁移](./docs/images/style-transfer.jpg) |
| **写真模式** | **文章插图** |
| ![写真模式](./docs/images/portrait-mode.jpg) | ![文章插图](./docs/images/article-illustration.jpg) |
| **PPT 生成** | **资产画廊** |
| ![PPT 生成](./docs/images/ppt-generation.jpg) | ![资产画廊](./docs/images/gallery.jpg) |

</details>

## 源码启动

准备 Git 和 Node.js 22.12+。在新目录中使用以下命令启动浏览器版。

```sh
git clone https://github.com/aEboli/GPT-Image2-Studio.git
cd GPT-Image2-Studio
npm ci --omit=dev
npm start
```

打开 **http://127.0.0.1:3600**，然后[配置 API](#配置-api)。端口被占用时，在 PowerShell 中先执行 `$env:PORT="3601"` 再启动。浏览器启动脚本 `launch-studio.cmd` 需要 PowerShell 7.4+，直接运行 `npm start` 无此要求。

## 数据和升级

升级前等待任务结束，关闭程序并备份配置、记录和输出文件。安装版运行新安装包，便携版使用新文件夹。升级后重新规划套图即可使用新的文字选项，历史图片不会自动重做。

| 需要备份的内容 | 默认位置 |
| --- | --- |
| Windows 桌面配置 | `%APPDATA%\GPT-Image2-Studio\` |
| 源码版服务端私有配置 | 项目目录的 `.local/`，另请保留浏览器中的本地设置 |
| 作品和记录索引 | Windows 的 `%USERPROFILE%\Pictures\` 或 Linux 服务账号的 `~/Pictures/`，包含按日期归档的作品和 `json/` 索引 |

自定义输出位置用 `IMAGE_STUDIO_OUTPUT_DIR`。不要上传 `.env`、`.local/`、私人素材或请求日志。使用 `vercel.json` 部署时，运行时文件位于临时存储，需另外验证流式进度、任务时长和持久化。

## Linux 服务器

已有 Git 和 Node.js 22.12+ 时，在新部署的父目录执行以下命令。服务只监听服务器本机。

```bash
git clone https://github.com/aEboli/GPT-Image2-Studio.git && cd GPT-Image2-Studio && npm ci --omit=dev && HOST=127.0.0.1 PORT=3600 NODE_ENV=production npm start
```

<details>
<summary>首次安装 Git、Node.js 和 Studio（Ubuntu / Debian）</summary>

Ubuntu 22.04 / 24.04 或 Debian 12 可用有 `sudo` 权限的普通账号执行以下脚本。它通过 NodeSource 安装 Node.js 22，将项目放在 `~/apps/GPT-Image2-Studio`。

```bash
bash <<'BASH'
set -euo pipefail
sudo apt-get update
sudo apt-get install -y ca-certificates curl git
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
mkdir -p "$HOME/apps"
cd "$HOME/apps"
git clone https://github.com/aEboli/GPT-Image2-Studio.git
cd GPT-Image2-Studio
npm ci --omit=dev
HOST=127.0.0.1 PORT=3600 NODE_ENV=production npm start
BASH
```

</details>

在自己的电脑上建立 SSH 隧道，把 `your-user@server-ip` 换成登录账号和服务器地址。

```bash
ssh -N -L 127.0.0.1:13600:127.0.0.1:3600 your-user@server-ip
```

保持隧道开启，在本机访问 **http://127.0.0.1:13600**。无需对公网开放服务器的 `3600` 端口。

<details>
<summary>设置开机启动（systemd）</summary>

使用 `Ctrl+C` 停止前台服务。以同一账号进入项目目录，运行以下脚本。

```bash
bash <<'BASH'
set -euo pipefail
test -f server.mjs
studio_dir="$(pwd -P)"
studio_node="$(command -v node)"
sudo tee /etc/systemd/system/gpt-image2-studio.service >/dev/null <<EOF
[Unit]
Description=GPT-Image2-Studio
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$(id -un)
WorkingDirectory=$studio_dir
ExecStart="$studio_node" "$studio_dir/server.mjs"
Environment=NODE_ENV=production
Environment=HOST=127.0.0.1
Environment=PORT=3600
EnvironmentFile=-$studio_dir/.env
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now gpt-image2-studio
sudo systemctl status gpt-image2-studio --no-pager
BASH
```

用 `sudo journalctl -u gpt-image2-studio -f` 查看日志。此服务会读取项目根目录的 `.env`，单独运行 `npm start` 不会自动加载它。修改变量后用 `sudo systemctl restart gpt-image2-studio` 重启。修改服务文件后先执行 `sudo systemctl daemon-reload`。

</details>

通过域名访问时，由代理负责身份认证。TLS 反向代理不能依赖后端弹出登录框。长期运行的反向代理应显式配置固定强令牌，在后端设置 `IMAGE_STUDIO_REQUEST_TOKEN`，并由代理随每次请求传入。详见[安全说明](./SECURITY.md)。

<details>
<summary>设置 HTTPS 反向代理（Nginx）</summary>

需要先在同一台服务器上配置域名、证书和 Nginx，再用 `htpasswd` 创建 `/etc/nginx/studio.htpasswd`。

运行以下命令生成令牌，将它写入项目 `.env` 的 `IMAGE_STUDIO_REQUEST_TOKEN`。执行 `chmod 600 .env`，然后重启服务。

```bash
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

```dotenv
IMAGE_STUDIO_REQUEST_TOKEN=replace-with-generated-token
```

将以下 `location` 放在 HTTPS 的 `server` 块中，并把占位符换成同一令牌。

```nginx
location / {
    auth_basic "GPT-Image2-Studio";
    auth_basic_user_file /etc/nginx/studio.htpasswd;
    client_max_body_size 128m;
    proxy_pass http://127.0.0.1:3600;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header Connection "";
    proxy_set_header Authorization "";
    proxy_set_header X-Image-Studio-Token "replace-with-generated-token";
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
}
```

通过 `sudo nginx -t && sudo systemctl reload nginx` 检查并加载配置。保持流式响应的代理缓冲关闭，根据素材大小调整上传限制。

</details>

已有部署先备份数据并停止服务，在项目目录执行 `git pull --ff-only && npm ci --omit=dev`，成功后重启。使用上方 systemd 配置时，分别执行 `sudo systemctl stop gpt-image2-studio` 和 `sudo systemctl start gpt-image2-studio`。自定义服务端数据目录用 `IMAGE_STUDIO_LOCAL_DATA_DIR`，建议在 `.env` 中使用绝对路径。

<details>
<summary>排查域名解析失败</summary>

Node 服务先调用系统的 `dns.lookup`，失败后会尝试 `223.5.5.5`、`1.1.1.1` 和系统 DNS。设置 `IMAGE_STUDIO_DISABLE_DNS_FALLBACK=1` 可关闭备用解析。用 `IMAGE_STUDIO_DNS_FALLBACK_SERVERS` 指定备用服务器，多个地址用逗号、分号或空白分隔。

</details>

## 开发与文档

开发时用 `npm ci` 安装完整依赖，再运行 `npm run desktop` 启动桌面版，或用 `npm run help` 查看命令行用法。提交前的检查、共享模块同步和发布流程见[贡献指南](./CONTRIBUTING.md)。

[Windows 桌面和打包](./docs/windows-desktop.md) · [旧版浏览器安装器](./docs/windows-installer.md) · [发行说明目录](./docs/releases/) · [历史记录](./docs/history.zh-CN.md)
