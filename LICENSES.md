# 组件与分发边界

原 Echome 代码及权利人有权许可的新增原创代码采用根目录 LICENSE 中的 MIT 许可证，保留原署名。第三方软件、商标和在线服务不在此授权范围。

## 单独许可

心潮及全部配套代码单独整理，未包含在本包中。

OpenAI Sign-in with ChatGPT DevKit 只提供独立适配代码与校验指纹，不再分发 SDK。已核对本地原版 LICENSE 和 THIRD_PARTY_NOTICES。DevKit Noncommercial License 1.0 非商业条件独立适用。外部可选组件 @siwc/local 0.1.0 的本地锁文件包含 jose 6.2.12 MIT、openai 7.21.0 Apache-2.0、proper-lockfile 4.1.2 MIT、graceful-fs 4.2.11 ISC、retry 0.12.0 MIT、signal-exit 3.0.7 ISC。未附上述依赖，不授予任何服务使用资格。

## 运行依赖

Python 和 Node 运行时由使用者安装，分别遵循 PSF 及 Node 自身许可。Python 版本固定清单见 requirements.txt，均由使用者另行安装，不分发二进制包。根据本机安装包元数据与许可文件整理如下。

- BSD-3-Clause 包括 Flask、Werkzeug、Jinja2、itsdangerous、MarkupSafe、click、colorama、pycparser。
- MIT 包括 argon2-cffi、argon2-cffi-bindings、blinker。cffi 为 MIT-0。
- Pillow 为 MIT-CMU，tzdata 为 Apache-2.0。若另行打包二进制依赖，需检查其中的图像库、时区数据与随附声明。
- Node 默认启动仅用内置模块。浏览器运行原生脚本。通用 SVG 为本候选新建。未分发第三方字体、个人图片、设备脚本或压缩的第三方浏览器库。

此清单用于本地评审，不涵盖任何外部服务的资格认定。
