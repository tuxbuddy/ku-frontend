# C07 · 工作负载与主机证据离线核对

[浏览器任务 #120](https://github.com/tuxbuddy/kubuddy-frontend/issues/120) · [两站记录与验收 #34](https://github.com/tuxbuddy/deploy/issues/34) · [L2 评审 #47](https://github.com/tuxbuddy/TuxBuddy/issues/47)

本目录不接入发布应用。直接用 Chromium 打开本目录的 `index.html`。默认关闭，所有内容均在本地，无需凭据。静态样本随文件公开，不能用它保存受限数据或证明服务器鉴权。没有登录、交换票据、真实跳站、运行时遥测或网络请求。

## 操作与判据

1. 默认选中 A 的受限脉冲。点「单站核对」验证已显示的三层 UID 和观察区间。联动关闭时仍能独立核对。
2. 把条件改成「双端授权有效」，点「打开主机证据」。A 的脉冲是 E02，节流增量 41。返回时比较相同登记、UID 和纳秒级观察窗口。B 的脉冲前后为 E01、E03，增量都为 0。两边使用同名 `phase-b / panel-api / panel-0 / app`。
3. 在 B 比较「旧对象晚到」E06 与「同名新对象」E07。两次的控制者、Pod 和容器实例不同。晚到 17.57 秒的证据只指向旧窗口。采集时间参与匹配，界面按 UTC 显示，不用毫秒短标签或接收时间重绑。
4. 选择未绑定、多义、过期、重建、撤权、迁移、停用、重放、不可用、身份未知、短标识、无历史权限或站点不符。用户只看到同一句不可用提示，仍可查原集群。条件选择器是测试控制台，拒绝原因只在演练记录中分列。
5. 选择回程撤权或重建，进入后返回，原上下文应清空。模拟延迟期间换站或关闭联动，旧结果不得出现。任何错误匹配、越权展示或无法解释的过期引用均应停试，回到原有单站流程。

## 复核记录

[本机记录](report.json) 来自 Chromium 159 的离线浏览器操作，覆盖桌面和 390 px 窄屏。9 个正例逐一核对来源、主机、完整实例与返回上下文。13 个不可用场景另计。逐次改动 12 个匹配字段及加入一份重复回执均被拒绝。两次延迟均被丢弃，两次回程失效均未回显，错绑 0，目标详情泄露 0。所有判据仅针对该样本。

- `object` 和 `returned` 对显示的 Deployment、ReplicaSet、Pod UID 及起点、事件、终点按顺序计算 SHA-256。`result` 对主机代号、完整容器实例、节流增量的十进制字符串计算相同摘要。输入均为无空白的 UTF-8 JSON 字符串数组。摘要是可复算的对照值，无保密作用。
- 打开从点击到返回按钮可见，返回从点击到复核三层 UID 和窗口完成，拒绝从点击到提示及详情检查完成。中位数依次为 66、69、69 ms。耗时包括浏览器驱动调度，不能作为真人体验、网络性能或线上准确率的依据。
- 当前没有真实跨站鉴权、历史存储或试用人员记录。双端必须在服务器核实主体、站点、历史权限、用途、单次性和有效期。L2 采纳并满足 C04 后，才可另行验收产品界面和关闭后的独立业务流程。

## 复跑

在本仓根使用锁定的 pnpm 依赖和 Playwright。设置 `CHROME_BIN` 可改用已有 Chromium。`REVIEW_OUT` 可省略，指定时会写截图和操作报告。计时因机器而异。

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install --only-shell chromium
REVIEW_OUT="$(mktemp -d)" node tools/c07/check.mjs
python3 -B tools/c07/prepare.py ..
```

最后一条为可选的离线跨仓核对。父目录需含 [deploy 的 B08 样本](https://github.com/tuxbuddy/deploy/blob/e24f4a341b906a82491f5e984f1968c95b9b1002/scripts/ci/b08/sample.json)、[kubuddy-service 来源选择](https://github.com/tuxbuddy/kubuddy-service/blob/6970ddad925185fd47fcac007ea6f43b12593319/scripts/review/c04/handoffs.json) 和 [manage-service 回执](https://github.com/tuxbuddy/manage-service/blob/edd63b9a4d2660989dc51519125440931f91f93d/scripts/review/c04/result.json)。先校验文件摘要，再逐项按审计引用连接。仅核准更新后使用 `--write` 重建静态文件。
