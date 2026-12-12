# Echome

**Every echo deserves a home.**

每一声回响，都值得有一个归处。

首个计划版本为 `v0.1.0`，GitHub 仓库名为 `echome`。

独立的 Flask 网页与 Node 聊天服务。新安装从空站点库和空聊天库启动。自测使用本机 Mock，真实 SIWC 需另行配置自己的授权。

## Linux 本地启动

在候选根目录执行以下命令。需要 Python 3.12、Node 24 和 Bash。

```sh
python3 -m venv .venv
.venv/bin/pip install -r config/requirements-linux.lock
bash ops/start-mock.sh
```

打开启动命令显示的回环 URL。首次运行会生成临时门钥匙，其文件路径也由启动命令显示。调试实例使用独立临时数据库。生产安装参考 `systemd/`、`caddy/` 和 `config/` 模板，部署者需替换示例域名、路径和服务账号。

## 私人配置

部署目录与数据目录分开。通过服务端 `GUYAN_PERSONA_FILE` 指向站点自有的私有人格文件。私有记忆配置、实际域名、登录数据、SQLite 和凭据保存在运行目录。通用静态目录只包含聊天页面、样式和交互脚本。私人实例使用原有静态树，保留各房间和素材。

## 验收范围

`app/smoke_candidate.py` 在临时目录验证空库、登录、静态文件、Flask 到 Node 和创建会话。浏览器已验证登录、新会话、模拟回复、刷新恢复和中文搜索。Ubuntu 24.04 的独立空目录已通过 Python 锁定依赖安装、`pip check`、Node 锁定依赖安装及固定提交的官方 SDK 构建和导入检查。真实 SIWC 和生产 systemd 部署仍需单独验收。

项目自有代码的建议许可为 MIT。发布暂存区排除官方 DevKit，部署者按自托管说明单独安装。第三方许可范围见 [自托管部署](SELF-HOSTING.md)。
