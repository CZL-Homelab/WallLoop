# Help with WallLoop

Start with the [installation guide](README.md#quick-start) or [中文说明](docs/README.zh-CN.md). You can ask questions and file reports in English or Chinese.

| What do you need? | Where to go |
| --- | --- |
| A setup or usage question | [Ask a question](https://github.com/CZL-Homelab/WallLoop/issues/new?template=question.yml) |
| A reproducible problem | [Report a bug](https://github.com/CZL-Homelab/WallLoop/issues/new?template=bug.yml) |
| A change to the way WallLoop works | [Suggest a feature](https://github.com/CZL-Homelab/WallLoop/issues/new?template=feature.yml) |
| A potential vulnerability or sensitive data exposure | [Read the security policy](SECURITY.md) and [report privately](https://github.com/CZL-Homelab/WallLoop/security/advisories/new) |

## Before opening a public issue

1. [Search existing issues](https://github.com/CZL-Homelab/WallLoop/issues?q=is%3Aissue) including closed reports.
2. Check that you loaded the folder containing `manifest.json`. After updating the files, reload the extension in `chrome://extensions` and reopen the editor.
3. For positioning problems, try the [Grafana tips](README.md#grafana-tips). If you have Node.js, run `npm run demo` from the checkout and compare the two sample pages. Try a three-second dwell time.
4. Share the browser version, WallLoop version, operating system, pagination mode and a description of what you observed. Mention whether the page scrolls as a whole or inside a container.

**Issues are public.** Replace internal URLs with reserved domains such as `https://monitor.example.com/`. Reproduce with synthetic data instead of attaching a real playlist, browser profile, log archive or dashboard screenshot.

## 中文用户

可以直接用中文提交问题。请提供浏览器版本、扩展版本、系统、分页方式和复现步骤。公开反馈请使用虚构地址与数据，不要上传真实配置、日志原件或看板截图。涉及漏洞或隐私泄露时请使用[私密报告](https://github.com/CZL-Homelab/WallLoop/security/advisories/new)。
