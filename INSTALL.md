# 安装 · Installation

[English](#english)


**测试范围**　本版默认使用本地模拟模型。官方 SIWC 真实登录与真实模型推理尚未完成实测。此前登录前的公开配置请求返回 HTTP 403，原因尚未确认。账号授权、重启后授权恢复、真实模型选择、流式回复及连续对话均待验证。网络配置开关只经过本机隔离测试，不能据此判断访问资格或登录成功。

使用独立的操作系统用户或全新个人目录及浏览器配置。建议 Python 3.14、Node 24。确认 18796、13212 两个本机端口空闲。以下为 Windows PowerShell，在解压目录操作，虚拟环境放在包外。

    python -m venv ../breeze-env
    ../breeze-env/Scripts/python -m pip install -r requirements.txt
    ../breeze-env/Scripts/python -B check.py
    ../breeze-env/Scripts/python -B start.py

Linux 请将 Scripts/python 换为 bin/python。安装依赖需自行使用可信软件源。首次启动在终端输入至少 12 位的本地口令。访问 http://127.0.0.1:18796 ，进入聊天后从右上角新建会话。Ctrl+C 停止本地服务。

首次启动前可在个人目录创建 .breeze-local 文件夹，复制 profile.example.json 为其中的 profile.json，并填写两方名称，各不超过 24 字。未提供时采用中性默认值。口令哈希、内部随机密钥、数据库和上传内容保存在同一用户目录，请限制为本人访问。头像、背景和其他内容通过应用设置。不要与他人共用浏览器配置。

外部路由默认无配置且关闭，不要创建 optional-router 配置或填入密钥。默认模式没有外部模型调用。可选的 Windows 本机文字聊天接入请见 SIWC.md。两种模式使用不同的数据目录及入口，不要同时启动。

回滚时退出程序，停用该目录。保留或单独备份个人目录下的整个数据目录，不要将其放回源码包。该包不需要迁移其他实例。

## English

Use a fresh user profile and an empty folder. Recommended versions are Python 3.14 and Node.js 24. Leave local ports 18796 and 13212 free. From the extracted folder in Windows PowerShell run

    python -m venv ../breeze-env
    ../breeze-env/Scripts/python -m pip install -r requirements.txt
    ../breeze-env/Scripts/python -B check.py
    ../breeze-env/Scripts/python -B start.py

On Linux use python3 and replace Scripts/python with bin/python. Dependency installation needs a trusted package source. The self-test uses temporary records. Set a local password of at least 12 characters when prompted. Open http://127.0.0.1:18796 and start a conversation from the chat menu. Stop with Ctrl+C.

Before first launch you may copy profile.example.json to ~/.breeze-local/profile.json and edit the two display names (up to 24 characters each). Keep the entire data directory private and outside Git. To roll back, stop the server and retain a separate backup. Never reuse an existing instance's database for testing.

Default chat is simulated. Live SIWC login and inference have not been verified. The optional Windows text adapter uses a separate data directory and port 18797. Do not run both modes together.
