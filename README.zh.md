# dsh-plugin-skill-library

在 DeepSeek Harness 的输入框下方放一颗「技能库」胶囊：点开在右侧栏看到按用途分类的全部技能，中文名 + 一句说明 + 可一键复制的 `/id`。

页面不是手写的，是**扫你的技能目录现场生成**的；装了新技能自动进页面，没有中文的自动让模型补一条。

## 功能

- **自动发现**：`~/.dsh/skills`、`<workspace>/.dsh/skills`、应用内置技能（asar 里的 `assets/` 与 `skills/`）
- **删除技能**：每行右侧hover出「×」，确认后把目录移进 `~/.dsh/skill-trash/`（不是硬删，能捞回来）；内置技能只读不可删
- **多选复制**：搜索框右侧的「多选」开关，勾几行一次复制成 `/a /b /c`
- **自动重生成**：启动时一次；技能目录一变，700ms 后重跑
- **自动补中文**：`catalog.zh.json` 里没有的技能，调模型起中文名、写一句说明、选分类；失败保留「待补译」，30 分钟内不重试
- **只补不改**：中文表里已有的条目永远不被覆盖，手写的优先级最高
- **中文优先**：模型写不出可用 JSON 时宁可留白，也不往表里塞垃圾

## 安装

放进 profile 的依赖里，然后在 profile 的 `cordis.patch.yml` 末尾加一条：

```yaml
- insert:
    - id: skill-library
      name: 'dsh-plugin-skill-library'
      config:
        workspace: 'D:\your-workspace'
```

安装后需要重启一次应用（宿主与客户端两半都在启动时装载）。

## 配置

| 字段 | 默认值 | 说明 |
|---|---|---|
| `workspace` | `~` | 工作区根目录，用来算默认产出目录、并监听它的 `.dsh/skills` |
| `dataDir` | `<workspace>/skill-library` | 产出目录：页面、中文表、结构化数据都写在这里 |
| `relativePath` | `skill-library/技能库.html` | 客户端点开时用的相对路径（相对会话工作区）|
| `trashDir` | `~/.dsh/skill-trash` | 删除时移到哪；想恢复就把目录挪回 `~/.dsh/skills` |
| `absolutePath` | 未设置 | 绝对路径；设了就用它，不再用 `relativePath`（所有工作区共用一个文件）|
| `provider` / `model` | `deepseek-official` / `deepseek-flash` | 补译用的模型路由 |
| `extraWorkspaces` | `[]` | 额外要监听 `.dsh/skills` 的工作区 |

## 产出物

`dataDir` 下三个文件，都是生成物，可以随时删掉重来：

- `技能库.html` —— 单文件页面，无外部依赖
- `catalog.zh.json` —— 中文名/说明/分类对照表；首次运行从包内 `catalog.seed.json` 复制
- `skills.json` —— 结构化数据，给别的工具读

## 卸载

删掉 `cordis.patch.yml` 里那三行，再删掉 `node_modules/dsh-plugin-skill-library`，重启即可。页面和数据留在 `dataDir`，不影响运行。

## 多个工作区

页面会写进每个已登记工作区的 `skill-library/技能库.html`，并在 `~/.dsh/skill-library/技能库.html` 留一份全局副本。想让所有项目共用一个文件，把 `absolutePath` 指到全局那份即可；只读工作区会跳过并记警告。

## 已知限制

- 补译依赖宿主侧 `llm` 服务；拿不到服务时页面照常生成，只是新技能挂着「待补译」
- 页面打开后不会跟着重载，新内容要点一下侧栏的重新载入
- 相对路径按会话工作区解析；把 `dataDir` 放到工作区外时，需要自己改 `relativePath`
