<h1 align="center"><img src="../extension/icons/128.png" width="40" alt="" align="absmiddle"> WallLoop</h1>

<p align="center">
  <strong>让长看板逐屏停留，在多个网页间自动轮播。</strong><br>
  沿用 Chrome 登录状态，播放列表保存在本机，无需部署服务。
</p>

<p align="center">
  <a href="https://github.com/CZL-Homelab/WallLoop/actions/workflows/checks.yml"><img alt="Checks" src="https://github.com/CZL-Homelab/WallLoop/actions/workflows/checks.yml/badge.svg?branch=main"></a>
  <a href="../extension/manifest.json"><img alt="Chrome 120+" src="https://img.shields.io/badge/Chrome-120%2B-6249D9?logo=googlechrome&amp;logoColor=white"></a>
  <a href="../LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-10846E"></a>
</p>

<p align="center">
  <a href="https://github.com/CZL-Homelab/WallLoop/releases/latest"><strong>下载扩展</strong></a> ·
  <a href="#快速安装">安装说明</a> ·
  <a href="../examples/two-dashboards.json">示例配置</a> ·
  <a href="../CONTRIBUTING.md">参与贡献</a> ·
  <a href="../README.md">English</a>
</p>

![WallLoop 播放列表，两个示例看板共七屏，每轮六分钟](playlist-zh-CN.png)

## 快速安装

1. 从[最新发行版](https://github.com/CZL-Homelab/WallLoop/releases/latest)下载附件 `WallLoop-v*.zip`，解压到长期保留的目录。使用扩展无需构建或安装开发工具。
2. 在 **Chrome 120 或更高版本**打开 `chrome://extensions`，开启「开发者模式」，点击「加载已解压的扩展程序」，选择包含 `manifest.json` 的解压目录。如果下载的是源码，选择其中的 `extension/` 文件夹。
3. 在同一个 Chrome 用户配置中登录看板。点击工具栏里的 WallLoop，在浮窗中点「添加当前网页」带入标题和网址，或点「完整配置」查看列表。
4. 点击「开始播放」，确认需要授权的站点。WallLoop 会自动保存，在当前窗口复用网址匹配的标签页，只为缺少的看板新建标签页。

> [!TIP]
> 初始列表只有一张自动分屏的空白卡片。可以用「读取本窗口标签页」批量添加网页，或导入下方双看板示例并替换网址。将示例中两张看板的每屏停留都改为 **3 秒**，约 21 秒即可播完七屏。

<details>
<summary><strong>没有 Grafana 账号也能试用</strong></summary>

安装 Node.js 22 或 24 后，在项目根目录运行 `npm run demo`。把终端显示的两个网址填入 WallLoop。第一个示例滚动整个网页，第二个示例滚动网页内部的容器。测试结束后在终端按 `Ctrl+C` 停止示例服务。

</details>

## 一轮如何播放

WallLoop 会保留原标签页，让图表在轮播期间继续更新。[示例配置](../examples/two-dashboards.json) 从第一张看板顶部开始，依次展示七屏，六分钟后回到起点。导入示例后请先替换占位网址。

| 看板 | 滚动位置 | 每屏停留 | 合计 |
| --- | --- | ---: | ---: |
| 基础设施概览 | 0% → 25% → 50% → 75% → 100% | 60 秒 | 5 分钟 |
| 服务健康状况 | 0% → 100% | 30 秒 | 1 分钟 |

### 选择分页方式

| 模式 | 适用场景 | 定位方法 |
| --- | --- | --- |
| **自动分屏** | 看板经常增减图表，需要完整覆盖 | 每次移动一个可视高度，减去指定的重叠像素。最后一屏贴底。 |
| **指定屏数** | 希望每轮时长固定 | 将停留点均匀分布在可滚动范围内。长网页的屏数过少可能遗漏内容。 |
| **自定义位置** | 按面板标题定位，或为各屏设置不同时长 | 在看板上直接记录画面，或输入百分比、像素和 CSS 选择器。 |

**直接在看板上记录。** 点击工具栏图标，拖动浮窗标题栏调整位置。滚动到目标区域后点「记录当前位置」，重复操作即可记录多屏。「位置详情」显示像素、百分比和滚动区域。「保存位置」写入列表，「导出位置」下载该看板的 JSON。

**从设置页选取。** 输入网址后点「可视化选取位置」，在预览标签页滚动并点「记录当前画面」，可为每屏单独设置秒数。点「完成选取」返回编辑器调整顺序、删除画面或修改时长。「继续选取位置」默认保留原有画面。

<details>
<summary><strong>示例：同一网页的三屏分别停留不同时长</strong></summary>

选择「自定义位置 → 手动编辑位置」，输入以下三行。

```text
0% @ 10
800px
#services @ 45
```

第一屏在顶部停留 10 秒，第二屏滚到 800 像素处并采用默认时长，第三屏在匹配 `#services` 的元素处停留 45 秒。

</details>

## 播放控制

<table>
<tr>
<td width="41%" align="center"><img src="player-zh-CN.png" width="295" alt="当前播放第 3 屏，共 5 屏，剩余 59 秒"></td>
<td valign="middle">
<p>回到设置页可以查看倒计时、切换屏幕，或回到正在播放的看板。</p>
<p><kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd> &nbsp; 暂停或继续</p>
<p><kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>←</kbd> &nbsp; 上一屏</p>
<p><kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>→</kbd> &nbsp; 下一屏</p>
<p><kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>S</kbd> &nbsp; 停止播放</p>
</td>
</tr>
</table>

可在 `chrome://extensions/shortcuts` 修改快捷键。手动暂停会同时暂停倒计时、自动重试和定时刷新。即使网页加载完成，也要点「继续」或按快捷键才会恢复播放。继续时刷新间隔重新计时。

<details>
<summary><strong>播放窗口与浏览器启动行为</strong></summary>

停止或单轮结束后，原有标签页会保留。只会关闭扩展新建且网址仍与配置完全一致的播放标签页。手动关闭或移出播放标签页会结束轮播。若看板跳转到了不同路径，请完成登录后回到配置的路径，或更新列表网址。「启动浏览器时播放」默认关闭，开启后从第一屏开始播放已保存的列表。

</details>

### 播放中断怎么办？

- **显示「自动重试中」。** 开机后网页加载较慢、看板的滚动区域或目标元素还没出现时，WallLoop 会持续检查。收到加载完成通知也会立即检查。定位成功后才开始或接着倒计时，无需点「继续」。
- **某张看板一直打不开。** 多网页循环中，某页连续约 30 秒仍未就绪，会先播放下一页，下轮再试。单网页或关闭循环时会留在原处重试。若跳到了登录页，请完成登录并回到配置的看板路径。
- **Chrome 正忙。** 标签页操作被明确拒绝时，WallLoop 会在约一秒内重试三次。播放中仍无法切换时会保留目标页，松开拖动的标签页后会自动重试。若播放尚未启动，请再点「开始播放」。
- **浮窗断连或响应超时。** 浮窗可见时会自动重连并读取最新状态，不会自动重复执行刚才的记录或保存。先看「位置详情」再决定是否重试。扩展后台重新唤醒后按原来的截止时间继续计时；浏览器完全休眠时仍可能延迟。
- **更新已解压的扩展。** 保存未提交的草稿，停止播放，在 `chrome://extensions` 点原 WallLoop 卡片的「重新加载」，然后刷新曾打开浮窗的看板。无需移除扩展，现有播放列表仍保存在同一用户配置中。
- **授权提示。** 在「完整配置」中确认列表并点击「开始播放」为所需站点授权。不需要开放所有网站。

## Grafana 使用提示

- **倒计时在走，画面没有滚动。** 扩展会在主框架内寻找较大的滚动区域。如果识别有误，在「高级设置 → 滚动区域 CSS 选择器」填写实际滚动元素的选择器。
- **面板标题被挡住。** 尝试自动分屏，增加重叠高度以避开固定顶栏。需要精确对齐标题时，改用自定义位置。
- **图表频繁重载。** 看板本身会更新数据时，将整页刷新间隔保持为 `0`。需要整页重载时，最短间隔为 5 秒。等待当前页加载或定位元素的前 30 秒内，会跳过该页到期的刷新，其他页照常刷新。

每个浏览器用户配置同时运行一个播放列表，最多 32 个 HTTP(S) 网页。暂不支持跨 iframe 滚动和封闭的 Shadow DOM。设备睡眠、浏览器节流或动态加载可能影响时间及定位。

## 隐私与社区

设置保存在本机浏览器用户配置中。WallLoop 没有遥测或远程配置服务，网页仍会产生正常的网络请求。公共展示屏建议使用只读账号。

**请妥善保管导出的 JSON。** 文件包含完整网址、名称和选择器。导入后先核对网址再播放。公开反馈时请移除带签名的链接、令牌和真实看板截图。

[获取帮助](../SUPPORT.md) · [反馈问题](https://github.com/CZL-Homelab/WallLoop/issues/new?template=bug.yml) · [建议功能](https://github.com/CZL-Homelab/WallLoop/issues/new?template=feature.yml) · [安全政策](../SECURITY.md) · [社区行为准则](../CODE_OF_CONDUCT.md) · [MIT 许可](../LICENSE)
