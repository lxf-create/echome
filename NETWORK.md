# 候选版网络配置（Windows / Node.js 24.22.0）

在解压目录中使用已安装依赖的 Python 运行。参数与原有启动参数并用。
- python start.py --network inherit （默认）仅当启动进程已有 NODE_USE_ENV_PROXY=1 时启用 Node 官方环境代理。未设置、空值或 0 均不开启。不会自动发现 Clash 或更换节点。
- python start.py --network env 显式启用已有环境代理。要求 HTTPS_PROXY，HTTP_PROXY 可选。仅接受不带账号、密码、路径参数的 HTTP(S) 代理地址。无效配置停止启动，不自动尝试其他出口。
- python start.py --network off 关闭 Node 环境代理开关，不改变 Windows、Python 或网络设备配置，不能保证流量路径。仅在网络政策允许时选择。

开启时保留 NO_PROXY 的已有例外，追加 localhost、127.0.0.1、::1、[::1] 供本机回调。请先检查已有例外符合网络政策。不要在参数、日志或文件中写入密码。其他 NODE_ 变量仍被清除，包括 NODE_OPTIONS 和关闭证书验证的变量。请使用已验证版本的 Node；旧版可能忽略此开关。仅在当前候选进程及子进程有效。配置生效不代表获得访问资格或解决 HTTP 403。

本地验证使用独立模拟端口，无外网转发。回滚请退出候选，使用原始 RC 包启动，不替换数据或授权目录。
