# 拾光上线前 QA 报告 · 2026-12-17

初始排查基线为 HEAD 83ecd15。原报告发现 4 项 P1、7 项 P2。完成修复后，用户确认隐私保护指引已在微信后台配置，并确认所有成员均可更换封面。修复和验证详情见本报告末尾“修复复核”。

## 阶段一 · 范围与静态结果

仓库无 docs/ 或 PRD。以 CODING_PLAN.md 的 MVP 页面、验收标准为暂定需求，结合 README.md 和拾光用户旅程与跨功能审计.md。历史审计只作线索。无法签署正式需求全量对齐结论。动态发布整合进动态和详情，地图整合进记忆。设置及邀请范围已按用户确认补齐，当前实现说明见 Q10。

app.json 仅主包，无分包。全部路由的 JS、JSON、WXML、WXSS 文件齐备。以下为最终巡检所验元素，每行通过。

|路径|功能|实际断言|
|---|---|---|
|pages/home/index|Tab 首页|ready、有相聚、首页容器|
|pages/event/index|详情|目标 ID、返回按钮、单页栈返回首页|
|pages/during/index|阶段|目标 ID、阶段容器|
|pages/comments/index|评论跳转|缺参空态|
|pages/event-form/index|表单|默认日期、提交按钮|
|pages/invite/index|邀请|成员数区域，另测非法码提示和返回首页|
|pages/dynamic/index|Tab 动态|同步成功、动态头部|
|pages/memories/index|Tab 记忆|同步成功、地图区域|
|pages/event-list/index|列表|同步成功、标题|
|pages/companions/index|搭子|同步成功、标题|
|pages/settings/index|设置|已登录、资料区|

[扫描记录](static.txt) 每行分别记录缺文件，或唯一 tap 名数、未匹配普通函数的绑定、空函数。复核后 retryInvite、deleteEvent 为有效引用，noop、keepOpen 用于阻止冒泡。未见业务 console.log。utils/qrcode.js 的 HTTP 文本为注释或 SVG 命名空间。两份项目配置 urlCheck 均为 true。未见业务直连 HTTP、wx.request、独立上传下载或 Socket，云开发实际可达性仍取决于环境、部署及配额。

|请求路径|加载、错误和重复触发处理|
|---|---|
|app.js 登录、utils/cloud-data.js 快照|登录复用 Promise，失败清空重试。快照合并并发，失败清状态并 Toast。首页、详情、阶段有加载态，部分页面见 Q03、Q05。|
|头像、封面、照片|头像和封面按版本合并并回退默认图，照片合并、三路并发，失败标记并提示下拉。|
|事件、动态、评论、心情、状态、成员、准备事项|写入队列串行，失败返回 false 并提示，部分操作有提交锁和恢复逻辑。排队仍会逐次执行，见 Q02。|
|上传、资料、邀请|上传受发布状态约束，资料保存有 saving 和报错。邀请码同场同版本复用，加入有 joining 锁和重试。过期、错误分流见 Q03、Q04。|

## 阶段二 · 提审检查

app.js 启动即调用 shiguangAccount，未发现浏览前强制登录、手机号授权弹窗。静默建档的处理目的仍需如实声明。app.json 已声明 chooseLocation 和位置用途。未见自定义隐私协议授权事件或主动打开平台隐私指引的调用，微信默认机制及后台声明要另验。utils/places.js 对部分定位拒绝可引导 openSetting。仅见写剪贴板，未见主动读取。

首页、详情、记忆、邀请使用 utils/invitation.js。按钮卡片有标题、路径及图片兜底，默认资源存在。菜单使用通用标题和首页路径，未指定自定义图。合法码进入 invite 后自动加入、重定向详情，标题有点击即加入提示。单页栈通过 utils/navigation.js 回首页。链接参数非法的模拟启动已测，真实分享未发送。

## 阶段三 · 测试记录

[72 个场景](matrix.md)为设计覆盖，未逐条执行。[原有回归](regression.txt) 101 项过 100 项，失败见 Q08。[自动巡检](smoke.cjs) 在 macOS 开发者工具使用已登录账号，最终 [12/12 通过](summary.json)。捕获窗口内未收到 exception 或 console.error。初轮在项目内写报告时出现超时，截图显示回到首页。改用临时目录后连续两轮通过，未计产品缺陷。检查渲染尺寸和部分状态，不覆盖所有子元素、视觉正确性、长延迟错误或完整业务写入。开发者工具连接当前云环境，启动和浏览可能触发账号建档或生成邀请码。未主动发送卡片、加入有效邀请、发布或删除内容。

从项目根目录复跑，开发者工具需登录并开启服务端口。已开放自动化端口时可跳过 CLI auto。脚本支持 WS、EVENT_ID 环境变量。无当前相聚时走不可用分支，摘要 memberEvent 为 false。失败截图和 JSON 存于终端打印的系统临时目录，截图可能含用户信息。连接失败时无可截图页面。脚本失败退出码非零。

```sh
node --test tests/*.test.js
npm ci --prefix tests/preflight --ignore-scripts
/Applications/wechatwebdevtools.app/Contents/MacOS/cli auto --project "$PWD" --auto-port 9420
node tests/preflight/smoke.cjs
```

## 阶段四 · 分级缺陷

除 Q08 为回归实测，其他为静态代码或文档比对，复现路径供回归使用。未把未验证的后台项计作缺陷。

|编号|页面或文件路径|问题描述|严重级别|复现路径|修复建议|
|---|---|---|---|---|---|
|Q01|pages/home/index.js:622、pages/event/index.js、pages/dynamic/index.js、pages/settings/index.js:56、utils/moment-actions.js:35|封面忽略选图错误，动态未传 fail，头像仅提示。拒绝后缺少恢复路径|P1 必改|拒绝相册或相机后再次选图|统一失败处理，区分取消、隐私同意、小程序权限和系统权限，按原因引导重试或设置|
|Q02|pages/event/index.js:230、cloudfunctions/shiguangData/index.js|勾选无单项锁，云端每次反转，串行双请求会还原|P1 必改|弱网连续点击同一准备项两次并刷新|按事项锁定，提交目标完成值，失败回滚|
|Q03|utils/cloud-data.js:270、pages/invite/index.js:19、pages/event-form/index.js:17|同步失败显示无法查看或编辑，提示下拉但两页未启用下拉|P1 必改|离线直达编辑或成员邀请页，再恢复联网|区分网络异常与不可用，增加页内重试并保留输入|
|Q04|utils/invitation.js、pages/home/index.js:439、pages/invite/index.js:59|获取时检查有效期，分享和复制只检查活动结束，页面持有的旧码可能已失效|P1 必改|长活动使用接近 24 小时的缓存码，停留至过期再发卡或复制|把 expiresAt 带到页面，提前刷新，过期阻止操作并提示|
|Q05|pages/event-list/index.wxml:8、pages/companions/index.wxml:16|初始空数组直接显示空态|P2 建议|已有数据账号弱网首次进两页|同步完成再判断空态|
|Q06|pages/during/index.wxml:20、pages/during/index.js:39|菜单依赖 canEdit，映射未计算且无 manageMoment 方法，当前可能隐藏|P2 建议|查看本人动态，检查菜单条件及事件绑定|明确是否支持，补齐作者判断与处理或移除死入口|
|Q07|pages/home/index.js:440、pages/invite/index.js:59|复制无失败反馈|P2 建议|模拟 setClipboardData 失败|提示复制失败并提供手动复制|
|Q08|tests/event-cover.test.js:28、pages/home/index.js:598|测试创建者缺 hasEvent，编辑器提前返回|P2 建议|执行原测试，第 30 行失败|补齐夹具并新增无事件时不能打开的断言|
|Q09|README.md、cloudfunctions/shiguangData/index.js:223、pages/home/index.js:244|原 README 与确认后的成员封面权限不一致，已按用户确认更新文档|已修复|README 与云端成员校验对照|完成|
|Q10|pages/settings/index.js/.wxml、pages/invite/index.js/.wxml、cloudfunctions/shiguangData/index.js|通知偏好、设备退出、账号注销和小程序码邀请已实现。通知暂为本机偏好，模板未提供前不能发送订阅消息|已修复/部分待后端配置|设置通知偏好、创建者邀请、注销拦截与匿名化测试|完成；订阅模板 ID 后续接入|
|Q11|utils/store.js、pages/home/index.js、pages/during/index.js|已删除生产源码中的固定演示相聚、示例内容、示例行程和无用距离初值，并增加旧演示本机数据清理|已修复|新本机状态为空，旧 local-user 和演示 ID 被清理|完成|

## 待人工真机复核清单

- [ ] 提审前核对公众平台当前类目、备案、认证、chooseLocation 接口权限和隐私保护指引生效版本。历史审计有选点提审受阻记录，不能代表今天状态。
- [ ] iOS、Android 干净账号首开，核验静默建档告知、浏览无强制授权。逐项触发位置、相机、相册、头像、剪贴板和设备方向功能，检查用途、拒绝、再次触发、系统设置恢复及取消。
- [ ] 双机发真实卡片，核对菜单截图是否含私人信息，验证新成员冷启动、已加入、超员、过期、撤销、切后台、重定向和返回首页。
- [ ] 双机核验成员移除、旧照片、昵称头像、封面角色、删除同步、收藏隔离。验证多站点地图和无坐标回看。
- [ ] 弱网、断网、账号切换、上传中断、9 图大文件和跨北京时间零点回归。检查权限失效后可恢复且无重复提交。
- [ ] 用候选体验版确认域名校验、云函数版本、内容审核、配额、清理触发器和日志。核对正式需求后关闭范围差异。


## 修复复核 · 2026-12-17

已完成：Q01 相册/相机拒绝时根据错误引导设置，普通失败提示重试；隐私指引已配置，因此新增 `utils/privacy.js` 并在选图、地点选择前调用 `wx.requirePrivacyAuthorize`，App 处理 `wx.onNeedPrivacyAuthorization`、打开微信隐私指引并收集同意或拒绝，设置页也可打开指引；Q02 首页和详情准备项加入连点锁并展示失败；Q03 邀请和事件编辑的同步失败增加重试；Q04 邀请码带过期时间，分享和复制不再使用已过期码；Q05 两个列表同步完成后才显示空态；Q06 阶段页本人动态菜单可用，删除有效，编辑转到完整时间线；Q07 复制错误提示；Q08 修正封面测试夹具；Q09 按用户确认所有相聚成员可编辑封面，README 已同步。

验证：`node --test tests/*.test.js` 106/106 通过，包含隐私授权、账号注销匿名化、微信小程序码校验和本机状态迁移、小程序码 scene 冷启动用例；本地开发者工具 smoke 12/12 通过；涉及的 JS 文件语法检查通过；`git diff --check` 通过。修复后的 smoke 记录保存在系统临时目录，脚本打印了路径。

后续配置：通知开关已保存本机偏好，需取得微信订阅消息模板 ID 并部署发送时机后才能发消息；小程序码和账号注销云函数需与客户端配套部署。尚未执行真机隐私授权、真实小程序码扫码和双机分享加入。


## 需求确认后的补齐

- 通知：设置页增加本机提醒偏好开关，明确提示订阅模板配置后生效。当前没有模板 ID 或发送任务，因此不会声称已开启微信推送。
- 退出：退出当前设备会清本机账号缓存，首页提供重新开始入口。微信小程序的登录身份仍由微信账号决定。
- 注销：云端先拦截创建者仍有未删除相聚的账号。删除后清除个人资料、点赞、搭子、账号关系和个人心情；在他人相聚内的动态、照片和评论保留，并统一显示“已注销用户”。注销过程可重试。
- 邀请二维码：用 `wxacode.getUnlimited` 生成可直达邀请页的小程序码，服务端核验创建者、邀请码版本和有效时间。普通二维码不满足微信扫码启动小程序的要求。
- 演示数据：删去生产 `utils/store.js` 的演示初始化与假数据；测试样例移至 `tests/helpers/local-fixture.js`。首次本地状态为空，旧演示账号及演示事件会迁移清理。
