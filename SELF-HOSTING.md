# Echome 自托管部署

本地开发用 README 中的回环启动命令。部署时为 Flask 和 Node 分配专用服务身份，使用 Linux 配置示例和 systemd 单元，替换示例域名、运行时路径、端口及用户。将 Flask 和 Node 保持在回环，Caddy 代理 Flask 的 HTTPS 入口。浏览器访问 Flask 的会话和聊天接口。Node 内部端口不发布。

应用代码、站点数据和聊天数据库使用分开的路径。用应用的 `server.py init` 命令在部署环境创建站点门钥匙。内部认证与 SIWC 密钥由 systemd 交付。私人格文件通过 `GUYAN_PERSONA_FILE` 指向应用树外的私有文件。真实模型未配置时可先使用模式为 Mock、记忆关闭的隔离实例。

## 可选 SIWC

在候选根目录运行 `bash ops/install-siwc-sdk.sh`。脚本从 [OpenAI DevKit 固定提交](https://github.com/openai/sign-in-with-chatgpt-devkit/commit/0a36fefeb913055c8c7a1a29b63d82b96b2e841a) 安装并构建 `@siwc/local`。该提交的 OAuth、存储、Responses、入口源码、根锁文件和许可证均已与既有验证副本核对一致。默认应用适配器从 `app/vendor/sign-in-with-chatgpt-devkit-main/packages/local/dist` 加载 SDK。该目录由部署者单独安装，Git 发布候选排除该目录。

站点的自托管配置与 SIWC 的授权条件分别处理。完成发布后根据届时适用的 [自托管 VM 指南](https://developers.openai.com/siwc/token-sharing-open-source/self-hosted-vms) 推进。

## 许可证边界

项目自有代码采用 MIT，版权署名 Fi。npm 和 Python 依赖各自保留上游许可证。官方 DevKit 的独立许可含非商业限制，见 [DevKit LICENSE](https://github.com/openai/sign-in-with-chatgpt-devkit/blob/main/LICENSE)。单独安装的 SDK 继续适用该许可。私人站点素材不在发布树中。

已核对两份 npm 锁文件的运行时许可字段：应用引擎为 BSD-2-Clause、BSD-3-Clause、ISC 和 MIT；SDK 的运行时依赖为 Apache-2.0、ISC 和 MIT。Windows 安装中，已装 Python 包包括 MIT、MIT-0、BSD-3-Clause 和 ZPL 2.1（Waitress），浏览器验收额外使用了 Apache-2.0 的 tzdata。部分 Python 包未在简式 License 字段填值，仍应以发行包附带的 LICENSE 为准。发布源码仅提供安装清单，依赖包及其附属许可证由安装程序从上游获取。
