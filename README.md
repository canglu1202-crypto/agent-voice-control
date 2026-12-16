# Agent Voice Control

在 Windows 上对着电脑说中文，让 DeepSeek Flash 操作前台窗口。在 Pi Web 里用 `/voice` 开始，也可以从支持本机 stdio MCP 的 Agent 接入。

> 按顺序说“打开记事本，然后输入春天来了”。还没执行的动作可以说“停下”取消，或者用“改成输入夏天来了”替换。需要安静时按 Esc 暂停麦克风。

## 怎么运行

需要 Windows 10/11 x64、PowerShell 7、x64 Node.js 22.19 或更新版本、默认麦克风和可用的 DeepSeek 官方 API 密钥。编译使用 Windows 自带的 .NET Framework 4.x C# 编译器。运行时请保持 Windows 桌面已解锁。

### Pi Web

已在 Pi Web 0.22.1（内置 Pi SDK 1.9.1）上验证。先在 Pi Web 里设置 DeepSeek 官方密钥，普通聊天可以继续使用其他模型。升级已有插件时先输入 `/voice off`。

```powershell
git clone https://github.com/canglu1202-crypto/agent-voice-control.git
Set-Location agent-voice-control
./install.ps1
```

安装脚本会安装锁定版本的识别库，从 [sherpa-onnx 官方发布页](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models) 下载约 133 MB 的压缩包，校验 SHA-256，再把运行文件和模型复制到 Pi 用户扩展目录。无需上传本地模型。已有源码的用户也可以用 GitHub 的 **Code → Download ZIP**，解压后从项目目录运行安装脚本。

在已有 Pi Web 会话里先用 `/reload` 重载扩展，或重启 Pi Web。在聊天框输入 `/voice`，等桌面出现“正在听”后再说话。首次加载模型需要几秒钟。麦克风会持续开启，安静一段时间再说也可以。Pi Web 仅支持通过本机回环地址启动。

| 操作 | 效果 |
| --- | --- |
| 说“停下”“取消” | 取消当前任务和队列，继续听下一句 |
| 说“改成……”或“不对，换成……” | 中断旧任务，按新的指令执行 |
| 说“暂停监听”或按 Esc | 停止执行并释放麦克风 |
| Ctrl + Alt + 空格 | 暂停或恢复监听 |
| Ctrl + Alt + Y | 同意当前预览的动作，16 秒内有效 |
| `/voice off` | 退出语音组件，释放快捷键和本地识别器 |

可以先打开空白记事本，定位光标，说“输入春天来了”，再说“输入天气很好”。若你听到或看到误识别，请按 Esc。语音打断要等本地识别出停止词，已送达应用的按键和点击不会自动撤销。仅关闭浏览器标签页可能无法立即关闭监听。请用快捷键或 `/voice off` 明确停止。

### 接入其他 Agent

在源码目录运行 `./setup.ps1`。它准备本地模型和桌面组件，不会安装 Pi 扩展。通过 MCP 客户端的密钥管理功能，把 `DEEPSEEK_API_KEY` 传给服务进程。MCP 入口不读取 Pi 的凭据。下例中的脚本路径需替换成实际绝对路径。

```json
{
  "mcpServers": {
    "agent-voice-control": {
      "command": "node",
      "args": ["C:/tools/agent-voice-control/mcp.mjs"]
    }
  }
}
```

本项目实现 [MCP stdio](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) 的初始化和工具调用。不同客户端的配置文件位置和密钥注入方式可能不同。客户端和服务需运行在同一台 Windows 电脑的交互式桌面上。一次只开一个实例，Pi 与 MCP 同时开启会争用全局快捷键。

| MCP 工具 | 参数与行为 |
| --- | --- |
| `voice_start` | 准备组件，需本人在电脑上按 Ctrl + Alt + 空格开始监听 |
| `voice_status` | 返回监听、执行、待确认和排队状态，不返回转写或截图 |
| `voice_stop` | 停止当前工作并退出组件 |
| `desktop_command` | 接受 `{"command":"打开计算器"}`。先由本人在桌面确认，随后交给 DeepSeek 处理 |

MCP 客户端负责发起任务。当前版本仍由 DeepSeek Flash 进行桌面动作决策，调用方无需接收麦克风数据。

## 执行范围和时延

1. Windows 以 16 kHz 单声道采集，每 40 毫秒把一帧送给本机 [中文流式 Zipformer](https://k2-fsa.github.io/sherpa/onnx/pretrained_models/online-transducer/zipformer-transducer-models.html)。局部识别结果显示在桌面提示条。沉默期间只在本机等待。
2. “停下”“改成”等词在识别到部分结果时即可中断旧任务。遇到“打开记事本然后……”这类明确连接词，部分低风险前半句能提前开始。其他动作等短暂停顿后提交，避免按未说完的半句话操作。模型调用和操作期间，下一句仍会被接收。
3. 任务按顺序执行，最多等待 4 条，排队超过 30 秒会丢弃。窗口变化、焦点不匹配、模型响应异常或超时时，插件会阻止后续动作。单条最多 8 个桌面动作。连续讲话过长时请在指令间稍停。
4. 支持尝试启动记事本、计算器、画图、资源管理器、Edge、Chrome、Word、Excel 和 PowerPoint。支持读取前台窗口、滚动、点击、双击、单行文字输入及部分常用按键。点击、回车和多数应用的输入需要本人按键确认。终端、部分系统窗口和密码管理器被阻止。安装位置、管理员权限、应用截图限制和窗口遮挡都会影响成功率。

## 隐私和费用

- 语音在本地处理。插件不主动保存录音、转写和截图，也不调用云端语音识别。识别出的语句可能包含周围人的谈话，并可能作为指令文字连同应用进程名发送到 DeepSeek。无需唤醒词。请在私人环境启用。
- 查看或操作窗口时可能发送整张目标窗口截图，包括标签页、侧栏等可见信息。请先关闭隐私页面。模型可能误听、误判或受画面干扰。不要用于登录、支付、发消息、删除数据或处理敏感信息。预览不完整或不确定时请取消。
- 模型调用名为 `deepseek-flash`。根据 [DeepSeek 官方更新日志](https://api-docs.deepseek.com/zh-cn/updates/)，2026 年 12 月 16 日该名称对应 DeepSeek-V4.1-Flash-1214，后续版本由服务商决定。文字和图片按 [DeepSeek 官方价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) 计费。网络和模型响应都影响完成时间。

## 验证

在项目根目录使用 PowerShell 7。以下测试用 Windows 中文合成音频，不需要真实麦克风。系统需要安装中文语音。

```powershell
./setup.ps1
npm test
./build.ps1 -TestHost
& .\.work\AudioTest.exe
npm run test:stream
```

- `npm test` 验证动作校验、抢先停止、过期结果拦截、模型适配器和 MCP 协议。设置环境变量 `TEST_MCP_HOST=1` 可额外启动正式组件验证待机和退出，此时需先释放快捷键。
- `npm run test:stream` 通过本地模型识别连续音频，检查 12 秒静音后的分句、提前执行、打断、纠正和暂停。
- 验证 Pi Web 时先运行 `./install.ps1 -AgentDir "$PWD/.work/web-agent"`，再运行 `node test/web.mjs "<Pi Web 包目录>"`。测试使用独立配置和隔离测试程序。
- 联调真实模型时运行 `node test/live.mjs "<Pi Web 使用的 @earendil-works/pi-coding-agent 包目录>"`。此项会使用 Pi 的密钥并产生少量模型费用。在弹出的测试输入框单击一次启动。测试版只接受合成音频，只操作自己的窗口并在测试内模拟确认。一次监听中验证 7 秒静音、排队输入、打断、更正和暂停，最终应读到“春天来了天气很好夏天来了”。

测试记录不能替代真人麦克风、背景噪音、多屏和第三方应用验收。若麦克风电平始终无变化，请检查 Windows 默认输入设备、物理开关和桌面应用的录音权限。若扩展找不到模型，请核对 Pi Web 版本和官方 DeepSeek 配置。
