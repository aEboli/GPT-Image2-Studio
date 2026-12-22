# GPT-Image2-Studio

**English** · [简体中文](./README.zh-CN.md)

**Turn product photos into a set of images and a multilingual listing.** Review the composition, copy, and references for each shot before you generate a batch. If you already have a layout, replace the product one page at a time. The same Windows and browser workbench also handles photo edits, article illustrations, and slide decks.

Current version: `v0.2.170`

[![Release](https://img.shields.io/badge/version-v0.2.170-2563eb.svg)](https://github.com/aEboli/GPT-Image2-Studio/releases/latest) [![CI](https://github.com/aEboli/GPT-Image2-Studio/actions/workflows/ci.yml/badge.svg)](https://github.com/aEboli/GPT-Image2-Studio/actions/workflows/ci.yml)

**[Download for Windows](https://github.com/aEboli/GPT-Image2-Studio/releases/latest/download/GPT-Image2-Studio-Desktop-Setup-v0.2.170-x64.exe)** · [Portable ZIP](https://github.com/aEboli/GPT-Image2-Studio/releases/latest/download/GPT-Image2-Studio-Portable-v0.2.170-x64.zip) · [Run from source](#run-from-source) · [Linux server](#linux-server) · [Quick start](#quick-start)

> **Bring your own API endpoint, key, and model access.** Studio runs on your computer or server. It sends the prompts, images, and document content needed for each request to the provider you configure. That provider bills for usage.

## Quick start

Both Windows x64 downloads include the runtime. Install the desktop app and open it from the Start menu, or extract the entire portable ZIP into a new folder and run `GPT-Image2-Studio.exe`. Both use the same Windows user profile for settings. The installer is unsigned. Check its SHA-256 against the [release assets](https://github.com/aEboli/GPT-Image2-Studio/releases/latest).

### API setup

1. Open **Settings → Configure API**. Choose the channel that matches your service below. Use **CN / EN** to switch interface languages.
2. Enter the endpoint, API key, and model. Select **Test Connection**, then **Save**. For product analysis, planning, or listing drafts, also configure a text/vision model.
3. Go to **Create → Prompt to Image**. Start with one image at the default size. Try this prompt.

> A matte blue ceramic mug on a pale wooden table, handle facing right. Light from a window on the left catches the rim. A soft shadow grounds the mug. Square composition, entire mug in frame, plain background, no text.

| Your service | Channel |
| --- | --- |
| A Responses endpoint with an image generation tool | GPT · Route Mode |
| Separate image and text/vision endpoints, optionally from different providers | GPT · Direct Mode |
| A Gemini service compatible with Studio’s image request format | Gemini |
| A Grok image generation or editing service | Grok |

The connection test checks the model list. If it succeeds but generation fails, open **Settings → Generation Log** and check model access, the endpoint path, and the output format against the [configuration guide](./docs/configuration.md).

If a 4K image transfer stops after the provider reports success, check the provider’s usage log before trying again. A new request may incur another charge. If Studio and your own image gateway run on the same host, you can use the gateway’s loopback address in **GPT · Direct Mode** to avoid routing large responses over the public internet.

## Create a product set

Suppose you have front and side photos of the mug and a close-up of its rim. Choose a workflow based on how much of the design you already have.

| Starting point | Where to go |
| --- | --- |
| Product photos and a new layout | **Product Suite**. Upload the photos, enter confirmed variants, dimensions, and quantities, then choose the output language and 6–20 carousel images. SKU shots and reference reconstructions count separately. |
| A set of layouts to reuse with your mug | **Reference Suite**. Upload the reference pages separately from the photos of your product. Keep the original text by default or choose an output language. Compare each result with its source in Reference Suite Records. |

In **Product Suite**, enable AI marketing prompts and work through the set.

1. **Choose captions.** The default, **场景带字**, asks for a short headline and a supporting line on eligible lifestyle images. The automatic hero shot stays clean. Choose **不加字** to keep scene notes in the preview and only the product’s original markings on the image.
2. **Review the plan.** Select **生成套图方案** and check the references and copy for each shot. A close-up can show the shape of the rim. A claim about heat retention needs supporting data. Replan after changing the caption setting. Batch planning sends a separate text request for each set.
3. **Generate and track progress.** Studio fills gaps in the shot list using the product information you supplied. For older sets with recorded gaps, open **Suite Records** and select **补齐未完成项**. This sends new requests for missing images and keeps completed images.
4. **Check and export.** Verify product details, text, and marketplace requirements before drafting a multilingual listing. For Temu, import the records into the spreadsheet workbench, complete the SKU fields, and export an `.xlsx` file. Publish from your store account.

See what changed in [v0.2.170](./docs/releases/v0.2.170.md) · [Formats, counts, and export limits](./docs/reference.md) · [Chrome / Edge product image collector](./extensions/product-image-collector/README.md)

## Other workflows

| Goal | Tools |
| --- | --- |
| Edit a photo | Change the whole image or a selected region. Transfer a style, blend references, or break a product image into parts. |
| Reuse a visual idea | Extract the subject, composition, and style with Image to Prompt. Edit the prompt and use it in Prompt to Image. |
| Produce a series | Combine portrait, outfit, and pose references. Plan illustrations from an article, or turn a topic or document into a PPTX deck. |
| Find a result | Open Assets to browse by workflow, preview files, download results, and review generation settings. |

<details>
<summary>Preview the workspaces (earlier interface)</summary>

| Prompt to Image | Product Suite |
| --- | --- |
| ![Prompt to Image](./docs/images/studio-prompt.jpg) | ![Product Suite](./docs/images/creation-suite.jpg) |
| **Image Edit** | **Style Transfer** |
| ![Image Edit](./docs/images/image-edit.jpg) | ![Style Transfer](./docs/images/style-transfer.jpg) |
| **Portrait Mode** | **Article Illustration** |
| ![Portrait Mode](./docs/images/portrait-mode.jpg) | ![Article Illustration](./docs/images/article-illustration.jpg) |
| **PPT Generation** | **Gallery** |
| ![PPT Generation](./docs/images/ppt-generation.jpg) | ![Gallery](./docs/images/gallery.jpg) |

</details>

## Run from source

With Git and Node.js 22.12+ installed, start the browser version in a fresh checkout.

```sh
git clone https://github.com/aEboli/GPT-Image2-Studio.git
cd GPT-Image2-Studio
npm ci --omit=dev
npm start
```

Open **http://127.0.0.1:3600** and [configure your API](#api-setup). If the port is busy, run `$env:PORT="3601"` in PowerShell before starting. The optional Windows launcher `launch-studio.cmd` requires PowerShell 7.4+. You can run `npm start` without it.

## Data and upgrades

Let jobs finish, close Studio, and back up your settings, records, and outputs. Run the new installer or extract the portable version into a fresh folder. Replan a set to use the new caption options. Existing images stay in place.

| What to back up | Default location |
| --- | --- |
| Windows desktop settings | `%APPDATA%\GPT-Image2-Studio\` |
| Private server settings in source mode | The project’s `.local/` directory. Keep your browser’s local settings as well. |
| Outputs and record indexes | `%USERPROFILE%\Pictures\` on Windows or the service account’s `~/Pictures/` on Linux. Include the dated folders and the `json/` index. |

Set `IMAGE_STUDIO_OUTPUT_DIR` to choose another output directory. Keep `.env`, `.local/`, private assets, and request logs out of commits. Deployments using `vercel.json` use temporary storage. Verify streaming, job duration, and persistence before relying on them.

## Linux server

For a new deployment with Git and Node.js 22.12+ installed, run this command in the parent directory. Studio listens on the server’s loopback interface.

```bash
git clone https://github.com/aEboli/GPT-Image2-Studio.git && cd GPT-Image2-Studio && npm ci --omit=dev && HOST=127.0.0.1 PORT=3600 NODE_ENV=production npm start
```

<details>
<summary>Install Git, Node.js, and Studio on Ubuntu or Debian</summary>

On Ubuntu 22.04 / 24.04 or Debian 12, use a regular account with `sudo` access. This script installs Node.js 22 from NodeSource and places the checkout in `~/apps/GPT-Image2-Studio`.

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

On your own computer, open an SSH tunnel. Replace `your-user@server-ip` with the server login.

```bash
ssh -N -L 127.0.0.1:13600:127.0.0.1:3600 your-user@server-ip
```

Keep the tunnel open and visit **http://127.0.0.1:13600** locally. Leave port `3600` closed to the public internet.

<details>
<summary>Start on boot with systemd</summary>

Stop the foreground process with `Ctrl+C`. As the same user, open the project directory and run the script below.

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

Use `sudo journalctl -u gpt-image2-studio -f` to follow logs. This service reads `.env` from the project root. Running `npm start` alone does not load it. Restart with `sudo systemctl restart gpt-image2-studio` after changing variables. Run `sudo systemctl daemon-reload` first if the unit file changed.

</details>

For domain access, authenticate users at the TLS reverse proxy. Set a strong fixed token in `IMAGE_STUDIO_REQUEST_TOKEN` on the server and have the proxy send it with each request. See the [security guide](./SECURITY.md).

<details>
<summary>Set up an Nginx HTTPS reverse proxy</summary>

First configure a domain, a certificate, and Nginx on the Studio host. Create `/etc/nginx/studio.htpasswd` with `htpasswd` for browser login.

Generate a token, put it in `IMAGE_STUDIO_REQUEST_TOKEN` in the project’s `.env`, run `chmod 600 .env`, and restart the service.

```bash
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

```dotenv
IMAGE_STUDIO_REQUEST_TOKEN=replace-with-generated-token
```

Add this `location` to the HTTPS `server` block. Replace the placeholder with the same token.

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

Test and load the configuration with `sudo nginx -t && sudo systemctl reload nginx`. Leave buffering off for streaming progress and adjust the upload limit for your files.

</details>

To update an existing installation, back up your data, stop the service, and run `git pull --ff-only && npm ci --omit=dev` in the project directory. Restart after it succeeds. With the unit above, use `sudo systemctl stop gpt-image2-studio` and `sudo systemctl start gpt-image2-studio`. Use `IMAGE_STUDIO_LOCAL_DATA_DIR` to change the private data directory. Choose absolute paths in `.env`.

<details>
<summary>Troubleshoot DNS failures</summary>

The Node service tries the system’s `dns.lookup` first. Fallbacks include `223.5.5.5`, `1.1.1.1`, and the system DNS servers. Set `IMAGE_STUDIO_DISABLE_DNS_FALLBACK=1` to disable fallback or list custom servers in `IMAGE_STUDIO_DNS_FALLBACK_SERVERS` separated by commas, semicolons, or whitespace.

</details>

## Development and documentation

Run `npm ci` to install all development dependencies, then `npm run desktop` to open the desktop app or `npm run help` for the CLI. The [contribution guide](./CONTRIBUTING.md) covers tests, browser module synchronization, and releases.

[Windows packaging](./docs/windows-desktop.md) · [Legacy browser installer](./docs/windows-installer.md) · [Release archive](./docs/releases/) · [Version history](./docs/history.md)
