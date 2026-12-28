# Ayakaleaf · Cube 版本

门户接入请使用[Cube Toolkit 业务机指南](https://github.com/adm-cube-infra/Toolkit/blob/main/Web.md)。外层工具会安装锁定的 Ayakaleaf-toolkit，站点配置位于 `data/ayakaleaf-toolkit/config/`。单独维护的站点参阅[独立部署说明](https://github.com/adm-cube-infra/Ayakaleaf-toolkit/blob/master/Deploy.md)。

[GHCR 预构建镜像](Deploy.md#使用-ghcr-预构建镜像) 支持 Linux AMD64 和 ARM64，保留源码构建流程。

Cube 接入支持按实例轮换凭据。使用固定的业务域名，轮换不改变实例 ID。支持 Linux AMD64 和 ARM64，构建时可以指定目标平台。详见[部署和维护指南](Deploy.md)。

Cube 在 Ayakaleaf Pro 上增加了 BibTeX 可视化编辑器，按界面语言调整姓名和日期显示，并统一了项目列表与账号页面的亮暗主题。开启公开注册时，可用 `OVERLEAF_REQUIRE_REGISTRATION_NAME=true` 要求用户填写姓和名。

| 使用场景 | 选择分支 | 账号管理 |
| --- | --- | --- |
| 独立部署或维护现有站点 | [server-pro](https://github.com/adm-cube-infra/Ayakaleaf/tree/server-pro) | 使用站点原有登录与账号管理方式 |
| 接入 Cube ID 的站点 | [cube-server-pro](https://github.com/adm-cube-infra/Ayakaleaf/tree/cube-server-pro)（默认） | 支持内外网 OIDC 登录、管理员身份同步、浏览器单点退出和 Git 访问控制 |

在集成分支启用 `CUBE_ENABLED=true` 时，需配置 `CUBE_STATUS_URL`、`CUBE_TOKEN`、`CUBE_INSTANCE_UUID` 和独立的 `CUBE_INSTANCE_KEY`。存量站点先阅读[旧库升级说明](Deploy.md#实例归属与旧版升级)。已有独立账号由 IAM 超级管理员在 [Cube Portal](https://github.com/adm-cube-infra/Portal) 中关联，同邮箱不会自动合并。维护时先将通用更新合入 `server-pro`，再同步到 `cube-server-pro`。

### 迁移已有论文站点

按 [Cube 集成部署指南](Deploy.md) 分别构建 Web 和 Git Bridge，部署本站的策略接收端和账号关联服务。每个站点单独领取凭据。迁移前先确认原账号和项目归属。

关联或解除时保留原用户 ID、项目及协作关系，清理旧会话和 OAuth、Git 令牌。重新关联后打开原项目确认内容，重新生成 Git Token，并用 `git ls-remote` 验证新令牌可用、旧令牌已失效。

[部署工具](https://github.com/adm-cube-infra/Ayakaleaf-toolkit) · [TeX Live 沙箱镜像](https://github.com/adm-cube-infra/Ayakaleaf-texlive-full) · [统一认证](https://github.com/adm-cube-infra/SSO)

---

<h1 align="center">
  <br>
  <a href="https://ayakaleaf-pro.ayaka.space"><picture><source media="(prefers-color-scheme: dark)" srcset="doc/logo-dark.png"><img src="doc/logo.png" alt="Ayakaleaf Pro" width="300"></picture></a>
</h1>

<h4 align="center">Overleaf Community Edition enhanced with all Pro features <br/>(open source, free to use, self-hostable).</h4>

<p align="center">
  <a href="https://ayakaleaf-pro.ayaka.space">Documents</a> •
  <a href="https://github.com/ayaka-notes/ayakaleaf-pro-playground">Playground</a> •
  <a href="https://ayakaleaf-pro.ayaka.space/blog">Blog</a> •
  <a href="https://github.com/orgs/ayaka-notes/packages/container/package/overleaf-pro">Docker Image</a> •
  <a href="https://github.com/ayaka-notes/texlive-full">TeXLive</a> •
  <a href="https://ayakaleaf-pro.ayaka.space/dev">Developer</a> •
  <a href="#authors">Authors</a> •
  <a href="#license">License</a>
</p>

<p align="center">
  <b>English</b> ·
  <a href="doc/README-CS.md">Čeština</a> ·
  <a href="doc/README-DA.md">Dansk</a> ·
  <a href="doc/README-DE.md">Deutsch</a> ·
  <a href="doc/README-ES.md">Español</a> ·
  <a href="doc/README-FI.md">Suomi</a> ·
  <a href="doc/README-FR.md">Français</a> ·
  <a href="doc/README-IT.md">Italiano</a> ·
  <a href="doc/README-JP.md">日本語</a> ·
  <a href="doc/README-KR.md">한국어</a> ·
  <a href="doc/README-NL.md">Nederlands</a> ·
  <a href="doc/README-NO.md">Norsk</a> ·
  <a href="doc/README-PL.md">Polski</a> ·
  <a href="doc/README-PT.md">Português</a> ·
  <a href="doc/README-RU.md">Русский</a> ·
  <a href="doc/README-SV.md">Svenska</a> ·
  <a href="doc/README-TR.md">Türkçe</a> ·
  <a href="doc/README-ZH.md">简体中文</a>
</p>

<img src="doc/screenshot-pro.png" alt="A screenshot of a project being edited in Overleaf Community Edition">
<p align="center">
  Figure 1: A screenshot of a project being edited in Ayakaleaf Pro Edition.
</p>

## Ayakaleaf Pro Edition
Ayakaleaf Pro is an enhanced version of Overleaf with almost all features and capabilities. For details, please check [Ayakaleaf Pro](https://ayakaleaf-pro.ayaka.space) page. Features in Ayakaleaf Pro include: 

- 2-way Dropbox Sync (Keep All Your Projects in Sync with Dropbox)
- MCP Server (Let AI Agents Edit, Compile and Comment)
- AI Chat Assistant (Chat, Edit and Fix with AI)
- Error Assistant (Explain and Fix Compile Errors)
- Pandoc Import/Export (Convert Word, Markdown and LaTeX)
- Python Script Runner (Run Python in Your Project)
- 2-way GitHub(Enterprise) Sync (Push and Pull with GitHub)
- 2-way GitLab Sync (GitLab.com or Self-hosted GitLab)
- 2-way Gitea Sync (Gitea.com or Self-hosted Gitea)
- Zotero Integration(With Zotero OAuth Support)
- Mendeley Integration(With Mendeley OAuth Support)
- Advanced Reference Search (Search All Your Bib Entries)
- Git-Bridge Support (Clone, Pull and Push with Git)
- Full Admin Panel (Users, Projects and Templates, with Search, Bulk Actions, Sessions and Audit Logs)
- SSO with LDAP and SAML or OAuth 2.0
- Unlimited Compile Times (Adjustable in admin panel)
- Self Register (Optional, can be limited by mail domain)
- reCAPTCHA (Optional, on Login, Register and Password Reset)
- Sandbox Compile (With [texlive-full](https://github.com/ayaka-notes/texlive-full) image support)
- Template System (With Template Gallery)
- Track Changes (With Review and Comment Panel)
- Full Project History(With Restore and Download)
- Symbol Palette (Insert Math Symbols in One Click)
- Full i18n Translation (Every UI String in 18 Languages)
- ARM Support(x86_64/arm64 on Docker)

Last but not least, Ayakaleaf Pro is open-source, free to use and modify. You can self-host it and contribute to the development of Ayakaleaf Pro. For more details, please check [Developer Documentation](https://ayakaleaf-pro.ayaka.space/dev) page.

> [!NOTE]
> Note: Ayakaleaf Pro is not affiliated with Overleaf, Inc. or its parent company, Digital Science. It is also *not Server Pro* Edition, which is a commercial product offered by Overleaf, Inc.
> 
> Ayakaleaf Pro is an independent project developed and maintained by the [ayaka-notes](https://github.com/ayaka-notes).

## Installation

If you just want to try Ayakaleaf Pro without setting up a server, you can use our [Ayakaleaf Pro Playground](https://github.com/ayaka-notes/ayakaleaf-pro-playground). It provides a preconfigured GitHub Codespaces environment that lets you launch and explore Ayakaleaf Pro directly in your browser.

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/ayaka-notes/ayakaleaf-pro-playground)

If you want to deploy Ayakaleaf Pro for production use,  we have detailed installation instructions on the [Documents](https://ayakaleaf-pro.ayaka.space/) page. We highly recommend installing Ayakaleaf Pro using the [ayaka-notes/Toolkit](https://github.com/ayaka-notes/toolkit/).

When public registration is enabled, set `OVERLEAF_REQUIRE_REGISTRATION_NAME=true` in the web service environment to require a first and last name on `/register`. This applies to both password registration and registration by activation email. The option defaults to off.

## Upgrading

If you are upgrading from a previous version of Ayakaleaf Pro, please see the [Releases page](https://github.com/ayaka-notes/ayakaleaf-pro/releases) for the changes in each version between your current version and the one you are upgrading to.

## Translations

We welcome contributions to translations of Ayakaleaf Pro. Generally, we use claude/codex to translate the English text into other languages. If you find any errors in the translations, please submit a pull request to fix them. Please only modify relevant files in the `services/web/locales/locales_patches` folder.

Files under `services/web/locales/` are overleaf official translation files. Please do not modify them directly.

## Contributing

Please see the [CONTRIBUTING](CONTRIBUTING.md) file for information on contributing to the development of Overleaf.

## Blog
We write about Overleaf internals, compilation performance, and self-hosted LaTeX infrastructure. Read more on our blog:
- [2026.11 Meet the New Admin Panel in Ayakaleaf Pro](https://ayakaleaf-pro.ayaka.space/blog/2026/new-admin-panel)
- [2026.08 Overleaf Server Pro Price and Open-Source Alternative](https://ayakaleaf-pro.ayaka.space/blog/2026/overleaf-server-pro-price-and-open-source-alternative)
- [2026.08 Overleaf Benchmark: A Deep Research of Concurrent LaTeX Compilation in Overleaf](https://ayakaleaf-pro.ayaka.space/blog/2026/overleaf-benchmark)

## Authors

- [The Overleaf Team](https://www.overleaf.com/about)
- [Features and Copyright](https://ayakaleaf-pro.ayaka.space/on-premises/readme/features-and-copyright)

## License

The code in this repository is released under the GNU AFFERO GENERAL PUBLIC LICENSE, version 3. A copy can be found in the [`LICENSE`](LICENSE) file.

- Copyright (c) Overleaf, 2014-2025.
- Copyright (c) [Pro Authors](https://ayakaleaf-pro.ayaka.space/on-premises/readme/features-and-copyright), 2026-now.

## Sponsor

<p align="center">
  <a href="https://www.vultr.com/"><picture><source media="(prefers-color-scheme: dark)" srcset="doc/sponsors/vultr-dark.svg"><img src="doc/sponsors/vultr.svg" alt="Vultr" width="160"></picture></a>
  <a href="https://linux.do"><picture><source media="(prefers-color-scheme: dark)" srcset="doc/sponsors/linux-do-dark.svg"><img src="doc/sponsors/linux-do.svg" alt="Linux Do Community" width="160"></picture></a>
  <a href="https://openai.com/en/form/codex-for-oss/"><picture><source media="(prefers-color-scheme: dark)" srcset="doc/sponsors/openai-codex-oss-dark.svg"><img src="doc/sponsors/openai-codex-oss.svg" alt="OpenAI Codex OSS" width="160"></picture></a>
  <a href="https://www.gitbook.com/"><picture><source media="(prefers-color-scheme: dark)" srcset="doc/sponsors/gitbook-dark.svg"><img src="doc/sponsors/gitbook.svg" alt="GitBook" width="160"></picture></a>
  <a href="https://www.mintlify.com/"><picture><source media="(prefers-color-scheme: dark)" srcset="doc/sponsors/mintlify-dark.svg"><img src="doc/sponsors/mintlify.svg" alt="Mintlify" width="160"></picture></a>
</p>

## Star History

<a href="https://www.star-history.com/?repos=ayaka-notes%2Fayakaleaf-pro&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=ayaka-notes/ayakaleaf-pro&type=date&theme=dark&legend=top-left&sealed_token=u3l5zBKFPuzl3y_xdCmqTPT_5iaimMLJchJaALvNsAR3LtSu2NrnvjlmbfGW1NdyDch3XLj-o6rfTpyk2K7s6gtgdzDvrDAsTkBnGz_m2CAkbq0IvxsFXPzEkypDT3vhHvYsvDu3qd7Dx6LcPFy_330a0kqmByAl6FKN-13QCGuo1LTv0iEUihWDTUlz" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=ayaka-notes/ayakaleaf-pro&type=date&legend=top-left&sealed_token=u3l5zBKFPuzl3y_xdCmqTPT_5iaimMLJchJaALvNsAR3LtSu2NrnvjlmbfGW1NdyDch3XLj-o6rfTpyk2K7s6gtgdzDvrDAsTkBnGz_m2CAkbq0IvxsFXPzEkypDT3vhHvYsvDu3qd7Dx6LcPFy_330a0kqmByAl6FKN-13QCGuo1LTv0iEUihWDTUlz" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=ayaka-notes/ayakaleaf-pro&type=date&legend=top-left&sealed_token=u3l5zBKFPuzl3y_xdCmqTPT_5iaimMLJchJaALvNsAR3LtSu2NrnvjlmbfGW1NdyDch3XLj-o6rfTpyk2K7s6gtgdzDvrDAsTkBnGz_m2CAkbq0IvxsFXPzEkypDT3vhHvYsvDu3qd7Dx6LcPFy_330a0kqmByAl6FKN-13QCGuo1LTv0iEUihWDTUlz" />
 </picture>
</a>
