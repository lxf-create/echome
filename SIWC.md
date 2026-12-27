# Windows 本机可选 SIWC 文本聊天

**测试范围**　本版默认使用本地模拟模型。官方 SIWC 真实登录与真实模型推理尚未完成实测。此前登录前的公开配置请求返回 HTTP 403，原因尚未确认。账号授权、重启后授权恢复、真实模型选择、流式回复及连续对话均待验证。网络配置开关只经过本机隔离测试，不能据此判断访问资格或登录成功。

默认执行 start.py 只运行模拟服务。官方模式仅供本人控制的合资格本地应用使用；不要对外提供账号、额度或通用代理。登录成功与获准使用 ChatGPT 套餐是两个步骤。请先核对 [官方适用范围](https://developers.openai.com/siwc/token-sharing-open-source) 和 [服务条款](https://openai.com/policies/sign-in-with-chatgpt-terms/)。未确认资格时保持模拟模式。此包未取得任何针对特定账号的资格证明。

## 准备原版组件

按 INSTALL.md 安装。以下命令在主包根目录用 PowerShell 执行。需要 Git、Node 24 和 npm。在单独的可信目录取得官方版本，先查看其 LICENSE 和 THIRD_PARTY_NOTICES.md。不要从不受信任的位置加载代码。固定版本用于重现本地验证，不宣称为最新版。

    git -c core.autocrlf=false clone https://github.com/openai/sign-in-with-chatgpt-devkit.git ../breeze-devkit
    Push-Location ../breeze-devkit
    git -c core.autocrlf=false checkout --detach 0a36fefeb913055c8c7a1a29b63d82b96b2e841a
    npm.cmd ci --ignore-scripts
    npm.cmd run build -w @siwc/local
    Pop-Location
    $sdk = (Resolve-Path ../breeze-devkit/packages/local/dist).Path
    $py = (Resolve-Path ../breeze-env/Scripts/python.exe).Path

如命令失败请停止。chat/official.mjs 在导入前核对原版七个运行文件，不校验整棵依赖树。若指纹不符请核实版本、换行和构建环境，勿跳过检查。请勿把 SDK、node_modules 或登录资料放入本项目。

## 由本人选择

请先退出模拟服务。仅在有资格并同意将当前分支对话文本、引用和必要指令发给 OpenAI 时使用。以下操作均由用户在本地发起。需要确认时输入 yes。

    & $py -B start.py --sdk $sdk --plan login

在默认浏览器中核对 Breeze Community 应用和账号，完成官方授权。SDK 通过临时 IPv4 本机回调接收结果。无需 API Key，不能粘贴令牌、复制其他应用的账号文件或共用 Host ID。身份登录不包含套餐权限时返回 sharing_required。只有本人希望授权套餐共享时才执行以下命令。

    & $py -B start.py --sdk $sdk --plan reconsent

查看本地会话状态不会发起推理。仅当显示 plan_authorized 后启动本机聊天，状态并不代表当前模型一定有可用额度。

    & $py -B start.py --sdk $sdk --plan status
    & $py -B start.py --sdk $sdk --plan chat

首次启动设置独立的本地访问口令。待终端就绪后访问 http://127.0.0.1:18797 。进入聊天，创建新会话，选择账号实际列出的模型，手动发送文字。首次模型列表查询及会话刷新可能联网。发送、重试及重新生成可能消耗套餐额度。启动器不提供后台调用、付费 API 回退或账号轮换。失败时检查本机连接、共享授权、模型列表或套餐限制。

此模式只接入文字聊天、引用、历史分支、流式输出与停止。图片识别、原生工具、真实共读、自动记忆注入和精确额度统计未接入。其他生活页面可本地管理，不能据此认定模型执行过操作。模拟模式入口为 18796，两种模式共用内部端口 13212，不能同时运行。

使用 Ctrl+C 停止服务。需要断开该独立账号时，停止后由本人执行以下命令。

    & $py -B start.py --sdk $sdk --plan disconnect

本地状态在用户目录 .breeze-community-plan 下。SDK 使用 Windows 当前用户 DPAPI，身份绑定仅核对 SDK 公开的 profileId。禁止多用户共用。更换用户请使用独立系统账号，不要修改绑定文件。断开不会删除聊天与注册资料。返回默认模式仅需不带参数启动，其他操作系统暂只提供模拟启动。
